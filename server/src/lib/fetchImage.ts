import { randomUUID } from 'node:crypto';
import dns from 'node:dns';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpError } from './httpError';
import { isPublicAddress } from './publicAddress';
import { TMP_DIR } from './storage';

const TIMEOUT_MS = 10_000;

const refused = () => new HttpError(422, "That image couldn't be copied from its website");

/** Checks the address the socket really connects to, so a name can't point to an internal service. */
export const publicLookup: LookupFunction = (hostname, options, callback) =>
  dns.lookup(hostname, options, (error, address, family) => {
    const addresses = Array.isArray(address) ? address.map((item) => item.address) : [address];
    if (error || !addresses.every(isPublicAddress)) callback(error ?? refused(), '', 4);
    else callback(null, address, family);
  });

const limitTo = (maxBytes: number) => {
  let received = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      done(received > maxBytes ? refused() : null, chunk);
    },
  });
};

const parse = (value: string) => {
  const url = new URL(value);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.port || url.username || (isIP(host) && !isPublicAddress(host)))
    throw refused();
  return url;
};

const nameOf = (url: URL) => {
  const last = url.pathname.split('/').pop()!;
  try {
    return decodeURIComponent(last) || 'image';
  } catch {
    return last;
  }
};

const request = (url: URL, signal: AbortSignal) =>
  new Promise<IncomingMessage>((resolve, reject) => {
    https
      .get(url, { agent: false, lookup: publicLookup, signal, headers: { Accept: 'image/*' } }, resolve)
      .on('error', reject);
  });

/** Downloads an image from a public website into the temp folder. The caller checks its type and moves it. */
export const fetchImage = async (value: string, maxBytes: number) => {
  const target = path.join(TMP_DIR, randomUUID());
  try {
    const url = parse(value);
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    const response = await request(url, signal);
    if (response.statusCode !== 200 || Number(response.headers['content-length'] ?? 0) > maxBytes) {
      response.destroy();
      throw refused();
    }
    await pipeline(response, limitTo(maxBytes), createWriteStream(target), { signal });
    return { path: target, originalname: nameOf(url), size: (await fs.stat(target)).size };
  } catch {
    await fs.rm(target, { force: true });
    throw refused();
  }
};
