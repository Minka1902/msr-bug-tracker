import { CircleHelp, CircleX, PartyPopper, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { EXTRA_GUESTS_MAX, RSVP_ANSWERS, RSVP_LABELS, type RsvpAnswer } from '@msr/shared/events';
import type { EventGuest } from '@msr/shared/types';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { Field } from '../../../components/ui/Field';
import { Input } from '../../../components/ui/Input';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { errorMessage } from '../../../lib/api';
import { SectionCard } from '../../insights/components/SectionCard';
import { useAnswerRsvp } from '../eventApi';

interface RsvpCardProps {
  projectKey: string;
  guest: EventGuest;
  readOnly?: boolean;
}

const ICONS: Record<RsvpAnswer, typeof PartyPopper> = {
  going: PartyPopper,
  maybe: CircleHelp,
  declined: CircleX,
};
const OPTIONS = RSVP_ANSWERS.map((value) => {
  const Icon = ICONS[value];
  return { value, label: RSVP_LABELS[value], icon: <Icon /> };
});

export function RsvpCard({ projectKey, guest, readOnly }: RsvpCardProps) {
  const save = (rsvp: RsvpAnswer) =>
    answer.mutate(
      {
        rsvp,
        extra: Math.min(EXTRA_GUESTS_MAX, Math.max(0, Math.floor(Number(details.extra) || 0))),
        diet: details.diet.trim(),
        needsRide: details.needsRide,
      },
      {
        onSuccess: () => setDraft(null),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (guest.rsvp !== 'pending') save(guest.rsvp);
  };

  const answer = useAnswerRsvp(projectKey);
  const saved = { extra: String(guest.extra), diet: guest.diet, needsRide: guest.needsRide };
  const [draft, setDraft] = useState<typeof saved | null>(null);
  const details = draft ?? saved;
  const comes = guest.rsvp === 'going' || guest.rsvp === 'maybe';

  return (
    <SectionCard title="Are you coming?" icon={<UserCheck />}>
      <fieldset disabled={readOnly || answer.isPending} className="flex flex-col gap-3">
        <SegmentedControl
          label="Are you coming?"
          block
          options={OPTIONS}
          value={guest.rsvp === 'pending' ? null : guest.rsvp}
          onChange={save}
        />
        {comes && (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
              <Field label="Extra people" htmlFor="rsvp-extra">
                <Input
                  id="rsvp-extra"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={EXTRA_GUESTS_MAX}
                  value={details.extra}
                  onChange={(event) => setDraft({ ...details, extra: event.target.value })}
                />
              </Field>
              <Field label="Diet or allergies" htmlFor="rsvp-diet">
                <Input
                  id="rsvp-diet"
                  value={details.diet}
                  maxLength={300}
                  placeholder="Vegetarian, no nuts"
                  onChange={(event) => setDraft({ ...details, diet: event.target.value })}
                />
              </Field>
            </div>
            <Checkbox
              checked={details.needsRide}
              onCheckedChange={(needsRide) => setDraft({ ...details, needsRide })}
              label="I need a ride"
            />
            {draft && (
              <Button type="submit" size="sm" loading={answer.isPending} className="self-start">
                Save
              </Button>
            )}
          </form>
        )}
      </fieldset>
    </SectionCard>
  );
}
