import { toast } from 'sonner';

export const copyText = async (text: string, label: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error(`Couldn't copy ${label.toLowerCase()}`);
  }
};

export const canReadClipboard = () => !!navigator.clipboard?.readText;

/** The copied text, or null when the person or the browser didn't allow reading it. */
export const readClipboard = () => navigator.clipboard.readText().catch(() => null);
