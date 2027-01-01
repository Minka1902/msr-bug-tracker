import { useProjectContext } from '../../projects/useProjectContext';
import { useProjectPermissions } from '../../projects/useProjectPermissions';
import { ListsView } from '../components/ListsView';
import { ShoppingListItem } from '../components/ShoppingListItem';
import { HOUSEHOLD_COPY } from '../copy';

export function ShoppingPage() {
  const project = useProjectContext();
  const canEdit = useProjectPermissions(project).can('lists.edit');

  return (
    <ListsView
      projectKey={project.key}
      canEdit={canEdit}
      copy={HOUSEHOLD_COPY.shopping}
      renderItem={(item, _list, actions) => (
        <ShoppingListItem key={item.id} item={item} disabled={!canEdit} {...actions} />
      )}
    />
  );
}
