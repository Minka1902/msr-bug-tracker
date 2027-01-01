import { ExternalLink, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ShoppingItem } from '@msr/shared/types';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { Checkbox } from '../../../components/ui/Checkbox';
import { IconButton } from '../../../components/ui/IconButton';
import { cn } from '../../../lib/cn';
import { linkLabel } from '../linkLabel';

interface ShoppingListItemProps {
  item: ShoppingItem;
  onToggle: (checked: boolean) => void;
  onRemove?: () => void;
  disabled?: boolean;
  details?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function ShoppingListItem({
  item,
  onToggle,
  onRemove,
  disabled,
  details,
  actions,
  className,
}: ShoppingListItemProps) {
  return (
    <li className={cn('group flex min-h-11 items-center gap-3 px-3 py-1.5', className)}>
      <Checkbox
        checked={item.isChecked}
        onCheckedChange={onToggle}
        disabled={disabled}
        aria-label={item.isChecked ? `Uncheck ${item.name}` : `Check off ${item.name}`}
      />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm', item.isChecked && 'text-subtle line-through')}>
          {item.name}
          {item.quantity && <span className="ml-2 text-xs text-muted">{item.quantity}</span>}
        </p>
        {details}
      </div>
      {item.url && (
        <Button asChild size="icon-sm" variant="ghost">
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open in ${linkLabel(item.url)}`}
          >
            <ExternalLink />
          </a>
        </Button>
      )}
      {item.isChecked && item.checkedBy && (
        <Avatar name={item.checkedBy.name} src={item.checkedBy.avatarUrl} size="xs" />
      )}
      {actions}
      {onRemove && !disabled && (
        <IconButton
          icon={<X />}
          label={`Remove ${item.name}`}
          size="sm"
          onClick={onRemove}
          className="opacity-60 group-hover:opacity-100"
        />
      )}
    </li>
  );
}
