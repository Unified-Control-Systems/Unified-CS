import type { Readable } from 'node:stream';

export interface PutObjectInput {
  key: string;
  buffer: Buffer;
  mimeType: string;
}

export interface StorageProvider {
  putObject(input: PutObjectInput): Promise<void>;
  getObjectStream(key: string): Promise<Readable>;
  deleteObject(key: string): Promise<void>;
}

export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
