import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EventGuest } from '@msr/shared/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RsvpCard } from '../components/RsvpCard';

const answer = vi.hoisted(() => ({ mutate: vi.fn() }));
const guest: EventGuest = {
  id: 'g1',
  userId: 'u1',
  name: 'Gil',
  avatarUrl: null,
  rsvp: 'pending',
  extra: 0,
  diet: '',
  needsRide: false,
};

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);
vi.mock('../eventApi', () => ({ useAnswerRsvp: () => ({ mutate: answer.mutate, isPending: false }) }));

const setup = (overrides: Partial<EventGuest> = {}) => {
  render(<RsvpCard projectKey="LAKE" guest={{ ...guest, ...overrides }} />);
  return userEvent.setup();
};

describe('RsvpCard', () => {
  beforeEach(() => answer.mutate.mockReset());

  it('answers with one tap, and only then asks for the details', async () => {
    const user = setup();
    expect(screen.queryByLabelText('Extra people')).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Going' }));
    expect(answer.mutate).toHaveBeenCalledWith(
      { rsvp: 'going', extra: 0, diet: '', needsRide: false },
      expect.anything(),
    );
  });

  it('saves the details together, without losing the answer', async () => {
    const user = setup({ rsvp: 'maybe', diet: 'Vegan' });
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Extra people'));
    await user.type(screen.getByLabelText('Extra people'), '2');
    await user.click(screen.getByRole('checkbox', { name: 'I need a ride' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(answer.mutate).toHaveBeenCalledWith(
      { rsvp: 'maybe', extra: 2, diet: 'Vegan', needsRide: true },
      expect.anything(),
    );
  });

  it('hides the details from someone who is not coming', () => {
    setup({ rsvp: 'declined' });
    expect(screen.getByRole('radio', { name: "Can't" })).toBeChecked();
    expect(screen.queryByLabelText('Diet or allergies')).not.toBeInTheDocument();
  });
});
