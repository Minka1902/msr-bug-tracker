import { format } from 'date-fns';
import { CloudSun, MapPin, Umbrella } from 'lucide-react';
import { useState } from 'react';
import type { ProjectDetail } from '@msr/shared/types';
import { Button } from '../../../components/ui/Button';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { toDate } from '../../../lib/dates';
import { SectionCard } from '../../insights/components/SectionCard';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { useWeather } from '../weatherApi';
import { skyOf } from '../weatherCodes';
import { WeatherPlaceDialog } from './WeatherPlaceDialog';

const SOURCE_URL = 'https://open-meteo.com/';

const degrees = (value: number) => `${Math.round(value) || 0}°`;

interface WeatherCardProps {
  project: ProjectDetail;
}

export function WeatherCard({ project }: WeatherCardProps) {
  const [choosing, setChoosing] = useState(false);
  const { data: weather, error, isPending, refetch } = useWeather(project.key);
  const canEdit = useProjectPermissions(project).can('project.edit');
  const now = weather && skyOf(weather.code, weather.isDay);
  const [today, ...next] = weather?.days ?? [];

  if (weather === null && !canEdit) return null;

  return (
    <SectionCard
      title={weather ? `Weather in ${weather.place}` : 'Weather'}
      icon={<CloudSun />}
      action={
        canEdit &&
        (weather || error) && (
          <Button size="xs" variant="ghost" onClick={() => setChoosing(true)}>
            Change town
          </Button>
        )
      }
    >
      {isPending && <Skeleton className="h-28" />}
      {error && !weather && (
        <ErrorState compact title="No weather right now" error={error} onRetry={refetch} />
      )}
      {weather === null && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted">See the forecast for your town here.</p>
          <Button size="sm" variant="secondary" leftIcon={<MapPin />} onClick={() => setChoosing(true)}>
            Set your town
          </Button>
        </div>
      )}
      {weather && now && today && (
        <>
          <div className="flex items-center gap-3">
            <now.Icon className="size-10 shrink-0 text-accent" aria-hidden />
            <p className="text-3xl font-semibold tabular-nums">{degrees(weather.temperature)}</p>
            <div className="flex flex-col text-xs text-muted">
              <span className="text-sm font-medium text-text">{now.label}</span>
              <span>
                High {degrees(today.high)} · Low {degrees(today.low)}
              </span>
            </div>
            {today.rainChance !== null && (
              <span className="ml-auto flex items-center gap-1 text-xs text-muted">
                <Umbrella className="size-3.5" aria-hidden />
                {today.rainChance}% rain
              </span>
            )}
          </div>
          <ul aria-label="Next days" className="grid grid-cols-5 gap-1 text-center text-xs">
            {next.map((day) => {
              const { Icon, label } = skyOf(day.code);
              return (
                <li key={day.date} className="flex flex-col items-center gap-1 py-1">
                  <span className="text-muted">{format(toDate(day.date), 'EEE')}</span>
                  <Icon className="size-4.5 text-muted" role="img" aria-label={label} />
                  <span className="font-medium tabular-nums">{degrees(day.high)}</span>
                  <span className="text-subtle tabular-nums">{degrees(day.low)}</span>
                </li>
              );
            })}
          </ul>
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="self-end text-[11px] text-subtle hover:underline"
          >
            Weather by Open-Meteo
          </a>
        </>
      )}
      <WeatherPlaceDialog
        projectKey={project.key}
        current={weather?.place ?? null}
        open={choosing}
        onOpenChange={setChoosing}
      />
    </SectionCard>
  );
}
