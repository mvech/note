import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type ReactElement } from 'react';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';

type Health = {
  status: string;
  service: string;
};

type Entry = {
  id: string;
  title: string;
  filename: string;
  relativePath: string;
  folder: string;
  updatedAt: string;
};

type EntryDetail = Entry & {
  content: string;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

function renderMarkdown(markdown: string) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const nodes: ReactElement[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      index += 1;
      const codeLines: string[] = [];
      while (index < lines.length && !lines[index].trim().startsWith('```')) {
        codeLines.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      nodes.push(
        <pre key={`code-${index}`} className="md-code">
          <code data-language={language || undefined}>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      if (level === 1) nodes.push(<h1 key={`h1-${index}`}>{text}</h1>);
      if (level === 2) nodes.push(<h2 key={`h2-${index}`}>{text}</h2>);
      if (level === 3) nodes.push(<h3 key={`h3-${index}`}>{text}</h3>);
      if (level === 4) nodes.push(<h4 key={`h4-${index}`}>{text}</h4>);
      if (level === 5) nodes.push(<h5 key={`h5-${index}`}>{text}</h5>);
      if (level === 6) nodes.push(<h6 key={`h6-${index}`}>{text}</h6>);
      index += 1;
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const items: string[] = [];
      while (index < lines.length) {
        const itemLine = lines[index].trim();
        if (itemLine.startsWith('- ') || itemLine.startsWith('* ')) {
          items.push(itemLine.slice(2));
          index += 1;
          continue;
        }
        break;
      }
      nodes.push(
        <ul key={`ul-${index}`} className="md-list">
          {items.map((item, itemIndex) => (
            <li key={`li-${index}-${itemIndex}`}>{item}</li>
          ))}
        </ul>
      );
      continue;
    }

    const paragraph: string[] = [trimmed];
    index += 1;
    while (index < lines.length) {
      const next = lines[index].trim();
      if (!next || /^#{1,6}\s+/.test(next) || next.startsWith('- ') || next.startsWith('* ') || next.startsWith('```')) {
        break;
      }
      paragraph.push(next);
      index += 1;
    }
    nodes.push(
      <p key={`p-${index}`} className="md-paragraph">
        {paragraph.join(' ')}
      </p>
    );
  }

  return nodes;
}

function toEntryPayload(markdown: string) {
  const normalized = markdown.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const headingIndex = lines.findIndex((line) => /^#\s+.+/.test(line.trim()));

  const title = headingIndex >= 0 ? lines[headingIndex].trim().replace(/^#\s+/, '').trim() : 'Untitled';
  const bodyLines = headingIndex >= 0 ? lines.filter((_, index) => index !== headingIndex) : lines;
  const content = bodyLines.join('\n').trim();

  return { title, content };
}

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<EntryDetail | null>(null);
  const [editorContent, setEditorContent] = useState('');
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [isLoadingEntry, setIsLoadingEntry] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editorMode, setEditorMode] = useState<'edit' | 'preview'>('edit');
  const [editorMessage, setEditorMessage] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const editorTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const editScrollTopRef = useRef(0);
  const previewScrollTopRef = useRef(0);

  const entriesByFolder = entries.reduce<Record<string, Entry[]>>((acc, entry) => {
    if (!acc[entry.folder]) {
      acc[entry.folder] = [];
    }
    acc[entry.folder].push(entry);
    return acc;
  }, {});
  const folderNames = Object.keys(entriesByFolder).sort((a, b) => a.localeCompare(b));

  async function loadEntries(signal?: AbortSignal) {
    const response = await fetch(`${apiBaseUrl}/entries`, { signal });
    if (!response.ok) {
      throw new Error('Failed to load entries');
    }
    const data = (await response.json()) as Entry[];
    setEntries(data);
  }

  function confirmDiscardChanges() {
    if (!isEditorDirty) {
      return true;
    }

    return window.confirm('You have unsaved changes. Discard them?');
  }

  async function loadEntry(entryId: string) {
    setIsLoadingEntry(true);
    setEditorMessage('');
    try {
      const response = await fetch(`${apiBaseUrl}/entries/${encodeURIComponent(entryId)}`);
      if (!response.ok) {
        throw new Error('Failed to load entry');
      }
      const detail = (await response.json()) as EntryDetail;
      setSelectedEntry(detail);
      setSelectedEntryId(entryId);
      setEditorContent(detail.content);
      setIsEditorDirty(false);
      setEditorMode('edit');
    } catch {
      setSelectedEntry(null);
      setSelectedEntryId(null);
      setEditorContent('');
      setIsEditorDirty(false);
    } finally {
      setIsLoadingEntry(false);
    }
  }

  function startNewFileDraft() {
    if (!confirmDiscardChanges()) {
      return;
    }

    setSelectedEntry(null);
    setSelectedEntryId(null);
    setEditorContent('# Untitled\n\n');
    setIsEditorDirty(false);
    setEditorMode('edit');
    setEditorMessage('New draft started.');
  }

  function switchEditorMode(nextMode: 'edit' | 'preview') {
    if (nextMode === editorMode) {
      return;
    }

    if (editorMode === 'edit') {
      editScrollTopRef.current = editorTextareaRef.current?.scrollTop ?? 0;
    } else {
      previewScrollTopRef.current = previewContainerRef.current?.scrollTop ?? 0;
    }

    setEditorMode(nextMode);
  }

  async function saveEditorContent() {
    const markdown = editorContent.trim();
    if (!markdown) {
      setEditorMessage('Editor is empty.');
      return;
    }

    const payload = toEntryPayload(editorContent);
    if (!payload.content) {
      setEditorMessage('Add content below the title before saving.');
      return;
    }

    setIsSaving(true);
    setEditorMessage('');

    try {
      if (selectedEntry) {
        const response = await fetch(`${apiBaseUrl}/entries/${encodeURIComponent(selectedEntry.id)}`, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!response.ok) {
          throw new Error('Failed to update entry');
        }

        const updated = (await response.json()) as EntryDetail;
        setSelectedEntry(updated);
        setSelectedEntryId(updated.id);
        setEditorContent(updated.content);
        setIsEditorDirty(false);
      } else {
        const response = await fetch(`${apiBaseUrl}/entries`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (!response.ok) {
          throw new Error('Failed to create entry');
        }

        const created = (await response.json()) as { id: string };
        await loadEntries();
        await loadEntry(created.id);
      }

      await loadEntries();
      setEditorMessage('Saved changes.');
    } catch {
      setEditorMessage('Could not save changes.');
    } finally {
      setIsSaving(false);
    }
  }

  async function onUploadFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const files = input.files;
    if (!files || files.length === 0) {
      setUploadMessage('Select one or more markdown files.');
      return;
    }

    setIsUploading(true);
    setUploadMessage('');

    try {
      const formData = new FormData();
      for (const file of Array.from(files)) {
        formData.append('files', file, file.name);
      }

      const response = await fetch(`${apiBaseUrl}/entries/upload`, {
        method: 'POST',
        body: formData
      });
      if (!response.ok) {
        throw new Error('Upload failed');
      }

      const uploaded = (await response.json()) as Array<{ filename: string }>;
      setUploadMessage(`Uploaded ${uploaded.length} file(s).`);
      input.value = '';
      await loadEntries();
    } catch {
      setUploadMessage('Upload failed. Ensure files are .md and under 2MB.');
    } finally {
      setIsUploading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;

    fetch(`${apiBaseUrl}/health`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('Health check failed');
        }
        return (await response.json()) as Health;
      })
      .then((data: Health) => {
        if (isMounted) {
          setHealth(data);
        }
      })
      .catch((error: unknown) => {
        if (!isMounted) {
          return;
        }
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setHealth(null);
      });

    loadEntries(controller.signal).catch((error: unknown) => {
      if (!isMounted) {
        return;
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setEntries([]);
    });

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  useLayoutEffect(() => {
    if (editorMode === 'edit' && editorTextareaRef.current) {
      requestAnimationFrame(() => {
        if (editorTextareaRef.current) {
          editorTextareaRef.current.scrollTop = editScrollTopRef.current;
        }
      });
    }

    if (editorMode === 'preview' && previewContainerRef.current) {
      requestAnimationFrame(() => {
        if (previewContainerRef.current) {
          previewContainerRef.current.scrollTop = previewScrollTopRef.current;
        }
      });
    }
  }, [editorMode]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <h1>docWiz</h1>
          <p>Single knowledge base prototype using local markdown files.</p>
        </div>
        <p className="status-inline">API: {health ? `${health.status}` : 'unreachable'}</p>
      </header>

      <section className="main-grid">
        <aside className="sidebar">
          <Card className="sidebar-panel">
            <h2>Workspace</h2>
            <div className="sidebar-actions">
              <Button className="new-file-button" onClick={startNewFileDraft}>
                New
              </Button>
              <Button
                variant="secondary"
                className="upload-open-button"
                disabled={isUploading}
                onClick={() => {
                  setUploadMessage('');
                  filePickerRef.current?.click();
                }}
              >
                {isUploading ? 'Opening...' : 'Open'}
              </Button>
              <Button
                className="save-button"
                onClick={saveEditorContent}
                disabled={isSaving || (!isEditorDirty && selectedEntry !== null)}
              >
                {isSaving ? 'Saving...' : 'Save'}
              </Button>
              <input
                ref={filePickerRef}
                className="hidden-file-input"
                name="markdownFiles"
                type="file"
                accept=".md,text/markdown"
                multiple
                onChange={onUploadFiles}
              />
            </div>
            {uploadMessage ? <p className="message">{uploadMessage}</p> : null}
            {entries.length === 0 ? <p>No entries yet.</p> : null}
            {folderNames.map((folderName) => (
              <section key={folderName} className="folder-group">
                <h3 className="folder-name">{folderName}</h3>
                <ul className="entry-list">
                  {entriesByFolder[folderName]?.map((entry) => (
                    <li key={entry.id} className={entry.id === selectedEntryId ? 'entry-selected' : undefined}>
                      <Button
                        variant="secondary"
                        className="entry-open"
                        onClick={() => {
                          if (!confirmDiscardChanges()) {
                            return;
                          }
                          loadEntry(entry.id);
                        }}
                      >
                        <strong>{entry.title}</strong>
                        <span>{entry.relativePath}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </Card>
        </aside>

        <section className="editor-pane">
          <Card className="editor-panel">
            <div className="editor-header">
              <div>
                {isLoadingEntry ? <p>Loading entry...</p> : null}
                <p className="entry-meta">{selectedEntry ? selectedEntry.relativePath : 'draft/untitled'}</p>
              </div>
              <div className="editor-mode-toggle" role="group" aria-label="Editor mode">
                <Button
                  variant="mode"
                  className={editorMode === 'edit' ? 'mode-active' : undefined}
                  onClick={() => switchEditorMode('edit')}
                >
                  Edit
                </Button>
                <Button
                  variant="mode"
                  className={editorMode === 'preview' ? 'mode-active' : undefined}
                  onClick={() => switchEditorMode('preview')}
                >
                  Preview
                </Button>
              </div>
            </div>

            {editorMode === 'edit' ? (
              <div className="entry-edit-form">
                <textarea
                  ref={editorTextareaRef}
                  aria-label="Editor"
                  value={editorContent}
                  onScroll={(event) => {
                    editScrollTopRef.current = event.currentTarget.scrollTop;
                  }}
                  onChange={(event) => {
                    setEditorContent(event.target.value);
                    setIsEditorDirty(true);
                  }}
                  rows={18}
                  placeholder="Write markdown content here. First # heading will be used as title."
                />
              </div>
            ) : (
              <article className="markdown-view">
                <div
                  ref={previewContainerRef}
                  className="preview-block"
                  onScroll={(event) => {
                    previewScrollTopRef.current = event.currentTarget.scrollTop;
                  }}
                >
                  {editorContent ? renderMarkdown(editorContent) : <p>No content to preview.</p>}
                </div>
              </article>
            )}

            {editorMessage ? <p className="message">{editorMessage}</p> : null}
          </Card>
        </section>
      </section>
    </main>
  );
}
