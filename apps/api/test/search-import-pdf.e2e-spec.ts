import request from 'supertest';

import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';

describe('Search, import and PDF (e2e)', () => {
  let ctx: IntegrationTestContext;
  const organizationIds: string[] = [];

  async function signIn(...keys: string[]) {
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'files',
      email: 'user@test.local',
      password: PASSWORD,
      roleName: 'TESTER',
      permissionKeys: keys.map((key) => {
        const [resource, action] = key.split('.');
        return { resource, action };
      }),
    });
    const { organizationId } = tenant;
    organizationIds.push(organizationId);
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      'user@test.local',
      PASSWORD,
    );
    const call = (method: 'get' | 'post') => (path: string, body?: object) =>
      request(ctx.app.getHttpServer())
        [method](`/api/v1/${path}`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send(body);
    const post = call('post');
    return {
      organizationId,
      get: call('get'),
      check: (key: string, csv: string) =>
        post(`imports/${key}/check`, { csv }),
      run: (key: string, csv: string) => post(`imports/${key}`, { csv }),
    };
  }

  /** One of each record, all found by "Zenith". */
  async function addRecords(organizationId: string) {
    const { prisma } = ctx;
    const own = { organizationId };
    const customer = await prisma.customer.create({
      data: { ...own, name: 'Zenith Traders', industry: 'Retail' },
    });
    const supplier = await prisma.supplier.create({
      data: { ...own, code: 'Z1', name: 'Zenith Supply' },
    });
    const product = await prisma.product.create({
      data: { ...own, sku: 'Z-1', name: 'Zenith Lamp' },
    });
    const warehouse = await prisma.warehouse.create({
      data: { ...own, code: 'W1', name: 'Main' },
    });
    await prisma.employee.create({
      data: {
        ...own,
        employeeCode: 'E1',
        firstName: 'Asha',
        lastName: 'Zenith',
        email: 'asha@test.local',
      },
    });
    const amounts = { subtotal: 200, taxAmount: 36, totalAmount: 236 };
    const item = {
      ...own,
      productId: product.id,
      quantity: 2,
      unitPrice: 100,
      lineTotal: 200,
    };
    const quotation = await prisma.quotation.create({
      data: {
        ...own,
        ...amounts,
        quotationNumber: 'QT-1',
        customerId: customer.id,
        items: { create: item },
      },
    });
    const order = await prisma.salesOrder.create({
      data: {
        ...own,
        ...amounts,
        orderNumber: 'SO-1',
        customerId: customer.id,
        warehouseId: warehouse.id,
        items: { create: item },
      },
    });
    const invoice = await prisma.salesInvoice.create({
      data: {
        ...own,
        ...amounts,
        invoiceNumber: 'INV-1',
        customerId: customer.id,
        salesOrderId: order.id,
      },
    });
    const purchase = await prisma.purchaseOrder.create({
      data: {
        ...own,
        ...amounts,
        poNumber: 'PO-1',
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        items: {
          create: {
            ...own,
            productId: product.id,
            quantityOrdered: 2,
            unitCost: 100,
            lineTotal: 200,
          },
        },
      },
    });
    return { quotation, invoice, purchase };
  }

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: organizationIds } },
    });
    await ctx.app.close();
  });

  describe('Search', () => {
    const typesOf = (body: { groups: { type: string }[] }) =>
      body.groups.map(({ type }) => type);

    it('finds every type of record, only in the own organization', async () => {
      const permissions = ['crm', 'hr', 'inventory', 'sales', 'purchasing'].map(
        (module) => `${module}.read`,
      );
      const [user, other] = [
        await signIn(...permissions),
        await signIn(...permissions),
      ];
      await addRecords(user.organizationId);

      const { body } = await user.get('search?q=zenith').expect(200);
      expect(typesOf(body)).toEqual([
        'CUSTOMER',
        'EMPLOYEE',
        'PRODUCT',
        'SUPPLIER',
        'QUOTATION',
        'SALES_ORDER',
        'INVOICE',
        'PURCHASE_ORDER',
      ]);
      expect(body.groups[1].items[0]).toMatchObject({
        title: 'Asha Zenith',
        detail: 'E1',
      });
      expect((await user.get('search?q=asha%20zen')).body.groups).toHaveLength(
        1,
      );
      expect((await user.get('search?q=PO-1')).body.groups).toHaveLength(1);
      expect((await other.get('search?q=zenith').expect(200)).body).toEqual({
        groups: [],
      });
    });

    it('looks only where the user may read and the module is on', async () => {
      const user = await signIn('crm.read', 'sales.read');
      await addRecords(user.organizationId);
      const { body } = await user.get('search?q=zenith').expect(200);
      expect(typesOf(body)).toEqual([
        'CUSTOMER',
        'QUOTATION',
        'SALES_ORDER',
        'INVOICE',
      ]);

      await ctx.prisma.setting.create({
        data: {
          organizationId: user.organizationId,
          key: 'modules',
          value: { sales: false },
        },
      });
      const after = await user.get('search?q=zenith').expect(200);
      expect(typesOf(after.body)).toEqual(['CUSTOMER']);
    });

    it('needs two characters', async () => {
      const user = await signIn('crm.read');
      await user.get('search?q=%20a%20').expect(400);
      await user.get('search').expect(400);
    });
  });

  describe('CSV import', () => {
    it('checks a file, imports its good rows and reports the others', async () => {
      const user = await signIn('inventory.create', 'inventory.read');
      const { organizationId } = user;
      const category = await ctx.prisma.category.create({
        data: { organizationId, name: 'Tools', code: 'TLS' },
      });
      const weight = await ctx.prisma.customField.create({
        data: {
          organizationId,
          entity: 'PRODUCT',
          name: 'Weight',
          type: 'NUMBER',
          isRequired: true,
        },
      });
      await ctx.prisma.product.create({
        data: { organizationId, sku: 'OLD', name: 'Existing' },
      });
      const csv = [
        'sku,Name,Category,Selling_Price,Reorder level,Weight,Remark',
        'new-1,Hammer,tools,250.50,5,1.2,x',
        'NEW-1,Saw,TLS,1,1,1,',
        'old,Copy,,1,1,1,',
        'new-2,,Garden,abc,1.5,,',
        '',
        'new-3,Drill,,,,3,',
      ].join('\n');

      const { body: report } = await user.check('products', csv).expect(200);
      expect(report).toMatchObject({
        total: 5,
        valid: 2,
        invalid: 3,
        ignoredColumns: ['Remark'],
      });
      expect(report.preview[0]).toEqual({
        row: 2,
        cells: ['new-1', 'Hammer', 'tools', '250.50', '5', '1.2'],
      });
      const errors = Object.fromEntries(
        report.errors.map((error: { row: number; messages: string[] }) => [
          error.row,
          error.messages,
        ]),
      );
      expect(errors).toEqual({
        3: ['Has the same SKU as row 2'],
        4: ['A record with this SKU already exists'],
        5: [
          'Name is required',
          '"Garden" does not exist or is inactive',
          'Selling price must be a number such as 1200.50, without other signs',
          'Weight is required',
          'Reorder level must be an integer number',
        ].map((message) =>
          message.startsWith('"') ? `Category ${message}` : message,
        ),
      });
      const where = { organizationId };
      expect(await ctx.prisma.product.count({ where })).toBe(1);

      const { body: result } = await user.run('products', csv).expect(200);
      expect(result).toMatchObject({ total: 5, imported: 2, failed: 3 });
      const hammer = await ctx.prisma.product.findFirstOrThrow({
        where: { ...where, sku: 'NEW-1' },
      });
      expect(hammer).toMatchObject({
        categoryId: category.id,
        reorderLevel: 5,
        customFields: { [weight.id]: 1.2 },
      });
      expect(hammer.sellingPrice.toString()).toBe('250.5');
      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: { ...where, action: 'RECORDS_IMPORTED' },
      });
      expect(audit).toMatchObject({
        entity: 'Product',
        metadata: { total: 5, imported: 2, failed: 3 },
      });

      // The same file again finds everything there already.
      const again = await user.run('products', csv).expect(200);
      expect(again.body).toMatchObject({ imported: 0, failed: 5 });
    });

    it('imports employees with their department and dates', async () => {
      const user = await signIn('hr.create');
      const { organizationId } = user;
      const [mine] = await Promise.all([
        ctx.prisma.department.create({
          data: { organizationId, name: 'Sales', code: 'SAL' },
        }),
        ctx.prisma.department.create({
          data: { organizationId, name: 'Old', code: 'OLD', isActive: false },
        }),
      ]);
      const csv = [
        'Employee code;First name;Last name;Email;Department;Joining date;Employment type',
        'e1;Asha;Rao;Asha@Test.local;sales;05/04/2026;Full time',
        'e2;Ravi;Rao;ASHA@test.local;;;',
        'e3;Mina;Rao;mina;Old;2026-02-30;Sometimes',
      ].join('\r\n');
      const { body } = await user.run('employees', csv).expect(200);
      expect(body).toMatchObject({ imported: 1, failed: 2 });
      expect(body.errors[0].messages).toEqual(['Has the same email as row 2']);
      expect(body.errors[1].messages).toHaveLength(4);
      const asha = await ctx.prisma.employee.findFirstOrThrow({
        where: { organizationId },
      });
      expect(asha).toMatchObject({
        employeeCode: 'E1',
        email: 'asha@test.local',
        departmentId: mine.id,
        employmentType: 'FULL_TIME',
        joiningDate: new Date('2026-04-05T00:00:00Z'),
      });
    });

    it('recognizes customers that are there and imports suppliers', async () => {
      const user = await signIn('crm.create', 'inventory.create');
      const customers =
        "Name,Email,Phone\nApex,a@test.local,'+91 98\nAPEX,,\n apex ,,";
      const first = await user.run('customers', customers).expect(200);
      expect(first.body).toMatchObject({ imported: 2, failed: 1 });
      expect((await user.run('customers', customers)).body.imported).toBe(0);
      const saved = await ctx.prisma.customer.findFirstOrThrow({
        where: { organizationId: user.organizationId, email: 'a@test.local' },
      });
      expect(saved.phone).toBe('+91 98');

      const suppliers = 'Code,Name\ns1,Steel Co\ns2,Ink Co';
      expect((await user.run('suppliers', suppliers)).body.imported).toBe(2);
    });

    it('explains files it cannot use', async () => {
      const user = await signIn('crm.create');
      const refuse = async (csv: string, message: string) => {
        const { body } = await user.check('customers', csv).expect(400);
        expect(String(body.message)).toContain(message);
      };
      await refuse('Email\na@b.c', 'needs these columns: Name');
      await refuse('Name,name\na,b', 'occurs twice');
      await refuse('Name', 'no rows');
      await refuse('Name\n\uFFFD', 'UTF-8');
      await refuse(`Name\n${'Apex\n'.repeat(1001)}`, 'at most 1000');
      await refuse(`Name\n${'x'.repeat(1_000_001)}`, 'larger than 1 MB');
    });

    it('needs the permission to create the records', async () => {
      const user = await signIn('crm.create', 'crm.read');
      const { body } = await user.get('imports').expect(200);
      expect(body.map(({ key }: { key: string }) => key)).toEqual([
        'customers',
      ]);
      const template = await user.get('imports/customers/template').expect(200);
      expect(template.text).toBe('\uFEFFName,Email,Phone,Industry,Address\r\n');
      await user.run('products', 'SKU,Name\na1,Bolt').expect(403);
      await user.check('products', 'SKU,Name\na1,Bolt').expect(403);
      await user.get('imports/products/template').expect(403);
      await user.run('other', 'a\nb').expect(404);
    });
  });

  describe('PDF', () => {
    it('makes documents for those who may read them', async () => {
      const user = await signIn('sales.read', 'purchasing.read');
      const [stranger, clerk] = [
        await signIn('sales.read', 'purchasing.read'),
        await signIn('crm.read'),
      ];
      const { quotation, invoice, purchase } = await addRecords(
        user.organizationId,
      );
      for (const [path, name] of [
        [`sales/quotations/${quotation.id}/pdf`, 'QT-1'],
        [`sales/invoices/${invoice.id}/pdf`, 'INV-1'],
        [`purchasing/orders/${purchase.id}/pdf`, 'PO-1'],
      ]) {
        const { body, headers } = await user.get(path).expect(200);
        expect(headers['content-type']).toBe('application/pdf');
        expect(headers['content-disposition']).toBe(
          `attachment; filename="${name}.pdf"`,
        );
        expect((body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
        await stranger.get(path).expect(404);
        await clerk.get(path).expect(403);
      }
    });

    it('exports a report as PDF and records it', async () => {
      const user = await signIn('sales.read');
      await addRecords(user.organizationId);
      const { body, headers } = await user
        .get('reports/sales/export?format=pdf&from=2026-01-01&status=DRAFT')
        .expect(200);
      expect(headers['content-type']).toBe('application/pdf');
      expect(headers['content-disposition']).toContain('sales-report.pdf');
      expect((body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
      const audit = await ctx.prisma.auditLog.findFirstOrThrow({
        where: {
          organizationId: user.organizationId,
          action: 'REPORT_EXPORTED',
        },
      });
      expect(audit.metadata).toMatchObject({ format: 'pdf', rows: 1 });
      await user.get('reports/sales/export?format=doc').expect(400);
      await user.get('reports/purchases/export?format=pdf').expect(403);
    });

    it('refuses a PDF of more than 1,000 rows, but not a CSV', async () => {
      const user = await signIn('crm.read');
      await ctx.prisma.customer.createMany({
        data: Array.from({ length: 1001 }, (_, index) => ({
          organizationId: user.organizationId,
          name: `Customer ${index}`,
        })),
      });
      const { body } = await user
        .get('reports/customers/export?format=pdf')
        .expect(400);
      expect(body.message).toContain('export it as CSV');
      await user.get('reports/customers/export').expect(200);
    });
  });
});
