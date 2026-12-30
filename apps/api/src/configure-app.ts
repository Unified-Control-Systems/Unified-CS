import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';

import { readCorsOrigins } from './common/http/cors-origins.js';
import { getTrustProxySetting } from './common/rate-limit/client-ip.js';

/** Everything that applies to every request. Shared with the e2e tests. */
export function configureApp(app: NestExpressApplication) {
  app.set('trust proxy', getTrustProxySetting());

  app.use(
    helmet({
      // The API answers with data and files, never with a page to show.
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          'default-src': ["'none'"],
          'frame-ancestors': ["'none'"],
        },
      },
      xFrameOptions: { action: 'deny' },
      // Whether other subdomains support HTTPS is not for the API to say.
      strictTransportSecurity: { includeSubDomains: false },
    }),
  );
  // Answers hold business data that depends on who asks.
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Browsers never get to send cookies here: `credentials` stays off, since
  // the API is called with a token.
  app.enableCors({
    origin: readCorsOrigins(),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    exposedHeaders: ['Content-Disposition', 'Retry-After', 'X-Request-Id'],
    maxAge: 600,
  });

  // Other routes keep the default limit of 100 kB. Wrapped, because Nest adds
  // no parser for them when it finds one of Express itself.
  const parseImport = json({ limit: '3mb' });
  app.use(
    '/api/v1/imports',
    (request: Request, response: Response, next: NextFunction) =>
      parseImport(request, response, next),
  );

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.setGlobalPrefix('api/v1');
}
