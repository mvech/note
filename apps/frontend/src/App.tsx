import { useEffect, useState } from 'react';

type Health = {
  status: string;
  service: string;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000';

export function App() {
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;

    fetch(`${apiBaseUrl}/health`, { signal: controller.signal })
      .then((response) => response.json())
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

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, []);

  return (
    <main className="layout">
      <section>
        <h1>docWiz</h1>
        <p>Information-first document intelligence platform.</p>
      </section>
      <section className="status">
        <h2>API status</h2>
        <p>{health ? `${health.status} (${health.service})` : 'unreachable'}</p>
      </section>
    </main>
  );
}
