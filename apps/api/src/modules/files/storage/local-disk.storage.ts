import { Injectable, NotFoundException } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { PutObjectInput, StorageProvider } from './storage.interface.js';

@Injectable()
export class LocalDiskStorageProvider implements StorageProvider {
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(
      baseDir ?? process.env.UPLOAD_DIR ?? path.join(process.cwd(), 'storage', 'uploads'),
    );
  }

  private resolveSafePath(key: string): string {
    const normalized = key.replace(/^[/\\]+/, '');
    const target = path.resolve(this.baseDir, normalized);
    if (!target.startsWith(this.baseDir + path.sep) && target !== this.baseDir) {
      throw new NotFoundException('Invalid storage key');
    }
    return target;
  }

  async putObject(input: PutObjectInput): Promise<void> {
    const filePath = this.resolveSafePath(input.key);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, input.buffer);
  }

  async getObjectStream(key: string): Promise<Readable> {
    const filePath = this.resolveSafePath(key);
    try {
      await stat(filePath);
    } catch {
      throw new NotFoundException('Stored file not found');
    }
    return createReadStream(filePath);
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await rm(filePath, { force: true });
  }
}
