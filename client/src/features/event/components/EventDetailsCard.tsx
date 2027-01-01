import { differenceInCalendarDays } from 'date-fns';
import { CalendarDays, Flag, Link2, MapPin, Mountain, Navigation, Pencil } from 'lucide-react';
import { useState } from 'react';
import { DIFFICULTY_LABELS, EVENT_META } from '@msr/shared/events';
import type { EventDetail } from '@msr/shared/types';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { LinkButton } from '../../../components/ui/LinkButton';
import { ProjectIcon } from '../../../components/ui/ProjectIcon';
import { formatWhen, itemEnd, itemStart } from '../../calendar/calendarDates';
import { placeLinks } from '../../household/placeLinks';
import { SectionCard } from '../../insights/components/SectionCard';
import { EditEventModal } from './EditEventModal';

interface EventDetailsCardProps {
  projectKey: string;
  event: EventDetail;
  canEdit: boolean;
}

const countdownOf = (event: EventDetail) => {
  const now = new Date();
  if (itemEnd(event) <= now) return 'This event is over';
  const days = differenceInCalendarDays(itemStart(event), now);
  if (days > 1) return `In ${days} days`;
  if (days === 1) return 'Tomorrow';
  return days === 0 ? 'Today' : 'Happening now';
};

const routeOf = ({ distanceKm, climbM, difficulty }: EventDetail) =>
  [
    distanceKm !== null && `${distanceKm} km`,
    climbM !== null && `${climbM} m climb`,
    difficulty && DIFFICULTY_LABELS[difficulty],
  ]
    .filter(Boolean)
    .join(' · ');

export function EventDetailsCard({ projectKey, event, canEdit }: EventDetailsCardProps) {
  const [editing, setEditing] = useState(false);
  const meta = EVENT_META[event.type];
  const maps = placeLinks({ address: event.location, city: '', phone: '', email: '' });
  const route = routeOf(event);

  return (
    <SectionCard
      title={meta.label}
      icon={<ProjectIcon name={meta.icon} />}
      action={
        canEdit && (
          <Button size="xs" variant="ghost" leftIcon={<Pencil />} onClick={() => setEditing(true)}>
            Edit
          </Button>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 font-semibold">
          <CalendarDays className="size-4 shrink-0 text-muted" aria-hidden />
          {formatWhen(event)}
        </p>
        <Badge tone="accent" label={countdownOf(event)} />
      </div>
      {event.location && (
        <p className="flex items-start gap-2 text-sm">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 break-words">{event.location}</span>
        </p>
      )}
      {event.meetingPoint && (
        <p className="flex items-start gap-2 text-sm">
          <Flag className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 break-words">Meeting point: {event.meetingPoint}</span>
        </p>
      )}
      {route && (
        <p className="flex items-center gap-2 text-sm">
          <Mountain className="size-4 shrink-0 text-muted" aria-hidden />
          {route}
        </p>
      )}
      {(maps.google || event.link) && (
        <div className="flex flex-wrap gap-1.5">
          {maps.google && (
            <LinkButton href={maps.google} aria-label="Open in Google Maps" leftIcon={<MapPin />}>
              Maps
            </LinkButton>
          )}
          {maps.waze && (
            <LinkButton href={maps.waze} aria-label="Open in Waze" leftIcon={<Navigation />}>
              Waze
            </LinkButton>
          )}
          {event.link && meta.linkLabel && (
            <LinkButton href={event.link} leftIcon={<Link2 />}>
              {meta.linkLabel}
            </LinkButton>
          )}
        </div>
      )}
      {editing && <EditEventModal projectKey={projectKey} event={event} onClose={() => setEditing(false)} />}
    </SectionCard>
  );
}
