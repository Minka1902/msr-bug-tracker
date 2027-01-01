import { CircleCheck, ListPlus, MoreHorizontal, Pencil, ShoppingCart, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import type { ShoppingItem, ShoppingList } from '@msr/shared/types';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ErrorState } from '../../../components/ui/ErrorState';
import { IconButton } from '../../../components/ui/IconButton';
import { Menu } from '../../../components/ui/Menu';
import { Skeleton } from '../../../components/ui/Skeleton';
import { TextPromptDialog } from '../../../components/ui/TextPromptDialog';
import { useConfirm } from '../../../hooks/useConfirm';
import { errorMessage } from '../../../lib/api';
import { QuickAddItem } from './QuickAddItem';
import {
  useAddItem,
  useClearChecked,
  useCreateList,
  useDeleteList,
  useRemoveItem,
  useRenameList,
  useShoppingLists,
  useUpdateItem,
} from '../shoppingApi';

interface ListCopy {
  noLists: { title: string; description: string };
  emptyList: { title: string; description: string };
  listPlaceholder: string;
  itemPlaceholder?: string;
}

interface ItemActions {
  onToggle: (isChecked: boolean) => void;
  onRemove: () => void;
}

interface ListsViewProps {
  projectKey: string;
  canEdit: boolean;
  copy: ListCopy;
  icon?: ReactNode;
  isOpen?: (item: ShoppingItem) => boolean;
  renderItem: (item: ShoppingItem, list: ShoppingList, actions: ItemActions) => ReactNode;
}

type Prompt = { mode: 'create' } | { mode: 'rename'; listId: string; name: string } | null;

export function ListsView({
  projectKey,
  canEdit,
  copy,
  icon = <ShoppingCart />,
  isOpen = (item) => !item.isChecked,
  renderItem,
}: ListsViewProps) {
  const onError = { onError: (error: Error) => toast.error(errorMessage(error)) };

  const setSelectedId = (listId: string | null) =>
    setSearchParams(
      (params) => {
        if (listId) params.set('list', listId);
        else params.delete('list');
        return params;
      },
      { replace: true },
    );

  const submitPrompt = (name: string) => {
    if (prompt?.mode === 'rename')
      rename.mutate({ listId: prompt.listId, name }, { onSuccess: () => setPrompt(null), ...onError });
    else
      create.mutate(name, {
        onSuccess: (list) => {
          setPrompt(null);
          if (list) setSelectedId(list.id);
        },
        ...onError,
      });
  };

  const removeList = async (listId: string, name: string) => {
    if (
      !(await confirm({
        title: `Delete ${name}?`,
        description: 'All its items are deleted too.',
        confirmLabel: 'Delete list',
      }))
    )
      return;
    remove.mutate(listId, { onSuccess: () => setSelectedId(null), ...onError });
  };

  const confirm = useConfirm();
  const lists = useShoppingLists(projectKey);
  const create = useCreateList(projectKey);
  const rename = useRenameList(projectKey);
  const remove = useDeleteList(projectKey);
  const addItem = useAddItem(projectKey);
  const updateItem = useUpdateItem(projectKey);
  const removeItem = useRemoveItem(projectKey);
  const clearChecked = useClearChecked(projectKey);
  const [searchParams, setSearchParams] = useSearchParams();
  const [prompt, setPrompt] = useState<Prompt>(null);
  const selectedId = searchParams.get('list');
  const list = lists.data?.find((item) => item.id === selectedId) ?? lists.data?.[0];
  const checkedCount = list?.items.filter((item) => item.isChecked).length ?? 0;

  if (lists.error) return <ErrorState error={lists.error} onRetry={lists.refetch} />;
  if (lists.isPending) return <Skeleton className="h-96 rounded-card" />;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5">
        {lists.data.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === list?.id}
            onClick={() => setSelectedId(item.id)}
            className="h-8 cursor-pointer rounded-full border border-border bg-surface px-3.5 text-sm text-muted transition-colors hover:text-text aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-contrast"
          >
            {item.name}
            <span className="ml-1.5 tabular-nums opacity-70">{item.items.filter(isOpen).length}</span>
          </button>
        ))}
        {canEdit && (
          <Button
            size="sm"
            variant="ghost"
            leftIcon={<ListPlus />}
            onClick={() => setPrompt({ mode: 'create' })}
          >
            New list
          </Button>
        )}
      </div>
      {!list ? (
        <Card>
          <EmptyState icon={icon} {...copy.noLists} />
        </Card>
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <h2 className="min-w-0 flex-1 truncate font-semibold">{list.name}</h2>
            {canEdit && checkedCount > 0 && (
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<CircleCheck />}
                loading={clearChecked.isPending}
                onClick={() => clearChecked.mutate(list.id, onError)}
              >
                Clear {checkedCount} checked
              </Button>
            )}
            {canEdit && (
              <Menu
                trigger={<IconButton icon={<MoreHorizontal />} label="List options" />}
                items={[
                  {
                    label: 'Rename',
                    icon: <Pencil />,
                    onSelect: () => setPrompt({ mode: 'rename', listId: list.id, name: list.name }),
                  },
                  {
                    label: 'Delete list',
                    icon: <Trash2 />,
                    danger: true,
                    onSelect: () => removeList(list.id, list.name),
                  },
                ]}
              />
            )}
          </div>
          {canEdit && (
            <div className="border-b border-border p-3">
              <QuickAddItem
                placeholder={copy.itemPlaceholder}
                onAdd={(item) => addItem.mutate({ listId: list.id, ...item }, onError)}
              />
            </div>
          )}
          {list.items.length ? (
            <ul className="divide-y divide-border">
              {list.items.map((item) =>
                renderItem(item, list, {
                  onToggle: (isChecked) =>
                    updateItem.mutate({ listId: list.id, itemId: item.id, patch: { isChecked } }, onError),
                  onRemove: () => removeItem.mutate({ listId: list.id, itemId: item.id }, onError),
                }),
              )}
            </ul>
          ) : (
            <EmptyState icon={icon} {...copy.emptyList} />
          )}
        </Card>
      )}
      <TextPromptDialog
        open={!!prompt}
        onOpenChange={(open) => !open && setPrompt(null)}
        title={prompt?.mode === 'rename' ? 'Rename list' : 'New list'}
        label="List name"
        placeholder={copy.listPlaceholder}
        initialValue={prompt?.mode === 'rename' ? prompt.name : ''}
        confirmLabel={prompt?.mode === 'rename' ? 'Save' : 'Create list'}
        maxLength={60}
        loading={create.isPending || rename.isPending}
        onSubmit={submitPrompt}
      />
    </div>
  );
}
