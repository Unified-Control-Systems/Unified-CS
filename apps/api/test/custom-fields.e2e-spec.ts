import request from 'supertest';

import {
  createIntegrationTestApp,
  createIsolatedTenantUser,
  loginViaHttp,
  type IntegrationTestContext,
} from './helpers/test-app.helper.js';

const PASSWORD = 'Password@123';

/** The records with custom fields, and what a new one needs. */
const RECORDS = [
  { entity: 'CUSTOMER', path: 'crm/customers', body: { name: 'Apex' } },
  {
    entity: 'PRODUCT',
    path: 'inventory/products',
    body: { sku: 'SKU-1', name: 'Scanner' },
  },
  {
    entity: 'EMPLOYEE',
    path: 'hr/employees',
    body: {
      employeeCode: 'E-1',
      firstName: 'Asha',
      lastName: 'Rao',
      email: 'asha@test.local',
    },
  },
];

describe('Custom fields (e2e)', () => {
  let ctx: IntegrationTestContext;
  const organizationIds: string[] = [];

  async function signIn(...keys: string[]) {
    const tenant = await createIsolatedTenantUser(ctx.prisma, {
      slugPrefix: 'custom',
      email: 'user@test.local',
      password: PASSWORD,
      roleName: 'TESTER',
      permissionKeys: keys.map((key) => {
        const [resource, action] = key.split('.');
        return { resource, action };
      }),
    });
    organizationIds.push(tenant.organizationId);
    const { accessToken } = await loginViaHttp(
      ctx.app,
      tenant.organizationSlug,
      'user@test.local',
      PASSWORD,
    );
    const call =
      (method: 'get' | 'post' | 'patch' | 'delete') =>
      (path: string, body?: object) =>
        request(ctx.app.getHttpServer())
          [method](`/api/v1/${path}`)
          .set('Authorization', `Bearer ${accessToken}`)
          .send(body);
    return {
      organizationId: tenant.organizationId,
      get: call('get'),
      post: call('post'),
      patch: call('patch'),
      remove: call('delete'),
    };
  }

  const signInAdmin = () =>
    signIn(
      'organization.read',
      'organization.update',
      ...['crm', 'inventory', 'hr'].flatMap((module) =>
        ['read', 'create', 'update'].map((action) => `${module}.${action}`),
      ),
    );

  beforeAll(async () => {
    ctx = await createIntegrationTestApp();
  });

  afterAll(async () => {
    await ctx.prisma.organization.deleteMany({
      where: { id: { in: organizationIds } },
    });
    await ctx.app.close();
  });

  it.each(RECORDS)(
    'stores, changes and lists values of a $entity',
    async ({ entity, path, body }) => {
      const admin = await signInAdmin();
      const add = async (field: object): Promise<string> =>
        (await admin.post('custom-fields', { entity, ...field }).expect(201))
          .body.id;
      const tier = await add({
        name: ' Tier ',
        type: 'SELECT',
        options: ['Gold', 'Silver'],
        isRequired: true,
      });
      const since = await add({ name: 'Since', type: 'DATE' });

      const missing = await admin.post(path, body).expect(400);
      expect(missing.body.message).toBe('Tier is required');
      await admin
        .post(path, { ...body, customFields: { [tier]: 'Bronze' } })
        .expect(400);
      await admin.post(path, { ...body, customFields: 'x' }).expect(400);

      const created = await admin
        .post(path, { ...body, customFields: { [tier]: 'Gold' } })
        .expect(201);
      expect(created.body.customFields).toEqual({ [tier]: 'Gold' });

      const record = `${path}/${created.body.id}`;
      const changed = await admin
        .patch(record, { customFields: { [since]: '2026-04-01' } })
        .expect(200);
      expect(changed.body.customFields).toEqual({
        [tier]: 'Gold',
        [since]: '2026-04-01',
      });

      // Changing something else leaves them alone.
      await admin.patch(record, {}).expect(200);
      const { body: list } = await admin.get(path).expect(200);
      expect(list.items[0].customFields).toEqual(changed.body.customFields);

      // Two changes at the same time both arrive.
      const responses = await Promise.all([
        admin.patch(record, { customFields: { [tier]: 'Silver' } }),
        admin.patch(record, { customFields: { [since]: null } }),
      ]);
      expect(responses.map(({ status }) => status)).toEqual([200, 200]);
      const after = await admin.get(path).expect(200);
      expect(after.body.items[0].customFields).toEqual({ [tier]: 'Silver' });
    },
  );

  it('checks definitions and audits their changes', async () => {
    const admin = await signInAdmin();
    const base = { entity: 'CUSTOMER', name: 'Region', type: 'SELECT' };
    await admin.post('custom-fields', base).expect(400);
    await admin.post('custom-fields', { ...base, options: [] }).expect(400);
    await admin
      .post('custom-fields', { ...base, options: ['A', ' A '] })
      .expect(400);
    await admin
      .post('custom-fields', { ...base, type: 'TEXT', options: ['A'] })
      .expect(400);
    const { body: field } = await admin
      .post('custom-fields', { ...base, options: ['North'] })
      .expect(201);
    await admin
      .post('custom-fields', { ...base, type: 'TEXT', options: undefined })
      .expect(409);
    // The same name is fine for other records.
    await admin
      .post('custom-fields', {
        entity: 'PRODUCT',
        name: 'Region',
        type: 'TEXT',
      })
      .expect(201);

    const updated = await admin
      .patch(`custom-fields/${field.id}`, { name: 'Zone', type: 'TEXT' })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Zone', type: 'SELECT' });
    await admin.patch(`custom-fields/${field.id}`, { name: null }).expect(400);

    await admin.remove(`custom-fields/${field.id}`).expect(200);
    const audits = await ctx.prisma.auditLog.findMany({
      where: { organizationId: admin.organizationId, entityId: field.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audits.map(({ action }) => action)).toEqual([
      'CUSTOM_FIELD_CREATED',
      'CUSTOM_FIELD_UPDATED',
      'CUSTOM_FIELD_DELETED',
    ]);
  });

  it('deactivates a field in use instead of deleting its values', async () => {
    const admin = await signInAdmin();
    const { body: field } = await admin
      .post('custom-fields', {
        entity: 'CUSTOMER',
        name: 'GSTIN',
        type: 'TEXT',
        isRequired: true,
      })
      .expect(201);
    const { body: customer } = await admin
      .post('crm/customers', {
        name: 'Apex',
        customFields: { [field.id]: '27AAPFU' },
      })
      .expect(201);

    const refused = await admin.remove(`custom-fields/${field.id}`).expect(409);
    expect(refused.body.message).toContain('Deactivate it instead');

    await admin
      .patch(`custom-fields/${field.id}`, { isActive: false })
      .expect(200);
    await admin.post('crm/customers', { name: 'No GSTIN' }).expect(201);
    await admin
      .patch(`crm/customers/${customer.id}`, {
        customFields: { [field.id]: 'new' },
      })
      .expect(400);
    const kept = await ctx.prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
    });
    expect(kept.customFields).toEqual({ [field.id]: '27AAPFU' });
  });

  it('allows at most 30 fields for each kind of record', async () => {
    const admin = await signInAdmin();
    await ctx.prisma.customField.createMany({
      data: Array.from({ length: 30 }, (_, index) => ({
        organizationId: admin.organizationId,
        entity: 'CUSTOMER' as const,
        name: `Field ${index}`,
        type: 'TEXT' as const,
      })),
    });
    await admin
      .post('custom-fields', { entity: 'CUSTOMER', name: 'X', type: 'TEXT' })
      .expect(409);
  });

  it('shows fields only with access to the records, and changes them only as an administrator', async () => {
    const clerk = await signIn('crm.read', 'crm.create');
    await ctx.prisma.customField.createMany({
      data: (['CUSTOMER', 'EMPLOYEE'] as const).map((entity) => ({
        organizationId: clerk.organizationId,
        entity,
        name: 'Secret',
        type: 'TEXT' as const,
      })),
    });
    const { body } = await clerk.get('custom-fields').expect(200);
    expect(body.map(({ entity }: { entity: string }) => entity)).toEqual([
      'CUSTOMER',
    ]);
    await clerk.get('custom-fields?entity=EMPLOYEE').expect(403);
    await clerk.get('custom-fields?entity=OTHER').expect(400);
    await clerk
      .post('custom-fields', { entity: 'CUSTOMER', name: 'X', type: 'TEXT' })
      .expect(403);
    await clerk.patch(`custom-fields/${body[0].id}`, {}).expect(403);
    await clerk.remove(`custom-fields/${body[0].id}`).expect(403);
    await (await signIn('sales.read')).get('custom-fields').expect(403);
  });

  it('keeps organizations apart', async () => {
    const [mine, other] = [await signInAdmin(), await signInAdmin()];
    const { body: field } = await other
      .post('custom-fields', { entity: 'CUSTOMER', name: 'X', type: 'TEXT' })
      .expect(201);
    expect((await mine.get('custom-fields').expect(200)).body).toEqual([]);
    await mine.patch(`custom-fields/${field.id}`, { name: 'Y' }).expect(404);
    await mine.remove(`custom-fields/${field.id}`).expect(404);
    await mine
      .post('crm/customers', {
        name: 'Apex',
        customFields: { [field.id]: 'x' },
      })
      .expect(400);
  });
});
