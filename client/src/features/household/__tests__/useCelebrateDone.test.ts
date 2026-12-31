import { act, renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TaskCard } from '@msr/shared/types';
import { useCelebrateDone } from '../hooks/useCelebrateDone';

vi.mock('../../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ name: 'Dana Levi' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));

const chore = (recurrence: unknown = null) => ({ title: 'Feed the fish', recurrence }) as TaskCard;

beforeEach(() => vi.clearAllMocks());

it('thanks you by first name, with Undo, and celebrates only when nothing is left', async () => {
  const undo = vi.fn();
  const countLeft = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0);
  const { result } = renderHook(() => useCelebrateDone(countLeft));
  expect(result.current.parties).toBe(0);

  await act(() => result.current.celebrate(chore(), undo));
  expect(toast.success).toHaveBeenCalledWith('Thank you, Dana! "Feed the fish" is done.', {
    action: { label: 'Undo', onClick: undo },
  });
  expect(result.current.parties).toBe(0);

  await act(() => result.current.celebrate(chore(), undo));
  expect(result.current.parties).toBe(1);
});

it('says that the next one is on the list for a chore that repeats', async () => {
  const { result } = renderHook(() => useCelebrateDone(async () => 1));
  await act(() => result.current.celebrate(chore({ frequency: 'daily' }), vi.fn()));
  expect(toast.success).toHaveBeenCalledWith(
    'Thank you, Dana! The next "Feed the fish" is on the list.',
    expect.anything(),
  );
});
