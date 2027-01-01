import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Switch } from '../../../components/ui/Switch';
import { moveStart, type RangeForm } from '../eventRange';

interface DateRangeFieldsProps {
  value: RangeForm;
  onChange: (value: RangeForm) => void;
  error?: string;
  min?: string;
}

export function DateRangeFields({ value, onChange, error, min }: DateRangeFieldsProps) {
  const set = (patch: Partial<RangeForm>) => onChange({ ...value, ...patch });

  return (
    <>
      <Switch
        checked={value.allDay}
        onCheckedChange={(allDay) => set({ allDay })}
        label="All day"
        size="sm"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts">
          <div className="flex gap-2">
            <Input
              type="date"
              aria-label="Start date"
              value={value.startDate}
              min={min}
              onChange={(event) => onChange(moveStart(value, event.target.value, value.startTime))}
            />
            {!value.allDay && (
              <Input
                type="time"
                aria-label="Start time"
                value={value.startTime}
                wrapperClassName="w-36 shrink-0"
                onChange={(event) => onChange(moveStart(value, value.startDate, event.target.value))}
              />
            )}
          </div>
        </Field>
        <Field label="Ends" error={error}>
          <div className="flex gap-2">
            <Input
              type="date"
              aria-label="End date"
              value={value.endDate}
              min={value.startDate}
              invalid={!!error}
              onChange={(event) => set({ endDate: event.target.value })}
            />
            {!value.allDay && (
              <Input
                type="time"
                aria-label="End time"
                value={value.endTime}
                wrapperClassName="w-36 shrink-0"
                invalid={!!error}
                onChange={(event) => set({ endTime: event.target.value })}
              />
            )}
          </div>
        </Field>
      </div>
    </>
  );
}
