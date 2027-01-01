import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClaimInput,
  NamedGuestInput,
  RsvpInput,
  UpdateEventDetailsInput,
  UpdateNamedGuestInput,
} from '@msr/shared/schemas/event';
import type { EventDetail } from '@msr/shared/types';
import { api } from '../../lib/api';
import { calendarKeys } from '../calendar/api';
import { listOf, listsPath, shoppingKeys, useListMutation } from '../household/shoppingApi';
import { SHOP_KEY } from '../shop/api';
import { taskKeys } from '../tasks/api';

interface ItemRef {
  listId: string;
  itemId: string;
}

const REFRESH_MS = 60_000;

const eventKey = (projectKey: string) => ['event', projectKey.toUpperCase()] as const;

const eventPath = (projectKey: string) => `/projects/${projectKey}/event`;

const claimPath = (projectKey: string, { listId, itemId }: ItemRef) =>
  `${listsPath(projectKey)}/${listId}/items/${itemId}/claim`;

export const useEvent = (projectKey: string) =>
  useQuery({
    queryKey: eventKey(projectKey),
    queryFn: () => api<{ event: EventDetail }>(eventPath(projectKey)).then((data) => data.event),
    refetchInterval: REFRESH_MS,
  });

const useEventMutation = <TInput>(
  projectKey: string,
  request: (input: TInput) => Promise<{ event: EventDetail }>,
  affected: readonly (readonly unknown[])[],
) => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: ({ event }) => {
      client.setQueryData(eventKey(projectKey), event);
      return Promise.all(affected.map((queryKey) => client.invalidateQueries({ queryKey })));
    },
  });
};

export const useUpdateEventDetails = (projectKey: string) =>
  useEventMutation(
    projectKey,
    (body: UpdateEventDetailsInput) => api(eventPath(projectKey), { method: 'PATCH', body }),
    [taskKeys.all, calendarKeys.all, SHOP_KEY],
  );

export const useAnswerRsvp = (projectKey: string) =>
  useEventMutation(
    projectKey,
    (body: RsvpInput) => api(`${eventPath(projectKey)}/rsvp`, { method: 'PUT', body }),
    [shoppingKeys.lists(projectKey)],
  );

export const useSaveNamedGuest = (projectKey: string) =>
  useEventMutation(
    projectKey,
    (input: ({ id: string } & UpdateNamedGuestInput) | ({ id?: undefined } & NamedGuestInput)) => {
      const { id, ...body } = input;
      return api(`${eventPath(projectKey)}/guests${id ? `/${id}` : ''}`, {
        method: id ? 'PATCH' : 'POST',
        body,
      });
    },
    [shoppingKeys.lists(projectKey)],
  );

export const useDeleteNamedGuest = (projectKey: string) =>
  useEventMutation(
    projectKey,
    (id: string) => api(`${eventPath(projectKey)}/guests/${id}`, { method: 'DELETE' }),
    [shoppingKeys.lists(projectKey)],
  );

export const useClaimItem = (projectKey: string) =>
  useListMutation(projectKey, ({ listId, itemId, ...body }: ItemRef & ClaimInput) =>
    listOf(api(claimPath(projectKey, { listId, itemId }), { method: 'PUT', body })),
  );

export const useReleaseItem = (projectKey: string) =>
  useListMutation(projectKey, (ref: ItemRef) =>
    listOf(api(claimPath(projectKey, ref), { method: 'DELETE' })),
  );
