import { TaskItem, TaskList } from '@tiptap/extension-list';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code,
  Heading2,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Quote,
  SquareCode,
  Strikethrough,
} from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { toast } from 'sonner';
import { errorMessage } from '../../lib/api';
import { cn } from '../../lib/cn';
import { leaveImage, outsideImages, swapImages, toUploadSource, type CopiedImage } from './editorImages';

export interface UploadedFile {
  url: string;
  name: string;
  mime: string;
}

/** A file, or the web address of an image to copy. */
export type UploadSource = File | string;

interface RichTextEditorProps {
  value: string;
  onChange?: (markdown: string) => void;
  onSave?: (markdown: string) => void;
  onUpload?: (sources: UploadSource[]) => Promise<UploadedFile[]>;
  onSubmit?: () => void;
  placeholder?: string;
  editable?: boolean;
  autoFocus?: boolean;
  minHeight?: number;
  toolbar?: boolean;
  className?: string;
  'aria-label'?: string;
}

const SAFE_IMAGE_SRC = /^(\/(?!\/)|https?:|blob:|data:image\/(png|jpe?g|gif|webp);)/i;

const markdownOf = (editor: Editor) => (editor.isEmpty ? '' : editor.getMarkdown());

const fileMarkdown = (file: UploadedFile) =>
  `${file.mime.startsWith('image/') ? '!' : ''}[${file.name.replace(/[[\]\\]/g, '')}](${file.url})`;

const SafeImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        renderHTML: ({ src }) => ({ src: typeof src === 'string' && SAFE_IMAGE_SRC.test(src) ? src : null }),
      },
    };
  },
});

const TOOLS: {
  label: string;
  icon: ReactNode;
  run: (editor: Editor) => void;
  active?: (editor: Editor) => boolean;
}[] = [
  {
    label: 'Bold',
    icon: <Bold />,
    run: (editor) => editor.chain().focus().toggleBold().run(),
    active: (editor) => editor.isActive('bold'),
  },
  {
    label: 'Italic',
    icon: <Italic />,
    run: (editor) => editor.chain().focus().toggleItalic().run(),
    active: (editor) => editor.isActive('italic'),
  },
  {
    label: 'Strikethrough',
    icon: <Strikethrough />,
    run: (editor) => editor.chain().focus().toggleStrike().run(),
    active: (editor) => editor.isActive('strike'),
  },
  {
    label: 'Inline code',
    icon: <Code />,
    run: (editor) => editor.chain().focus().toggleCode().run(),
    active: (editor) => editor.isActive('code'),
  },
  {
    label: 'Heading',
    icon: <Heading2 />,
    run: (editor) => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    active: (editor) => editor.isActive('heading'),
  },
  {
    label: 'Bullet list',
    icon: <List />,
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
    active: (editor) => editor.isActive('bulletList'),
  },
  {
    label: 'Numbered list',
    icon: <ListOrdered />,
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    active: (editor) => editor.isActive('orderedList'),
  },
  {
    label: 'Checklist',
    icon: <ListChecks />,
    run: (editor) => editor.chain().focus().toggleTaskList().run(),
    active: (editor) => editor.isActive('taskList'),
  },
  {
    label: 'Quote',
    icon: <Quote />,
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
    active: (editor) => editor.isActive('blockquote'),
  },
  {
    label: 'Code block',
    icon: <SquareCode />,
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
    active: (editor) => editor.isActive('codeBlock'),
  },
  {
    label: 'Link',
    icon: <Link2 />,
    run: (editor) => {
      const previous = editor.getAttributes('link').href as string | undefined;
      const href = window.prompt('Link URL', previous ?? 'https://');
      if (href === null) return;
      if (!href) editor.chain().focus().unsetLink().run();
      else editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    },
    active: (editor) => editor.isActive('link'),
  },
];

export function RichTextEditor({
  value,
  onChange,
  onSave,
  onUpload,
  onSubmit,
  placeholder = 'Write something…',
  editable = true,
  autoFocus,
  minHeight = 96,
  toolbar = true,
  className,
  ...aria
}: RichTextEditorProps) {
  const persist = (markdown: string) => {
    if (!callbacks.current.onSave || markdown === lastSaved.current) return;
    lastSaved.current = markdown;
    callbacks.current.onSave(markdown);
  };

  const save = (current: Editor) => {
    if (copying.current) return;
    const markdown = markdownOf(current);
    if (markdown === loaded.current) return;
    loaded.current = markdown;
    persist(markdown);
  };

  const insertFiles = async (editor: Editor, files: File[], position?: number) => {
    if (!uploadRef.current || !files.length) return false;
    try {
      const uploaded = await uploadRef.current(files);
      if (editor.isDestroyed) {
        const files = uploaded.map(fileMarkdown);
        lateFiles.current.push(...files);
        if (!copying.current) persist([lastSaved.current, ...files].filter(Boolean).join('\n\n'));
        return true;
      }
      const content = uploaded.map((file) =>
        file.mime.startsWith('image/')
          ? { type: 'image', attrs: { src: file.url, alt: file.name } }
          : {
              type: 'paragraph',
              content: [
                { type: 'text', text: file.name, marks: [{ type: 'link', attrs: { href: file.url } }] },
              ],
            },
      );
      if (position === undefined) editor.chain().focus().insertContent(content).run();
      else editor.chain().focus().insertContentAt(position, content).run();
      editor.view.dispatch(leaveImage(editor.state));
      save(editor);
    } catch (error) {
      toast.error(errorMessage(error));
    }
    return true;
  };

  const copyImages = async (editor: Editor, sources: string[]) => {
    const upload = uploadRef.current;
    if (!upload || !sources.length) return;
    copying.current += 1;
    const images = await Promise.all(
      sources.map((src) =>
        upload([toUploadSource(src)]).then(
          ([file]) => ({ src, copy: file! }),
          (error: unknown) => {
            if (src.startsWith('data:')) toast.error(errorMessage(error));
            return { src, copy: null };
          },
        ),
      ),
    );
    copying.current -= 1;
    copied.current.push(...images);
    const swap = swapImages(editor.state, copied.current);
    if (!editor.isDestroyed) editor.view.dispatch(swap);
    if (copying.current) return;
    copied.current = [];
    if (editor.isDestroyed)
      persist([editor.markdown!.serialize(swap.doc.toJSON()), ...lateFiles.current].join('\n\n'));
    else save(editor);
  };

  const uploadRef = useRef(onUpload);
  const copying = useRef(0);
  const copied = useRef<CopiedImage[]>([]);
  const lateFiles = useRef<string[]>([]);
  const editableRef = useRef(editable);
  const callbacks = useRef({ onChange, onSave, onSubmit });
  const lastSaved = useRef(value);
  const loaded = useRef<string | null>(null);
  const editor = useEditor({
    editable,
    autofocus: autoFocus ? 'end' : false,
    content: value,
    contentType: 'markdown',
    extensions: [
      StarterKit.configure({ link: { openOnClick: !editable, autolink: true, defaultProtocol: 'https' } }),
      Markdown,
      SafeImage.configure({ allowBase64: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
    ],
    editorProps: {
      attributes: (): Record<string, string> => ({
        class: 'rich-text outline-none',
        ...(editableRef.current
          ? {
              'aria-label': aria['aria-label'] ?? 'Rich text editor',
              role: 'textbox',
              'aria-multiline': 'true',
            }
          : { role: 'none' }),
      }),
      handlePaste: (view, event, slice) => {
        const files = [...(event.clipboardData?.files ?? [])];
        if (!uploadRef.current) return false;
        if (!files.length) {
          queueMicrotask(() => {
            view.dispatch(leaveImage(view.state));
            void copyImages(editorRef.current!, outsideImages(slice));
          });
          return false;
        }
        void insertFiles(editorRef.current!, files);
        return true;
      },
      handleDrop: (view, event, slice, moved) => {
        const files = [...((event as DragEvent).dataTransfer?.files ?? [])];
        if (!uploadRef.current) return false;
        if (!files.length) {
          if (!moved) queueMicrotask(() => copyImages(editorRef.current!, outsideImages(slice)));
          return false;
        }
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertFiles(editorRef.current!, files, position);
        return true;
      },
      handleKeyDown: (_view, event) => {
        if (callbacks.current.onSubmit && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          callbacks.current.onSubmit();
          return true;
        }
        return false;
      },
    },
    onCreate: ({ editor: current }) => {
      loaded.current = markdownOf(current);
    },
    onUpdate: ({ editor: current }) => callbacks.current.onChange?.(markdownOf(current)),
    onBlur: ({ editor: current }) => save(current),
    onDestroy: () => editorRef.current && save(editorRef.current),
  });
  const editorRef = useRef(editor);
  const activeTools = useEditorState({
    editor,
    selector: ({ editor: current }) => (current ? TOOLS.map((tool) => !!tool.active?.(current)) : []),
  });

  useEffect(() => {
    uploadRef.current = onUpload;
    editorRef.current = editor;
    callbacks.current = { onChange, onSave, onSubmit };
  }, [onUpload, editor, onChange, onSave, onSubmit]);

  useEffect(() => {
    if (!editor || editor.isFocused || value === lastSaved.current) return;
    lastSaved.current = value;
    editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
    loaded.current = markdownOf(editor);
  }, [editor, value]);

  useEffect(() => {
    editableRef.current = editable;
    editor?.setEditable(editable);
  }, [editor, editable]);

  return (
    <div
      className={cn(
        'group/editor flex flex-col rounded-control',
        editable &&
          'border border-border bg-surface focus-within:border-accent focus-within:ring-3 focus-within:ring-ring/30',
        className,
      )}
    >
      {editable && toolbar && editor && (
        <div className="flex flex-wrap gap-0.5 border-b border-border px-1.5 py-1">
          {TOOLS.map((tool, index) => (
            <button
              key={tool.label}
              type="button"
              title={tool.label}
              aria-label={tool.label}
              aria-pressed={activeTools?.[index] ?? false}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => tool.run(editor)}
              className="flex size-7 tap-target cursor-pointer items-center justify-center rounded-md text-muted hover:bg-surface-muted hover:text-text aria-pressed:bg-accent-soft aria-pressed:text-accent-text [&_svg]:size-3.5"
            >
              {tool.icon}
            </button>
          ))}
        </div>
      )}
      <EditorContent
        editor={editor}
        style={{ minHeight: editable ? minHeight : undefined }}
        className={cn('text-sm', editable && 'px-3 py-2')}
      />
    </div>
  );
}
