import { expect, test, type Page } from '@playwright/test';
import { createProject, createTask, signUp } from './helpers';

const deleteOpenCard = async (page: Page) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete task' }).click();
};

for (const view of ['list', 'board'])
  test(`deleting from the side panel closes it on the ${view}`, async ({ page }) => {
    await signUp(page, 'Panel Cleaner');
    const { key } = await createProject(page, 'Panel');
    const task = await createTask(page, key, { title: 'Delete me' });
    await createTask(page, key, { title: 'Keep me' });
    await page.goto(`/p/${key}/${view}?task=${task.identifier}`);

    await deleteOpenCard(page);

    await expect(page).toHaveURL(new RegExp(`/p/${key}/${view}$`));
    await expect(page.getByText('Keep me').filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText('Delete me')).toHaveCount(0);
  });

test('deleting from the full card page goes to the list, never through "Task not found"', async ({
  page,
}) => {
  await signUp(page, 'Page Cleaner');
  const { key } = await createProject(page, 'Pages');
  const task = await createTask(page, key, { title: 'Delete me' });
  await createTask(page, key, { title: 'Keep me' });
  await page.goto(`/p/${key}/${task.number}`);
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.body.innerText.includes('Task not found')) document.title = 'saw not found';
    }).observe(document.body, { childList: true, subtree: true });
  });

  await deleteOpenCard(page);

  await expect(page).toHaveURL(new RegExp(`/p/${key}/list$`));
  await expect(page.getByText('Keep me').filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText('Delete me')).toHaveCount(0);
  await expect(page).not.toHaveTitle('saw not found');
});
