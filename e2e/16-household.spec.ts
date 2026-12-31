import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, createProject, createTask, isoDay, signUp } from './helpers';

test('a child can only finish their own chores, and everyone can use the shopping list', async ({
  page,
  browser,
}) => {
  await signUp(page, 'Pat Parent');
  const home = await createProject(page, 'The Testers', undefined, 'household');
  const childRole = home.roles.find((role) => role.systemKey === 'member')!.id;

  const kidPage = await (await browser.newContext()).newPage();
  const kid = await signUp(kidPage, 'Kim Kid', 'kid');
  const siblingPage = await (await browser.newContext()).newPage();
  const sibling = await signUp(siblingPage, 'Sam Sibling', 'sibling');
  await apiPost(page, `/projects/${home.key}/members`, { email: kid.email, roleId: childRole });
  await apiPost(page, `/projects/${home.key}/members`, { email: sibling.email, roleId: childRole });

  await createTask(page, home.key, {
    title: 'Feed the fish',
    type: 'chore',
    assigneeId: kid.id,
    dueDate: isoDay(),
  });
  await createTask(page, home.key, {
    title: 'Walk the dog',
    type: 'chore',
    assigneeId: sibling.id,
    dueDate: isoDay(),
  });

  await kidPage.goto(`/p/${home.key}`);
  await expect(kidPage).toHaveURL(new RegExp(`/p/${home.key}/home`));
  await expect(kidPage.getByRole('checkbox', { name: 'Mark Walk the dog as done' })).toBeDisabled();
  await expect(kidPage.getByRole('button', { name: 'Add chore' })).toHaveCount(0);
  await kidPage.getByRole('checkbox', { name: 'Mark Feed the fish as done' }).click();
  await expect(kidPage.getByRole('checkbox', { name: 'Mark Feed the fish as done' })).toHaveCount(0);

  await kidPage.getByRole('link', { name: 'Shopping' }).click();
  await kidPage.getByLabel('Item').fill('Fish food');
  await kidPage.getByRole('button', { name: 'Add', exact: true }).click();
  await kidPage.getByRole('checkbox', { name: 'Check off Fish food' }).click();
  await expect(kidPage.getByRole('checkbox', { name: 'Uncheck Fish food' })).toBeChecked();

  await expect
    .poll(async () => {
      const { lists } = await apiGet<{ lists: { items: { name: string; isChecked: boolean }[] }[] }>(
        page,
        `/projects/${home.key}/lists`,
      );
      return lists[0]!.items;
    })
    .toEqual([expect.objectContaining({ name: 'Fish food', isChecked: true })]);
  await kidPage.context().close();
  await siblingPage.context().close();
});

test('households lead the sidebar and the main household comes first', async ({ page }) => {
  await signUp(page, 'Hana Home');
  await createProject(page, 'Work Stuff');
  await createProject(page, 'First Home', undefined, 'household');
  const cabin = await createProject(page, 'Lake Cabin', undefined, 'household');
  await page.goto(`/p/${cabin.key}/home`);

  const projectLinks = page.getByRole('navigation', { name: 'Main' }).locator('a[href^="/p/"]');
  await expect(projectLinks).toHaveText(['First Home', 'Lake Cabin', 'Work Stuff']);
  await page.getByRole('button', { name: 'Make main household' }).click();
  await expect(projectLinks).toHaveText(['Lake Cabin', 'First Home', 'Work Stuff']);
  await expect(page.getByRole('button', { name: 'Main household' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(projectLinks).toHaveText(['Lake Cabin', 'First Home', 'Work Stuff']);
});

test('a household never mentions bugs', async ({ page }) => {
  await signUp(page, 'Hedy Home');
  const home = await createProject(page, 'Quiet Home', undefined, 'household');
  await createTask(page, home.key, { title: 'Dishes', type: 'chore' });

  await page.goto(`/p/${home.key}/bugs`);
  await expect(page).toHaveURL(new RegExp(`/p/${home.key}/board`));

  for (const path of ['settings/workflows', 'overview']) {
    await page.goto(`/p/${home.key}/${path}`);
    await expect(page.getByText(path === 'overview' ? 'By type' : 'Categories drive progress')).toBeVisible();
    await expect(page.locator('main').getByText(/bug/i)).toHaveCount(0);
  }

  await page.goto(`/p/${home.key}/list`);
  await expect(page.getByText('Dishes').first()).toBeVisible();
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect(page.getByText('Priority', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Severity')).toHaveCount(0);
});

test('shopping changes show up live for everyone, without undoing a tick in progress', async ({
  page,
  browser,
}) => {
  await signUp(page, 'Lia Live');
  const home = await createProject(page, 'Live Home', undefined, 'household');
  const other = await (await browser.newContext()).newPage();
  const partner = await signUp(other, 'Leo Live', 'partner');
  const roleId = home.roles.find((role) => role.systemKey === 'member')!.id;
  await apiPost(page, `/projects/${home.key}/members`, { email: partner.email, roleId });
  await page.goto(`/p/${home.key}/shopping`);
  await other.goto(`/p/${home.key}/shopping`);
  const add = async (from: Page, name: string) => {
    await from.getByLabel('Item').fill(name);
    await from.getByRole('button', { name: 'Add', exact: true }).click();
  };
  const row = (on: Page, name: string) => on.getByRole('listitem').filter({ hasText: name });
  const live = { timeout: 2000 };
  await expect(other.getByLabel('Item')).toBeVisible();

  await add(page, 'Milk');
  await expect(row(other, 'Milk')).toBeVisible(live);
  await row(other, 'Milk').getByRole('checkbox').click();
  await expect(row(page, 'Milk').getByRole('checkbox')).toBeChecked(live);
  await row(page, 'Milk').getByRole('button', { name: 'Remove Milk' }).click();
  await expect(row(other, 'Milk')).toHaveCount(0, live);

  await other.goto(`/p/${home.key}/home`);
  await expect(other.getByText('0 to buy')).toBeVisible();
  await add(page, 'Eggs');
  await expect(other.getByText('Eggs')).toBeVisible(live);

  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/items/*', async (route) => {
    await held;
    await route.continue();
  });
  await row(page, 'Eggs').getByRole('checkbox').click();
  const lists = await apiGet<{ lists: { id: string }[] }>(other, `/projects/${home.key}/lists`);
  await apiPost(other, `/projects/${home.key}/lists/${lists.lists[0]!.id}/items`, { name: 'Bread' });
  await page.waitForTimeout(500);
  await expect(row(page, 'Eggs').getByRole('checkbox')).toBeChecked();
  release();
  await expect(row(page, 'Bread')).toBeVisible(live);
  await expect(row(page, 'Eggs').getByRole('checkbox')).toBeChecked();
});
