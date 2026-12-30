import request from 'supertest';
import {
  createErpFixture,
  statusesOf,
  type ErpFixture,
} from './helpers/erp-fixture.helper.js';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

describe('Sales and purchasing document rules (e2e)', () => {
  let ctx: IntegrationTestContext;
  let erp: ErpFixture;
  let other: ErpFixture;
  let productId: string;

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    await ctx.app.listen(0);
    [erp, other] = [await createErpFixture(ctx), await createErpFixture(ctx)];
    productId = await erp.createProduct(1000);
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: [erp.organizationId, other.organizationId] } },
    });
    await ctx.app.close();
  });

  const times = <T>(count: number, make: () => T) =>
    Array.from({ length: count }, make);

  const createQuotation = async (): Promise<string> =>
    (
      await erp
        .post('sales/quotations', {
          customerId: erp.customer.id,
          items: [{ productId, quantity: 1, unitPrice: 20 }],
        })
        .expect(201)
    ).body.id;

  const convert = (id: string) =>
    erp.post(`sales/quotations/${id}/convert`, {
      warehouseId: erp.warehouse.id,
    });

  const orderFrom = (quotationId: string, customerId = erp.customer.id) =>
    erp.post('sales/orders', {
      customerId,
      warehouseId: erp.warehouse.id,
      quotationId,
      items: [{ productId, quantity: 1, unitPrice: 20 }],
    });

  const createInvoice = async (salesOrderId?: string): Promise<string> =>
    (
      await erp
        .post(
          'sales/invoices',
          salesOrderId
            ? { salesOrderId }
            : { customerId: erp.customer.id, subtotal: 100 },
        )
        .expect(201)
    ).body.id;

  describe('quotations', () => {
    it('become only one order, even when converted at the same time', async () => {
      const id = await createQuotation();
      expect(await statusesOf(times(4, () => convert(id)))).toEqual([
        201, 409, 409, 409,
      ]);
      await orderFrom(id).expect(409);
      expect(
        await ctx.prisma.salesOrder.count({ where: { quotationId: id } }),
      ).toBe(1);
    });

    it('can be converted again after the order is cancelled', async () => {
      const id = await createQuotation();
      const { body } = await convert(id).expect(201);
      await erp.post(`sales/orders/${body.id}/cancel`).expect(201);
      await convert(id).expect(201);
    });

    it('cannot change terms once ordered, but notes can', async () => {
      const id = await createQuotation();
      await convert(id).expect(201);
      const path = `sales/quotations/${id}`;
      await erp.patch(path, { status: 'REJECTED' }).expect(409);
      await erp.patch(path, { taxAmount: 5 }).expect(409);
      await erp.patch(path, { notes: 'call first' }).expect(200);
    });

    it('must belong to the same organization and customer as the order', async () => {
      const id = await createQuotation();
      await other
        .post('sales/orders', {
          customerId: other.customer.id,
          warehouseId: other.warehouse.id,
          quotationId: id,
          items: [{ productId: await other.createProduct(), quantity: 1 }],
        })
        .expect(404);
      const stranger = await ctx.prisma.customer.create({
        data: { organizationId: erp.organizationId, name: 'Stranger' },
      });
      await orderFrom(id, stranger.id).expect(400);
      await orderFrom(id).expect(201);
    });
  });

  describe('sales invoices', () => {
    it.each(['PAID', 'PARTIALLY_PAID', 'VOID'])(
      'cannot be created as %s',
      async (status) => {
        await erp
          .post('sales/invoices', {
            customerId: erp.customer.id,
            subtotal: 100,
            status,
          })
          .expect(400);
      },
    );

    it('block cancelling the order until they are voided', async () => {
      const orderId = await erp.createSalesOrder([{ productId, quantity: 1 }]);
      await erp.post(`sales/orders/${orderId}/confirm`).expect(201);
      const invoiceId = await createInvoice(orderId);

      const refused = await erp
        .post(`sales/orders/${orderId}/cancel`)
        .expect(409);
      expect(refused.body.message).toContain('Void the invoice');

      await other.post(`sales/invoices/${invoiceId}/void`).expect(404);
      await erp.post(`sales/invoices/${invoiceId}/void`).expect(201);
      await erp.post(`sales/invoices/${invoiceId}/void`).expect(400);
      await erp
        .post(`sales/invoices/${invoiceId}/payments`, { amount: 1 })
        .expect(400);
      await erp.post(`sales/orders/${orderId}/cancel`).expect(201);
    });

    it('never let an order be both invoiced and cancelled', async () => {
      for (let round = 0; round < 5; round++) {
        const orderId = await erp.createSalesOrder([
          { productId, quantity: 1 },
        ]);
        await erp.post(`sales/orders/${orderId}/confirm`).expect(201);
        const statuses = (
          await Promise.all([
            erp.post('sales/invoices', { salesOrderId: orderId }),
            erp.post(`sales/orders/${orderId}/cancel`),
          ])
        ).map(({ status }) => status);
        expect(statuses.filter((status) => status === 201)).toHaveLength(1);
      }
    });

    it('cannot be voided once paid, even at the same moment', async () => {
      for (let round = 0; round < 5; round++) {
        const id = await createInvoice();
        const responses = await Promise.all([
          erp.post(`sales/invoices/${id}/payments`, { amount: 100 }),
          erp.post(`sales/invoices/${id}/void`),
        ]);
        expect(responses.filter(({ status }) => status === 201)).toHaveLength(
          1,
        );
      }
    });
  });

  describe('purchase requests', () => {
    const submitted = async (): Promise<string> => {
      const { body } = await erp
        .post('purchasing/requests', { items: [{ productId, quantity: 1 }] })
        .expect(201);
      await erp.post(`purchasing/requests/${body.id}/submit`).expect(201);
      return body.id;
    };

    it('cannot be reviewed by the person who raised them', async () => {
      const id = await submitted();
      await erp.post(`purchasing/requests/${id}/approve`).expect(403);
      await erp.post(`purchasing/requests/${id}/reject`).expect(403);
    });

    it('are reviewed once, with an audit row, under concurrency', async () => {
      const id = await submitted();
      // Someone else's request, as far as the reviewer is concerned.
      await ctx.prisma.purchaseRequest.update({
        where: { id },
        data: { requestedById: null },
      });
      const statuses = await statusesOf(
        ['approve', 'reject', 'approve', 'reject'].map((action) =>
          erp.post(`purchasing/requests/${id}/${action}`),
        ),
      );
      expect(statuses).toEqual([201, 400, 400, 400]);
      expect(await ctx.prisma.auditLog.count({ where: { entityId: id } })).toBe(
        1,
      );
    });
  });

  describe('employee files', () => {
    it('are hidden from file users without HR access, also after removal', async () => {
      const password = 'Password@12345';
      const login = async (slug: string, email: string) =>
        (await loginViaHttp(ctx.app, slug, email, password)).accessToken;
      const files = ['read', 'create', 'delete'].map((action) => ({
        resource: 'files',
        action,
      }));
      const hr = await createIsolatedTenantUser(ctx.prisma, {
        slugPrefix: 'docs',
        email: 'hr@unified-cs.local',
        password,
        roleName: 'HR',
        permissionKeys: [
          ...files,
          ...['read', 'create', 'delete'].map((action) => ({
            resource: 'hr',
            action,
          })),
        ],
      });
      const { organizationId, organizationSlug } = hr;

      try {
        const role = await ctx.prisma.role.create({
          data: { organizationId, name: 'CLERK' },
        });
        const permissions = await ctx.prisma.permission.findMany({
          where: { resource: 'files' },
        });
        await ctx.prisma.rolePermission.createMany({
          data: permissions.map(({ id }) => ({
            roleId: role.id,
            permissionId: id,
          })),
        });
        const { passwordHash } = await ctx.prisma.user.findUniqueOrThrow({
          where: { id: hr.userId },
        });
        await ctx.prisma.user.create({
          data: {
            organizationId,
            email: 'clerk@unified-cs.local',
            passwordHash,
            firstName: 'File',
            lastName: 'Clerk',
            status: 'ACTIVE',
            roles: { create: { roleId: role.id } },
          },
        });
        const hrToken = await login(organizationSlug, 'hr@unified-cs.local');
        const clerk = await login(organizationSlug, 'clerk@unified-cs.local');

        const call = (
          token: string,
          method: 'get' | 'post' | 'delete',
          path: string,
        ) =>
          request(ctx.app.getHttpServer())
            [method](`/api/v1/${path}`)
            .set('Authorization', `Bearer ${token}`);
        const upload = async (): Promise<string> =>
          (
            await call(hrToken, 'post', 'files/upload')
              .attach('file', Buffer.from('%PDF-1.4'), {
                filename: 'file.pdf',
                contentType: 'application/pdf',
              })
              .expect(201)
          ).body.id;
        const listed = async (token: string) =>
          (await call(token, 'get', 'files').expect(200)).body.items.map(
            (file: { id: string }) => file.id,
          );

        const [shared, contract, idCard] = [
          await upload(),
          await upload(),
          await upload(),
        ];
        const employee = await ctx.prisma.employee.create({
          data: {
            organizationId,
            employeeCode: 'E1',
            firstName: 'Meera',
            lastName: 'Joshi',
            email: 'meera@unified-cs.local',
          },
        });
        const documents: string[] = [];
        for (const fileId of [contract, idCard]) {
          const { body } = await call(
            hrToken,
            'post',
            `hr/employees/${employee.id}/documents`,
          )
            .send({ title: 'Private', documentType: 'CONTRACT', fileId })
            .expect(201);
          documents.push(body.id);
        }

        expect(await listed(clerk)).toEqual([shared]);
        await call(clerk, 'get', `files/${shared}/download`).expect(200);
        await call(clerk, 'get', `files/${contract}/download`).expect(404);
        await call(clerk, 'delete', `files/${contract}`).expect(404);
        expect(await listed(hrToken)).toHaveLength(3);
        await call(hrToken, 'get', `files/${contract}/download`).expect(200);

        // Removing the document or the employee must not expose the file.
        await call(
          hrToken,
          'delete',
          `hr/employees/${employee.id}/documents/${documents[0]}`,
        ).expect(200);
        await call(hrToken, 'delete', `hr/employees/${employee.id}`).expect(
          200,
        );
        expect(await listed(clerk)).toEqual([shared]);
        await call(clerk, 'get', `files/${contract}/download`).expect(404);
        await call(clerk, 'get', `files/${idCard}/download`).expect(404);
      } finally {
        await ctx.prisma.organization.delete({ where: { id: organizationId } });
      }
    });
  });
});
