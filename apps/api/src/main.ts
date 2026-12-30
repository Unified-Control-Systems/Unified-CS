import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module.js';
import { areApiDocsEnabled, serveApiDocs } from './common/api-docs/api-docs.js';
import { configureApp } from './configure-app.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  if (areApiDocsEnabled()) serveApiDocs(app);
  await app.listen(process.env.PORT ?? 4000);
}

await bootstrap();
