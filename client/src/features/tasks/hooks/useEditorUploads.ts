import { useRef, useState } from 'react';
import type { UploadSource } from '../../../components/ui/RichTextEditor';
import { uploadFiles } from '../collabApi';

/** Uploads for a text that isn't saved yet: collects the files to link to it and tells when one is still on its way. */
export const useEditorUploads = () => {
  const upload = async (sources: UploadSource[]) => {
    const current = draft.current;
    setPending((count) => count + 1);
    try {
      const uploaded = await uploadFiles(sources);
      if (current === draft.current) setAttachmentIds((ids) => [...ids, ...uploaded.map((file) => file.id)]);
      return uploaded;
    } finally {
      if (current === draft.current) setPending((count) => count - 1);
    }
  };

  const reset = () => {
    draft.current += 1;
    setAttachmentIds([]);
    setPending(0);
  };

  const draft = useRef(0);
  const [attachmentIds, setAttachmentIds] = useState<string[]>([]);
  const [pending, setPending] = useState(0);

  return { upload, reset, attachmentIds, uploading: pending > 0 };
};
