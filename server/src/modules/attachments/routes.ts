import { Router, type Request } from 'express';
import { formatIdentifier } from '@msr/shared/identifiers';
import { can } from '@msr/shared/permissions';
import { attachmentFromUrlSchema, downloadAttachmentsSchema } from '@msr/shared/schemas/attachment';
import { config } from '../../config';
import { fetchImage } from '../../lib/fetchImage';
import { HttpError, badRequest, forbidden, notFound } from '../../lib/httpError';
import { ATTACHMENT_TYPES, IMAGE_TYPES, storeUploads, uploadFiles } from '../../lib/upload';
import type { RateLimits } from '../../middleware/rateLimits';
import { assertCanWrite, assertWritable } from '../projects/access';
import { loadTaskAccess } from '../tasks/access';
import { loadAttachmentAccess } from './access';
import { isSigned } from './links';
import { PURGED_MESSAGE, sendAttachment } from './send';
import { deleteAttachment, getAttachment, listAttachments, listTaskFiles, saveAttachments } from './service';
import { sendZip } from './zip';

const MAX_FILES = 10;

const folder = () => `attachments/${new Date().toISOString().slice(0, 7)}`;

const receive = async (req: Request) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('Choose at least one file');
  return storeUploads(files, ATTACHMENT_TYPES, folder());
};

export const createAttachmentsRouter = (limits: RateLimits) => {
  const router = Router();
  const upload = uploadFiles('files', config.maxUploadBytes, MAX_FILES);

  router.post('/attachments', upload, async (req, res) => {
    res.status(201).json({ attachments: await saveAttachments(await receive(req), req.user!.id, null) });
  });

  router.post('/attachments/from-url', limits.imageCopies, async (req, res) => {
    const { url, taskId } = attachmentFromUrlSchema.parse(req.body);
    if (taskId) {
      const access = await loadTaskAccess(taskId, req.user!.id);
      if (!access) throw notFound('Task not found');
      assertCanWrite(access.project, 'attachment.upload');
    }
    const file = await fetchImage(url, config.maxUploadBytes);
    const [stored] = await storeUploads([file], IMAGE_TYPES, folder());
    const [attachment] = await saveAttachments(
      [{ ...stored!, name: file.originalname.slice(0, 255) }],
      req.user!.id,
      taskId ?? null,
    );
    res.status(201).json({ attachment });
  });

  router.post('/tasks/:taskId/attachments', async (req, res, next) => {
    const access = await loadTaskAccess(req.params.taskId, req.user!.id);
    if (!access) throw notFound('Task not found');
    assertCanWrite(access.project, 'attachment.upload');
    req.task = access.task;
    upload(req, res, next);
  });
  router.post('/tasks/:taskId/attachments', async (req, res) => {
    res
      .status(201)
      .json({ attachments: await saveAttachments(await receive(req), req.user!.id, req.task!.id) });
  });

  router.get('/tasks/:taskId/attachments', async (req, res) => {
    if (!(await loadTaskAccess(req.params.taskId, req.user!.id))) throw notFound('Task not found');
    res.json({ attachments: await listAttachments(req.params.taskId) });
  });

  router.get('/tasks/:taskId/attachments/download', async (req, res) => {
    const access = await loadTaskAccess(req.params.taskId, req.user!.id);
    if (!access) throw notFound('Task not found');
    const { ids } = downloadAttachmentsSchema.parse(req.query);
    const files = (await listTaskFiles(access.task.id)).filter((file) => !ids || ids.includes(file.id));
    if (!files.length || (ids && files.length < new Set(ids).size)) throw notFound('File not found');
    const live = files.filter((file) => !file.purged_at);
    if (!live.length) throw new HttpError(410, PURGED_MESSAGE);
    if (live.length === 1) await sendAttachment(req, res, live[0]!, { download: true });
    else await sendZip(res, live, `${formatIdentifier(access.project.key, access.task.number)}-files.zip`);
  });

  router.get('/attachments/:id', async (req, res) => {
    await sendAttachment(req, res, (await loadAttachmentAccess(req.params.id, req.user!.id)).file);
  });

  router.delete('/attachments/:id', async (req, res) => {
    const { file, access } = await loadAttachmentAccess(req.params.id, req.user!.id);
    if (access) {
      assertWritable(access.project);
      if (file.uploader_id !== req.user!.id && !can(access.project.permissions, 'attachment.delete_any'))
        throw forbidden(`Your role (${access.project.roleName}) can't delete others' files`, {
          missing: ['attachment.delete_any'],
        });
    }
    await deleteAttachment(file.id, req.user!.id);
    res.status(204).end();
  });

  return router;
};

export const createFilesRouter = (limits: RateLimits) => {
  const router = Router();

  router.get('/:id', limits.files, async (req, res) => {
    const { id } = req.params as { id: string };
    if (!isSigned(id, req.query.exp, req.query.sig)) throw forbidden('This link has expired');
    const file = await getAttachment(id);
    if (!file) throw notFound('File not found');
    await sendAttachment(req, res, file);
  });

  return router;
};
