import { BadRequestException, NotFoundException, StreamableFile } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { Q, Row } from '../database/db';
import type { Actor } from './auth';
import { config } from './config';

export const UPLOAD = { limits: { fileSize: 10 * 1024 * 1024, files: 1 } };

/** The type is decided by the file's leading bytes, not by its name or the browser's claim. */
function sniff(b: Buffer): [string, string] | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return ['image/jpeg', 'jpg'];
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))) return ['image/png', 'png'];
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return ['image/webp', 'webp'];
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return ['application/pdf', 'pdf'];
  return null;
}

export async function saveFile(file: Express.Multer.File | undefined, only?: string[]) {
  if (!file) throw new BadRequestException('Choose a file to upload');
  const kind = sniff(file.buffer);
  if (!kind || (only && !only.includes(kind[0]))) throw new BadRequestException(only ? 'Upload a PNG or JPEG image' : 'Only JPEG, PNG, WebP and PDF files are allowed');
  const key = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${kind[1]}`;
  const full = path.join(config.storageDir, key);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, file.buffer, { flag: 'wx' });
  const original = Buffer.from(file.originalname, 'latin1').toString('utf8');
  return { file_name: path.basename(original).slice(0, 255), storage_key: key, mime_type: kind[0], file_size: file.size };
}

export async function attach(q: Q, table: string, link: Row, file: Express.Multer.File | undefined, me: Actor) {
  const saved = await saveFile(file);
  try {
    return await q.insert(table, { ...link, ...saved, uploaded_by: me.id });
  } catch (e) {
    await unlink(filePath(saved.storage_key)).catch(() => {});
    throw e;
  }
}
export const filePath = (key: string) => path.join(config.storageDir, key);

/** For files whose record has just been deleted. A file that is already gone is fine. */
export const dropFiles = (keys: string[]) => Promise.all(keys.map((k) => unlink(filePath(k)).catch(() => {})));

export async function sendFile(row: Row | undefined): Promise<StreamableFile> {
  if (!row) throw new NotFoundException('File not found');
  const full = filePath(row.storage_key);
  await access(full).catch(() => { throw new NotFoundException('The stored file is missing'); });
  return new StreamableFile(createReadStream(full), {
    type: row.mime_type, length: row.file_size, disposition: `inline; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
  });
}
