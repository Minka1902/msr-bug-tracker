export const EVENT_TYPES = ['meal', 'gathering', 'glamping', 'camping', 'hike'] as const;
export const RSVPS = ['pending', 'going', 'maybe', 'declined'] as const;
export const RSVP_ANSWERS = ['going', 'maybe', 'declined'] as const;
export const NAMED_RSVPS = ['going', 'declined'] as const;
export const DIFFICULTIES = ['easy', 'moderate', 'hard'] as const;
export const EXTRA_GUESTS_MAX = 20;

export type EventType = (typeof EVENT_TYPES)[number];
export type Rsvp = (typeof RSVPS)[number];
export type RsvpAnswer = (typeof RSVP_ANSWERS)[number];
export type NamedRsvp = (typeof NAMED_RSVPS)[number];
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface EventTypeMeta {
  label: string;
  description: string;
  icon: string;
  linkLabel: string | null;
  hasRoute: boolean;
  labels: readonly string[];
  lists: readonly { name: string; items: readonly string[] }[];
  tasks: readonly { title: string; offset: number }[];
}

export const RSVP_LABELS: Record<Rsvp, string> = {
  pending: 'No answer yet',
  going: 'Going',
  maybe: 'Maybe',
  declined: "Can't",
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy',
  moderate: 'Moderate',
  hard: 'Hard',
};

export const EVENT_META: Record<EventType, EventTypeMeta> = {
  meal: {
    label: 'Shared meal',
    description: 'Everyone brings a dish',
    icon: 'utensils',
    linkLabel: null,
    hasRoute: false,
    labels: ['Vegetarian', 'Vegan', 'Gluten-free', 'Nut allergy'],
    lists: [
      { name: 'Dishes', items: ['Starter', 'Main', 'Side', 'Dessert', 'Drinks'] },
      { name: 'Shopping', items: [] },
    ],
    tasks: [
      { title: 'Send the invites', offset: -14 },
      { title: 'Confirm the menu', offset: -3 },
      { title: 'Do the shopping', offset: -1 },
      { title: 'Set the table', offset: 0 },
    ],
  },
  gathering: {
    label: 'Gathering',
    description: 'A party, a birthday or a get-together',
    icon: 'party-popper',
    linkLabel: null,
    hasRoute: false,
    labels: [],
    lists: [{ name: 'Who brings what', items: ['Snacks', 'Drinks', 'Plates and cups', 'Music'] }],
    tasks: [
      { title: 'Pick the venue', offset: -21 },
      { title: 'Send the invites', offset: -14 },
      { title: 'Write the agenda', offset: -3 },
    ],
  },
  glamping: {
    label: 'Glamping',
    description: 'A comfortable stay outdoors',
    icon: 'caravan',
    linkLabel: 'Booking link',
    hasRoute: false,
    labels: [],
    lists: [{ name: 'Who brings what', items: ['Breakfast', 'Dinner', 'Drinks', 'Speaker', 'Games'] }],
    tasks: [
      { title: 'Book the stay', offset: -60 },
      { title: 'Pay the deposit', offset: -45 },
      { title: 'Arrange the rides', offset: -7 },
    ],
  },
  camping: {
    label: 'Camping',
    description: 'Tents, shared gear and food for every day',
    icon: 'tent',
    linkLabel: 'Booking link',
    hasRoute: false,
    labels: ['Gear', 'Food', 'Water'],
    lists: [
      {
        name: 'Shared gear',
        items: ['Tent', 'Camping stove', 'Cooler', 'Lanterns', 'First-aid kit', 'Water containers'],
      },
      { name: 'Food', items: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] },
    ],
    tasks: [
      { title: 'Book the site and get a permit', offset: -30 },
      { title: 'Check the gear', offset: -7 },
      { title: 'Buy the food', offset: -2 },
      { title: 'Check the weather and the fire rules', offset: -1 },
    ],
  },
  hike: {
    label: 'Hike',
    description: 'A trail, a meeting point and who brings what',
    icon: 'mountain',
    linkLabel: 'Trail link',
    hasRoute: true,
    labels: [],
    lists: [
      { name: 'Who brings what', items: ['First-aid kit', 'Trail map', 'Snacks', 'Sunscreen', 'Coffee kit'] },
    ],
    tasks: [
      { title: 'Choose the trail', offset: -14 },
      { title: 'Arrange the car shuttle', offset: -3 },
      { title: 'Check the weather', offset: -1 },
      { title: 'Send the route to a safety contact', offset: 0 },
    ],
  },
};
