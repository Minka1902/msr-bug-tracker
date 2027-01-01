import { DIFFICULTIES, DIFFICULTY_LABELS, EVENT_META, EVENT_TYPES } from '@msr/shared/events';
import { ChoiceGroup } from '../../../components/ui/ChoiceGroup';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { ProjectIcon } from '../../../components/ui/ProjectIcon';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { DateRangeFields } from '../../calendar/components/DateRangeFields';
import type { EventForm } from '../eventForm';

export type EventFieldErrors = Partial<Record<'range' | 'link' | 'distanceKm' | 'climbM', string>>;

interface EventFieldsProps {
  value: EventForm;
  onChange: (value: EventForm) => void;
  errors?: EventFieldErrors;
  pickType?: boolean;
  details?: boolean;
  minDate?: string;
}

const TYPE_CHOICES = EVENT_TYPES.map((value) => ({
  value,
  label: EVENT_META[value].label,
  description: EVENT_META[value].description,
  icon: <ProjectIcon name={EVENT_META[value].icon} />,
}));
const DIFFICULTY_OPTIONS = DIFFICULTIES.map((value) => ({ value, label: DIFFICULTY_LABELS[value] }));

export function EventFields({ value, onChange, errors = {}, pickType, details, minDate }: EventFieldsProps) {
  const set = (patch: Partial<EventForm>) => onChange({ ...value, ...patch });

  const { linkLabel, hasRoute } = EVENT_META[value.type];

  return (
    <div className="flex flex-col gap-4">
      {pickType && (
        <ChoiceGroup
          label="Kind of event"
          columns={2}
          value={value.type}
          onChange={(type) => set({ type })}
          choices={TYPE_CHOICES}
        />
      )}
      <DateRangeFields value={value} onChange={(range) => set(range)} error={errors.range} min={minDate} />
      <Field label="Where" htmlFor="event-where">
        <Input
          id="event-where"
          value={value.location}
          maxLength={300}
          placeholder="Address or name of the place"
          onChange={(event) => set({ location: event.target.value })}
        />
      </Field>
      {details && (
        <Field label="Meeting point" htmlFor="event-meeting-point">
          <Input
            id="event-meeting-point"
            value={value.meetingPoint}
            maxLength={300}
            placeholder="Where everyone meets first"
            onChange={(event) => set({ meetingPoint: event.target.value })}
          />
        </Field>
      )}
      {details && linkLabel && (
        <Field label={linkLabel} htmlFor="event-link" error={errors.link}>
          <Input
            id="event-link"
            type="url"
            value={value.link}
            placeholder="https://"
            invalid={!!errors.link}
            onChange={(event) => set({ link: event.target.value })}
          />
        </Field>
      )}
      {details && hasRoute && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Distance (km)" htmlFor="event-distance" error={errors.distanceKm}>
              <Input
                id="event-distance"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={value.distanceKm}
                invalid={!!errors.distanceKm}
                onChange={(event) => set({ distanceKm: event.target.value })}
              />
            </Field>
            <Field label="Climb (m)" htmlFor="event-climb" error={errors.climbM}>
              <Input
                id="event-climb"
                type="number"
                inputMode="numeric"
                min={0}
                value={value.climbM}
                invalid={!!errors.climbM}
                onChange={(event) => set({ climbM: event.target.value })}
              />
            </Field>
          </div>
          <Field label="Difficulty">
            <SegmentedControl
              label="Difficulty"
              block
              options={DIFFICULTY_OPTIONS}
              value={value.difficulty}
              onChange={(difficulty) => set({ difficulty })}
            />
          </Field>
        </>
      )}
    </div>
  );
}
