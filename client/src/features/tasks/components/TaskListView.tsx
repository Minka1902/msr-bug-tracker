import { ListTodo, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Checkbox } from '../../../components/ui/Checkbox';
import type { TaskType } from '@msr/shared/enums';
import { workflowsFor } from '@msr/shared/modules';
import type { ProjectDetail, TaskCard } from '@msr/shared/types';
import { Button } from '../../../components/ui/Button';
import { DataTable } from '../../../components/ui/DataTable';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ErrorState } from '../../../components/ui/ErrorState';
import { FilterBar } from '../../../components/ui/FilterBar';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import { useShell } from '../../../hooks/useShell';
import { useUrlFilters, type FilterValues } from '../../../hooks/useUrlFilters';
import { ImportExportMenu } from '../../importExport/components/ImportExportMenu';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { useTaskList } from '../api';
import { COLUMN_BY_SORT, SORT_BY_COLUMN, taskColumns } from '../taskColumns';
import { taskFilterDefs } from '../taskFilterDefs';
import { useTaskOptions } from '../useTaskOptions';
import { useTaskPeek } from '../useTaskPeek';
import { useTaskSelection } from '../hooks/useTaskSelection';
import { BulkActionBar } from './BulkActionBar';
import { SelectToggle } from './SelectToggle';
import { TaskRowCard } from './TaskRowCard';
import { TaskSwipeRow } from './TaskSwipeRow';

interface ListEmptyState {
  title: string;
  description?: string;
  actionLabel: string;
  type?: TaskType;
}

interface TaskListViewProps {
  project: ProjectDetail;
  bugsOnly?: boolean;
  onOpen: (task: TaskCard) => void;
  emptyState?: ListEmptyState;
}

const DEFAULTS: FilterValues = { sort: 'updated', dir: 'desc' };
const NO_TASKS: ListEmptyState = { title: 'No tasks yet', actionLabel: 'Add task' };
const NO_BUGS: ListEmptyState = { title: 'No bugs reported', actionLabel: 'Report a bug', type: 'bug' };

export function TaskListView({
  project,
  bugsOnly = false,
  onOpen,
  emptyState = bugsOnly ? NO_BUGS : NO_TASKS,
}: TaskListViewProps) {
  const clearAll = () => {
    setSearch('');
    clear();
  };

  const { filters, update, clear } = useUrlFilters(DEFAULTS);
  const { openQuickCreate } = useShell();
  const peek = useTaskPeek();
  const permissions = useProjectPermissions(project);
  const options = useTaskOptions(project);
  const [search, setSearch] = useState(filters.q ?? '');
  const selection = useTaskSelection();
  const debouncedSearch = useDebouncedValue(search, 250);
  const query = useMemo(() => ({ ...filters, ...(bugsOnly && { type: 'bug' }) }), [filters, bugsOnly]);
  const list = useTaskList({ projectKey: project.key }, query);
  const tasks = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const columns = useMemo(() => taskColumns(project, { bugsOnly }), [project, bugsOnly]);
  const withBugs = workflowsFor(project.module).includes('bug');
  const defs = useMemo(() => taskFilterDefs(options, { bugsOnly, withBugs }), [options, bugsOnly, withBugs]);
  const filtered = Object.keys(filters).length > 2;
  const selected = tasks.filter((task) => selection.ids.has(task.id));

  useEffect(() => {
    if ((filters.q ?? '') !== debouncedSearch) update({ q: debouncedSearch });
  }, [debouncedSearch, filters.q, update]);

  if (list.error) return <ErrorState error={list.error} onRetry={list.refetch} />;

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        defs={defs}
        values={filters}
        onChange={update}
        onClear={clearAll}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: bugsOnly ? 'Search bugs' : 'Search tasks',
        }}
      >
        <ImportExportMenu project={project} filters={query} canImport={permissions.can('task.create')} />
        <SelectToggle selection={selection} label="Select tasks" className="md:hidden" />
      </FilterBar>
      <DataTable
        label={bugsOnly ? 'Bugs' : 'Tasks'}
        rows={tasks}
        columns={columns}
        getRowId={(task) => task.id}
        getRowLabel={(task) => `${task.identifier} ${task.title}`}
        loading={list.isPending}
        activeRowId={tasks.find((task) => task.identifier === peek.identifier)?.id}
        onRowClick={onOpen}
        selected={selection.ids}
        onSelectedChange={selection.set}
        sort={
          filters.sort ? { id: COLUMN_BY_SORT[filters.sort] ?? 'updated', desc: filters.dir !== 'asc' } : null
        }
        onSortChange={(sort) =>
          update({
            sort: sort ? SORT_BY_COLUMN[sort.id]! : 'updated',
            dir: sort ? (sort.desc ? 'desc' : 'asc') : 'desc',
          })
        }
        renderMobile={(task) =>
          selection.selecting ? (
            <div className="flex items-center gap-3 pl-3">
              <Checkbox
                checked={selection.ids.has(task.id)}
                onCheckedChange={() => selection.toggle(task.id)}
                aria-label={`Select ${task.identifier} ${task.title}`}
              />
              <TaskRowCard
                task={task}
                status={project.statuses.find((status) => status.id === task.statusId)}
                onOpen={() => selection.toggle(task.id)}
                className="min-w-0 flex-1"
              />
            </div>
          ) : (
            <TaskSwipeRow task={task}>
              <TaskRowCard
                task={task}
                status={project.statuses.find((status) => status.id === task.statusId)}
                onOpen={onOpen}
              />
            </TaskSwipeRow>
          )
        }
        empty={
          <EmptyState
            icon={<ListTodo />}
            title={filtered ? 'Nothing matches these filters' : emptyState.title}
            description={filtered ? undefined : emptyState.description}
            action={
              permissions.can('task.create') && (
                <Button
                  leftIcon={<Plus />}
                  onClick={() => openQuickCreate({ projectKey: project.key, type: emptyState.type })}
                >
                  {emptyState.actionLabel}
                </Button>
              )
            }
          />
        }
        footer={
          list.hasNextPage && (
            <Button
              variant="secondary"
              className="self-center"
              loading={list.isFetchingNextPage}
              onClick={() => list.fetchNextPage()}
            >
              Load more
            </Button>
          )
        }
      />
      <BulkActionBar project={project} selected={selected} onClear={selection.clear} />
    </div>
  );
}
