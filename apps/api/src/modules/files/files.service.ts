import type { Prisma } from '../../generated/prisma/client.js';
import type { ListDto } from '../../common/paging/paging.dto.js';
import { matchWords, type Page, pageArgs, toPage } from '../../common/paging/paging.js';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { PrismaService } from '../../common/database/prisma.service.js';
import {
  AuthorizationService,
  type AuthorizationUser,
} from '../authorization/authorization.service.js';
import {
  STORAGE_PROVIDER,
  type StorageProvider,
} from './storage/storage.interface.js';

/** Needed, besides the files permissions, for files in employee records. */
export const EMPLOYEE_FILES_PERMISSION = 'hr.read';

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export interface UploadedFilePayload {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface SerializedFileRecord {
  id: string;
  organizationId: string;
  uploadedById: string | null;
  name: string;
  storageKey: string;
  mimeType: string | null;
  size: string | null;
  url: string | null;
  isActive: boolean;
  createdAt: Date;
}

function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.slice(0, 120) || 'file';
}

function serializeFile(file: {
  id: string;
  organizationId: string;
  uploadedById: string | null;
  name: string;
  storageKey: string;
  mimeType: string | null;
  size: bigint | null;
  url: string | null;
  isActive: boolean;
  createdAt: Date;
}): SerializedFileRecord {
  return {
    id: file.id,
    organizationId: file.organizationId,
    uploadedById: file.uploadedById,
    name: file.name,
    storageKey: file.storageKey,
    mimeType: file.mimeType,
    size: file.size !== null ? file.size.toString() : null,
    url: file.url,
    isActive: file.isActive,
    createdAt: file.createdAt,
  };
}

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorizationService: AuthorizationService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  /**
   * The files this user may see. Employee documents (contracts, IDs, ...) are
   * hidden from people without access to HR, as if they did not exist.
   */
  private async visibleTo(user: AuthorizationUser) {
    const canReadEmployees = await this.authorizationService.hasPermissions(
      user,
      [EMPLOYEE_FILES_PERMISSION],
    );
    return {
      organizationId: user.organizationId,
      isActive: true,
      ...(canReadEmployees ? {} : { employeeDocuments: { none: {} } }),
    };
  }

  async uploadFile(
    organizationId: string,
    userId: string,
    file: UploadedFilePayload | undefined,
  ): Promise<SerializedFileRecord> {
    if (!file || !file.buffer || file.size <= 0) {
      throw new BadRequestException('A non-empty file is required');
    }

    if (!ALLOWED_UPLOAD_MIME_TYPES.has(file.mimetype)) {
      throw new BadRequestException(`Unsupported file type: ${file.mimetype}`);
    }

    const safeName = sanitizeFileName(file.originalname);
    const fileId = randomUUID();
    const storageKey = `${organizationId}/${fileId}-${safeName}`;

    await this.storage.putObject({
      key: storageKey,
      buffer: file.buffer,
      mimeType: file.mimetype,
    });

    const record = await this.prisma.file.create({
      data: {
        id: fileId,
        organizationId,
        uploadedById: userId,
        name: safeName,
        storageKey,
        mimeType: file.mimetype,
        size: BigInt(file.size),
        url: `/api/v1/files/${fileId}/download`,
        isActive: true,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        organizationId,
        userId,
        action: 'FILE_UPLOADED',
        entity: 'File',
        entityId: record.id,
        metadata: {
          name: record.name,
          mimeType: record.mimeType,
          size: file.size,
        },
      },
    });

    return serializeFile(record);
  }

  async findAll(
    user: AuthorizationUser,
    query: ListDto,
  ): Promise<Page<SerializedFileRecord>> {
    const where: Prisma.FileWhereInput = {
      AND: [
        await this.visibleTo(user),
        ...matchWords<Prisma.FileWhereInput>(query.search, (contains) => [
          { name: contains },
        ]),
      ],
    };
    const [records, total] = await Promise.all([
      this.prisma.file.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...pageArgs(query),
      }),
      this.prisma.file.count({ where }),
    ]);
    return toPage(records.map(serializeFile), total, query);
  }

  async getDownloadStream(
    user: AuthorizationUser,
    id: string,
  ): Promise<{
    name: string;
    mimeType: string;
    stream: Readable;
  }> {
    const file = await this.prisma.file.findFirst({
      where: { id, ...(await this.visibleTo(user)) },
    });
    if (!file) {
      throw new NotFoundException('File not found');
    }

    const stream = await this.storage.getObjectStream(file.storageKey);
    return {
      name: file.name,
      mimeType: file.mimeType ?? 'application/octet-stream',
      stream,
    };
  }

  async deleteFile(user: AuthorizationUser, id: string) {
    const { organizationId, sub: userId } = user;
    const file = await this.prisma.file.findFirst({
      where: { id, ...(await this.visibleTo(user)) },
    });
    if (!file) {
      throw new NotFoundException('File not found');
    }

    const linkedDocCount = await this.prisma.employeeDocument.count({
      where: { organizationId, fileId: id },
    });

    if (linkedDocCount > 0) {
      await this.prisma.file.update({
        where: { id },
        data: { isActive: false },
      });
      return { deactivated: true, id };
    }

    await this.storage.deleteObject(file.storageKey).catch(() => undefined);
    await this.prisma.file.delete({ where: { id } });

    await this.prisma.auditLog.create({
      data: {
        organizationId,
        userId,
        action: 'FILE_DELETED',
        entity: 'File',
        entityId: id,
        metadata: { name: file.name },
      },
    });

    return { deleted: true, id };
  }
}
