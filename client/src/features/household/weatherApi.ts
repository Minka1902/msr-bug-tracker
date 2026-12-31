import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TOWN_SEARCH_MIN, type WeatherPlace } from '@msr/shared/schemas/weather';
import type { Town, Weather } from '@msr/shared/types';
import { api } from '../../lib/api';

const REFRESH_MS = 30 * 60_000;

export const weatherKeys = {
  forecast: (projectKey: string) => ['weather', projectKey.toUpperCase()] as const,
  towns: (name: string) => ['weather-towns', name] as const,
};

const weatherPath = (projectKey: string) => `/projects/${projectKey}/weather`;

export const useWeather = (projectKey: string) =>
  useQuery({
    queryKey: weatherKeys.forecast(projectKey),
    queryFn: () => api<{ weather: Weather | null }>(weatherPath(projectKey)).then((data) => data.weather),
    staleTime: REFRESH_MS,
    refetchInterval: REFRESH_MS,
  });

export const useTownSearch = (projectKey: string, name: string) =>
  useQuery({
    queryKey: weatherKeys.towns(name),
    queryFn: () =>
      api<{ towns: Town[] }>(`${weatherPath(projectKey)}/towns?q=${encodeURIComponent(name)}`).then(
        (data) => data.towns,
      ),
    enabled: name.length >= TOWN_SEARCH_MIN,
    placeholderData: keepPreviousData,
  });

export const useSetWeatherPlace = (projectKey: string) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (place: WeatherPlace | null) =>
      api(`${weatherPath(projectKey)}/place`, { method: 'PUT', body: { place } }),
    onSuccess: () => client.resetQueries({ queryKey: weatherKeys.forecast(projectKey) }),
  });
};
