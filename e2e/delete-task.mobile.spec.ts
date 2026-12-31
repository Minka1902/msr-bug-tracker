import { expect, test } from '@playwright/test';
import { createProject, createTask, signUp } from './helpers';

test('deleting an open card closes it and returns to the list', async ({ page }) => {
  await signUp(page, 'Phone Cleaner');
  const { key } = await createProject(page, 'Clean up');
  const task = await createTask(page, key, { title: 'Delete me' });
  await createTask(page, key, { title: 'Keep me' });

  await page.goto(`/p/${key}/list?task=${task.identifier}`);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^More( actions)?$/ })
    .click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete task' }).click();

  await expect(page).toHaveURL(new RegExp(`/p/${key}/list$`));
  await expect(page.getByText('Keep me').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Delete me')).toHaveCount(0);
  await expect(page.getByText('Task not found')).toHaveCount(0);
});
