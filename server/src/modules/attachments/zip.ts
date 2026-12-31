import { once } from 'node:events';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import archiver from 'archiver';
import type { Response } from 'express';
import { logger } from '../../lib/logger';
import { openStored } from '../../lib/storage';
import type { AttachmentRow } from './service';

// eslint-disable-next-line no-control-regex
const UNSAFE_IN_NAMES = /[\\/:*?"<>|\x00-\x1f]/g;

/** File names that are safe to unpack anywhere, with repeats numbered: photo.png, photo (2).png. */
export const uniqueNames = (names: string[]) => {
  const taken = new Set<string>();
  return names.map((name) => {
    const safe = name.replace(UNSAFE_IN_NAMES, '_');
    const { name: base, ext } = path.parse(safe);
    let candidate = safe;
    for (let copy = 2; taken.has(candidate.toLowerCase()); copy += 1) candidate = `${base} (${copy})${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
};

/** Streams the files one at a time and uncompressed: photos and videos are compressed already. */
export const sendZip = async (res: Response, files: AttachmentRow[], fileName: string) => {
  const archive = archiver('zip', { store: true }).on('error', () => undefined);
  const names = uniqueNames(files.map((file) => file.name));
  const stopped = new AbortController();
  let current: Readable | undefined;
  const fill = async () => {
    for (const [index, file] of files.entries()) {
      current = await openStored(file.storage_key);
      if (stopped.signal.aborted) {
        current.destroy();
        return;
      }
      const added = once(archive, 'entry', { signal: stopped.signal });
      archive.append(current, { name: names[index]!, date: file.created_at });
      await added;
    }
    await archive.finalize();
  };
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  try {
    await Promise.all([pipeline(archive, res), fill()]);
  } catch (err) {
    stopped.abort();
    current?.destroy();
    archive.destroy();
    res.destroy();
    if ((err as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE')
      logger.error({ err, fileName }, 'Zip download failed');
  }
};
