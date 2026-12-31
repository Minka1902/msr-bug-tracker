import { fireEvent, render, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RichTextEditor, type UploadedFile, type UploadSource } from '../RichTextEditor';

const SHOT: UploadedFile = { url: '/api/attachments/f1', name: 'shot [1].png', mime: 'image/png' };

const pasteImage = async (container: HTMLElement) => {
  await waitFor(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
  const file = new File(['png'], 'shot.png', { type: 'image/png' });
  fireEvent.paste(container.querySelector('.ProseMirror')!, {
    clipboardData: { files: [file], types: ['Files'], getData: () => '' },
  });
};

const pasteHtml = async (container: HTMLElement, html: string) => {
  await waitFor(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
  fireEvent.paste(container.querySelector('.ProseMirror')!, {
    clipboardData: {
      files: [],
      types: ['text/html'],
      getData: (type: string) => (type === 'text/html' ? html : ''),
    },
  });
};

const HOSTILE = [
  '[click me](javascript:alert(1))',
  '<img src="x" onerror="alert(1)">',
  '<script>alert(1)</script>',
  '<a href="javascript:alert(1)">raw link</a>',
  '<iframe src="https://evil.example"></iframe>',
  '![pic](javascript:alert(1))',
].join('\n\n');

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

describe('RichTextEditor', () => {
  it('neutralizes scripts, event handlers and javascript: URLs in stored markdown', async () => {
    const { container } = render(<RichTextEditor value={HOSTILE} editable={false} />);
    await waitFor(() => expect(container.querySelector('.rich-text')).not.toBeNull());
    const html = container.innerHTML;

    expect(container.querySelector('script, iframe')).toBeNull();
    expect(html).not.toMatch(/onerror/i);
    expect(html).not.toMatch(/javascript:/i);
  });

  it('is not exposed as a text box when read-only', async () => {
    const { container } = render(<RichTextEditor value="Hello" editable={false} aria-label="Comment body" />);
    await waitFor(() => expect(container.querySelector('.rich-text')).not.toBeNull());
    expect(container.querySelector('[role="textbox"]')).toBeNull();
  });

  it('saves a pasted image as soon as its upload finishes, without waiting for blur', async () => {
    const onSave = vi.fn();
    const { container } = render(
      <RichTextEditor value="Steps" onSave={onSave} onUpload={async () => [SHOT]} aria-label="Description" />,
    );
    await pasteImage(container);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.stringContaining(`](${SHOT.url})`)));
  });

  it('still saves the image when the editor closed before the upload finished', async () => {
    const onSave = vi.fn();
    let finish!: (files: UploadedFile[]) => void;
    const { container, unmount } = render(
      <RichTextEditor
        value="Steps"
        onSave={onSave}
        onUpload={() => new Promise((resolve) => (finish = resolve))}
        aria-label="Description"
      />,
    );
    await pasteImage(container);
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    finish([SHOT]);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(`Steps\n\n![shot 1.png](${SHOT.url})`));
  });

  it('copies images inside pasted web content, and links to one that cannot be copied', async () => {
    const onSave = vi.fn();
    const onUpload = vi.fn(async ([source]: UploadSource[]) => {
      if (source === 'https://shop.example/gone.png') throw new Error('Gone');
      return [SHOT];
    });
    const { container } = render(
      <RichTextEditor value="" onSave={onSave} onUpload={onUpload} aria-label="Description" />,
    );
    await pasteHtml(
      container,
      `<p>Look</p><img src="https://shop.example/a.png" alt="Lamp"><p>and</p>
       <img src="data:image/png;base64,cG5n"><img src="https://shop.example/gone.png" alt="Gone lamp">`,
    );
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledExactlyOnceWith(
        `Look\n\n![Lamp](${SHOT.url})\n\nand\n\n![](${SHOT.url})\n\n[Gone lamp](https://shop.example/gone.png)\n\n`,
      ),
    );
    const sources = onUpload.mock.calls.map(([[source]]) => source);
    expect(sources).toEqual([
      'https://shop.example/a.png',
      expect.any(File),
      'https://shop.example/gone.png',
    ]);
    expect(sources[1]).toMatchObject({ name: 'image.png', type: 'image/png', size: 3 });
  });

  it('saves pasted web content once its images are copied, even if the editor closed first', async () => {
    const onSave = vi.fn();
    let finish!: (files: UploadedFile[]) => void;
    const { container, unmount } = render(
      <RichTextEditor
        value=""
        onSave={onSave}
        onUpload={() => new Promise((resolve) => (finish = resolve))}
        aria-label="Description"
      />,
    );
    await pasteHtml(container, '<p>Look</p><img src="https://shop.example/a.png" alt="Lamp">');
    await waitFor(() => expect(finish).toBeDefined());
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onSave).not.toHaveBeenCalled();
    finish([SHOT]);
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith(`Look\n\n![Lamp](${SHOT.url})\n\n`));
  });

  it('keeps every photo when the editor closed while several were on their way', async () => {
    const onSave = vi.fn();
    const finish: ((files: UploadedFile[]) => void)[] = [];
    const { container, unmount } = render(
      <RichTextEditor
        value=""
        onSave={onSave}
        onUpload={() => new Promise((resolve) => finish.push(resolve))}
        aria-label="Description"
      />,
    );
    await pasteHtml(container, '<p>One</p><img src="https://shop.example/a.png" alt="Lamp">');
    await pasteHtml(container, '<p>Two</p><img src="https://shop.example/b.png" alt="Chair">');
    await pasteImage(container);
    await waitFor(() => expect(finish).toHaveLength(3));
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    for (const [index, resolve] of finish.entries()) {
      resolve([{ ...SHOT, url: `/api/attachments/f${index}` }]);
      await new Promise((settled) => setTimeout(settled, 10));
    }
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const saved = onSave.mock.lastCall![0];
    [0, 1, 2].forEach((index) => expect(saved).toContain(`](/api/attachments/f${index})`));
    expect(saved).not.toContain('shop.example');
  });

  it('does not save when it closes without an edit', async () => {
    const onSave = vi.fn();
    const { container, unmount } = render(
      <RichTextEditor value={'* one\n* two'} onSave={onSave} aria-label="Description" />,
    );
    await waitFor(() => expect(container.querySelector('.ProseMirror')).not.toBeNull());
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onSave).not.toHaveBeenCalled();
  });
});
