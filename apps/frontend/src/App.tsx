import { useEffect, useState, type FormEvent, type ReactElement } from 'react';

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

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<EntryDetail | null>(null);
  const [isLoadingEntry, setIsLoadingEntry] = useState(false);
  const [isEditingEntry, setIsEditingEntry] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editMessage, setEditMessage] = useState('');
  const [uploadMessage, setUploadMessage] = useState('');
  const [isUploading, setIsUploading] = useState(false);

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

  async function loadEntry(entryId: string) {
    setIsLoadingEntry(true);
    setEditMessage('');
    setIsEditingEntry(false);
    try {
      const response = await fetch(`${apiBaseUrl}/entries/${encodeURIComponent(entryId)}`);
      if (!response.ok) {
        throw new Error('Failed to load entry');
      }
      const detail = (await response.json()) as EntryDetail;
      setSelectedEntry(detail);
      setSelectedEntryId(entryId);
      setEditTitle(detail.title);
      const plainContent = detail.content.replace(/^# .+\n\n/, '').trim();
      setEditContent(plainContent);
    } catch {
      setSelectedEntry(null);
      setSelectedEntryId(null);
    } finally {
      setIsLoadingEntry(false);
    }
  }

  async function saveSelectedEntry() {
    if (!selectedEntry) {
      return;
    }

    setIsSavingEdit(true);
    setEditMessage('');
    try {
      const response = await fetch(`${apiBaseUrl}/entries/${encodeURIComponent(selectedEntry.id)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: editTitle, content: editContent })
      });
      if (!response.ok) {
        throw new Error('Failed to save entry');
      }
      const updated = (await response.json()) as EntryDetail;
      setSelectedEntry(updated);
      setIsEditingEntry(false);
      setEditMessage('Saved changes.');
      await loadEntries();
    } catch {
      setEditMessage('Could not save changes.');
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function onUploadFiles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem('markdownFiles') as HTMLInputElement | null;
    const files = input?.files;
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

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveMessage('');
    setIsSaving(true);

    try {
      const response = await fetch(`${apiBaseUrl}/entries`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title, content })
      });

      if (!response.ok) {
        throw new Error('Save failed');
      }

      setTitle('');
      setContent('');
      await loadEntries();
      setSaveMessage('Saved.');
    } catch {
      setSaveMessage('Could not save entry.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="layout">
      <section>
        <h1>docWiz</h1>
        <p>Single knowledge base prototype using local markdown files.</p>
      </section>

      <section className="card">
        <h2>Add Information</h2>
        <form onSubmit={onSubmit} className="entry-form">
          <label>
            Title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="What is this note about?"
              required
              maxLength={160}
            />
          </label>
          <label>
            Content
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              placeholder="Write the information you want to store..."
              rows={8}
              required
            />
          </label>
          <button type="submit" disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save as Markdown'}
          </button>
          {saveMessage ? <p className="message">{saveMessage}</p> : null}
        </form>
      </section>

      <section className="card status">
        <h2>API status</h2>
        <p>{health ? `${health.status} (${health.service})` : 'unreachable'}</p>
      </section>

      <section className="card">
        <h2>Workspace Files</h2>
        <form className="upload-form" onSubmit={onUploadFiles}>
          <input name="markdownFiles" type="file" accept=".md,text/markdown" multiple />
          <button type="submit" disabled={isUploading}>
            {isUploading ? 'Uploading...' : 'Upload .md'}
          </button>
          {uploadMessage ? <p className="message">{uploadMessage}</p> : null}
        </form>
        {entries.length === 0 ? <p>No entries yet.</p> : null}
        {folderNames.map((folderName) => (
          <section key={folderName} className="folder-group">
            <h3 className="folder-name">{folderName}</h3>
            <ul className="entry-list">
              {entriesByFolder[folderName]?.map((entry) => (
                <li key={entry.id} className={entry.id === selectedEntryId ? 'entry-selected' : undefined}>
                  <button type="button" className="entry-open" onClick={() => loadEntry(entry.id)}>
                    <strong>{entry.title}</strong>
                    <span>{entry.relativePath}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>

      <section className="card">
        <h2>Opened Entry</h2>
        {isLoadingEntry ? <p>Loading entry...</p> : null}
        {!isLoadingEntry && !selectedEntry ? <p>Select an entry to open it.</p> : null}
        {selectedEntry ? (
          <article className="markdown-view">
            <p className="entry-meta">{selectedEntry.relativePath}</p>
            <div className="entry-actions">
              <button type="button" onClick={() => setIsEditingEntry((prev) => !prev)} disabled={isSavingEdit}>
                {isEditingEntry ? 'Cancel Edit' : 'Edit'}
              </button>
            </div>
            {isEditingEntry ? (
              <div className="entry-edit-form">
                <label>
                  Title
                  <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} maxLength={160} />
                </label>
                <label>
                  Content
                  <textarea
                    value={editContent}
                    onChange={(event) => setEditContent(event.target.value)}
                    rows={10}
                  />
                </label>
                <button type="button" onClick={saveSelectedEntry} disabled={isSavingEdit}>
                  {isSavingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            ) : (
              renderMarkdown(selectedEntry.content)
            )}
            {editMessage ? <p className="message">{editMessage}</p> : null}
          </article>
        ) : null}
      </section>
    </main>
  );
}
