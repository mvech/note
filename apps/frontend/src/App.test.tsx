import { render, screen } from '@testing-library/react';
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
});
