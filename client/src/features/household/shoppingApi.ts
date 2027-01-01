import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { CreateItemInput, UpdateItemInput } from '@msr/shared/schemas/shopping';
import type { ShoppingList } from '@msr/shared/types';
import { api } from '../../lib/api';

const FALLBACK_REFRESH_MS = 60_000;
const RECONNECT_MS = 5_000;

export const shoppingKeys = {
  lists: (projectKey: string) => ['shopping', projectKey.toUpperCase()] as const,
};

export const listsPath = (projectKey: string) => `/projects/${projectKey}/lists`;

/** Refetches the lists whenever anyone changes them, and after every reconnect. */
const useLiveShopping = (projectKey: string, enabled: boolean) => {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const key = shoppingKeys.lists(projectKey);
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      source = new EventSource(`/api${listsPath(projectKey)}/live`);
      source.onmessage = () => {
        if (!client.isMutating({ mutationKey: key })) void client.invalidateQueries({ queryKey: key });
      };
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED) retry = setTimeout(connect, RECONNECT_MS);
      };
    };
    connect();
    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [client, projectKey, enabled]);
};

export const useShoppingLists = (projectKey: string, live = true, enabled = true) => {
  useLiveShopping(projectKey, live && enabled);
  return useQuery({
    queryKey: shoppingKeys.lists(projectKey),
    queryFn: () => api<{ lists: ShoppingList[] }>(listsPath(projectKey)).then((data) => data.lists),
    refetchInterval: live ? FALLBACK_REFRESH_MS : false,
    enabled,
  });
};

export const useListMutation = <TInput>(
  projectKey: string,
  request: (input: TInput) => Promise<ShoppingList | null>,
  optimistic?: (lists: ShoppingList[], input: TInput) => ShoppingList[],
) => {
  const client = useQueryClient();
  const key = shoppingKeys.lists(projectKey);
  const isLast = () => client.isMutating({ mutationKey: key }) === 1;
  return useMutation({
    mutationKey: key,
    mutationFn: request,
    onMutate: async (input) => {
      if (!optimistic) return;
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<ShoppingList[]>(key, (lists) => lists && optimistic(lists, input));
    },
    onSuccess: (list) =>
      list &&
      isLast() &&
      client.setQueryData<ShoppingList[]>(key, (lists) =>
        lists?.some((item) => item.id === list.id)
          ? lists.map((item) => (item.id === list.id ? list : item))
          : [...(lists ?? []), list],
      ),
    onSettled: () => (isLast() ? client.invalidateQueries({ queryKey: key }) : undefined),
  });
};

export const listOf = (request: Promise<{ list: ShoppingList }>) => request.then((data) => data.list);

export const useCreateList = (projectKey: string) =>
  useListMutation(projectKey, (name: string) =>
    listOf(api(listsPath(projectKey), { method: 'POST', body: { name } })),
  );

export const useRenameList = (projectKey: string) =>
  useListMutation(projectKey, ({ listId, name }: { listId: string; name: string }) =>
    listOf(api(`${listsPath(projectKey)}/${listId}`, { method: 'PATCH', body: { name } })),
  );

export const useDeleteList = (projectKey: string) =>
  useListMutation(
    projectKey,
    (listId: string) => api(`${listsPath(projectKey)}/${listId}`, { method: 'DELETE' }).then(() => null),
    (lists, listId) => lists.filter((list) => list.id !== listId),
  );

export const useAddItem = (projectKey: string) =>
  useListMutation(projectKey, ({ listId, ...body }: CreateItemInput & { listId: string }) =>
    listOf(api(`${listsPath(projectKey)}/${listId}/items`, { method: 'POST', body })),
  );

export const useUpdateItem = (projectKey: string) =>
  useListMutation(
    projectKey,
    ({ listId, itemId, patch }: { listId: string; itemId: string; patch: UpdateItemInput }) =>
      listOf(api(`${listsPath(projectKey)}/${listId}/items/${itemId}`, { method: 'PATCH', body: patch })),
    (lists, { listId, itemId, patch }) =>
      lists.map((list) =>
        list.id === listId
          ? { ...list, items: list.items.map((item) => (item.id === itemId ? { ...item, ...patch } : item)) }
          : list,
      ),
  );

export const useRemoveItem = (projectKey: string) =>
  useListMutation(
    projectKey,
    ({ listId, itemId }: { listId: string; itemId: string }) =>
      listOf(api(`${listsPath(projectKey)}/${listId}/items/${itemId}`, { method: 'DELETE' })),
    (lists, { listId, itemId }) =>
      lists.map((list) =>
        list.id === listId ? { ...list, items: list.items.filter((item) => item.id !== itemId) } : list,
      ),
  );

export const useClearChecked = (projectKey: string) =>
  useListMutation(projectKey, (listId: string) =>
    listOf(api(`${listsPath(projectKey)}/${listId}/clear-checked`, { method: 'POST' })),
  );
