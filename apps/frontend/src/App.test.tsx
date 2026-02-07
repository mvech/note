import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('App', () => {
  it('renders shell and primary actions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/entries')) {
          return Promise.resolve({ ok: true, json: async () => [] });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'ok', service: 'docwiz-api' })
        });
      })
    );

    render(<App />);

    expect(screen.getByRole('heading', { name: 'docWiz' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Workspace' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview' })).toBeInTheDocument();
  });

  it('opens an entry and displays markdown in editor', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.endsWith('/entries')) {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              id: 'entry-a.md',
              title: 'Entry A',
              filename: 'entry-a.md',
              relativePath: 'entry-a.md',
              folder: 'root',
              updatedAt: '2026-02-06T00:00:00.000Z'
            }
          ]
        });
      }

      if (url.endsWith('/entries/entry-a.md')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 'entry-a.md',
            title: 'Entry A',
            filename: 'entry-a.md',
            relativePath: 'entry-a.md',
            folder: 'root',
            updatedAt: '2026-02-06T00:00:00.000Z',
            content: '# Entry A\n\nSome markdown.'
          })
        });
      }

      return Promise.resolve({
        ok: true,
        json: async () => ({ status: 'ok', service: 'docwiz-api' })
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Entry A/i }));

    const editor = await screen.findByLabelText('Editor');
    expect((editor as HTMLTextAreaElement).value).toContain('Some markdown.');
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText(/Some markdown\./)).toBeInTheDocument();
  });

  it('creates a file from editor content using first heading as title', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/entries') && (!init || init.method === undefined)) {
        return Promise.resolve({ ok: true, json: async () => [] });
      }

      if (url.endsWith('/entries') && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => ({ id: 'new-note.md', filename: 'new-note.md', path: '/tmp/new-note.md' })
        });
      }

      if (url.endsWith('/entries/new-note.md')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 'new-note.md',
            title: 'My Title',
            filename: 'new-note.md',
            relativePath: 'new-note.md',
            folder: 'root',
            updatedAt: '2026-02-07T00:00:00.000Z',
            content: '# My Title\n\nBody text'
          })
        });
      }

      return Promise.resolve({
        ok: true,
        json: async () => ({ status: 'ok', service: 'docwiz-api' })
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.change(screen.getByLabelText('Editor'), {
      target: { value: '# My Title\n\nBody text' }
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/entries'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ title: 'My Title', content: 'Body text' })
        })
      );
    });

    expect(await screen.findByText('Saved changes.')).toBeInTheDocument();
  });

  it('opens system picker action and uploads markdown files', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/entries') && (!init || init.method === undefined)) {
        return Promise.resolve({ ok: true, json: async () => [] });
      }

      if (url.endsWith('/entries/upload') && init?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          json: async () => [
            {
              id: 'upload-note.md',
              title: 'Upload Note',
              filename: 'upload-note.md',
              relativePath: 'upload-note.md',
              folder: 'root',
              updatedAt: '2026-02-06T00:00:00.000Z'
            }
          ]
        });
      }

      return Promise.resolve({
        ok: true,
        json: async () => ({ status: 'ok', service: 'docwiz-api' })
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));

    const input = document.querySelector('input[name="markdownFiles"]') as HTMLInputElement;
    const file = new File(['# Upload Note\n\nBody'], 'upload-note.md', { type: 'text/markdown' });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText('Uploaded 1 file(s).')).toBeInTheDocument();
  });
});
