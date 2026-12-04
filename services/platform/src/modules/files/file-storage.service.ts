import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppException } from '../../common/errors/app.exception';
import type { EnvVars } from '../../config/env.validation';

/**
 * Stores file contents on the local disk under FILE_STORAGE_DIR (on the hospital server: a mirrored or
 * replicated folder, see the architecture plan B5). Only metadata goes into the database.
 * Paths stored in the database are relative (yyyy/mm/<uuid>.<ext>) so the folder can move.
 */
@Injectable()
export class FileStorageService {
  private readonly root: string;

  constructor(config: ConfigService<EnvVars, true>) {
    this.root = resolve(config.get('FILE_STORAGE_DIR', { infer: true }));
  }

  static sha256(data: Buffer | string): string {
    return createHash('sha256').update(data).digest('hex');
  }

  /** Writes the bytes and returns the relative storage path. */
  async save(data: Buffer, extension: string): Promise<string> {
    const now = new Date();
    const dir = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    const rel = `${dir}/${randomUUID()}.${extension}`;
    await mkdir(join(this.root, dir), { recursive: true });
    await writeFile(this.absolute(rel), data, { flag: 'wx' });
    return rel;
  }

  /** Reads the bytes and checks them against the stored SHA-256 (detects tampering or disk corruption). */
  async read(rel: string, expectedSha256: string): Promise<Buffer> {
    const path = this.absolute(rel);
    let data: Buffer;
    try {
      data = await readFile(path);
    } catch {
      throw new AppException(
        500,
        'INTERNAL',
        'The stored file is missing',
        'FILE_MISSING',
      );
    }
    if (FileStorageService.sha256(data) !== expectedSha256) {
      throw new AppException(
        500,
        'INTERNAL',
        'The stored file does not match its checksum',
        'FILE_INTEGRITY_FAILED',
      );
    }
    return data;
  }

  /** Best-effort cleanup when the database transaction that referenced the file failed. */
  async remove(rel: string): Promise<void> {
    await unlink(this.absolute(rel)).catch(() => undefined);
  }

  /** Refuses any path that would escape the storage root. */
  private absolute(rel: string): string {
    const full = resolve(this.root, rel);
    const r = relative(this.root, full);
    if (
      !r ||
      r.startsWith('..') ||
      isAbsolute(r) ||
      r.split(sep).includes('..')
    ) {
      throw new AppException(
        500,
        'INTERNAL',
        'Invalid storage path',
        'FILE_PATH_INVALID',
      );
    }
    return full;
  }
}
