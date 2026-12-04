import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AuthorizationModule } from '../authorization/authorization.module.js';
import { FilesController } from './files.controller.js';
import { FilesService } from './files.service.js';
import { LocalDiskStorageProvider } from './storage/local-disk.storage.js';
import { S3StorageProvider } from './storage/s3.storage.js';
import { STORAGE_PROVIDER } from './storage/storage.interface.js';

@Module({
  imports: [AuthModule, AuthorizationModule],
  controllers: [FilesController],
  providers: [
    FilesService,
    {
      provide: STORAGE_PROVIDER,
      useFactory: () => {
        if (process.env.STORAGE_DRIVER === 's3') {
          return new S3StorageProvider();
        }
        return new LocalDiskStorageProvider();
      },
    },
  ],
  exports: [FilesService],
})
export class FilesModule {}
