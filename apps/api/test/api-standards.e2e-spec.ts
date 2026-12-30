import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';

import {
  areApiDocsEnabled,
  buildApiDocs,
} from '../src/common/api-docs/api-docs.js';
import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';

/** Lists of things an organization sets up once, which stay short. */
const UNPAGED = [
  'auth/sessions',
  'authorization/permissions',
  'branches',
  'custom-fields',
  'departments',
  'finance/accounts',
  'hr/designations',
  'imports',
  'inventory/categories',
  'inventory/warehouses',
  'roles',
];

describe('API standards (e2e)', () => {
  let ctx: IntegrationTestContext;
  let token: string;
  let organizationId: string;
  let docs: ReturnType<typeof buildApiDocs>;
  const organizationIds: string[] = [];

  const get = (path: string) =>
    request(ctx.app.getHttpServer())
      .get(`/api/v1/${path}`)
      .set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
    docs = buildApiDocs(ctx.app as unknown as NestExpressApplication);
    const permissions = await ctx.prisma.permission.findMany({
      select: { resource: true, action: true },
    });
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'standards',
      email: 'all@test.local',
      password: PASSWORD,
      roleName: 'EVERYTHING',
      permissionKeys: permissions,
    });
    organizationId = tenant.organizationId;
    organizationIds.push(organizationId);
    token = (
      await loginViaHttp(
        ctx.app,
        tenant.organizationSlug,
        'all@test.local',
        PASSWORD,
      )
    ).accessToken;
  });

  afterAll(async () => {
    const where = { organizationId: { in: organizationIds } };
    await ctx.prisma.$transaction([
      ctx.prisma.salesOrder.deleteMany({ where }),
      ctx.prisma.quotation.deleteMany({ where }),
      ctx.prisma.organization.deleteMany({
        where: { id: { in: organizationIds } },
      }),
    ]);
    await ctx.app.close();
  });

  describe('paging', () => {
    it('answers every list in pages, except short set-up lists', async () => {
      const unpaged: string[] = [];
      let paged = 0;
      for (const [path, { get: operation }] of Object.entries(docs.paths)) {
        if (!operation || path.includes('{') || path === '/api/v1') continue;
        const route = path.replace('/api/v1/', '');
        // These need a parameter.
        if (['finance/open-invoices', 'search'].includes(route)) continue;
        const { body } = await get(`${route}?pageSize=2`).expect(200);
        if (Array.isArray(body)) unpaged.push(route);
        if (Array.isArray(body.items)) {
          expect(body, route).toMatchObject({ page: 1, pageSize: 2 });
          expect(body.totalPages, route).toBeGreaterThan(0);
          await get(`${route}?pageSize=101`).expect(400);
          await get(`${route}?page=0`).expect(400);
          paged++;
        }
      }
      expect(unpaged.sort()).toEqual(UNPAGED);
      expect(paged).toBeGreaterThanOrEqual(26);
    });

    it('shows every entry once, also where the order is a tie', async () => {
      await ctx.prisma.customer.createMany({
        data: Array.from({ length: 5 }, () => ({
          organizationId,
          name: 'Same name',
        })),
      });
      const seen: string[] = [];
      for (const page of [1, 2, 3]) {
        const { body } = await get(
          `crm/customers?search=same&page=${page}&pageSize=2`,
        ).expect(200);
        expect(body).toMatchObject({ total: 5, totalPages: 3 });
        seen.push(...body.items.map(({ id }: { id: string }) => id));
      }
      expect(new Set(seen).size).toBe(5);
      const beyond = await get('crm/customers?page=9').expect(200);
      expect(beyond.body.items).toEqual([]);
    });

    it('searches words over several fields and filters by status', async () => {
      const employee = {
        organizationId,
        lastName: 'Rao',
        joiningDate: new Date(),
      };
      await ctx.prisma.employee.createMany({
        data: [
          {
            ...employee,
            employeeCode: 'S1',
            firstName: 'Asha',
            email: 's1@test.local',
          },
          {
            ...employee,
            employeeCode: 'S2',
            firstName: 'Vikram',
            email: 's2@test.local',
            status: 'TERMINATED',
          },
        ],
      });
      const codes = async (query: string) =>
        (await get(`hr/employees?${query}`).expect(200)).body.items.map(
          (item: { employeeCode: string }) => item.employeeCode,
        );
      expect(await codes('search=rao%20asha')).toEqual(['S1']);
      expect(await codes('search=rao')).toEqual(['S1', 'S2']);
      expect(await codes('search=rao&status=TERMINATED')).toEqual(['S2']);
      await get('hr/employees?status=GONE').expect(400);
    });

    it('filters and counts low stock over all pages', async () => {
      const warehouse = await ctx.prisma.warehouse.create({
        data: { organizationId, name: 'Main', code: 'MAIN' },
      });
      for (const [sku, quantityOnHand, reorderLevel] of [
        ['A', 1, 5],
        ['B', 50, 5],
        ['C', 5, 5],
        ['D', 0, 0],
      ] as const) {
        const product = await ctx.prisma.product.create({
          data: { organizationId, sku, name: `Part ${sku}`, reorderLevel },
        });
        await ctx.prisma.stock.create({
          data: {
            organizationId,
            productId: product.id,
            warehouseId: warehouse.id,
            quantityOnHand,
          },
        });
      }
      const alerts = await get(
        'inventory/alerts/low-stock?pageSize=1&page=2',
      ).expect(200);
      expect(alerts.body.total).toBe(2);
      expect(alerts.body.items[0]).toMatchObject({
        isLowStock: true,
        product: { sku: 'C' },
      });
      const all = await get('inventory/stock?search=part').expect(200);
      expect(all.body.total).toBe(4);
      await get('inventory/products?categoryId=1').expect(400);
    });

    it('says whether a quotation was turned into an order', async () => {
      const customer = await ctx.prisma.customer.create({
        data: { organizationId, name: 'Buyer' },
      });
      const warehouse = await ctx.prisma.warehouse.create({
        data: { organizationId, name: 'Second', code: 'SECOND' },
      });
      for (const [number, status] of [
        ['Q1', 'CONFIRMED'],
        ['Q2', 'CANCELLED'],
      ] as const) {
        await ctx.prisma.quotation.create({
          data: {
            organizationId,
            quotationNumber: number,
            customerId: customer.id,
            salesOrders: {
              create: {
                organizationId,
                orderNumber: `O-${number}`,
                customerId: customer.id,
                warehouseId: warehouse.id,
                status,
              },
            },
          },
        });
      }
      const find = async (number: string) =>
        (await get(`sales/quotations?search=${number}`).expect(200)).body
          .items[0];
      expect((await find('Q1')).salesOrders).toHaveLength(1);
      expect((await find('Q2')).salesOrders).toEqual([]);
    });
  });

  describe('security headers and CORS', () => {
    it('sends protective headers, also with errors', async () => {
      for (const response of [
        await get('crm/leads').expect(200),
        await request(ctx.app.getHttpServer()).get('/api/v1/crm/leads'),
        await get('no-such-route').expect(404),
      ]) {
        expect(response.headers).toMatchObject({
          'content-security-policy':
            "default-src 'none';frame-ancestors 'none'",
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
        });
        expect(response.headers['strict-transport-security']).toBeDefined();
        expect(response.headers['x-powered-by']).toBeUndefined();
      }
    });

    it('lets only listed websites call it, without cookies', async () => {
      const preflight = (origin: string) =>
        request(ctx.app.getHttpServer())
          .options('/api/v1/crm/leads')
          .set('Origin', origin)
          .set('Access-Control-Request-Method', 'POST');

      const allowed = await preflight('http://localhost:3000').expect(204);
      expect(allowed.headers['access-control-allow-origin']).toBe(
        'http://localhost:3000',
      );
      expect(
        allowed.headers['access-control-allow-credentials'],
      ).toBeUndefined();

      const refused = await preflight('https://evil.example.com');
      expect(refused.headers['access-control-allow-origin']).toBeUndefined();
    });
  });

  describe('documentation', () => {
    it('describes sign-in, permissions and errors of each route', () => {
      const { post } = docs.paths['/api/v1/crm/leads'];
      expect(post).toMatchObject({
        security: [{ bearer: [] }],
        summary: 'Create lead',
        description: 'Needs `crm.create`.',
      });
      expect(Object.keys(post!.responses)).toEqual(
        expect.arrayContaining(['400', '401', '403']),
      );
      expect(docs.paths['/api/v1/auth/login'].post!.security).toBeUndefined();
      expect(
        docs.paths['/api/v1/auth/login'].post!.responses['429'],
      ).toBeDefined();
      expect(
        docs.paths['/api/v1/hr/employees/{id}'].get!.responses['404'],
      ).toBeDefined();
    });

    it('is off in production unless asked for', () => {
      expect(areApiDocsEnabled({ NODE_ENV: 'production' })).toBe(false);
      expect(
        areApiDocsEnabled({ NODE_ENV: 'production', API_DOCS: 'true' }),
      ).toBe(true);
      expect(areApiDocsEnabled({ NODE_ENV: 'development' })).toBe(true);
      expect(areApiDocsEnabled({ API_DOCS: 'false' })).toBe(false);
    });
  });
});
