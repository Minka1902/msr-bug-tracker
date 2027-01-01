import type { ShopState } from '@msr/shared/types';
import { describe, expect, it } from 'vitest';
import { lockedLabel, moduleAccess } from '../moduleAccess';

const shop = (plan: Partial<ShopState['plan']> = {}, packs: ShopState['packs'] = []): ShopState => ({
  plan: {
    tier: 'free',
    startsAt: null,
    expiresAt: null,
    projectsUsed: 0,
    projectsLimit: 3,
    activeEvents: 0,
    ...plan,
  },
  packs,
});

describe('moduleAccess', () => {
  it('opens Event on Free until one is active', () => {
    expect(moduleAccess(shop(), 'event')).toBe('plan');
    expect(moduleAccess(shop({ activeEvents: 1 }), 'event')).toBe('locked');
    expect(moduleAccess(shop({ activeEvents: 1 }), 'software')).toBe('plan');
    expect(moduleAccess(shop({ activeEvents: 1 }, [{ module: 'event', projectsLeft: 2 }]), 'event')).toBe(
      'pack',
    );
    expect(moduleAccess(shop({ tier: 'personal', activeEvents: 9 }), 'event')).toBe('plan');
  });

  it('says why a module is locked', () => {
    expect(lockedLabel(shop({ activeEvents: 1 }), 'event')).toBe('One active at a time');
    expect(lockedLabel(shop(), 'household')).toBe('Needs Personal');
    expect(lockedLabel(shop({ projectsUsed: 3 }), 'software')).toBe('Yearly limit reached');
  });
});
