import { Global, Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { DatabaseErrorInterceptor } from '../database/database-errors.js';
import { validateEnv } from '../config/env.validation.js';
import {
  createStructuredLogger,
  RequestLoggingInterceptor,
  STRUCTURED_LOGGER,
} from './request-logging.interceptor.js';

@Injectable()
export class EnvValidationService implements OnModuleInit {
  private readonly logger = new Logger(EnvValidationService.name);

  onModuleInit(): void {
    const summary = validateEnv();
    for (const warning of summary.warnings) {
      this.logger.warn(warning);
    }
    this.logger.log(
      `Environment validated (env=${summary.nodeEnv}, storage=${summary.storageDriver})`,
    );
  }
}

@Global()
@Module({
  providers: [
    EnvValidationService,
    {
      provide: STRUCTURED_LOGGER,
      useFactory: createStructuredLogger,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: RequestLoggingInterceptor,
    },
    // After the logging, so that it runs inside it.
    {
      provide: APP_INTERCEPTOR,
      useClass: DatabaseErrorInterceptor,
    },
  ],
  exports: [EnvValidationService],
})
export class ObservabilityModule {}
