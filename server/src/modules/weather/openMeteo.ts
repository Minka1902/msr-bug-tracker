import { z } from 'zod';
import type { Forecast, Town } from '@msr/shared/types';
import type { WeatherPlace } from '@msr/shared/schemas/weather';
import { badGateway } from '../../lib/httpError';
import { logger } from '../../lib/logger';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const SEARCH_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const TIMEOUT_MS = 5_000;
const FRESH_MS = 30 * 60_000;
const USABLE_MS = 6 * 60 * 60_000;
const MAX_CACHED = 1_000;
const FORECAST_FIELDS = {
  current: 'temperature_2m,weather_code,is_day',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  timezone: 'auto',
  forecast_days: '6',
};
const SEARCH_LANGUAGES = [
  [/\p{Script=Hebrew}/u, 'he'],
  [/\p{Script=Arabic}/u, 'ar'],
  [/\p{Script=Cyrillic}/u, 'ru'],
] as const;

const forecastSchema = z
  .object({
    current: z.object({ temperature_2m: z.number(), weather_code: z.number(), is_day: z.number() }),
    daily: z.object({
      time: z.array(z.string()).min(1),
      weather_code: z.array(z.number()),
      temperature_2m_max: z.array(z.number()),
      temperature_2m_min: z.array(z.number()),
      precipitation_probability_max: z.array(z.number().nullable()),
    }),
  })
  .transform(({ current, daily }): Forecast => ({
    temperature: current.temperature_2m,
    code: current.weather_code,
    isDay: current.is_day === 1,
    days: daily.time.map((date, index) => ({
      date,
      code: daily.weather_code[index]!,
      high: daily.temperature_2m_max[index]!,
      low: daily.temperature_2m_min[index]!,
      rainChance: daily.precipitation_probability_max[index] ?? null,
    })),
  }));
const townsSchema = z
  .object({
    results: z
      .array(
        z.object({
          name: z.string(),
          admin1: z.string().optional(),
          country: z.string().optional(),
          latitude: z.number(),
          longitude: z.number(),
        }),
      )
      .default([]),
  })
  .transform(({ results }): Town[] =>
    results.map(({ name, admin1, country, latitude, longitude }) => ({
      name,
      region: [admin1, country].filter(Boolean).join(', '),
      latitude,
      longitude,
    })),
  );

const cache = new Map<string, { forecast: Forecast; at: number }>();

const ask = async <T>(url: string, params: Record<string, string>, schema: z.ZodType<T>) => {
  try {
    const response = await fetch(`${url}?${new URLSearchParams(params)}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}: ${await response.text()}`);
    return schema.parse(await response.json());
  } catch (err) {
    logger.warn({ err }, 'Weather request failed');
    throw badGateway("The weather service isn't answering right now");
  }
};

/** Asks at most every 30 minutes per town, and keeps showing the last forecast for 6 hours if the service fails. */
export const getForecast = async ({ latitude, longitude }: WeatherPlace) => {
  const place = { latitude: latitude.toFixed(2), longitude: longitude.toFixed(2) };
  const key = `${place.latitude},${place.longitude}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < FRESH_MS) return cached.forecast;
  try {
    const forecast = await ask(FORECAST_URL, { ...place, ...FORECAST_FIELDS }, forecastSchema);
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(key, { forecast, at: Date.now() });
    return forecast;
  } catch (err) {
    if (cached && Date.now() - cached.at < USABLE_MS) return cached.forecast;
    throw err;
  }
};

/** The service only matches names in the language it's asked in, so the typed script decides it. */
export const searchTowns = (name: string) =>
  ask(
    SEARCH_URL,
    { name, count: '6', language: SEARCH_LANGUAGES.find(([script]) => script.test(name))?.[1] ?? 'en' },
    townsSchema,
  );
