import { EVENT_META, EVENT_TYPES } from '@msr/shared/events';
import { PERMISSIONS } from '@msr/shared/permissions';
import type { EventDetail, ShoppingList, TaskCard } from '@msr/shared/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../src/db/pool';
import {
  addMember,
  agentFor,
  createEvent,
  createProject,
  dayFromNow,
  eventInput,
  projectInput,
  registerUser,
  resetDb,
  roleId,
  subscribe,
  type Agent,
} from './helpers';

beforeEach(resetDb);

const signUp = async (name?: string) => {
  const agent = agentFor();
  const { user, email } = await registerUser(agent, name ? { name } : {});
  return { agent, id: user.id, email };
};

const postEvent = (agent: Agent, key: string, event: Record<string, unknown> = eventInput()) =>
  agent.post('/api/projects').send(projectInput({ key, name: key, module: 'event', event }));

const eventOf = async (agent: Agent, key = 'LAKE') =>
  (await agent.get(`/api/projects/${key}/event`).expect(200)).body.event as EventDetail;

const listsOf = async (agent: Agent, key = 'LAKE') =>
  (await agent.get(`/api/projects/${key}/lists`).expect(200)).body.lists as ShoppingList[];

const tasksOf = async (agent: Agent, key = 'LAKE') =>
  (await agent.get(`/api/projects/${key}/tasks?sort=number&dir=asc`).expect(200)).body.items as TaskCard[];

const dueByTitle = async (agent: Agent, key = 'LAKE') =>
  Object.fromEntries((await tasksOf(agent, key)).map((task) => [task.title, task.dueDate]));

const endEvent = (key: string) =>
  pool.query(
    `UPDATE calendar_events c SET starts_at = now() - interval '5 days', ends_at = now() - interval '3 days'
     FROM project_events e JOIN projects p ON p.id = e.project_id WHERE p.key = $1 AND c.id = e.calendar_event_id`,
    [key],
  );

describe('creating an event', () => {
  it('sets up roles, lists, labels and tasks dated from the event day', async () => {
    const { agent, id } = await signUp('Hanna Host');
    const project = await createEvent(agent);
    expect(project).toMatchObject({ kind: 'event', module: 'event', roleName: 'Host' });
    expect(project.roles.map((role) => role.name)).toEqual(['Host', 'Co-host', 'Guest']);
    expect(project.labels.map((label) => label.name)).toEqual(['Food', 'Gear', 'Water']);
    const lists = await listsOf(agent);
    expect(lists.map((list) => ({ name: list.name, items: list.items.map((item) => item.name) }))).toEqual(
      EVENT_META.camping.lists,
    );
    expect(await dueByTitle(agent)).toEqual({
      'Book the site and get a permit': dayFromNow(60),
      'Check the gear': dayFromNow(83),
      'Buy the food': dayFromNow(88),
      'Check the weather and the fire rules': dayFromNow(89),
    });
    expect(await eventOf(agent)).toEqual({
      type: 'camping',
      startsAt: `${dayFromNow(90)}T00:00:00.000Z`,
      endsAt: `${dayFromNow(93)}T00:00:00.000Z`,
      allDay: true,
      location: '',
      meetingPoint: '',
      link: null,
      distanceKm: null,
      climbM: null,
      difficulty: null,
      headcount: 1,
      guests: [
        {
          id: expect.any(String),
          userId: id,
          name: 'Hanna Host',
          avatarUrl: null,
          rsvp: 'going',
          extra: 0,
          diet: '',
          needsRide: false,
        },
      ],
    });
  });

  it('seeds every type', async () => {
    const { agent } = await signUp();
    await subscribe(agent, 'personal');
    for (const [index, type] of EVENT_TYPES.entries()) {
      await postEvent(agent, `EV${index}`, eventInput({ type })).expect(201);
      expect((await listsOf(agent, `EV${index}`)).map((list) => list.name)).toEqual(
        EVENT_META[type].lists.map((list) => list.name),
      );
      expect((await tasksOf(agent, `EV${index}`)).map((task) => task.title).sort()).toEqual(
        EVENT_META[type].tasks.map((task) => task.title).sort(),
      );
    }
  });

  it('makes tasks that would already be late due today', async () => {
    const { agent } = await signUp();
    await createEvent(agent, { event: eventInput({ type: 'glamping' }, [50, 51]) });
    expect(await dueByTitle(agent)).toEqual({
      'Book the stay': dayFromNow(0),
      'Pay the deposit': dayFromNow(5),
      'Arrange the rides': dayFromNow(43),
    });
  });

  it("counts days in the host's timezone for an event with hours", async () => {
    const { agent } = await signUp();
    await agent
      .patch('/api/me')
      .send({ preferences: { timezone: 'Asia/Jerusalem' } })
      .expect(200);
    await createEvent(agent, {
      event: eventInput({
        type: 'hike',
        startsAt: `${dayFromNow(29)}T22:30:00.000Z`,
        endsAt: `${dayFromNow(30)}T10:00:00.000Z`,
        allDay: false,
      }),
    });
    expect((await dueByTitle(agent))['Send the route to a safety contact']).toBe(dayFromNow(30));
  });

  it("is on the calendar once, and its name follows the project's", async () => {
    const { agent } = await signUp();
    await createEvent(agent, { event: eventInput({ location: 'Lake Kinneret' }) });
    await agent.patch('/api/projects/LAKE').send({ name: 'Lake trip' }).expect(200);
    const { items } = (
      await agent.get(`/api/calendar/events?from=${dayFromNow(90)}&to=${dayFromNow(92)}`).expect(200)
    ).body;
    expect(items).toEqual([expect.objectContaining({ title: 'Lake trip', location: 'Lake Kinneret' })]);
  });

  it('needs a date that has not passed, and only events have one', async () => {
    const { agent } = await signUp();
    await agent
      .post('/api/projects')
      .send(projectInput({ module: 'event' }))
      .expect(400);
    await agent
      .post('/api/projects')
      .send(projectInput({ event: eventInput() }))
      .expect(400);
    await postEvent(agent, 'OLD', eventInput({}, [-5, -3])).expect(400);
    await postEvent(agent, 'NOW', eventInput({}, [-1, 1])).expect(201);
  });

  it('can be deleted, and only events have an event page', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    await agent.delete('/api/projects/LAKE').expect(204);
    await agent.post('/api/projects').send(projectInput()).expect(201);
    await agent.get('/api/projects/WEB/event').expect(404);
    expect((await pool.query('SELECT 1 FROM calendar_events')).rowCount).toBe(0);
  });
});

describe('one active event on Free', () => {
  const refused = /one active event at a time/;

  it('refuses a second one until the first ends, is archived or is deleted', async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    expect((await agent.get('/api/shop').expect(200)).body.plan.activeEvents).toBe(1);
    expect((await postEvent(agent, 'TWO').expect(402)).body.error).toMatch(refused);
    await endEvent('ONE');
    expect((await agent.get('/api/shop').expect(200)).body.plan.activeEvents).toBe(0);
    await postEvent(agent, 'TWO').expect(201);
    await agent.post('/api/projects/TWO/archive').expect(200);
    await postEvent(agent, 'THREE').expect(201);
  });

  it('frees the slot when the event is deleted', async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    await agent.delete('/api/projects/ONE').expect(204);
    await postEvent(agent, 'TWO').expect(201);
  });

  it('checks again when an archived event is restored', async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    await agent.post('/api/projects/ONE/archive').expect(200);
    await postEvent(agent, 'TWO').expect(201);
    expect((await agent.post('/api/projects/ONE/restore').expect(402)).body.error).toMatch(refused);
    await agent.post('/api/projects/TWO/archive').expect(200);
    await agent.post('/api/projects/ONE/restore').expect(200);
  });

  it('restores an event that is over, whatever else is active', async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    await endEvent('ONE');
    await agent.post('/api/projects/ONE/archive').expect(200);
    await postEvent(agent, 'TWO').expect(201);
    await agent.post('/api/projects/ONE/restore').expect(200);
  });

  it('lets only one through when two are created at once', async () => {
    const { agent } = await signUp();
    const results = await Promise.all(['ONE', 'TWO', 'THREE'].map((key) => postEvent(agent, key)));
    expect(results.map((result) => result.status).sort()).toEqual([201, 402, 402]);
  });

  it('allows more from a pack, and any number on Personal', async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    await agent.post('/api/shop/packs').send({ module: 'event', projects: 1 }).expect(201);
    await postEvent(agent, 'TWO').expect(201);
    await postEvent(agent, 'THREE').expect(402);
    await agent.post('/api/projects/TWO/archive').expect(200);
    await agent.post('/api/projects/TWO/restore').expect(200);
    await subscribe(agent, 'personal');
    await postEvent(agent, 'THREE').expect(201);
    await postEvent(agent, 'FOUR').expect(201);
  });
});

describe('changing the details', () => {
  const patch = (agent: Agent, body: Record<string, unknown>, key = 'LAKE') =>
    agent.patch(`/api/projects/${key}/event`).send(body);

  const calendarId = async (agent: Agent) =>
    (
      await agent.get(`/api/calendar/events?from=${dayFromNow(0)}&to=${dayFromNow(300)}`).expect(200)
    ).body.items.find((item: { kind: string }) => item.kind === 'event').id as string;

  it('saves only what was sent', async () => {
    const { agent } = await signUp();
    await createEvent(agent, { event: eventInput({ type: 'hike', location: 'Nahal Amud' }) });
    const { body } = await patch(agent, {
      meetingPoint: 'North car park',
      link: 'https://trails.example/amud',
      distanceKm: 12.5,
      climbM: 430,
      difficulty: 'moderate',
    }).expect(200);
    expect(body.event).toMatchObject({
      location: 'Nahal Amud',
      meetingPoint: 'North car park',
      link: 'https://trails.example/amud',
      distanceKm: 12.5,
      climbM: 430,
      difficulty: 'moderate',
      startsAt: `${dayFromNow(90)}T00:00:00.000Z`,
    });
    expect((await patch(agent, { link: '', climbM: null }).expect(200)).body.event).toMatchObject({
      link: null,
      climbM: null,
      distanceKm: 12.5,
    });
  });

  it('moves open tasks with the date: templates keep their distance, others move as far as the event', async () => {
    const { agent } = await signUp();
    const project = await createEvent(agent);
    const [book, gear, food] = await tasksOf(agent);
    const done = project.statuses.find((status) => status.category === 'done' && status.workflow === 'task')!;
    await agent.patch(`/api/tasks/${book!.id}`).send({ statusId: done.id }).expect(200);
    await agent
      .patch(`/api/tasks/${gear!.id}`)
      .send({ dueDate: dayFromNow(70), startDate: dayFromNow(68) })
      .expect(200);
    await agent
      .post('/api/projects/LAKE/tasks')
      .send({ title: 'Borrow a kayak', dueDate: dayFromNow(80) })
      .expect(201);
    await agent.post('/api/projects/LAKE/tasks').send({ title: 'Someday' }).expect(201);

    const { event } = (
      await patch(agent, {
        startsAt: `${dayFromNow(100)}T00:00:00.000Z`,
        endsAt: `${dayFromNow(105)}T00:00:00.000Z`,
      }).expect(200)
    ).body;
    expect(event.endsAt).toBe(`${dayFromNow(105)}T00:00:00.000Z`);
    expect(await dueByTitle(agent)).toEqual({
      'Book the site and get a permit': dayFromNow(60),
      'Check the gear': dayFromNow(80),
      'Buy the food': dayFromNow(98),
      'Check the weather and the fire rules': dayFromNow(99),
      'Borrow a kayak': dayFromNow(90),
      Someday: null,
    });
    expect((await tasksOf(agent)).find((task) => task.id === gear!.id)!.startDate).toBe(dayFromNow(78));
    const { activity } = (await agent.get(`/api/tasks/${food!.id}/activity`).expect(200)).body;
    expect(JSON.stringify(activity)).toContain(dayFromNow(98));
  });

  it('never makes a task late, and gives it back its distance when the event moves away again', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    const move = (day: number) =>
      patch(agent, {
        startsAt: `${dayFromNow(day)}T00:00:00.000Z`,
        endsAt: `${dayFromNow(day + 1)}T00:00:00.000Z`,
      }).expect(200);
    await move(5);
    expect(await dueByTitle(agent)).toMatchObject({
      'Book the site and get a permit': dayFromNow(0),
      'Check the gear': dayFromNow(0),
      'Buy the food': dayFromNow(3),
    });
    await move(60);
    expect(await dueByTitle(agent)).toMatchObject({
      'Book the site and get a permit': dayFromNow(30),
      'Check the gear': dayFromNow(53),
    });
  });

  it('treats tasks dated in bulk as dated by hand', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    const ids = (await tasksOf(agent)).map((task) => task.id);
    await agent
      .patch('/api/projects/LAKE/tasks/bulk')
      .send({ ids, patch: { dueDate: dayFromNow(40) } })
      .expect(200);
    await patch(agent, {
      startsAt: `${dayFromNow(91)}T00:00:00.000Z`,
      endsAt: `${dayFromNow(92)}T00:00:00.000Z`,
    }).expect(200);
    expect(new Set(Object.values(await dueByTitle(agent)))).toEqual(new Set([dayFromNow(41)]));
  });

  it('moves the tasks when the date changes in the calendar, and keeps them for a longer stay', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    const id = await calendarId(agent);
    await agent
      .patch(`/api/calendar/events/${id}`)
      .send({ endsAt: `${dayFromNow(96)}T00:00:00.000Z` })
      .expect(200);
    expect((await dueByTitle(agent))['Check the gear']).toBe(dayFromNow(83));
    await agent
      .patch(`/api/calendar/events/${id}`)
      .send({ startsAt: `${dayFromNow(92)}T00:00:00.000Z` })
      .expect(200);
    expect((await dueByTitle(agent))['Check the gear']).toBe(dayFromNow(85));
    expect((await eventOf(agent)).startsAt).toBe(`${dayFromNow(92)}T00:00:00.000Z`);
  });

  it('leaves the tasks alone when another event of the project moves', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    const before = await dueByTitle(agent);
    const { event } = (
      await agent
        .post('/api/calendar/events')
        .send({
          title: 'Planning call',
          startsAt: `${dayFromNow(10)}T10:00:00.000Z`,
          endsAt: `${dayFromNow(10)}T11:00:00.000Z`,
          projectKey: 'LAKE',
        })
        .expect(201)
    ).body;
    await agent
      .patch(`/api/calendar/events/${event.id}`)
      .send({ startsAt: `${dayFromNow(12)}T10:00:00.000Z`, endsAt: `${dayFromNow(12)}T11:00:00.000Z` })
      .expect(200);
    expect(await dueByTitle(agent)).toEqual(before);
    await agent.delete(`/api/calendar/events/${event.id}`).expect(204);
  });

  it('keeps the date of a task that moved here from another event', async () => {
    const { agent } = await signUp();
    await subscribe(agent, 'personal');
    await postEvent(agent, 'FROM').expect(201);
    await createEvent(agent, { event: eventInput({}, [30, 31]) });
    const gear = (await tasksOf(agent, 'FROM')).find((task) => task.title === 'Check the gear')!;
    await agent
      .post('/api/projects/FROM/tasks/bulk-move')
      .send({ ids: [gear.id], projectKey: 'LAKE' })
      .expect((response) => expect(response.status).toBeLessThan(300));
    await patch(agent, {
      startsAt: `${dayFromNow(31)}T00:00:00.000Z`,
      endsAt: `${dayFromNow(32)}T00:00:00.000Z`,
    }).expect(200);
    expect((await tasksOf(agent)).find((task) => task.id === gear.id)!.dueDate).toBe(dayFromNow(84));
  });

  it("can't be removed from the calendar while the project exists", async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    const { body } = await agent.delete(`/api/calendar/events/${await calendarId(agent)}`).expect(409);
    expect(body.error).toMatch(/delete the project/i);
  });

  it('checks the order of a date sent alone, and that archived events stay as they are', async () => {
    const { agent } = await signUp();
    await createEvent(agent);
    await patch(agent, { endsAt: `${dayFromNow(80)}T00:00:00.000Z`, allDay: false }).expect(400);
    await agent.post('/api/projects/LAKE/archive').expect(200);
    await patch(agent, { location: 'Elsewhere' }).expect(409);
  });

  it("doesn't bring back a finished event on Free while another is active", async () => {
    const { agent } = await signUp();
    await postEvent(agent, 'ONE').expect(201);
    await endEvent('ONE');
    await postEvent(agent, 'TWO').expect(201);
    const later = { startsAt: `${dayFromNow(20)}T00:00:00.000Z`, endsAt: `${dayFromNow(21)}T00:00:00.000Z` };
    await patch(agent, later, 'ONE').expect(402);
    await patch(agent, { location: 'Same place' }, 'ONE').expect(200);
    await agent.post('/api/projects/TWO/archive').expect(200);
    await patch(agent, later, 'ONE').expect(200);
  });
});

const setupParty = async () => {
  const host = await signUp('Hanna Host');
  const project = await createEvent(host.agent, { event: eventInput({ type: 'meal' }) });
  const join = async (name: string, role: string) => {
    const person = await signUp(name);
    await addMember(host.agent, 'LAKE', person.email, roleId(project, role));
    return person;
  };
  return {
    host,
    project,
    cohost: await join('Carla Co', 'admin'),
    guest: await join('Gil Guest', 'member'),
    other: await join('Ora Other', 'member'),
  };
};

const rsvp = (agent: Agent, body: Record<string, unknown>) =>
  agent.put('/api/projects/LAKE/event/rsvp').send(body);

const addNamed = (agent: Agent, name: string, answer = 'going') =>
  agent.post('/api/projects/LAKE/event/guests').send({ name, rsvp: answer });

const guestNamed = async (agent: Agent, name: string) =>
  (await eventOf(agent)).guests.find((guest) => guest.name === name)!;

describe('who is coming', () => {
  it('lists everyone who joined, and counts who is going with the people they bring', async () => {
    const { host, guest, other } = await setupParty();
    expect((await eventOf(guest.agent)).guests.map(({ name, rsvp: answer }) => [name, answer])).toEqual([
      ['Hanna Host', 'going'],
      ['Carla Co', 'pending'],
      ['Gil Guest', 'pending'],
      ['Ora Other', 'pending'],
    ]);
    const answer = { rsvp: 'going', extra: 2, diet: 'No nuts', needsRide: true };
    const { body } = await rsvp(guest.agent, answer).expect(200);
    expect(body.event.headcount).toBe(4);
    expect(await guestNamed(host.agent, 'Gil Guest')).toMatchObject(answer);
    await rsvp(other.agent, { rsvp: 'maybe', extra: 3 }).expect(200);
    expect((await eventOf(host.agent)).headcount).toBe(4);
    await rsvp(guest.agent, { rsvp: 'pending' }).expect(400);
  });

  it('records people without an account by name, as coming or not', async () => {
    const { host, cohost, guest } = await setupParty();
    await addNamed(host.agent, 'Grandma').expect(201);
    const { body } = await addNamed(cohost.agent, 'Grandpa', 'declined').expect(201);
    expect(body.event.headcount).toBe(2);
    await addNamed(host.agent, 'Uncle', 'maybe').expect(400);
    await addNamed(guest.agent, 'My friend').expect(403);

    const grandpa = await guestNamed(host.agent, 'Grandpa');
    const path = `/api/projects/LAKE/event/guests/${grandpa.id}`;
    await guest.agent.patch(path).send({ rsvp: 'going' }).expect(403);
    await guest.agent.delete(path).expect(403);
    expect((await host.agent.patch(path).send({ rsvp: 'going' }).expect(200)).body.event.headcount).toBe(3);
    await host.agent.patch(path).send({ name: 'Grandpa Joe' }).expect(200);
    expect(await guestNamed(host.agent, 'Grandpa Joe')).toMatchObject({ rsvp: 'going', userId: null });
    expect((await host.agent.delete(path).expect(200)).body.event.headcount).toBe(2);
    await host.agent.delete(path).expect(404);
  });

  it("never answers for someone with an account, or for another event's guests", async () => {
    const { host, guest } = await setupParty();
    const gil = await guestNamed(host.agent, 'Gil Guest');
    await host.agent.patch(`/api/projects/LAKE/event/guests/${gil.id}`).send({ rsvp: 'going' }).expect(404);
    await host.agent.delete(`/api/projects/LAKE/event/guests/${gil.id}`).expect(404);
    await addNamed(host.agent, 'Grandma').expect(201);
    const grandma = await guestNamed(host.agent, 'Grandma');
    await postEvent(guest.agent, 'MINE').expect(201);
    await guest.agent.delete(`/api/projects/MINE/event/guests/${grandma.id}`).expect(404);
  });

  it('takes named people away from a co-host whose role lost the permission', async () => {
    const { host, cohost, project } = await setupParty();
    const role = project.roles.find((item) => item.systemKey === 'admin')!;
    await host.agent
      .patch(`/api/projects/LAKE/roles/${role.id}`)
      .send({ permissions: role.permissions & ~PERMISSIONS['guests.manage'] })
      .expect(200);
    await addNamed(cohost.agent, 'Grandma').expect(403);
    await cohost.agent.patch('/api/projects/LAKE/event').send({ location: 'The garden' }).expect(200);
  });

  it('adds whoever joins by invite, and leaves out AI workers', async () => {
    const { host, project } = await setupParty();
    const { invite } = (
      await host.agent
        .post('/api/projects/LAKE/invites')
        .send({ roleId: roleId(project, 'member') })
        .expect(201)
    ).body;
    const late = await signUp('Lia Late');
    await late.agent.post(`/api/invites/${invite.url.split('/').pop()}/accept`).expect(200);
    expect(await guestNamed(host.agent, 'Lia Late')).toMatchObject({ rsvp: 'pending' });

    const worker = await pool.query<{ id: string }>(
      `INSERT INTO users (name, email, password_hash, agent_owner_id) VALUES ('Worker', 'w@agents.invalid', '', $1) RETURNING id`,
      [host.id],
    );
    await pool.query('INSERT INTO project_members (project_id, user_id, role_id) VALUES ($1, $2, $3)', [
      project.id,
      worker.rows[0]!.id,
      roleId(project, 'member'),
    ]);
    expect((await eventOf(host.agent)).guests).toHaveLength(5);
  });
});

describe('who brings what', () => {
  const dishes = async (agent: Agent) => (await listsOf(agent))[0]!;
  const itemNamed = async (agent: Agent, name: string) =>
    (await dishes(agent)).items.find((item) => item.name === name)!;
  const claimPath = async (agent: Agent, name: string) => {
    const list = await dishes(agent);
    return `/api/projects/LAKE/lists/${list.id}/items/${list.items.find((item) => item.name === name)!.id}/claim`;
  };
  const claim = async (agent: Agent, name: string, body: Record<string, unknown> = {}) =>
    agent.put(await claimPath(agent, name)).send(body);
  const free = async (agent: Agent, name: string) => agent.delete(await claimPath(agent, name));

  it('lets a guest take a slot, say what they bring and link the recipe', async () => {
    const { host, guest } = await setupParty();
    const recipeUrl = 'https://flavor-ai-recipes.base44.app/recipe/12';
    const { status, body } = await claim(guest.agent, 'Starter', { brings: 'Hummus', recipeUrl });
    expect(status).toBe(200);
    expect(body.list.items[0]).toMatchObject({
      name: 'Starter',
      claim: { userId: guest.id, name: 'Gil Guest', brings: 'Hummus', recipeUrl },
    });
    await claim(guest.agent, 'Starter', { brings: 'Tahini' });
    expect((await itemNamed(host.agent, 'Starter')).claim).toMatchObject({
      brings: 'Tahini',
      recipeUrl: null,
    });
    expect((await free(guest.agent, 'Starter')).status).toBe(200);
    expect((await itemNamed(host.agent, 'Starter')).claim).toBeNull();
  });

  it('gives an item to one guest, even when two take it at once', async () => {
    const { host, guest, other } = await setupParty();
    const results = await Promise.all([claim(guest.agent, 'Main'), claim(other.agent, 'Main')]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const winner = (await itemNamed(host.agent, 'Main')).claim!.name;
    expect(results.find((result) => result.status === 409)!.body.error).toBe(`${winner} already brings this`);
  });

  it('lets hosts give items to anyone and free them, and guests only their own', async () => {
    const { host, cohost, guest, other } = await setupParty();
    await addNamed(host.agent, 'Grandma').expect(201);
    const grandma = await guestNamed(host.agent, 'Grandma');
    const gil = await guestNamed(host.agent, 'Gil Guest');
    expect((await claim(cohost.agent, 'Side', { guestId: grandma.id, brings: 'Salad' })).status).toBe(200);
    expect((await itemNamed(guest.agent, 'Side')).claim).toMatchObject({ name: 'Grandma', userId: null });
    expect((await claim(other.agent, 'Main', { guestId: gil.id })).status).toBe(403);
    expect((await free(guest.agent, 'Side')).status).toBe(403);
    expect((await claim(host.agent, 'Side', { guestId: gil.id })).status).toBe(200);
    expect((await itemNamed(guest.agent, 'Side')).claim).toMatchObject({ name: 'Gil Guest', brings: '' });
    expect((await free(host.agent, 'Side')).status).toBe(200);
    expect((await free(host.agent, 'Side')).status).toBe(200);
  });

  it("frees the items of someone who can't come, leaves, or is removed", async () => {
    const { host, guest, other } = await setupParty();
    await addNamed(host.agent, 'Grandma').expect(201);
    const grandma = await guestNamed(host.agent, 'Grandma');
    await claim(guest.agent, 'Starter');
    await claim(other.agent, 'Main');
    await claim(host.agent, 'Side', { guestId: grandma.id });
    await rsvp(guest.agent, { rsvp: 'declined', extra: 2 }).expect(200);
    await other.agent.delete(`/api/projects/LAKE/members/${other.id}`).expect(204);
    await host.agent
      .patch(`/api/projects/LAKE/event/guests/${grandma.id}`)
      .send({ rsvp: 'declined' })
      .expect(200);
    expect((await dishes(host.agent)).items.every((item) => item.claim === null)).toBe(true);
    expect(await guestNamed(host.agent, 'Gil Guest')).toMatchObject({ rsvp: 'declined', extra: 0 });
    expect((await eventOf(host.agent)).guests.map((item) => item.name)).not.toContain('Ora Other');
  });

  it("doesn't let someone who isn't coming bring something", async () => {
    const { guest, host } = await setupParty();
    await rsvp(guest.agent, { rsvp: 'declined' }).expect(200);
    expect((await claim(guest.agent, 'Starter')).status).toBe(409);
    const gil = await guestNamed(host.agent, 'Gil Guest');
    expect((await claim(host.agent, 'Starter', { guestId: gil.id })).status).toBe(409);
  });

  it('keeps guests from changing the plan, except tasks given to them', async () => {
    const { host, guest, project } = await setupParty();
    const list = await dishes(guest.agent);
    const base = '/api/projects/LAKE';
    await guest.agent.post(`${base}/lists/${list.id}/items`).send({ name: 'Cake' }).expect(403);
    await guest.agent.post(`${base}/lists`).send({ name: 'Mine' }).expect(403);
    await guest.agent.patch(`${base}/event`).send({ location: 'My place' }).expect(403);
    await guest.agent.post(`${base}/tasks`).send({ title: 'New' }).expect(403);
    const [first, second] = await tasksOf(host.agent);
    await host.agent.patch(`/api/tasks/${first!.id}`).send({ assigneeId: guest.id }).expect(200);
    const done = project.statuses.find((status) => status.category === 'done' && status.workflow === 'task')!;
    await guest.agent.patch(`/api/tasks/${first!.id}`).send({ statusId: done.id }).expect(200);
    await guest.agent.patch(`/api/tasks/${second!.id}`).send({ statusId: done.id }).expect(403);
    await guest.agent.patch(`/api/tasks/${first!.id}`).send({ title: 'Renamed' }).expect(403);
    await guest.agent.post(`/api/tasks/${second!.id}/comments`).send({ body: 'See you there' }).expect(201);
  });

  it('only works on items of this event, and not on households or archived events', async () => {
    const { host, guest } = await setupParty();
    const path = await claimPath(guest.agent, 'Main');
    await postEvent(guest.agent, 'MINE').expect(201);
    await guest.agent.put(path.replace('LAKE', 'MINE')).send({}).expect(404);
    const outsider = await signUp();
    await outsider.agent.put(path).send({}).expect(404);
    await host.agent.post('/api/projects/LAKE/archive').expect(200);
    await guest.agent.put(path).send({}).expect(409);
    await rsvp(guest.agent, { rsvp: 'going' }).expect(409);

    await subscribe(host.agent, 'personal');
    await createProject(host.agent, { key: 'HOME', module: 'household' });
    const [groceries] = await listsOf(host.agent, 'HOME');
    const { list } = (
      await host.agent
        .post(`/api/projects/HOME/lists/${groceries!.id}/items`)
        .send({ name: 'Milk' })
        .expect(201)
    ).body;
    await host.agent
      .put(`/api/projects/HOME/lists/${groceries!.id}/items/${list.items[0].id}/claim`)
      .send({})
      .expect(404);
  });
});
