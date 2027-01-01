import { BookOpen, HandHelping, MoreHorizontal, Pencil, Undo2, UserPlus } from 'lucide-react';
import type { ShoppingItem } from '@msr/shared/types';
import { Avatar } from '../../../components/ui/Avatar';
import { Button } from '../../../components/ui/Button';
import { IconButton } from '../../../components/ui/IconButton';
import { Menu } from '../../../components/ui/Menu';
import { ShoppingListItem } from '../../household/components/ShoppingListItem';

interface ClaimItemRowProps {
  item: ShoppingItem;
  myGuestId: string | undefined;
  canClaim: boolean;
  canManage: boolean;
  canEdit: boolean;
  onClaim: () => void;
  onAssign: () => void;
  onRelease: () => void;
  onToggle: (checked: boolean) => void;
  onRemove?: () => void;
}

export function ClaimItemRow({
  item,
  myGuestId,
  canClaim,
  canManage,
  canEdit,
  onClaim,
  onAssign,
  onRelease,
  onToggle,
  onRemove,
}: ClaimItemRowProps) {
  const { claim } = item;
  const mine = !!claim && claim.guestId === myGuestId;

  return (
    <ShoppingListItem
      item={item}
      disabled={!canEdit}
      onToggle={onToggle}
      onRemove={onRemove}
      details={
        claim && (
          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
            <Avatar name={claim.name} src={claim.avatarUrl} size="xs" decorative />
            <span className="max-w-[calc(100%-1.625rem)] break-words">
              {mine ? 'You' : claim.name}
              {claim.brings && ` · ${claim.brings}`}
            </span>
            {claim.recipeUrl && (
              <a
                href={claim.recipeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Recipe for ${claim.brings || item.name}`}
                className="tap-target inline-flex shrink-0 items-center gap-1 font-medium text-accent-text hover:underline"
              >
                <BookOpen className="size-3.5" />
                Recipe
              </a>
            )}
          </div>
        )
      }
      actions={
        <>
          {!claim && canClaim && (
            <Button
              size="sm"
              variant="soft"
              leftIcon={<HandHelping />}
              aria-label={`I'll bring ${item.name}`}
              onClick={onClaim}
            >
              I'll bring it
            </Button>
          )}
          {(canManage || (mine && canClaim)) && (
            <Menu
              trigger={<IconButton icon={<MoreHorizontal />} label={`Options for ${item.name}`} />}
              items={[
                { label: 'Edit what I bring', icon: <Pencil />, hidden: !mine, onSelect: onClaim },
                {
                  label: claim ? 'Give it to someone else' : 'Give it to someone',
                  icon: <UserPlus />,
                  hidden: !canManage,
                  onSelect: onAssign,
                },
                {
                  label: mine ? "I can't bring it" : 'Free it',
                  icon: <Undo2 />,
                  hidden: !claim,
                  onSelect: onRelease,
                },
              ]}
            />
          )}
        </>
      }
    />
  );
}
