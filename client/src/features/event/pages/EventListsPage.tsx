import { HandHelping } from 'lucide-react';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { ListsView } from '../../household/components/ListsView';
import { useProjectContext } from '../../projects/useProjectContext';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { ClaimableItem } from '../components/ClaimableItem';
import { EVENT_COPY } from '../copy';
import { useEvent } from '../eventApi';

export function EventListsPage() {
  const project = useProjectContext();
  const permissions = useProjectPermissions(project);
  const event = useEvent(project.key);

  if (event.error) return <ErrorState error={event.error} onRetry={event.refetch} />;
  if (event.isPending) return <Skeleton className="h-96 rounded-card" />;

  return (
    <ListsView
      projectKey={project.key}
      canEdit={permissions.can('lists.edit')}
      copy={EVENT_COPY.lists}
      icon={<HandHelping />}
      isOpen={(item) => !item.claim && !item.isChecked}
      renderItem={(item, list, actions) => (
        <ClaimableItem
          key={item.id}
          project={project}
          event={event.data}
          listId={list.id}
          item={item}
          {...actions}
        />
      )}
    />
  );
}
