import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ItemClaim, ShoppingItem } from '@msr/shared/types';
import { Tooltip } from 'radix-ui';
import { describe, expect, it, vi } from 'vitest';
import { ClaimItemRow } from '../components/ClaimItemRow';

const item: ShoppingItem = {
  id: 'i1',
  name: 'Starter',
  quantity: '',
  url: null,
  isChecked: false,
  checkedBy: null,
  addedBy: null,
  position: 'a0',
  claim: null,
};
const claim: ItemClaim = {
  guestId: 'g2',
  userId: 'u2',
  name: 'Ora',
  avatarUrl: null,
  brings: 'Hummus',
  recipeUrl: 'https://flavor-ai-recipes.base44.app/recipe/12',
};

const setup = (props: Partial<Parameters<typeof ClaimItemRow>[0]> = {}) => {
  const actions = {
    onClaim: vi.fn(),
    onAssign: vi.fn(),
    onRelease: vi.fn(),
    onToggle: vi.fn(),
    onRemove: vi.fn(),
  };
  render(
    <ul>
      <ClaimItemRow
        item={item}
        myGuestId="g1"
        canClaim
        canManage={false}
        canEdit={false}
        {...actions}
        {...props}
      />
    </ul>,
    { wrapper: Tooltip.Provider },
  );
  return { user: userEvent.setup(), ...actions };
};

describe('ClaimItemRow', () => {
  it('offers a free item to everyone who can come', async () => {
    const { user, onClaim } = setup();
    await user.click(screen.getByRole('button', { name: "I'll bring Starter" }));
    expect(onClaim).toHaveBeenCalledOnce();
  });

  it('does not offer it to someone who is not coming', () => {
    setup({ canClaim: false });
    expect(screen.queryByRole('button', { name: "I'll bring Starter" })).not.toBeInTheDocument();
  });

  it("shows who brings what with the recipe, and leaves guests out of others' items", () => {
    setup({ item: { ...item, claim } });
    expect(screen.getByText(/Ora/)).toBeInTheDocument();
    expect(screen.getByText(/Hummus/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Recipe for Hummus' })).toHaveAttribute('href', claim.recipeUrl);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('lets a guest change or drop their own item', async () => {
    const { user, onRelease, onClaim } = setup({ item: { ...item, claim: { ...claim, guestId: 'g1' } } });
    await user.click(screen.getByRole('button', { name: 'Options for Starter' }));
    expect(screen.queryByRole('menuitem', { name: 'Give it to someone else' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: "I can't bring it" }));
    expect(onRelease).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'Options for Starter' }));
    await user.click(screen.getByRole('menuitem', { name: 'Edit what I bring' }));
    expect(onClaim).toHaveBeenCalledOnce();
  });

  it('lets a host give, move and free any item', async () => {
    const { user, onAssign } = setup({ canManage: true, canEdit: true, item: { ...item, claim } });
    await user.click(screen.getByRole('button', { name: 'Options for Starter' }));
    expect(screen.getByRole('menuitem', { name: 'Free it' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Give it to someone else' }));
    expect(onAssign).toHaveBeenCalledOnce();
  });
});
