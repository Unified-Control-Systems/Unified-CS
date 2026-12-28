import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../../src/app.module.js';
import { PrismaService } from '../../src/common/database/prisma.service.js';
import { QueuesService } from '../../src/common/queues/queues.service.js';
import { RedisService } from '../../src/common/redis/redis.service.js';

export interface IntegrationTestContext {
  app: INestApplication<App>;
  prisma: PrismaService;
  redis: RedisService;
  queues: QueuesService;
}

/**
 * Boots the NestJS application with the same global prefix and ValidationPipe
 * configuration used in production (`src/main.ts`).
 */
export async function createIntegrationTestApp(): Promise<IntegrationTestContext> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication<INestApplication<App>>();
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix('api/v1');

  await app.init();

  // Failed logins of an earlier run must not count against this one.
  const redis = app.get(RedisService);
  const rateLimitKeys = await redis.getClient().keys('rate-limit:*');
  if (rateLimitKeys.length > 0) await redis.getClient().del(rateLimitKeys);

  return {
    app,
    prisma: app.get(PrismaService),
    redis,
    queues: app.get(QueuesService),
  };
}

export async function loginViaHttp(
  app: INestApplication<App>,
  organizationSlug: string,
  email: string,
  password: string,
): Promise<{ accessToken: string; refreshToken: string }> {
  const response = await request(app.getHttpServer())
    .post('/api/v1/auth/login')
    .send({ organizationSlug, email, password })
    .expect(201);

  return {
    accessToken: response.body.accessToken,
    refreshToken: response.body.refreshToken,
  };
}

export async function createIsolatedTenantUser(
  prisma: PrismaService,
  options: {
    slugPrefix: string;
    email: string;
    password: string;
    roleName: string;
    permissionKeys: Array<{ resource: string; action: string }>;
  },
): Promise<{
  organizationId: string;
  organizationSlug: string;
  userId: string;
  roleId: string;
}> {
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const passwordHash = await bcrypt.hash(options.password, 10);

  const org = await prisma.organization.create({
    data: {
      name: `Test Org ${uniqueSuffix}`,
      slug: `${options.slugPrefix.toLowerCase()}-${uniqueSuffix}`,
      isActive: true,
    },
  });

  const user = await prisma.user.create({
    data: {
      organizationId: org.id,
      email: options.email,
      passwordHash,
      firstName: 'Test',
      lastName: 'User',
      status: 'ACTIVE',
      isActive: true,
    },
  });

  const role = await prisma.role.create({
    data: {
      organizationId: org.id,
      name: options.roleName,
      description: 'Integration test role',
      isSystemRole: false,
    },
  });

  for (const permKey of options.permissionKeys) {
    const permission = await prisma.permission.findUnique({
      where: {
        resource_action: {
          resource: permKey.resource,
          action: permKey.action,
        },
      },
      select: { id: true },
    });

    if (permission) {
      await prisma.rolePermission.create({
        data: {
          roleId: role.id,
          permissionId: permission.id,
        },
      });
    }
  }

  await prisma.userRole.create({
    data: {
      userId: user.id,
      roleId: role.id,
    },
  });

  return {
    organizationId: org.id,
    organizationSlug: org.slug,
    userId: user.id,
    roleId: role.id,
  };
}
