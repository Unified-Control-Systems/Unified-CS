import type { Type } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DocumentBuilder,
  type OpenAPIObject,
  SwaggerModule,
} from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

import { JwtAuthGuard } from '../../modules/auth/guards/jwt-auth.guard.js';
import { REQUIRED_PERMISSIONS_KEY } from '../../modules/authorization/decorators/require-permissions.decorator.js';
import { PageDto } from '../paging/paging.dto.js';
import type { RateLimitRule } from '../rate-limit/rate-limit.decorator.js';
import { RATE_LIMIT_RULES_KEY } from '../rate-limit/rate-limit.guard.js';

export const API_DOCS_PATH = 'api/docs';

const INTRODUCTION = `
Sign in with \`POST /auth/login\`, copy \`accessToken\` from the answer, choose
**Authorize** and paste it. It lasts 15 minutes.

Everything belongs to the organization of the signed-in user; no route takes an
organization ID. Lists come in pages: send \`page\` and \`pageSize\`, and read
\`total\` and \`totalPages\` from the answer.`;

type Operation = NonNullable<OpenAPIObject['paths'][string]['get']>;

/** Off in production unless asked for: the list of routes helps an attacker. */
export function areApiDocsEnabled(env = process.env): boolean {
  return env.API_DOCS ? env.API_DOCS === 'true' : env.NODE_ENV !== 'production';
}

/** Swagger UI under /api/docs, and the OpenAPI document under /api/docs-json. */
export function serveApiDocs(app: NestExpressApplication) {
  // The page needs its own scripts and styles, which the API's policy forbids.
  app.use(
    `/${API_DOCS_PATH}`,
    (_request: Request, response: Response, next: NextFunction) => {
      response.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      );
      next();
    },
  );
  SwaggerModule.setup(API_DOCS_PATH, app, buildApiDocs(app), {
    customSiteTitle: 'Unified-CS API',
    swaggerOptions: { docExpansion: 'none', filter: true },
  });
}

export function buildApiDocs(app: NestExpressApplication): OpenAPIObject {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Unified-CS API')
      .setDescription(INTRODUCTION)
      .setVersion('1')
      .addBearerAuth()
      .build(),
    { operationIdFactory: operationId },
  );
  const { schemas = {} } = (document.components ??= {});
  document.components.schemas = {
    ...schemas,
    Page: {
      type: 'object',
      required: ['items', 'total', 'page', 'pageSize', 'totalPages'],
      properties: {
        items: { type: 'array', items: { type: 'object' } },
        total: { type: 'integer', description: 'Entries on all pages' },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
        totalPages: { type: 'integer' },
      },
    },
    Error: {
      type: 'object',
      required: ['statusCode', 'message'],
      properties: {
        statusCode: { type: 'integer' },
        message: {
          description: 'A list for validation errors',
          oneOf: [
            { type: 'string' },
            { type: 'array', items: { type: 'string' } },
          ],
        },
        error: { type: 'string' },
      },
    },
  };

  const handlers = findHandlers(app);
  for (const [path, item] of Object.entries(document.paths)) {
    for (const operation of Object.values(item) as Operation[]) {
      const handler = handlers.get(operation.operationId ?? '');
      if (handler) describe(operation, path, handler);
    }
  }
  return document;
}

interface Handler {
  controller: Type;
  name: string;
}

const operationId = (controller: string, method: string) =>
  `${controller}.${method}`;

function findHandlers(app: NestExpressApplication): Map<string, Handler> {
  const handlers = new Map<string, Handler>();
  for (const module of app.get(ModulesContainer).values()) {
    for (const { metatype } of module.controllers.values()) {
      const controller = metatype as Type;
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        handlers.set(operationId(controller.name, name), { controller, name });
      }
    }
  }
  return handlers;
}

/**
 * Adds what the code already says elsewhere: who may call the route, and how
 * it can fail. Read from the guards themselves, so it cannot become outdated.
 */
function describe(operation: Operation, path: string, handler: Handler) {
  const { controller, name } = handler;
  const method = controller.prototype[name] as object;
  const read = <T>(key: string): T | undefined =>
    Reflect.getMetadata(key, method) ?? Reflect.getMetadata(key, controller);

  const guards = [controller, method].flatMap(
    (target): unknown[] => Reflect.getMetadata(GUARDS_METADATA, target) ?? [],
  );
  const permissions = read<string[]>(REQUIRED_PERMISSIONS_KEY) ?? [];
  const limits = read<RateLimitRule[]>(RATE_LIMIT_RULES_KEY) ?? [];
  const parameters = (Reflect.getMetadata(
    'design:paramtypes',
    controller.prototype,
    name,
  ) ?? []) as unknown[];
  const isPaged = parameters.some(
    (type) =>
      typeof type === 'function' &&
      (type === PageDto || type.prototype instanceof PageDto),
  );

  operation.summary ||= readable(name);
  // A field with a default value counts as required, but may be left out.
  for (const parameter of operation.parameters ?? []) {
    if (!('schema' in parameter) || !parameter.schema) continue;
    if ('default' in parameter.schema) parameter.required = false;
  }
  const fail = (status: string, description: string) => {
    operation.responses[status] ??= {
      description,
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/Error' } },
      },
    };
  };

  for (const response of Object.values(operation.responses)) {
    if (response && 'description' in response)
      response.description ||= 'Success';
  }
  if (isPaged) {
    operation.responses['200'] = {
      description: 'One page',
      content: {
        'application/json': { schema: { $ref: '#/components/schemas/Page' } },
      },
    };
  }
  if (operation.requestBody || operation.parameters?.length) {
    fail('400', 'Invalid input, or not possible in the current state');
  }
  if (guards.includes(JwtAuthGuard)) {
    operation.security = [{ bearer: [] }];
    fail('401', 'Not signed in');
  }
  if (permissions.length > 0) {
    const needed = permissions.map((key) => `\`${key}\``).join(' and ');
    operation.description = [operation.description, `Needs ${needed}.`]
      .filter(Boolean)
      .join('\n\n');
    fail('403', 'Permission missing, or the module is turned off');
  }
  if (path.includes('{')) fail('404', 'Not found in your organization');
  if (limits.length > 0) {
    fail('429', 'Too many requests; see the Retry-After header');
  }
}

/** `findAllLeads` as "Find all leads". */
function readable(name: string): string {
  const words = name.replace(
    /([A-Z])/g,
    (letter) => ` ${letter.toLowerCase()}`,
  );
  return words.charAt(0).toUpperCase() + words.slice(1);
}
