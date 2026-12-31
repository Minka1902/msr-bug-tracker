import { Router } from 'express';
import { setWeatherPlaceSchema, townSearchSchema } from '@msr/shared/schemas/weather';
import type { RateLimits } from '../../middleware/rateLimits';
import { assertCanWrite, assertHousehold, projectOf } from '../projects/access';
import { getForecast, searchTowns } from './openMeteo';
import { getWeatherPlace, setWeatherPlace } from './service';

export const createWeatherRouter = (limits: RateLimits) => {
  const router = Router({ mergeParams: true });

  router.use((req, _res, next) => {
    assertHousehold(projectOf(req), 'Weather belongs to a household');
    next();
  });

  router.get('/', async (req, res) => {
    const place = await getWeatherPlace(projectOf(req).id);
    res.json({ weather: place && { place: place.name, ...(await getForecast(place)) } });
  });

  router.get('/towns', limits.townSearch, async (req, res) => {
    assertCanWrite(projectOf(req), 'project.edit');
    res.json({ towns: await searchTowns(townSearchSchema.parse(req.query).q) });
  });

  router.put('/place', async (req, res) => {
    const project = projectOf(req);
    assertCanWrite(project, 'project.edit');
    await setWeatherPlace(project.id, setWeatherPlaceSchema.parse(req.body).place);
    res.status(204).end();
  });

  return router;
};
