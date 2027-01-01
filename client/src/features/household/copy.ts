import type { TaskCard } from '@msr/shared/types';

export const HOUSEHOLD_COPY = {
  nothingDue: { title: 'Nothing left for today', description: 'Enjoy the rest of your day.' },
  noAppointments: {
    title: 'A quiet two weeks',
    description: 'Doctor, school or vet visits show up here.',
  },
  shopping: {
    noLists: {
      title: "Let's start a shopping list",
      description: 'For groceries, the hardware store or anything else.',
    },
    emptyList: { title: 'You have everything you need', description: 'Add the next thing above.' },
    listPlaceholder: 'Hardware store',
  },
  noPlaces: {
    title: "Your family's address book",
    description: 'Keep the doctor, the school, the plumber and every address your family needs in one place.',
  },
  nothingPlanned: {
    title: 'Nothing planned yet',
    description: 'Family plans, appointments and chores with a date show up here.',
  },
  noTasks: {
    title: 'Nothing on the list',
    description: 'Add a chore and share the work.',
    actionLabel: 'Add a chore',
    type: 'chore',
  },
} as const;

export const thanksFor = (task: TaskCard, userName: string) =>
  `Thank you, ${userName.split(' ')[0]}! ${
    task.recurrence ? `The next "${task.title}" is on the list.` : `"${task.title}" is done.`
  }`;
