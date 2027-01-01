import { expect, test } from '@playwright/test';
import { createProject, isoDay, signUp } from './helpers';

test('the event page fits a phone, and answering and bringing take one tap', async ({ page }) => {
  await signUp(page, 'Pia Phone');
  const event = await createProject(page, 'Long hike with everyone', undefined, 'event', {
    type: 'hike',
    allDay: false,
    startsAt: `${isoDay(20)}T05:30:00.000Z`,
    endsAt: `${isoDay(21)}T12:00:00.000Z`,
    location: 'A long address, somewhere in the north of the country, near the old bridge',
    meetingPoint: 'North car park',
    link: 'https://trails.example/amud',
    distanceKm: 12.5,
    climbM: 430,
    difficulty: 'moderate',
  });
  for (const path of ['event', 'bring']) {
    await page.goto(`/p/${event.key}/${path}`);
    await expect(page.getByRole('button', { name: "I'll bring Snacks" })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.getByRole('button', { name: "I'll bring Snacks" }).tap();
  await expect(page.getByRole('listitem').filter({ hasText: 'Snacks' }).getByText('You')).toBeVisible();
  await page.goto(`/p/${event.key}/event`);
  await expect(page.getByText('12.5 km · 430 m climb · Moderate')).toBeVisible();
  await page.getByRole('radio', { name: 'Maybe' }).tap();
  await expect(page.getByText('0 coming')).toBeVisible();
});
