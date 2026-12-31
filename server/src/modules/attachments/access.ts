import { notFound } from '../../lib/httpError';
import { loadTaskAccess } from '../tasks/access';
import { getAttachment } from './service';

/** The file and the card it is on. A file that isn't on a card yet is only for the person who uploaded it. */
export const loadAttachmentAccess = async (id: string, userId: string) => {
  const file = await getAttachment(id);
  const access = file?.task_id ? await loadTaskAccess(file.task_id, userId) : null;
  if (!file || (file.task_id ? !access : file.uploader_id !== userId)) throw notFound('File not found');
  return { file, access };
};
