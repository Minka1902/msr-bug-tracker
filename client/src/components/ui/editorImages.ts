import type { Node, Slice } from '@tiptap/pm/model';
import { NodeSelection, Selection, type EditorState } from '@tiptap/pm/state';

export interface CopiedImage {
  src: string;
  copy: { url: string } | null;
}

const OUTSIDE_SRC = /^(https?:|data:image\/)/i;

const isOutside = (src: unknown): src is string =>
  typeof src === 'string' && OUTSIDE_SRC.test(src) && !src.startsWith(`${window.location.origin}/`);

/** Addresses of the pasted images that live on another website or inside the pasted text itself. */
export const outsideImages = (slice: Slice) => {
  const found = new Set<string>();
  slice.content.descendants((node) => {
    if (node.type.name === 'image' && isOutside(node.attrs.src)) found.add(node.attrs.src);
  });
  return [...found];
};

export const toUploadSource = (src: string) => {
  if (!src.startsWith('data:')) return src;
  const [header = '', data = ''] = src.split(',');
  const type = header.slice(5).split(';')[0]!;
  const text = header.endsWith(';base64') ? atob(data) : decodeURIComponent(data);
  return new File([Uint8Array.from(text, (char) => char.charCodeAt(0))], `image.${type.split('/')[1]}`, {
    type,
  });
};

/** Points each image to its saved copy. One that couldn't be saved becomes a link, or goes if it had no address. */
export const swapImages = (state: EditorState, images: CopiedImage[]) => {
  const { tr, schema } = state;
  const bySrc = new Map(images.map((image) => [image.src, image]));
  const linkTo = (node: Node) => {
    const { src, alt } = node.attrs as { src: string; alt: string | null };
    return schema.nodes.paragraph!.create(
      null,
      src.startsWith('data:') ? null : schema.text(alt || src, [schema.marks.link!.create({ href: src })]),
    );
  };
  state.doc.descendants((node, position) => {
    const image = node.type.name === 'image' && bySrc.get(node.attrs.src);
    if (!image) return;
    const at = tr.mapping.map(position);
    if (image.copy) tr.setNodeMarkup(at, null, { ...node.attrs, src: image.copy.url });
    else tr.replaceWith(at, at + node.nodeSize, linkTo(node));
  });
  return tr;
};

/** A pasted image stays selected, so the next paste or key would replace it. Moves the cursor to the text after it. */
export const leaveImage = ({ selection, tr }: EditorState) => {
  const next = selection instanceof NodeSelection && Selection.findFrom(selection.$to, 1, true);
  return next ? tr.setSelection(next) : tr;
};
