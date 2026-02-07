import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('App', () => {
  it('renders the app heading', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.endsWith('/entries')) {
          return Promise.resolve({
            ok: true,
            json: async () => []
          });
        }
        return Promise.resolve({
          ok: true,
          json: async () => ({ status: 'ok', service: 'docwiz-api' })
        });
      })
    );

    render(<App />);
    expect(screen.getByRole('heading', { name: 'docWiz' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add Information' })).toBeInTheDocument();
    expect(await screen.findByText('ok (docwiz-api)')).toBeInTheDocument();
  });

  it('opens a selected entry from the list', async () => {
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
    expect(await screen.findByRole('heading', { name: 'root' })).toBeInTheDocument();
    const openButton = await screen.findByRole('button', { name: /Entry A/i });
    fireEvent.click(openButton);
    expect(await screen.findByText(/Some markdown\./)).toBeInTheDocument();
  });

  it('edits and saves a selected entry', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/entries') && (!init || init.method === undefined)) {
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
      if (url.endsWith('/entries/entry-a.md') && (!init || init.method === undefined)) {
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
      if (url.endsWith('/entries/entry-a.md') && init?.method === 'PUT') {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            id: 'entry-a.md',
            title: 'Updated Entry',
            filename: 'entry-a.md',
            relativePath: 'entry-a.md',
            folder: 'root',
            updatedAt: '2026-02-06T00:00:00.000Z',
            content: '# Updated Entry\n\nUpdated body.'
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
    const openButton = await screen.findByRole('button', { name: /Entry A/i });
    fireEvent.click(openButton);

    const editButton = await screen.findByRole('button', { name: 'Edit' });
    fireEvent.click(editButton);

    fireEvent.change(screen.getAllByLabelText('Title')[1] as HTMLInputElement, {
      target: { value: 'Updated Entry' }
    });
    fireEvent.change(screen.getAllByLabelText('Content')[1] as HTMLTextAreaElement, {
      target: { value: 'Updated body.' }
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(await screen.findByText('Saved changes.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Updated Entry' })).toBeInTheDocument();
  });

  it('uploads markdown files into workspace', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.endsWith('/entries') && (!init || init.method === undefined)) {
        return Promise.resolve({
          ok: true,
          json: async () => []
        });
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
    const input = document.querySelector('input[name="markdownFiles"]') as HTMLInputElement | null;
    expect(input).not.toBeNull();
    const file = new File(['# Upload Note\n\nBody'], 'upload-note.md', { type: 'text/markdown' });
    fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Upload .md' }));

    expect(await screen.findByText('Uploaded 1 file(s).')).toBeInTheDocument();
  });

});
