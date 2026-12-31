import type { Request, Response } from 'express';
import { ATTACHMENT_RETENTION_DAYS } from '@msr/shared/attachments';
import { HttpError } from '../../lib/httpError';
import { sendStored } from '../../lib/storage';
import type { AttachmentRow } from './service';

export const PURGED_MESSAGE = `Deleted ${ATTACHMENT_RETENTION_DAYS} days after the card was done`;

const INLINE_TYPES = /^(image\/|video\/|application\/pdf$)/;
const PURGED_IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="120" viewBox="0 0 480 120" role="img" aria-label="Image deleted"><rect width="480" height="120" rx="12" fill="#f1f5f9" stroke="#cbd5e1" stroke-dasharray="6 6"/><text x="240" y="54" text-anchor="middle" font-family="system-ui,sans-serif" font-size="18" font-weight="600" fill="#475569">Image deleted</text><text x="240" y="80" text-anchor="middle" font-family="system-ui,sans-serif" font-size="14" fill="#64748b">${PURGED_MESSAGE}</text></svg>`;

export const sendAttachment = async (
  req: Request,
  res: Response,
  file: AttachmentRow,
  { download = false } = {},
) => {
  if (file.purged_at) {
    if (!file.mime.startsWith('image/')) throw new HttpError(410, PURGED_MESSAGE);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.type('svg').send(PURGED_IMAGE);
    return;
  }
  res.setHeader('Content-Type', file.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
  );
  res.setHeader(
    'Content-Disposition',
    `${!download && INLINE_TYPES.test(file.mime) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  );
  await sendStored(req, res, file.storage_key);
};
