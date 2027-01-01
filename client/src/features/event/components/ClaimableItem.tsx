import { useState } from 'react';
import { toast } from 'sonner';
import type { ClaimInput } from '@msr/shared/schemas/event';
import type { EventDetail, ProjectDetail, ShoppingItem } from '@msr/shared/types';
import { useCurrentUser } from '../../../hooks/useCurrentUser';
import { errorMessage } from '../../../lib/api';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { useClaimItem, useReleaseItem } from '../eventApi';
import { ClaimDialog } from './ClaimDialog';
import { ClaimItemRow } from './ClaimItemRow';

interface ClaimableItemProps {
  project: ProjectDetail;
  event: EventDetail;
  listId: string;
  item: ShoppingItem;
  onToggle: (checked: boolean) => void;
  onRemove?: () => void;
}

export function ClaimableItem({ project, event, listId, item, onToggle, onRemove }: ClaimableItemProps) {
  const onError = (error: Error) => toast.error(errorMessage(error));

  const save = (input: ClaimInput) =>
    claim.mutate({ listId, itemId: item.id, ...input }, { onSuccess: () => setDialog(null), onError });

  const user = useCurrentUser();
  const permissions = useProjectPermissions(project);
  const claim = useClaimItem(project.key);
  const release = useReleaseItem(project.key);
  const [dialog, setDialog] = useState<'mine' | 'assign' | null>(null);
  const me = event.guests.find((guest) => guest.userId === user.id);
  const withRecipe = event.type === 'meal';

  return (
    <>
      <ClaimItemRow
        item={item}
        myGuestId={me?.id}
        canClaim={!project.isArchived && !!me && me.rsvp !== 'declined'}
        canManage={permissions.can('guests.manage')}
        canEdit={permissions.can('lists.edit')}
        onClaim={() => (withRecipe || item.claim ? setDialog('mine') : save({ brings: '', recipeUrl: null }))}
        onAssign={() => setDialog('assign')}
        onRelease={() => release.mutate({ listId, itemId: item.id }, { onError })}
        onToggle={onToggle}
        onRemove={onRemove}
      />
      {dialog && (
        <ClaimDialog
          item={item}
          guests={dialog === 'assign' ? event.guests.filter((guest) => guest.rsvp !== 'declined') : undefined}
          withRecipe={withRecipe}
          loading={claim.isPending}
          onSubmit={save}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
