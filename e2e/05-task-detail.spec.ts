import fs from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { apiGet, createProject, createTask, signUp } from './helpers';

const SCREENSHOT = fs.readFileSync('server/test/fixtures/red.png').toString('base64');

const pasteScreenshot = (editor: Locator) =>
  editor.evaluate((element, base64) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], 'shot.png'));
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, SCREENSHOT);

const pasteHtml = (editor: Locator, html: string) =>
  editor.evaluate((element, content) => {
    const data = new DataTransfer();
    data.setData('text/html', content);
    element.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, html);

const holdUploads = async (page: Page) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/api/attachments', async (route) => {
    await held;
    await route.continue();
  });
  return release;
};

const expectLoaded = async (image: Locator) => {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
};

test('manages description, comments, attachments, subtasks and checklist', async ({ page }) => {
  await signUp(page, 'Detail Editor');
  const { key } = await createProject(page, 'Details');
  const task = await createTask(page, key, { title: 'Checkout redesign' });
  await page.goto(`/p/${key}/${task.number}`);

  const region = (name: string) => page.getByRole('region', { name });

  const description = region('Description').getByRole('textbox', { name: 'Description' });
  await description.click();
  await description.pressSequentially('Acceptance: totals update without reload.');
  await region('Subtasks').getByPlaceholder('Add a subtask and press Enter').click();
  await expect
    .poll(
      async () =>
        (await apiGet<{ task: { description: string } }>(page, `/tasks/${task.id}`)).task.description,
    )
    .toContain('Acceptance: totals update without reload.');

  await page.getByRole('textbox', { name: 'Comment' }).click();
  await page.keyboard.type('Looks good, shipping after QA.');
  await page.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveText('');
  await expect(page.getByText('Looks good, shipping after QA.')).toBeVisible();

  await region('Attachments')
    .locator('input[type=file]')
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Repro notes\nStep 1: open checkout\n'),
    });
  await expect(region('Attachments').getByText('notes.txt')).toBeVisible();

  const subtaskInput = region('Subtasks').getByPlaceholder('Add a subtask and press Enter');
  await subtaskInput.fill('Update price summary');
  await subtaskInput.press('Enter');
  await expect(region('Subtasks').getByText('Update price summary')).toBeVisible();

  const checklistInput = region('Checklist').getByPlaceholder('Add an item and press Enter');
  await checklistInput.fill('Test on Safari');
  await checklistInput.press('Enter');
  await region('Checklist').getByRole('checkbox', { name: 'Test on Safari' }).click();
  await expect(region('Checklist').getByRole('checkbox', { name: 'Test on Safari' })).toBeChecked();

  await page.reload();
  await expect(region('Description').getByText('Acceptance: totals update without reload.')).toBeVisible();
  await expect(page.getByText('Looks good, shipping after QA.')).toBeVisible();
  await expect(region('Attachments').getByText('notes.txt')).toBeVisible();
  await expect(region('Subtasks').getByText('Update price summary')).toBeVisible();
  await expect(region('Checklist').getByRole('checkbox', { name: 'Test on Safari' })).toBeChecked();

  const detail = (
    await apiGet<{
      task: { commentCount: number; attachmentCount: number; subtaskTotal: number; checklistDone: number };
    }>(page, `/tasks/${task.id}`)
  ).task;
  expect(detail).toMatchObject({ commentCount: 1, attachmentCount: 1, subtaskTotal: 1, checklistDone: 1 });
});

test('keeps an image pasted into the description, even when the task is closed right away', async ({
  page,
}) => {
  await signUp(page, 'Image Keeper');
  const { key } = await createProject(page, 'Images');
  const task = await createTask(page, key, { title: 'Screenshot the bug' });
  await page.goto(`/p/${key}/list?task=${task.identifier}`);
  let releaseUpload!: () => void;
  const uploadHeld = new Promise<void>((resolve) => (releaseUpload = resolve));
  await page.route(`**/api/tasks/${task.id}/attachments`, async (route) => {
    await uploadHeld;
    await route.continue();
  });

  const description = page.getByRole('textbox', { name: 'Description' });
  await description.click();
  await pasteScreenshot(description);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveCount(0);
  releaseUpload();

  await expect
    .poll(
      async () =>
        (await apiGet<{ task: { description: string } }>(page, `/tasks/${task.id}`)).task.description,
    )
    .toMatch(/^!\[shot\.png\]\(\/api\/attachments\/[\w-]+\)/);
  await page.goto(`/p/${key}/${task.number}`);
  const image = page.getByRole('region', { name: 'Description' }).locator('img');
  await expectLoaded(image);
});

test('a new task and a comment wait for their photo before they are saved', async ({ page }) => {
  await signUp(page, 'Slow Upload');
  const { key } = await createProject(page, 'Slow');
  await page.goto(`/p/${key}/list`);
  await page.getByRole('button', { name: 'New task' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Title').fill('Broken lamp');
  const releaseTask = await holdUploads(page);
  await pasteScreenshot(dialog.getByRole('textbox', { name: 'Description' }));
  await expect(dialog.getByRole('button', { name: 'Uploading…' })).toBeDisabled();
  await dialog.getByLabel('Title').press('Enter');
  releaseTask();
  await dialog.getByRole('button', { name: 'Create task' }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto(`/p/${key}/1`);
  await expectLoaded(page.getByRole('region', { name: 'Description' }).locator('img'));
  await expect(page.getByRole('region', { name: 'Attachments' }).getByText('shot.png')).toBeVisible();

  const releaseComment = await holdUploads(page);
  const comment = page.getByRole('textbox', { name: 'Comment' });
  await pasteScreenshot(comment);
  await expect(page.getByRole('button', { name: 'Uploading…' })).toBeDisabled();
  await comment.press('Control+Enter');
  releaseComment();
  await expect(comment.locator('img')).toBeVisible();
  await comment.press('Control+Enter');
  await expect(comment.locator('img')).toHaveCount(0);
  await page.reload();
  await expectLoaded(page.locator('.rich-text').getByRole('img', { name: 'shot.png' }).nth(1));
});

test('photos inside pasted web content are saved with the card, or become a link', async ({ page }) => {
  await signUp(page, 'Web Paster');
  const { key } = await createProject(page, 'Web');
  const task = await createTask(page, key, { title: 'Pasted' });
  await page.goto(`/p/${key}/${task.number}`);
  const description = page.getByRole('region', { name: 'Description' });
  const editor = description.getByRole('textbox', { name: 'Description' });
  await editor.click();
  await pasteHtml(
    editor,
    `<p>Lamp</p><img src="data:image/png;base64,${SCREENSHOT}"><img src="https://127.0.0.1/x.png" alt="Old photo">`,
  );
  await expect(description.getByRole('link', { name: 'Old photo' })).toBeVisible();
  await expect
    .poll(
      async () =>
        (await apiGet<{ task: { description: string } }>(page, `/tasks/${task.id}`)).task.description,
    )
    .toMatch(/^Lamp\n\n!\[\]\(\/api\/attachments\/[\w-]+\)\n\n\[Old photo\]/);
  await page.reload();
  await expectLoaded(description.locator('img'));
});

test('pasting or typing after a photo adds to it instead of replacing it', async ({ page }) => {
  await signUp(page, 'Photo Stacker');
  const { key } = await createProject(page, 'Stack');
  const task = await createTask(page, key, { title: 'Two photos' });
  await page.goto(`/p/${key}/${task.number}`);
  const editor = page
    .getByRole('region', { name: 'Description' })
    .getByRole('textbox', { name: 'Description' });
  const web = `<p>From the web</p><img src="data:image/png;base64,${SCREENSHOT}">`;
  await editor.click();
  for (const [index, paste] of [pasteScreenshot, pasteScreenshot, pasteHtml, pasteHtml].entries()) {
    await paste(editor, web);
    await expect(editor.locator('img[src^="/api/attachments/"]')).toHaveCount(index + 1);
  }
  await page.keyboard.type('The end');
  await page.keyboard.press('Tab');

  const file = String.raw`\(\/api\/attachments\/[\w-]+\)\s+`;
  await expect
    .poll(
      async () =>
        (await apiGet<{ task: { description: string } }>(page, `/tasks/${task.id}`)).task.description,
    )
    .toMatch(new RegExp(String.raw`^(!\[shot\.png\]${file}){2}(From the web\s+!\[\]${file}){2}The end\s*$`));
});

test('downloads all attachments, the selected ones, or one', async ({ page }) => {
  await signUp(page, 'File Collector');
  const { key } = await createProject(page, 'Files');
  const task = await createTask(page, key, { title: 'Collect' });
  await page.goto(`/p/${key}/${task.number}`);
  const attachments = page.getByRole('region', { name: 'Attachments' });
  await attachments.locator('input[type=file]').setInputFiles(
    ['one.txt', 'two.txt', 'three.txt'].map((name) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(`Notes in ${name}`),
    })),
  );
  await expect(attachments.getByText('three.txt')).toBeVisible();
  const download = async (button: string) => {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      attachments.getByRole('button', { name: button, exact: true }).click(),
    ]);
    return { name: file.suggestedFilename(), content: fs.readFileSync(await file.path(), 'latin1') };
  };

  const all = await download('Download all');
  expect(all.name).toBe(`${task.identifier}-files.zip`);
  for (const name of ['one', 'two', 'three']) expect(all.content).toContain(`Notes in ${name}.txt`);

  await attachments.getByRole('button', { name: 'Select files' }).click();
  await expect(attachments.getByRole('button', { name: 'Download (0)' })).toBeDisabled();
  await attachments.getByRole('checkbox', { name: 'Select one.txt' }).click();
  await attachments.getByText('three.txt').click();
  const some = await download('Download (2)');
  expect(some.content).toContain('Notes in one.txt');
  expect(some.content).toContain('Notes in three.txt');
  expect(some.content).not.toContain('Notes in two.txt');
  await expect(attachments.getByRole('checkbox')).toHaveCount(0);

  await attachments.getByText('two.txt').hover();
  expect(await download('Download two.txt')).toEqual({ name: 'two.txt', content: 'Notes in two.txt' });
});
