import { useState } from 'react';
import { toast } from 'sonner';
import type { TaskCard } from '@msr/shared/types';
import { useCurrentUser } from '../../../hooks/useCurrentUser';
import { thanksFor } from '../copy';

/** Thanks you for each chore you finish. `parties` goes up when that leaves nothing for today. */
export const useCelebrateDone = (countLeft: () => Promise<number>) => {
  const celebrate = async (task: TaskCard, undo: () => void) => {
    toast.success(thanksFor(task, user.name), { action: { label: 'Undo', onClick: undo } });
    if ((await countLeft()) === 0) setParties((count) => count + 1);
  };

  const user = useCurrentUser();
  const [parties, setParties] = useState(0);

  return { parties, celebrate };
};
