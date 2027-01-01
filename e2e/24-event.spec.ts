import { expect, test, type Page } from '@playwright/test';
import { apiGet, apiPost, createProject, isoDay, signUp, uniqueKey } from './helpers';

const LATER = {
  allDay: true,
  startsAt: `${isoDay(40)}T00:00:00.000Z`,
  endsAt: `${isoDay(41)}T00:00:00.000Z`,
};

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Project views' }).getByRole('link', { name, exact: true });

const itemRow = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

const dueDates = async (page: Page, key: string) => {
  const { items } = await apiGet<{ items: { title: string; dueDate: string }[] }>(
    page,
    `/projects/${key}/tasks`,
  );
  return Object.fromEntries(items.map((task) => [task.title, task.dueDate]));
};

test('a host plans a camping trip and everyone takes a part', async ({ page, browser }) => {
  await signUp(page, 'Hanna Host');
  const key = uniqueKey();
  await page.goto('/projects');
  await page.getByRole('button', { name: 'New Project', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });
  await dialog.getByRole('radio', { name: /^Event/ }).click();
  await dialog.getByRole('radio', { name: /^Camping/ }).click();
  await dialog.getByLabel('Start date').fill(isoDay(40));
  await dialog.getByLabel('End date').fill(isoDay(42));
  await dialog.getByLabel('Where').fill('Lake Kinneret');
  await dialog.locator('#project-name').fill('Lake weekend');
  await dialog.locator('#project-key').fill(key);
  await dialog.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(new RegExp(`/p/${key}/event`));
  await expect(page.getByText('In 40 days')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in Waze' })).toBeVisible();
  await expect(page.getByText('1 coming')).toBeVisible();

  await page.getByRole('button', { name: 'Invite', exact: true }).click();
  const { project } = await apiGet<{ project: { roles: { id: string; name: string }[] } }>(
    page,
    `/projects/${key}`,
  );
  const { invite } = await apiPost<{ invite: { url: string } }>(page, `/projects/${key}/invites`, {
    roleId: project.roles.find((role) => role.name === 'Guest')!.id,
  });
  await page.getByRole('button', { name: 'Done' }).click();

  const guest = await (await browser.newContext()).newPage();
  await signUp(guest, 'Gil Guest', 'gil');
  await guest.goto(new URL(invite.url).pathname);
  await guest.getByRole('button', { name: 'Join project' }).click();
  await expect(guest).toHaveURL(new RegExp(`/p/${key}/event`));
  await expect(guest.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(guest.getByRole('button', { name: 'Add without an account' })).toHaveCount(0);
  await guest.getByRole('radio', { name: 'Going' }).click();
  await guest.getByLabel('Extra people').fill('1');
  await guest.getByRole('button', { name: 'Save' }).click();
  await expect(guest.getByText('3 coming')).toBeVisible();
  await guest.getByRole('button', { name: "I'll bring Tent" }).click();
  await expect(guest.getByRole('button', { name: "I'll bring Tent" })).toHaveCount(0);

  await page.reload();
  await page.getByRole('button', { name: 'Add without an account' }).click();
  await page.getByLabel('Name').fill('Grandma');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('4 coming')).toBeVisible();

  await tab(page, 'Who brings what').click();
  await expect(itemRow(page, 'Tent').getByText('Gil Guest')).toBeVisible();
  await page.getByRole('button', { name: /^Food/ }).click();
  await itemRow(page, 'Dinner').getByRole('button', { name: 'Options for Dinner' }).click();
  await page.getByRole('menuitem', { name: 'Give it to someone' }).click();
  await page
    .getByRole('combobox', { name: 'Guest' })
    .or(page.getByRole('button', { name: 'Guest' }))
    .click();
  await page.getByRole('option', { name: /Grandma/ }).click();
  await page.getByLabel('Details').fill('Salad');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(itemRow(page, 'Dinner').getByText('Grandma · Salad')).toBeVisible();

  await guest.goto(`/p/${key}/bring`);
  await guest.getByRole('button', { name: /^Food/ }).click();
  await expect(itemRow(guest, 'Dinner').getByText('Grandma · Salad')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Options for Dinner' })).toHaveCount(0);
  await expect(guest.getByLabel('Item')).toHaveCount(0);

  expect((await dueDates(page, key))['Check the gear']).toBe(isoDay(33));
  await tab(page, 'Event').click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Start date').fill(isoDay(50));
  await expect(page.getByLabel('End date')).toHaveValue(isoDay(52));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('In 50 days')).toBeVisible();
  expect((await dueDates(page, key))['Check the gear']).toBe(isoDay(43));
  await guest.context().close();
});

test('a guest brings a dish with its recipe, and it frees up when they cancel', async ({ page, browser }) => {
  await signUp(page, 'Mia Meal');
  const meal = await createProject(page, 'Friday dinner', undefined, 'event', { type: 'meal', ...LATER });
  const guest = await (await browser.newContext()).newPage();
  const { email } = await signUp(guest, 'Gil Guest', 'gil');
  await apiPost(page, `/projects/${meal.key}/members`, {
    email,
    roleId: meal.roles.find((role) => role.systemKey === 'member')!.id,
  });
  await page.goto(`/p/${meal.key}/bring`);
  await guest.goto(`/p/${meal.key}/bring`);
  await guest.getByRole('button', { name: "I'll bring Starter" }).click();
  await guest.getByLabel('Dish').fill('Hummus');
  await guest.getByLabel('Recipe link').fill('flavor ai');
  await guest.getByRole('button', { name: 'Save' }).click();
  await expect(guest.getByText(/Enter a full link/)).toBeVisible();
  await guest.getByLabel('Recipe link').fill('https://flavor-ai-recipes.base44.app/recipe/12');
  await guest.getByRole('button', { name: 'Save' }).click();
  await expect(itemRow(page, 'Starter').getByText('Gil Guest · Hummus')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Recipe for Hummus' })).toHaveAttribute(
    'href',
    'https://flavor-ai-recipes.base44.app/recipe/12',
  );

  await guest.goto(`/p/${meal.key}/event`);
  await guest.getByRole('radio', { name: "Can't" }).click();
  await expect(page.getByRole('button', { name: "I'll bring Starter" })).toBeVisible();
  await expect(guest.getByRole('button', { name: "I'll bring Starter" })).toHaveCount(0);
  await guest.context().close();
});

test('Free runs one event at a time', async ({ page }) => {
  await signUp(page, 'Fred Free');
  await createProject(page, 'First party', undefined, 'event', { type: 'gathering', ...LATER });
  await page.goto('/shop');
  const card = page.getByLabel('Event', { exact: true });
  await expect(card.getByText('One active at a time')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Start a project' })).toHaveCount(0);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'First party' }).click();
  await tab(page, 'Settings').click();
  await page.getByRole('link', { name: 'Danger zone' }).click();
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('This project is archived and read-only.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Shop' }).click();
  await expect(card.getByRole('button', { name: 'Start a project' })).toBeVisible();
});
