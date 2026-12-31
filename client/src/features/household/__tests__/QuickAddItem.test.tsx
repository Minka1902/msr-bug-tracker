import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Tooltip } from 'radix-ui';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickAddItem } from '../components/QuickAddItem';

const HOSE = 'https://a.aliexpress.com/_mKxyz12';

const setup = (readText?: () => Promise<string>) => {
  const user = userEvent.setup();
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: readText && { readText } } }));
  const onAdd = vi.fn();
  render(<QuickAddItem onAdd={onAdd} />, { wrapper: Tooltip.Provider });
  return { user, onAdd };
};

afterEach(() => vi.unstubAllGlobals());

describe('Paste link', () => {
  it.each([
    [HOSE, 'AliExpress item'],
    [`I just found this on AliExpress: US $12.34 | Garden Hose 30m ${HOSE}`, 'Garden Hose 30m'],
  ])('fills in the product copied as %s, ready to add', async (copied, name) => {
    const { user, onAdd } = setup(async () => copied);
    await user.click(screen.getByRole('button', { name: 'Paste link' }));
    await waitFor(() => expect(screen.getByLabelText('Item')).toHaveValue(name));
    expect(screen.getByText('Link from AliExpress')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ name, quantity: '', url: HOSE });
  });

  it('asks for a link when none was copied, and keeps what was typed', async () => {
    const info = vi.spyOn(toast, 'info');
    const { user } = setup(async () => 'buy milk');
    await user.type(screen.getByLabelText('Item'), 'Bread');
    await user.click(screen.getByRole('button', { name: 'Paste link' }));
    await waitFor(() => expect(info).toHaveBeenCalledOnce());
    expect(screen.getByLabelText('Item')).toHaveValue('Bread');
  });

  it('stays quiet when the paste prompt is dismissed', async () => {
    const info = vi.spyOn(toast, 'info').mockClear();
    const { user } = setup(() => Promise.reject(new DOMException('No', 'NotAllowedError')));
    await user.click(screen.getByRole('button', { name: 'Paste link' }));
    expect(screen.getByLabelText('Item')).toHaveValue('');
    expect(info).not.toHaveBeenCalled();
  });

  it('is hidden in browsers that cannot read the clipboard', () => {
    setup();
    expect(screen.queryByRole('button', { name: 'Paste link' })).toBeNull();
  });
});
