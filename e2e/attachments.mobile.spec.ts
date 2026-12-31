import { expect, test } from '@playwright/test';
import { createProject, createTask, signUp } from './helpers';

test('attachments can be picked and downloaded with a thumb', async ({ page }) => {
  await signUp(page, 'Phone Files');
  const { key } = await createProject(page, 'Phone files');
  const task = await createTask(page, key, { title: 'Collect' });
  for (const name of ['one.txt', 'two.txt', 'three.txt'])
    await page.request.post(`/api/tasks/${task.id}/attachments`, {
      multipart: { files: { name, mimeType: 'text/plain', buffer: Buffer.from(name) } },
    });
  await page.goto(`/p/${key}/list?task=${task.identifier}`);
  const attachments = page.getByRole('region', { name: 'Attachments' });
  await attachments.getByRole('button', { name: 'Select files' }).click();
  await attachments.getByText('one.txt').click();
  await attachments.getByText('two.txt').click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    attachments.getByRole('button', { name: 'Download (2)' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe(`${task.identifier}-files.zip`);

  const overflow = await attachments.evaluate((section) => section.scrollWidth - section.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
