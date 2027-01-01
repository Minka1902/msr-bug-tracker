import { HandHelping, ListChecks } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router';
import { Button } from '../../../components/ui/Button';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { useCurrentUser } from '../../../hooks/useCurrentUser';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { errorMessage } from '../../../lib/api';
import { ChoreCheckRow } from '../../household/components/ChoreCheckRow';
import { useShoppingLists, useUpdateItem } from '../../household/shoppingApi';
import { SectionCard } from '../../insights/components/SectionCard';
import { useProjectContext } from '../../projects/useProjectContext';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { useTaskList } from '../../tasks/api';
import { useTaskPeek } from '../../tasks/useTaskPeek';
import { ClaimableItem } from '../components/ClaimableItem';
import { EventDetailsCard } from '../components/EventDetailsCard';
import { GuestList } from '../components/GuestList';
import { RsvpCard } from '../components/RsvpCard';
import { EVENT_COPY } from '../copy';
import { useEvent } from '../eventApi';

const TWO_COLUMNS = '(min-width: 1024px)';
const TASKS_SHOWN = 6;
const ITEMS_SHOWN = 6;

export function EventPage() {
  const project = useProjectContext();
  const permissions = useProjectPermissions(project);
  const user = useCurrentUser();
  const peek = useTaskPeek();
  const wide = useMediaQuery(TWO_COLUMNS);
  const event = useEvent(project.key);
  const lists = useShoppingLists(project.key);
  const updateItem = useUpdateItem(project.key);
  const tasks = useTaskList({ projectKey: project.key }, { hideDone: 'true', sort: 'due', dir: 'asc' });
  const nextTasks = tasks.data?.pages[0]?.items.slice(0, TASKS_SHOWN) ?? [];
  const needed = (lists.data ?? []).flatMap((list) =>
    list.items.filter((item) => !item.claim && !item.isChecked).map((item) => ({ list, item })),
  );

  if (event.error) return <ErrorState error={event.error} onRetry={event.refetch} />;
  if (event.isPending) return <Skeleton className="h-96 rounded-card" />;

  const me = event.data.guests.find((guest) => guest.userId === user.id);
  const rsvp = me && <RsvpCard projectKey={project.key} guest={me} readOnly={project.isArchived} />;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-5">
        <EventDetailsCard
          projectKey={project.key}
          event={event.data}
          canEdit={permissions.can('project.edit')}
        />
        {!wide && rsvp}
        <SectionCard
          title="Still needed"
          icon={<HandHelping />}
          action={
            <Button asChild size="xs" variant="ghost">
              <Link to={`/p/${project.key}/bring`}>Who brings what</Link>
            </Button>
          }
        >
          {lists.error && <ErrorState error={lists.error} onRetry={lists.refetch} />}
          {lists.isPending && <Skeleton className="h-10" count={3} />}
          {lists.data && !needed.length && (
            <EmptyState compact icon={<HandHelping />} {...EVENT_COPY.nothingLeft} />
          )}
          {needed.length > 0 && (
            <ul className="-mx-3 divide-y divide-border">
              {needed.slice(0, ITEMS_SHOWN).map(({ list, item }) => (
                <ClaimableItem
                  key={item.id}
                  project={project}
                  event={event.data}
                  listId={list.id}
                  item={item}
                  onToggle={(isChecked) =>
                    updateItem.mutate(
                      { listId: list.id, itemId: item.id, patch: { isChecked } },
                      { onError: (error) => toast.error(errorMessage(error)) },
                    )
                  }
                />
              ))}
            </ul>
          )}
          {needed.length > ITEMS_SHOWN && (
            <p className="text-xs text-muted">and {needed.length - ITEMS_SHOWN} more</p>
          )}
        </SectionCard>
        <SectionCard
          title="Next tasks"
          icon={<ListChecks />}
          action={
            <Button asChild size="xs" variant="ghost">
              <Link to={`/p/${project.key}/board`}>All tasks</Link>
            </Button>
          }
        >
          {tasks.error && <ErrorState error={tasks.error} onRetry={tasks.refetch} />}
          {tasks.isPending && <Skeleton className="h-10" count={3} />}
          {tasks.data && !nextTasks.length && (
            <EmptyState compact icon={<ListChecks />} {...EVENT_COPY.nothingToDo} />
          )}
          <div className="flex flex-col gap-0.5">
            {nextTasks.map((task) => (
              <ChoreCheckRow
                key={task.id}
                task={task}
                project={project}
                onOpen={({ identifier }) => peek.open(identifier)}
              />
            ))}
          </div>
        </SectionCard>
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        {wide && rsvp}
        <GuestList project={project} event={event.data} />
      </div>
    </div>
  );
}
