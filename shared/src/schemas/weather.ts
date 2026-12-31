import { z } from 'zod';

export const TOWN_SEARCH_MIN = 2;

export const weatherPlaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const setWeatherPlaceSchema = z.object({ place: weatherPlaceSchema.nullable() });

export const townSearchSchema = z.object({ q: z.string().trim().min(TOWN_SEARCH_MIN).max(80) });

export type WeatherPlace = z.infer<typeof weatherPlaceSchema>;
