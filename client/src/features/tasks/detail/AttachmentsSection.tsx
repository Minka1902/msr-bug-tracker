import { Download, Hourglass, Paperclip } from 'lucide-react';
import { toast } from 'sonner';
import { ATTACHMENT_RETENTION_DAYS, fileDeletesAt } from '@msr/shared/attachments';
import type { Attachment, TaskDetail } from '@msr/shared/types';
import { Banner } from '../../../components/ui/Banner';
import { Button } from '../../../components/ui/Button';
import { FileDropzone } from '../../../components/ui/FileDropzone';
import { useConfirm } from '../../../hooks/useConfirm';
import { useCurrentUser } from '../../../hooks/useCurrentUser';
import { errorMessage } from '../../../lib/api';
import { formatRelative, formatShortDate } from '../../../lib/dates';
import { downloadUrl } from '../../../lib/download';
import {
  attachmentsDownloadUrl,
  useAttachments,
  useDeleteAttachment,
  useUploadAttachments,
} from '../collabApi';
import { SelectToggle } from '../components/SelectToggle';
import { useTaskSelection } from '../hooks/useTaskSelection';
import { AttachmentTile } from './AttachmentTile';
import { TextSection } from './TextSection';

interface AttachmentsSectionProps {
  task: TaskDetail;
  canUpload: boolean;
  canDeleteAny: boolean;
}

const formatSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function AttachmentsSection({ task, canUpload, canDeleteAny }: AttachmentsSectionProps) {
  const fileNote = (file: Attachment) => {
    if (file.purgedAt) return `Deleted ${formatShortDate(file.purgedAt)}`;
    const size = formatSize(file.size);
    return task.completedAt
      ? `${size} · deleted ${formatShortDate(fileDeletesAt(task.completedAt, file.createdAt))}`
      : `${size} · ${formatRelative(file.createdAt)}`;
  };

  const remove = async (id: string, name: string) => {
    if (await confirm({ title: `Delete ${name}?`, confirmLabel: 'Delete file' }))
      del.mutate(id, { onError: (error) => toast.error(errorMessage(error)) });
  };

  const downloadSelected = () => {
    downloadUrl(attachmentsDownloadUrl(task.id, selected));
    selection.clear();
  };

  const user = useCurrentUser();
  const confirm = useConfirm();
  const attachments = useAttachments(task.id);
  const upload = useUploadAttachments(task.id);
  const del = useDeleteAttachment(task.id);
  const files = attachments.data ?? [];
  const live = files.filter((file) => !file.purgedAt);
  const selection = useTaskSelection();
  const selected = live.map((file) => file.id).filter((id) => selection.ids.has(id));

  if (!canUpload && !files.length) return null;

  return (
    <TextSection
      title="Attachments"
      icon={<Paperclip />}
      action={
        <div className="flex items-center gap-2">
          {live.length > 0 && <span className="text-xs text-muted">{live.length}</span>}
          {live.length > 1 && (
            <>
              {selection.selecting ? (
                <Button
                  size="sm"
                  leftIcon={<Download />}
                  disabled={!selected.length}
                  onClick={downloadSelected}
                >
                  Download ({selected.length})
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Download />}
                  onClick={() => downloadUrl(attachmentsDownloadUrl(task.id))}
                >
                  Download all
                </Button>
              )}
              <SelectToggle selection={selection} label="Select files" />
            </>
          )}
        </div>
      }
    >
      {task.completedAt && live.length > 0 && (
        <Banner tone="warning" icon={<Hourglass />}>
          Files are deleted {ATTACHMENT_RETENTION_DAYS} days after the card is done. Reopen it to keep them.
        </Banner>
      )}
      {files.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {files.map((file) => (
            <AttachmentTile
              key={file.id}
              file={file}
              note={fileNote(file)}
              selecting={selection.selecting}
              selected={selection.ids.has(file.id)}
              onToggle={() => selection.toggle(file.id)}
              onDownload={() => downloadUrl(attachmentsDownloadUrl(task.id, [file.id]))}
              onDelete={
                canDeleteAny || file.uploader.id === user.id ? () => remove(file.id, file.name) : undefined
              }
            />
          ))}
        </div>
      )}
      {canUpload && (
        <FileDropzone
          loading={upload.isPending}
          onFiles={(selected) =>
            upload.mutate(selected, { onError: (error) => toast.error(errorMessage(error)) })
          }
          hint="Drop screenshots, videos, logs or PDFs — or click to browse"
        />
      )}
    </TextSection>
  );
}
