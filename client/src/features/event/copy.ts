export const EVENT_COPY = {
  lists: {
    noLists: { title: 'No lists yet', description: 'Make a list, and let everyone pick what they bring.' },
    emptyList: { title: 'Nothing on this list', description: 'What people can bring shows up here.' },
    listPlaceholder: 'Shared gear',
    itemPlaceholder: 'Add something to bring',
  },
  nothingLeft: { title: 'Everything is taken', description: 'Someone is bringing every item.' },
  nothingToDo: { title: 'Nothing left to do', description: 'Every task is done.' },
  nothingPlanned: { title: 'Nothing here yet', description: 'The event and its tasks show up here.' },
} as const;
