import { Navigate } from 'react-router';
import type { ProjectKind } from '@msr/shared/enums';
import { useProjectContext } from '../useProjectContext';

const LANDING: Record<ProjectKind, string> = { software: 'board', household: 'home', event: 'event' };

export function ProjectIndexRedirect() {
  const project = useProjectContext();

  return <Navigate to={LANDING[project.kind]} replace />;
}
