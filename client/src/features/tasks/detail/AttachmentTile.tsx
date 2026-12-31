import { Download, FileText, FileX, ImageOff, Trash2 } from 'lucide-react';
import type { Attachment } from '@msr/shared/types';
import { Checkbox } from '../../../components/ui/Checkbox';
import { IconButton } from '../../../components/ui/IconButton';
import { cn } from '../../../lib/cn';

interface AttachmentTileProps {
  file: Attachment;
  note: string;
  selecting?: boolean;
  selected?: boolean;
  onToggle?: () => void;
  onDownload?: () => void;
  onDelete?: () => void;
}

const ACTION = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 max-md:opacity-100';

export function AttachmentTile({
  file,
  note,
  selecting,
  selected = false,
  onToggle,
  onDownload,
  onDelete,
}: AttachmentTileProps) {
  const image = file.mime.startsWith('image/');
  const deleted = !!file.purgedAt;
  const Icon = deleted ? (image ? ImageOff : FileX) : FileText;
  const content = (
    <>
      {image && !deleted ? (
        <img src={file.url} alt={file.name} loading="lazy" className="aspect-video w-full object-cover" />
      ) : (
        <span className="flex aspect-video items-center justify-center bg-surface-muted">
          <Icon className="size-8 text-subtle" />
        </span>
      )}
      <span className="flex flex-col px-2 py-1.5">
        <span className={cn('truncate text-xs font-medium', deleted && 'line-through')}>{file.name}</span>
        <span className="text-[11px] text-subtle">{note}</span>
      </span>
    </>
  );

  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-control border border-border bg-surface',
        deleted && 'border-dashed opacity-70',
        selected && 'border-accent ring-2 ring-accent',
      )}
    >
      {deleted ? (
        content
      ) : selecting ? (
        <label className="block cursor-pointer">
          {content}
          <Checkbox
            aria-label={`Select ${file.name}`}
            checked={selected}
            onCheckedChange={() => onToggle?.()}
            className="absolute top-2 left-2"
          />
        </label>
      ) : (
        <a href={file.url} target="_blank" rel="noreferrer" className="block">
          {content}
        </a>
      )}
      {!selecting && (
        <div className="absolute top-1.5 right-1.5 flex gap-1.5">
          {onDownload && !deleted && (
            <IconButton
              icon={<Download />}
              label={`Download ${file.name}`}
              size="xs"
              variant="secondary"
              onClick={onDownload}
              className={ACTION}
            />
          )}
          {onDelete && (
            <IconButton
              icon={<Trash2 />}
              label={`Delete ${file.name}`}
              size="xs"
              variant="secondary"
              onClick={onDelete}
              className={ACTION}
            />
          )}
        </div>
      )}
    </div>
  );
}
