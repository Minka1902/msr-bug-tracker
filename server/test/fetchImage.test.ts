import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../src/config';
import { publicLookup } from '../src/lib/fetchImage';
import { isPublicAddress } from '../src/lib/publicAddress';
import { agentFor, createTask, registerUser, resetDb, setupTeam, type Agent } from './helpers';

type LookupDone = (error: null, address: unknown, family: number) => void;

const PNG = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/red.png'));
const SVG = fs.readFileSync(path.join(import.meta.dirname, 'fixtures/evil.svg'));

const website = http.createServer((req, res) => {
  if (req.url === '/moved.png') res.writeHead(302, { Location: 'https://127.0.0.1/secret' }).end();
  else if (req.url === '/evil.svg') res.writeHead(200, { 'Content-Type': 'image/png' }).end(SVG);
  else if (req.url === '/huge.png') {
    res.writeHead(200);
    res.write(PNG);
    res.end(Buffer.alloc(config.maxUploadBytes));
  } else res.writeHead(200).end(PNG);
});

const serveFromWebsite = () =>
  vi
    .spyOn(https, 'get')
    .mockImplementation(((url: URL, options: http.RequestOptions, done: never) =>
      http.get(
        `http://127.0.0.1:${(website.address() as AddressInfo).port}${url.pathname}`,
        { signal: options.signal },
        done,
      )) as never);

const copy = (agent: Agent, url: string, taskId?: string) =>
  agent.post('/api/attachments/from-url').send({ url, taskId });

const leftovers = () => fs.readdirSync(path.join(config.uploadDir, 'tmp'));

beforeAll(() => new Promise<void>((resolve) => void website.listen(0, '127.0.0.1', resolve)));
afterAll(() => void website.close());
beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe('copying an image from a website', () => {
  it('stores it on the card, with its name', async () => {
    const { owner, project } = await setupTeam();
    const task = await createTask(owner, project.key);
    serveFromWebsite();
    const { body } = await copy(owner, 'http://shop.example/pics/%D7%93%D7%95%D7%97.png?w=1', task.id).expect(
      201,
    );
    expect(body.attachment).toMatchObject({ name: 'דוח.png', mime: 'image/png', size: PNG.length });
    expect((await owner.get(body.attachment.url).expect(200)).body).toEqual(PNG);
    expect((await owner.get(`/api/tasks/${task.id}/attachments`)).body.attachments).toHaveLength(1);
  });

  it('refuses redirects, files that are not images and oversized ones, and leaves nothing behind', async () => {
    const agent = agentFor();
    await registerUser(agent);
    serveFromWebsite();
    const before = leftovers();
    await copy(agent, 'https://shop.example/moved.png').expect(422);
    await copy(agent, 'https://shop.example/evil.svg').expect(415);
    await copy(agent, 'https://shop.example/huge.png').expect(422);
    expect(leftovers()).toEqual(before);
  });

  it('never connects to an internal address', async () => {
    const agent = agentFor();
    await registerUser(agent);
    const get = vi.spyOn(https, 'get');
    for (const url of [
      'https://127.0.0.1/a.png',
      'https://2130706433/a.png',
      'https://[::1]/a.png',
      'https://[::ffff:10.0.0.1]/a.png',
      'https://169.254.169.254/latest/meta-data',
      'https://shop.example:5432/a.png',
      'https://user:pass@shop.example/a.png',
      'ftp://shop.example/a.png',
    ])
      await copy(agent, url).expect(422);
    expect(get).not.toHaveBeenCalled();
  });

  it.each([
    ['one address', '10.0.0.5'],
    ['a public address next to an internal one', [{ address: '1.1.1.1' }, { address: '127.0.0.1' }]],
  ])('refuses a name that points to an internal address: %s', (_case, address) => {
    vi.spyOn(dns, 'lookup').mockImplementation(((_host: string, _options: object, done: LookupDone) =>
      done(null, address, 4)) as never);
    const done = vi.fn();
    publicLookup('innocent.example', { all: Array.isArray(address) }, done);
    expect(done).toHaveBeenCalledExactlyOnceWith(expect.any(Error), '', 4);
  });

  it('needs upload permission on the card', async () => {
    const { owner, viewer, project } = await setupTeam();
    const task = await createTask(owner, project.key);
    const get = vi.spyOn(https, 'get');
    await copy(viewer.agent, 'https://shop.example/a.png', task.id).expect(403);
    const outsider = agentFor();
    await registerUser(outsider);
    await copy(outsider, 'https://shop.example/a.png', task.id).expect(404);
    expect(get).not.toHaveBeenCalled();
  });
});

it('knows public addresses from private ones', () => {
  const PRIVATE = ['10.1.2.3', '100.64.0.1', '172.31.0.1', '192.168.1.1', '::', '::1', 'fe80::1', 'fd00::1'];
  const MAPPED = ['::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'not-an-address'];
  for (const address of [...PRIVATE, ...MAPPED]) expect(isPublicAddress(address), address).toBe(false);
  for (const address of ['1.1.1.1', '172.32.0.1', '2606:4700::1111'])
    expect(isPublicAddress(address), address).toBe(true);
});
