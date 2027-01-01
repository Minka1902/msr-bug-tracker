import { CalendarView } from '../../calendar/components/CalendarView';
import { EVENT_COPY } from '../../event/copy';
import { useProjectContext } from '../../projects/useProjectContext';
import { HOUSEHOLD_COPY } from '../copy';

export function HouseholdCalendarPage() {
  const project = useProjectContext();
  const household = project.module === 'household';

  return (
    <CalendarView
      projectKey={project.key}
      lockTarget
      appointments={household}
      agendaEmptyState={(household ? HOUSEHOLD_COPY : EVENT_COPY).nothingPlanned}
      storageKey="msr-household-calendar-mode"
    />
  );
}
