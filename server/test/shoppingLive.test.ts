import { setTimeout as wait } from 'node:timers/promises';
import type { ShoppingList } from '@msr/shared/types';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pool } from '../src/db/pool';
import { addItems, checkItems } from '../src/modules/shopping/service';
import {
  agentFor,
  createEvent,
  createHousehold,
  createProject,
  registerUser,
  resetDb,
  type Agent,
} from './helpers';

const open: { abort: () => void }[] = [];

/** Opens the live stream and counts the "changed" messages it gets. */
const watch = async (agent: Agent, key: string) => {
  const seen = { count: 0 };
  const request = agent
    .get(`/api/projects/${key}/lists/live`)
    .buffer(true)
    .parse((res, _done) => {
      res.on('data', (chunk: Buffer) => (seen.count += chunk.toString().split('data: changed').length - 1));
      res.on('error', () => undefined);
    });
  request.end(() => undefined);
  open.push(request);
  await vi.waitFor(() => expect(seen.count).toBe(1), 5000);
  return seen;
};

const setup = async () => {
  const agent = agentFor();
  const { user } = await registerUser(agent);
  const home = await createHousehold(agent);
  const path = `/api/projects/${home.key}/lists`;
  const { list } = (await agent.post(path).send({ name: 'Groceries' }).expect(201)).body as {
    list: ShoppingList;
  };
  return { agent, user, home, path, list };
};

beforeEach(resetDb);
afterEach(() => open.splice(0).forEach((request) => request.abort()));

it('tells everyone watching about each change, wherever it comes from', async () => {
  const { agent, user, home, path, list } = await setup();
  const seen = await watch(agent, home.key);
  const expectNext = async (change: () => PromiseLike<unknown>) => {
    const before = seen.count;
    await change();
    await vi.waitFor(() => expect(seen.count).toBe(before + 1), 2000);
  };
  let itemId = '';
  await expectNext(async () => {
    const { body } = await agent.post(`${path}/${list.id}/items`).send({ name: 'Milk' }).expect(201);
    itemId = body.list.items[0].id;
  });
  await expectNext(() =>
    agent.patch(`${path}/${list.id}/items/${itemId}`).send({ isChecked: true }).expect(200),
  );
  await expectNext(() => agent.post(`${path}/${list.id}/clear-checked`).expect(200));
  await expectNext(() => agent.patch(`${path}/${list.id}`).send({ name: 'Food' }).expect(200));
  await expectNext(() =>
    addItems(
      list.id,
      ['Eggs', 'Bread'].map((name) => ({ name, quantity: '', url: null })),
      user.id,
    ),
  );
  const { rows } = await pool.query('SELECT id FROM shopping_items');
  await expectNext(() =>
    checkItems(
      home.id,
      rows.map((row) => row.id),
      true,
      user.id,
    ),
  );
  await expectNext(() => agent.delete(`${path}/${list.id}`).expect(204));
});

it('keeps projects apart and refuses outsiders', async () => {
  const { agent, path, list } = await setup();
  const other = await createProject(agent, { name: 'Cabin', key: 'CABIN', module: 'household' });
  const seen = await watch(agent, other.key);
  await agent.post(`${path}/${list.id}/items`).send({ name: 'Milk' }).expect(201);
  await wait(300);
  expect(seen.count).toBe(1);
  const outsider = agentFor();
  await registerUser(outsider);
  await outsider.get(`${path}/live`).expect(404);
});

it('listens again after losing the database connection, and catches up', async () => {
  const { agent, home, path, list } = await setup();
  const seen = await watch(agent, home.key);
  await pool.query(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
     WHERE datname = current_database() AND query = 'LISTEN shopping_changes'`,
  );
  await vi.waitFor(() => expect(seen.count).toBe(2), 5000);
  await agent.post(`${path}/${list.id}/items`).send({ name: 'Milk' }).expect(201);
  await vi.waitFor(() => expect(seen.count).toBe(3), 2000);
});

it('shows claims live', async () => {
  const agent = agentFor();
  await registerUser(agent);
  await createEvent(agent);
  const [list] = (await agent.get('/api/projects/LAKE/lists').expect(200)).body.lists as ShoppingList[];
  const path = `/api/projects/LAKE/lists/${list!.id}/items/${list!.items[0]!.id}/claim`;
  const seen = await watch(agent, 'LAKE');
  await agent.put(path).send({ brings: 'Two tents' }).expect(200);
  await vi.waitFor(() => expect(seen.count).toBe(2), 2000);
  await agent.delete(path).expect(200);
  await vi.waitFor(() => expect(seen.count).toBe(3), 2000);
});
