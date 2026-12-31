import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import type { Response } from 'express';
import { afterEach, expect, it, vi } from 'vitest';
import { openStored } from '../src/lib/storage';
import type { AttachmentRow } from '../src/modules/attachments/service';
import { sendZip } from '../src/modules/attachments/zip';

vi.mock('../src/lib/storage', () => ({ openStored: vi.fn() }));

const FILES = ['a.txt', 'b.txt', 'c.txt'].map(
  (name) => ({ name, storage_key: name, created_at: new Date() }) as AttachmentRow,
);

const servers: http.Server[] = [];

/** Serves the zip, and tells when sending it ended. */
const serve = async () => {
  let finished: Promise<void> | undefined;
  const server = http.createServer((_req, res) => {
    finished = sendZip(res as Response, FILES, 'files.zip');
  });
  servers.push(server.listen(0));
  await once(server, 'listening');
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    finished: () => vi.waitFor(() => expect(finished).toBeDefined()).then(() => finished),
  };
};

afterEach(() => servers.splice(0).forEach((server) => server.close()));

it('ends the download, and nothing else, when the storage refuses a file', async () => {
  vi.mocked(openStored)
    .mockResolvedValueOnce(Readable.from(['one']))
    .mockRejectedValueOnce(new Error('R2 responded 503'));
  const { url, finished } = await serve();
  await expect(fetch(url).then((response) => response.arrayBuffer())).rejects.toThrow();
  await finished();
});

it('closes the open file and opens no more when the person cancels', async () => {
  vi.mocked(openStored).mockClear();
  const endless = new Readable({
    read() {
      setTimeout(() => this.push(Buffer.alloc(64 * 1024)), 1);
    },
  });
  vi.mocked(openStored).mockResolvedValueOnce(endless);
  const { url, finished } = await serve();
  const cancel = new AbortController();
  const response = await fetch(url, { signal: cancel.signal });
  await response.body!.getReader().read();
  cancel.abort();
  await finished();
  expect(endless.destroyed).toBe(true);
  expect(openStored).toHaveBeenCalledTimes(1);
});

it('closes a file that opens only after the person cancelled', async () => {
  let open = (_file: Readable) => {};
  vi.mocked(openStored)
    .mockResolvedValueOnce(Readable.from(['one']))
    .mockReturnValueOnce(new Promise((resolve) => (open = resolve)));
  const { url, finished } = await serve();
  const cancel = new AbortController();
  const response = await fetch(url, { signal: cancel.signal });
  await response.body!.getReader().read();
  cancel.abort();
  await finished();
  const late = new Readable({ read() {} });
  open(late);
  await vi.waitFor(() => expect(late.destroyed).toBe(true));
});
