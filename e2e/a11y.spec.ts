import { AxeBuilder } from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { apiGet, apiPatch, apiPost, createProject, isoDay, signUp } from './helpers';

const THEMES = [
  { style: 'aurora', mode: 'light' },
  { style: 'aurora', mode: 'dark' },
  { style: 'clean', mode: 'light' },
  { style: 'clean', mode: 'dark' },
] as const;

for (const theme of THEMES)
  test(`has no WCAG 2 A/AA violations in ${theme.style} ${theme.mode}`, async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, `Axe ${theme.style} ${theme.mode}`);
    await expect(() => apiPost(page, '/demo', { size: 'small', seed: 7 })).toPass();
    const { projects } = await apiGet<{
      projects: { key: string; kind: string; isArchived: boolean; isOwner: boolean }[];
    }>(page, '/projects');
    const key = projects.find(
      (project) => !project.isArchived && project.isOwner && project.kind === 'software',
    )!.key;
    const home = projects.find((project) => project.kind === 'household')!.key;
    const { key: event } = await createProject(page, 'Lake weekend', undefined, 'event', {
      type: 'hike',
      allDay: true,
      startsAt: `${isoDay(20)}T00:00:00.000Z`,
      endsAt: `${isoDay(22)}T00:00:00.000Z`,
      location: 'Lake Kinneret',
    });
    await apiPost(page, `/projects/${event}/event/guests`, { name: 'Grandma', rsvp: 'going' });
    const pages = [
      '/',
      '/my-tasks',
      '/projects',
      `/p/${key}/board`,
      `/p/${key}/list`,
      `/p/${key}/1`,
      '/calendar',
      `/p/${home}/home`,
      `/p/${home}/board`,
      `/p/${home}/shopping`,
      `/p/${home}/places`,
      `/p/${home}/calendar`,
      `/p/${home}/settings/general`,
      `/p/${event}/event`,
      `/p/${event}/bring`,
      '/settings/calendars',
      '/settings/security',
    ];

    await apiPatch(page, '/me', { preferences: { ...theme, nav: 'sidebar' } });
    for (const path of pages) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const summary = violations.map(
        (violation) =>
          `${violation.id}: ${violation.nodes
            .map((node) => node.target.join(' '))
            .slice(0, 3)
            .join(', ')}`,
      );
      expect.soft(summary, path).toEqual([]);
    }
  });
