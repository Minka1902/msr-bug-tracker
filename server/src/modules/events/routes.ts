import { Router, type Request } from 'express';
import {
  namedGuestSchema,
  rsvpSchema,
  updateEventDetailsSchema,
  updateNamedGuestSchema,
} from '@msr/shared/schemas/event';
import { notFound } from '../../lib/httpError';
import { assertCanWrite, assertEvent, assertWritable, projectOf } from '../projects/access';
import {
  addNamedGuest,
  answerRsvp,
  deleteNamedGuest,
  getProjectEvent,
  updateNamedGuest,
  updateProjectEvent,
} from './service';

const GUEST_NOT_FOUND = 'Guest not found';

const eventOf = (req: Request) => {
  const project = projectOf(req);
  assertEvent(project);
  return project;
};

const managedEvent = (req: Request) => {
  const project = eventOf(req);
  assertCanWrite(project, 'guests.manage');
  return project;
};

export const createProjectEventRouter = () => {
  const router = Router({ mergeParams: true });

  router.get('/', async (req, res) => {
    res.json({ event: await getProjectEvent(eventOf(req).id) });
  });

  router.patch('/', async (req, res) => {
    const project = eventOf(req);
    assertCanWrite(project, 'project.edit');
    await updateProjectEvent(project.id, updateEventDetailsSchema.parse(req.body), req.user!.id);
    res.json({ event: await getProjectEvent(project.id) });
  });

  router.put('/rsvp', async (req, res) => {
    const project = eventOf(req);
    assertWritable(project);
    if (!(await answerRsvp(project.id, req.user!.id, rsvpSchema.parse(req.body))))
      throw notFound(GUEST_NOT_FOUND);
    res.json({ event: await getProjectEvent(project.id) });
  });

  router.post('/guests', async (req, res) => {
    const project = managedEvent(req);
    await addNamedGuest(project.id, namedGuestSchema.parse(req.body));
    res.status(201).json({ event: await getProjectEvent(project.id) });
  });

  router.patch('/guests/:guestId', async (req, res) => {
    const project = managedEvent(req);
    const input = updateNamedGuestSchema.parse(req.body);
    if (!(await updateNamedGuest(project.id, String(req.params.guestId), input)))
      throw notFound(GUEST_NOT_FOUND);
    res.json({ event: await getProjectEvent(project.id) });
  });

  router.delete('/guests/:guestId', async (req, res) => {
    const project = managedEvent(req);
    if (!(await deleteNamedGuest(project.id, String(req.params.guestId)))) throw notFound(GUEST_NOT_FOUND);
    res.json({ event: await getProjectEvent(project.id) });
  });

  return router;
};
