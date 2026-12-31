import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agentFor, createHousehold, createProject, registerUser, resetDb, type Agent } from './helpers';

const HAIFA = { name: 'Haifa', latitude: 32.813, longitude: 34.999 };
const FORECAST = {
  current: { time: '2026-12-31T15:00', interval: 900, temperature_2m: 17.4, weather_code: 61, is_day: 1 },
  daily: {
    time: ['2026-12-31', '2027-01-01'],
    weather_code: [61, 0],
    temperature_2m_max: [18.2, 20.1],
    temperature_2m_min: [11.9, 12.4],
    precipitation_probability_max: [80, null],
  },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const mockService = () => {
  const service = vi.fn(async (_url: string) => json(FORECAST));
  vi.stubGlobal('fetch', service);
  return service;
};

const setup = async () => {
  const agent = agentFor();
  await registerUser(agent);
  const home = await createHousehold(agent);
  return { agent, home, path: `/api/projects/${home.key}/weather` };
};

const setPlace = (agent: Agent, path: string, place: unknown) => agent.put(`${path}/place`).send({ place });

beforeEach(resetDb);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('household weather', () => {
  it('shows nothing until a town is set, then its forecast, and can be removed', async () => {
    const service = mockService();
    const { agent, path } = await setup();
    expect((await agent.get(path).expect(200)).body).toEqual({ weather: null });
    expect(service).not.toHaveBeenCalled();
    await setPlace(agent, path, HAIFA).expect(204);
    expect((await agent.get(path).expect(200)).body.weather).toEqual({
      place: 'Haifa',
      temperature: 17.4,
      code: 61,
      isDay: true,
      days: [
        { date: '2026-12-31', code: 61, high: 18.2, low: 11.9, rainChance: 80 },
        { date: '2027-01-01', code: 0, high: 20.1, low: 12.4, rainChance: null },
      ],
    });
    await setPlace(agent, path, null).expect(204);
    expect((await agent.get(path).expect(200)).body).toEqual({ weather: null });
  });

  it('asks the service once per half hour, and keeps the last forecast when it fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const service = mockService();
    const { agent, path } = await setup();
    await setPlace(agent, path, { ...HAIFA, latitude: 10 }).expect(204);
    await agent.get(path).expect(200);
    await agent.get(path).expect(200);
    expect(service).toHaveBeenCalledTimes(1);

    service.mockImplementation(async () =>
      json({ error: true, reason: 'Daily API request limit exceeded' }, 429),
    );
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect((await agent.get(path).expect(200)).body.weather.temperature).toBe(17.4);
    expect(service).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 6 * 60 * 60_000);
    expect((await agent.get(path).expect(502)).body.error).toMatch(/weather service/i);
  });

  it.each([
    ['is down', () => Promise.reject(new Error('ECONNRESET'))],
    ['changes its answer', async () => json({ current: {} })],
  ])('answers 502 when the service %s', async (_name, answer) => {
    mockService().mockImplementation(answer);
    const { agent, path } = await setup();
    await setPlace(agent, path, { ...HAIFA, latitude: 20 }).expect(204);
    await agent.get(path).expect(502);
  });

  it('searches towns in the language they are typed in', async () => {
    const service = mockService();
    service.mockImplementation(async () =>
      json({ results: [{ id: 1, ...HAIFA, admin1: 'Haifa District', country: 'Israel' }] }),
    );
    const { agent, path } = await setup();
    const search = (q: string) => agent.get(`${path}/towns`).query({ q });
    expect((await search('Haifa').expect(200)).body.towns).toEqual([
      { ...HAIFA, region: 'Haifa District, Israel' },
    ]);
    await search('חיפה').expect(200);
    const asked = service.mock.calls.map(([url]) => new URL(url).searchParams);
    expect(asked.map((params) => [params.get('name'), params.get('language')])).toEqual([
      ['Haifa', 'en'],
      ['חיפה', 'he'],
    ]);
    service.mockImplementation(async () => json({ generationtime_ms: 0.1 }));
    expect((await search('zzqqxx').expect(200)).body.towns).toEqual([]);
    await search('h').expect(400);
  });

  it('lets only people who can edit the household set the town', async () => {
    mockService();
    const { agent, home, path } = await setup();
    const kid = agentFor();
    const { email } = await registerUser(kid);
    const { roles } = (await agent.get(`/api/projects/${home.key}`).expect(200)).body.project;
    const roleId = roles.find((role: { systemKey: string }) => role.systemKey === 'member').id;
    await agent.post(`/api/projects/${home.key}/members`).send({ email, roleId }).expect(201);
    await kid.get(path).expect(200);
    await setPlace(kid, path, HAIFA).expect(403);
    await kid.get(`${path}/towns`).query({ q: 'Haifa' }).expect(403);
    await setPlace(agent, path, { ...HAIFA, latitude: 95 }).expect(400);
    const outsider = agentFor();
    await registerUser(outsider);
    await outsider.get(path).expect(404);
    await createProject(agent, { key: 'SOFT' });
    await agent.get('/api/projects/SOFT/weather').expect(404);
  });
});
