import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { updateEventDetailsSchema } from '@msr/shared/schemas/event';
import type { EventDetail } from '@msr/shared/types';
import { Banner } from '../../../components/ui/Banner';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { errorMessage } from '../../../lib/api';
import { rangeErrorOf } from '../../calendar/eventRange';
import { useUpdateEventDetails } from '../eventApi';
import { eventFormOf, eventInputOf } from '../eventForm';
import { EventFields, type EventFieldErrors } from './EventFields';

interface EditEventModalProps {
  projectKey: string;
  event: EventDetail;
  onClose: () => void;
}

export function EditEventModal({ projectKey, event, onClose }: EditEventModalProps) {
  const submit = (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    const { type: _type, ...input } = eventInputOf(form) ?? {};
    const parsed = updateEventDetailsSchema.safeParse(input);
    const range = rangeErrorOf(form);
    if (range || !parsed.success) {
      const messages = (parsed.error?.issues ?? []).map((issue) => [issue.path[0], issue.message]);
      return setErrors({ ...Object.fromEntries(messages), range });
    }
    update.mutate(parsed.data, {
      onSuccess: ({ event: saved }) => {
        toast.success(
          saved.startsAt.slice(0, 10) === event.startsAt.slice(0, 10)
            ? 'Event saved'
            : 'Event saved, and its open tasks moved with it',
        );
        onClose();
      },
    });
  };

  const update = useUpdateEventDetails(projectKey);
  const [form, setForm] = useState(() => eventFormOf(event));
  const [errors, setErrors] = useState<EventFieldErrors>({});

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title="Edit event"
      description="When the date changes, open tasks move with it."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-event" loading={update.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form id="edit-event" onSubmit={submit} noValidate className="flex flex-col gap-4">
        {update.error && (
          <Banner tone="danger" icon={<CircleAlert />}>
            {errorMessage(update.error)}
          </Banner>
        )}
        <EventFields
          details
          value={form}
          errors={errors}
          onChange={(next) => {
            setForm(next);
            setErrors({});
          }}
        />
      </form>
    </Modal>
  );
}
