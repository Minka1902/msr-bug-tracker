import { MapPin, Search } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { TOWN_SEARCH_MIN, type WeatherPlace } from '@msr/shared/schemas/weather';
import { Button } from '../../../components/ui/Button';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { Skeleton } from '../../../components/ui/Skeleton';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { errorMessage } from '../../../lib/api';
import { useSetWeatherPlace, useTownSearch } from '../weatherApi';

const SEARCH_DELAY_MS = 300;

interface WeatherPlaceDialogProps {
  projectKey: string;
  current: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function WeatherPlaceDialog({ projectKey, current, open, onOpenChange }: WeatherPlaceDialogProps) {
  const changeOpen = (next: boolean) => {
    onOpenChange(next);
    setText('');
  };

  const save = (place: WeatherPlace | null) =>
    setPlace.mutate(place, {
      onSuccess: () => changeOpen(false),
      onError: (error) => toast.error(errorMessage(error)),
    });

  const [text, setText] = useState('');
  const name = useDebouncedValue(text.trim(), SEARCH_DELAY_MS);
  const towns = useTownSearch(projectKey, name);
  const setPlace = useSetWeatherPlace(projectKey);
  const searching = name.length >= TOWN_SEARCH_MIN;

  return (
    <Modal
      open={open}
      onOpenChange={changeOpen}
      size="sm"
      title={current ? 'Change your town' : 'Set your town'}
      description="Everyone in the household sees its weather on the Home page."
      footer={
        current && (
          <Button variant="danger-ghost" disabled={setPlace.isPending} onClick={() => save(null)}>
            Stop showing the weather
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          autoFocus
          type="search"
          aria-label="Town"
          placeholder="Search for your town"
          leftIcon={<Search />}
          value={text}
          maxLength={80}
          onChange={(event) => setText(event.target.value)}
        />
        {searching && towns.isPending && <Skeleton className="h-11" count={3} />}
        {searching && towns.error && <ErrorState compact error={towns.error} onRetry={towns.refetch} />}
        {searching && towns.data?.length === 0 && (
          <p className="text-sm text-muted">
            No town found. Check the spelling, or try a bigger town nearby.
          </p>
        )}
        {searching && !!towns.data?.length && (
          <ul aria-label="Towns" className="flex flex-col gap-1">
            {towns.data.map(({ region, ...town }) => (
              <li key={`${town.latitude},${town.longitude}`}>
                <button
                  type="button"
                  disabled={setPlace.isPending}
                  onClick={() => save(town)}
                  className="tap-size flex w-full cursor-pointer items-center gap-2.5 rounded-control px-2 py-1.5 text-left transition-colors hover:bg-surface-muted disabled:opacity-60"
                >
                  <MapPin className="size-4 shrink-0 text-subtle" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium">{town.name}</span>
                    <span className="truncate text-xs text-muted">{region}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
