import { useEffect, useState, type FormEvent } from 'react';

type Health = {
  status: string;
  service: string;
};

type Entry = {
  id: string;
  title: string;
  filename: string;
  updatedAt: string;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

export function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  async function loadEntries(signal?: AbortSignal) {
    const response = await fetch(`${apiBaseUrl}/entries`, { signal });
    if (!response.ok) {
      throw new Error('Failed to load entries');
    }
    const data = (await response.json()) as Entry[];
    setEntries(data);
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
        <h2>Saved Entries</h2>
        {entries.length === 0 ? <p>No entries yet.</p> : null}
        <ul className="entry-list">
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.title}</strong>
              <span>{entry.filename}</span>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
