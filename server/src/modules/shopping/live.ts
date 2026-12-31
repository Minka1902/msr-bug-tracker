import type { Response } from 'express';
import pg from 'pg';
import { config } from '../../config';
import { logger } from '../../lib/logger';

const HEARTBEAT_MS = 25_000;
const RECONNECT_MS = 1_000;
const CHANGED = 'data: changed\n\n';
const HEARTBEAT = ':\n\n';

const watchers = new Map<string, Set<Response>>();
let listening: Promise<void> | null = null;

const sendAll = (message: string) => {
  for (const responses of watchers.values()) for (const res of responses) res.write(message);
};

const connect = async () => {
  const client = new pg.Client({ connectionString: config.databaseUrl, keepAlive: true });
  client.on('notification', ({ payload }) => watchers.get(payload!)?.forEach((res) => res.write(CHANGED)));
  client.on('error', (err) => logger.warn({ err }, 'Live shopping connection failed'));
  client.on('end', () => {
    listening = null;
    if (watchers.size) setTimeout(reconnect, RECONNECT_MS).unref();
  });
  try {
    await client.connect();
    await client.query('LISTEN shopping_changes');
  } catch (err) {
    void client.end().catch(() => undefined);
    throw err;
  }
};

const listen = () => (listening ??= connect());

const reconnect = () =>
  listen().then(
    () => sendAll(CHANGED),
    () => undefined,
  );

setInterval(() => sendAll(HEARTBEAT), HEARTBEAT_MS).unref();

/** Keeps the response open and says "changed" at the start and after every change to the project's lists. */
export const streamChanges = async (res: Response, projectId: string) => {
  await listen();
  if (res.destroyed) return;
  const responses = watchers.get(projectId) ?? new Set();
  watchers.set(projectId, responses.add(res));
  res.on('close', () => {
    responses.delete(res);
    if (!responses.size) watchers.delete(projectId);
  });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.write(CHANGED);
};
