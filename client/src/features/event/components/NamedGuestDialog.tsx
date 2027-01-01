import { CircleAlert } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { NamedRsvp } from '@msr/shared/events';
import type { EventGuest } from '@msr/shared/types';
import { Banner } from '../../../components/ui/Banner';
import { Button } from '../../../components/ui/Button';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { errorMessage } from '../../../lib/api';
import { useSaveNamedGuest } from '../eventApi';

interface NamedGuestDialogProps {
  projectKey: string;
  guest?: EventGuest;
  onClose: () => void;
}

const ANSWERS: { value: NamedRsvp; label: string }[] = [
  { value: 'going', label: 'Coming' },
  { value: 'declined', label: 'Not coming' },
];

export function NamedGuestDialog({ projectKey, guest, onClose }: NamedGuestDialogProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) save.mutate({ id: guest?.id, name: name.trim(), rsvp }, { onSuccess: onClose });
  };

  const save = useSaveNamedGuest(projectKey);
  const [name, setName] = useState(guest?.name ?? '');
  const [rsvp, setRsvp] = useState<NamedRsvp>(guest?.rsvp === 'declined' ? 'declined' : 'going');

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="sm"
      title={guest ? `Edit ${guest.name}` : 'Add a person'}
      description="For someone without an account. You answer for them."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="named-guest" loading={save.isPending} disabled={!name.trim()}>
            {guest ? 'Save' : 'Add'}
          </Button>
        </>
      }
    >
      <form id="named-guest" onSubmit={submit} className="flex flex-col gap-4">
        {save.error && (
          <Banner tone="danger" icon={<CircleAlert />}>
            {errorMessage(save.error)}
          </Banner>
        )}
        <Field label="Name" htmlFor="named-guest-name">
          <Input
            id="named-guest-name"
            autoFocus
            value={name}
            maxLength={120}
            placeholder="Grandma"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <SegmentedControl label="Are they coming?" block options={ANSWERS} value={rsvp} onChange={setRsvp} />
      </form>
    </Modal>
  );
}
