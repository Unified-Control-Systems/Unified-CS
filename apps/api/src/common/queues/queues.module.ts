import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { getRedisConnectionOptions } from '../redis/redis.config.js';
import { QUEUE_NAMES } from './queues.constants.js';
import { QueuesService } from './queues.service.js';
import { SystemQueueProcessor } from './system-queue.processor.js';

@Global()
@Module({
  imports: [
    BullModule.forRoot({
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        removeOnComplete: 100,
        removeOnFail: 200,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
      },
    }),
    BullModule.registerQueue(
      { name: QUEUE_NAMES.SYSTEM },
      { name: QUEUE_NAMES.NOTIFICATIONS },
      { name: QUEUE_NAMES.AUDIT },
    ),
  ],
  providers: [QueuesService, SystemQueueProcessor],
  exports: [BullModule, QueuesService],
})
export class QueuesModule {}
