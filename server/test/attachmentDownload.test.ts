import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { pool } from '../src/db/pool';
import { uniqueNames } from '../src/modules/attachments/zip';
import { createTask, resetDb, setupTeam, uploadFixtures, type Agent } from './helpers';

const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name));

const download = (agent: Agent, taskId: string, ids?: string[]) =>
  agent
    .get(`/api/tasks/${taskId}/attachments/download`)
    .query(ids ? { ids: ids.join(',') } : {})
    .buffer(true)
    .parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
      res.on('error', (error) => done(error, null));
    });

const setupFiles = async () => {
  const team = await setupTeam();
  const task = await createTask(team.owner, team.project.key);
  const files = await uploadFixtures(team.owner, task.id, 'red.png', 'notes.log', 'red.png');
  return { ...team, task, files };
};

beforeEach(resetDb);

describe('downloading attachments', () => {
  it('puts every file of the card in one zip', async () => {
    const { viewer, task } = await setupFiles();
    const response = await download(viewer.agent, task.id).expect(200);
    expect(response.headers['content-disposition']).toBe(
      `attachment; filename="${task.identifier}-files.zip"`,
    );
    const zip = await JSZip.loadAsync(response.body);
    expect(Object.keys(zip.files)).toEqual(['red.png', 'notes.log', 'red (2).png']);
    expect(await zip.file('red (2).png')!.async('nodebuffer')).toEqual(fixture('red.png'));
    expect(await zip.file('notes.log')!.async('nodebuffer')).toEqual(fixture('notes.log'));
  });

  it('sends only the chosen files, and a single one as itself', async () => {
    const { owner, task, files } = await setupFiles();
    const [first, log, last] = files.map((file) => file.id);
    const two = await JSZip.loadAsync((await download(owner, task.id, [log!, last!]).expect(200)).body);
    expect(Object.keys(two.files)).toEqual(['notes.log', 'red.png']);
    const one = await download(owner, task.id, [first!]).expect(200);
    expect(one.headers['content-type']).toBe('image/png');
    expect(one.headers['content-disposition']).toBe("attachment; filename*=UTF-8''red.png");
    expect(one.body).toEqual(fixture('red.png'));
  });

  it('skips files deleted with a finished card, and says so when none is left', async () => {
    const { owner, task, files } = await setupFiles();
    await pool.query('UPDATE attachments SET purged_at = now() WHERE id = $1', [files[1]!.id]);
    const zip = await JSZip.loadAsync((await download(owner, task.id).expect(200)).body);
    expect(Object.keys(zip.files)).toEqual(['red.png', 'red (2).png']);
    await pool.query('UPDATE attachments SET purged_at = now()');
    await download(owner, task.id).expect(410);
  });

  it('refuses files of another card and people outside the project', async () => {
    const { owner, outsider, project, task, files } = await setupFiles();
    const other = await createTask(owner, project.key);
    await download(owner, other.id, [files[0]!.id]).expect(404);
    await download(owner, other.id).expect(404);
    await download(owner, task.id, [files[0]!.id, 'nope']).expect(400);
    await download(outsider, task.id).expect(404);
  });

  it('breaks the download instead of sending an incomplete zip when a file is missing', async () => {
    const { owner, task, files } = await setupFiles();
    const { rows } = await pool.query('SELECT storage_key FROM attachments WHERE id = $1', [files[2]!.id]);
    fs.rmSync(path.join(config.uploadDir, rows[0].storage_key));
    await expect(download(owner, task.id)).rejects.toThrow();
  });
});

it('numbers repeated names and removes characters that can leave the folder', () => {
  expect(uniqueNames(['a.png', 'A.png', 'a (2).png', '../../etc/passwd', 'דוח.log'])).toEqual([
    'a.png',
    'A (2).png',
    'a (2) (2).png',
    '.._.._etc_passwd',
    'דוח.log',
  ]);
});
