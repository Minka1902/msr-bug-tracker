import type { WeatherPlace } from '@msr/shared/schemas/weather';
import { query, queryOne } from '../../db/pool';

const GET_PLACE = 'SELECT weather_place FROM projects WHERE id = $1';
const SET_PLACE = 'UPDATE projects SET weather_place = $2 WHERE id = $1';

export const getWeatherPlace = (projectId: string) =>
  queryOne<{ weather_place: WeatherPlace | null }>(GET_PLACE, [projectId]).then((row) => row!.weather_place);

export const setWeatherPlace = (projectId: string, place: WeatherPlace | null) =>
  query(SET_PLACE, [projectId, place]);
