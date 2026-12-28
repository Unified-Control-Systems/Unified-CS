import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Which proxies may set X-Forwarded-For: a hop count, or a comma-separated
  // list of addresses. Unset, the header is ignored because anyone can send it.
  const trustProxy = process.env.TRUST_PROXY?.trim();
  if (trustProxy) {
    app.set(
      'trust proxy',
      /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy,
    );
  }

  app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
    transform: true,
  }),
);

  app.enableCors({
    origin: 'http://localhost:3000',
  });

  app.setGlobalPrefix('api/v1');

  await app.listen(process.env.PORT ?? 4000);
}

await bootstrap();