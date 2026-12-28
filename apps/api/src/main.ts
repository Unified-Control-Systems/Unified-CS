import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getTrustProxySetting } from './common/rate-limit/client-ip.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  app.set('trust proxy', getTrustProxySetting());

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