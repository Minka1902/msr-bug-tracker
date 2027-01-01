import { CarFront, Link2, MoreHorizontal, Pencil, Trash2, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { RSVP_LABELS, type Rsvp } from '@msr/shared/events';
import type { EventDetail, EventGuest, ProjectDetail } from '@msr/shared/types';
import { Avatar } from '../../../components/ui/Avatar';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { IconButton } from '../../../components/ui/IconButton';
import { Menu } from '../../../components/ui/Menu';
import { useConfirm } from '../../../hooks/useConfirm';
import { useShell } from '../../../hooks/useShell';
import { errorMessage } from '../../../lib/api';
import { SectionCard } from '../../insights/components/SectionCard';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { useDeleteNamedGuest } from '../eventApi';
import { NamedGuestDialog } from './NamedGuestDialog';

interface GuestListProps {
  project: ProjectDetail;
  event: EventDetail;
}

const GROUPS: Rsvp[] = ['going', 'maybe', 'pending', 'declined'];

export function GuestList({ project, event }: GuestListProps) {
  const removeGuest = async (guest: EventGuest) => {
    const confirmed = await confirm({
      title: `Remove ${guest.name}?`,
      description: 'Anything they were bringing becomes free again.',
      confirmLabel: 'Remove',
    });
    if (confirmed) remove.mutate(guest.id, { onError: (error) => toast.error(errorMessage(error)) });
  };

  const permissions = useProjectPermissions(project);
  const confirm = useConfirm();
  const { openInvite } = useShell();
  const remove = useDeleteNamedGuest(project.key);
  const [editing, setEditing] = useState<EventGuest | 'new' | null>(null);
  const canManage = permissions.can('guests.manage');
  const groups = GROUPS.map((rsvp) => ({
    rsvp,
    guests: event.guests.filter((guest) => guest.rsvp === rsvp),
  })).filter((group) => group.guests.length);

  return (
    <SectionCard
      title="Guests"
      icon={<Users />}
      action={<Badge tone="success" label={`${event.headcount} coming`} />}
    >
      {groups.map(({ rsvp, guests }) => (
        <section key={rsvp} aria-label={RSVP_LABELS[rsvp]}>
          <h3 className="pb-1 text-xs font-semibold text-muted">{RSVP_LABELS[rsvp]}</h3>
          <ul>
            {guests.map((guest) => (
              <li key={guest.id} className="flex min-h-10 items-center gap-2.5">
                <Avatar name={guest.name} src={guest.avatarUrl} size="sm" decorative />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    {guest.name}
                    {guest.extra > 0 && <span className="ml-1.5 text-muted">+{guest.extra}</span>}
                  </p>
                  {guest.diet && <p className="text-xs break-words text-muted">{guest.diet}</p>}
                </div>
                {guest.needsRide && <Badge size="xs" icon={<CarFront />} label="Needs a ride" />}
                {canManage && !guest.userId && (
                  <Menu
                    trigger={<IconButton icon={<MoreHorizontal />} label={`Options for ${guest.name}`} />}
                    items={[
                      { label: 'Edit', icon: <Pencil />, onSelect: () => setEditing(guest) },
                      { label: 'Remove', icon: <Trash2 />, danger: true, onSelect: () => removeGuest(guest) },
                    ]}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <div className="flex flex-wrap gap-2">
        {permissions.can('project.manage_members') && (
          <Button size="sm" variant="soft" leftIcon={<Link2 />} onClick={() => openInvite(project)}>
            Invite
          </Button>
        )}
        {canManage && (
          <Button size="sm" variant="ghost" leftIcon={<UserPlus />} onClick={() => setEditing('new')}>
            Add without an account
          </Button>
        )}
      </div>
      {editing && (
        <NamedGuestDialog
          projectKey={project.key}
          guest={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </SectionCard>
  );
}
