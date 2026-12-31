import { workflowsFor } from '@msr/shared/modules';
import { Banner } from '../../../components/ui/Banner';
import { cn } from '../../../lib/cn';
import { useProjectContext } from '../useProjectContext';
import { WorkflowEditor } from './WorkflowEditor';

export function WorkflowSettings() {
  const project = useProjectContext();
  const workflows = workflowsFor(project.module);

  return (
    <div className="flex flex-col gap-4">
      <Banner tone="info">
        {workflows.includes('bug') &&
          'Tasks, features and improvements use the task workflow; bugs use the bug workflow. '}
        Categories drive progress: anything in a <strong>Done</strong> status counts as completed.
      </Banner>
      <div className={cn('grid gap-4', workflows.length > 1 && 'lg:grid-cols-2')}>
        {workflows.map((workflow) => (
          <WorkflowEditor
            key={workflow}
            projectKey={project.key}
            workflow={workflow}
            statuses={project.statuses.filter((status) => status.workflow === workflow)}
          />
        ))}
      </div>
    </div>
  );
}
