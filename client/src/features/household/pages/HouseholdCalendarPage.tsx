import { CalendarView } from '../../calendar/components/CalendarView';
import { useProjectContext } from '../../projects/useProjectContext';
import { HOUSEHOLD_COPY } from '../copy';

export function HouseholdCalendarPage() {
  const project = useProjectContext();

  return (
    <CalendarView
      projectKey={project.key}
      lockTarget
      appointments={project.module === 'household'}
      agendaEmptyState={HOUSEHOLD_COPY.nothingPlanned}
      storageKey="msr-household-calendar-mode"
    />
  );
}
