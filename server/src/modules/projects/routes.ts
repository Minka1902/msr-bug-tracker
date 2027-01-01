import { Router, type Request } from 'express';
import { z } from 'zod';
import {
  createProjectSchema,
  favoriteSchema,
  projectKeySchema,
  updateProjectSchema,
} from '@msr/shared/schemas/project';
import { conflict } from '../../lib/httpError';
import type { RateLimits } from '../../middleware/rateLimits';
import { removeUnreferenced } from '../attachments/service';
import { createCardTypesRouter } from '../cardTypes/routes';
import { createProjectEventRouter } from '../events/routes';
import { createLabelsRouter } from '../labels/routes';
import { createProjectImportRouter } from '../importer/routes';
import { createProjectInvitesRouter } from '../invites/routes';
import { createMembersRouter } from '../members/routes';
import { createRolesRouter } from '../roles/routes';
import { createPlacesRouter } from '../places/routes';
import { createShoppingRouter } from '../shopping/routes';
import { createStatusesRouter } from '../statuses/routes';
import { createProjectTasksRouter } from '../tasks/projectRoutes';
import { createProjectInsightsRouter } from '../insights/routes';
import { createProjectPlanRouter } from '../planner/routes';
import { createProjectBotsRouter } from '../bots/routes';
import { createWeatherRouter } from '../weather/routes';
import { DEFAULT_PREFERENCES } from '../users/service';
import { assertCan, assertCanWrite, assertOwner, loadProject, projectOf } from './access';
import { setMainHousehold } from './mainHousehold';
import {
  createProject,
  deleteProject,
  getProjectDetail,
  getProjectSummary,
  keyAvailability,
  listProjects,
  setArchived,
  setFavorite,
  updateProject,
} from './service';

const listQuerySchema = z.object({ archived: z.enum(['true', 'false', 'all']).default('false') });
const ARCHIVED_FILTER = { true: 'archived', false: 'active', all: 'all' } as const;

export const userTimezone = (user: { preferences: { timezone?: string } }) =>
  user.preferences.timezone ?? DEFAULT_PREFERENCES.timezone;

export const timezoneOf = (req: Request) => userTimezone(req.user!);

export const createProjectsRouter = (limits: RateLimits) => {
  const router = Router();
  const scoped = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    const { archived } = listQuerySchema.parse(req.query);
    res.json({ projects: await listProjects(req.user!.id, timezoneOf(req), ARCHIVED_FILTER[archived]) });
  });

  router.post('/', async (req, res) => {
    const input = createProjectSchema.parse(req.body);
    if (!(await keyAvailability(input.key)).available)
      throw conflict(`The key ${input.key} is already taken`);
    const projectId = await createProject(input, req.user!.id, timezoneOf(req));
    res.status(201).json({ project: await getProjectDetail(projectId, req.user!.id, timezoneOf(req)) });
  });

  router.get('/key-available', async (req, res) => {
    res.json(await keyAvailability(projectKeySchema.parse(req.query.key)));
  });

  scoped.get('/', async (req, res) => {
    res.json({ project: await getProjectDetail(projectOf(req).id, req.user!.id, timezoneOf(req)) });
  });

  scoped.patch('/', async (req, res) => {
    const project = projectOf(req);
    assertCanWrite(project, 'project.edit');
    await updateProject(project.id, updateProjectSchema.parse(req.body));
    res.json({ project: await getProjectSummary(project.id, req.user!.id, timezoneOf(req)) });
  });

  scoped.post('/archive', async (req, res) => {
    const project = projectOf(req);
    assertCan(project, 'project.archive');
    await setArchived(project.id, true);
    res.json({ project: await getProjectSummary(project.id, req.user!.id, timezoneOf(req)) });
  });

  scoped.post('/restore', async (req, res) => {
    const project = projectOf(req);
    assertCan(project, 'project.archive');
    await setArchived(project.id, false);
    res.json({ project: await getProjectSummary(project.id, req.user!.id, timezoneOf(req)) });
  });

  scoped.delete('/', async (req, res) => {
    const project = projectOf(req);
    assertOwner(project);
    await removeUnreferenced(await deleteProject(project.id));
    res.status(204).end();
  });

  scoped.put('/favorite', async (req, res) => {
    await setFavorite(projectOf(req).id, req.user!.id, favoriteSchema.parse(req.body).favorite);
    res.status(204).end();
  });

  scoped.put('/main', async (req, res) => {
    await setMainHousehold(projectOf(req), req.user!.id);
    res.status(204).end();
  });

  scoped.use('/statuses', createStatusesRouter());
  scoped.use('/labels', createLabelsRouter());
  scoped.use('/card-types', createCardTypesRouter());
  scoped.use('/roles', createRolesRouter());
  scoped.use('/members', createMembersRouter());
  scoped.use('/invites', createProjectInvitesRouter());
  scoped.use('/event', createProjectEventRouter());
  scoped.use('/lists', createShoppingRouter());
  scoped.use('/places', createPlacesRouter());
  scoped.use('/weather', createWeatherRouter(limits));
  scoped.use('/plan', createProjectPlanRouter());
  scoped.use('/bots', createProjectBotsRouter());
  scoped.use(createProjectImportRouter());
  scoped.use(createProjectTasksRouter());
  scoped.use(createProjectInsightsRouter());

  router.use('/:key', loadProject, scoped);
  return router;
};
