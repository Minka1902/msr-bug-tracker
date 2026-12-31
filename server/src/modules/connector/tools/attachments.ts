import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { badRequest, HttpError } from '../../../lib/httpError';
import { readStored } from '../../../lib/storage';
import { loadAttachmentAccess } from '../../attachments/access';
import { signedFileUrl } from '../../attachments/links';
import { PURGED_MESSAGE } from '../../attachments/send';
import { result } from '../format';
import { READ, run, type ToolContext } from '../tool';

const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
const IMAGE_MAX_BYTES = 3_500_000;
const TEXT_MAX_BYTES = 100_000;

const contentOf = async ({
  mime,
  size,
  storage_key,
}: {
  mime: string;
  size: number;
  storage_key: string;
}) => {
  if (mime.startsWith('image/') && size <= IMAGE_MAX_BYTES)
    return [
      { type: 'image' as const, mimeType: mime, data: (await readStored(storage_key)).toString('base64') },
    ];
  if (mime === 'text/plain' && size <= TEXT_MAX_BYTES)
    return [{ type: 'text' as const, text: (await readStored(storage_key)).toString('utf8') }];
  return [];
};

export const registerAttachmentTools = (server: McpServer, { user }: ToolContext) => {
  server.registerTool(
    'get_attachment',
    {
      title: 'Open a file',
      description:
        'Opens a screenshot, photo or file attached to a task or a comment. Images and short text files come back in the answer; every file also gets a download link that works for 1 hour without signing in.',
      inputSchema: {
        id: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .describe(
            'An attachment id from fetch, or an /api/attachments/… link from a description or comment',
          ),
      },
      annotations: READ,
    },
    run(
      async ({ id }, projects) => {
        const fileId = ID.exec(id)?.[0];
        if (!fileId) throw badRequest('Pass an attachment id from fetch, or an /api/attachments/… link');
        const { file, access } = await loadAttachmentAccess(fileId, user.id);
        if (access) projects.add(access.project.key);
        if (file.purged_at) throw new HttpError(410, `${file.name}: ${PURGED_MESSAGE}`);
        const size = Number(file.size);
        return {
          file: { id: file.id, name: file.name, mime: file.mime, size, downloadUrl: signedFileUrl(file.id) },
          content: await contentOf({ ...file, size }),
        };
      },
      ({ file, content }) => ({ content: [...result(file).content, ...content] }),
    ),
  );
};
