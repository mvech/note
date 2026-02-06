const apiUrl = process.env.API_URL ?? 'http://localhost:4000/health';

async function run() {
  const response = await fetch(apiUrl);
  if (!response.ok) {
    throw new Error(`API smoke failed with status ${response.status}`);
  }

  const body = (await response.json()) as { status?: string };
  if (body.status !== 'ok') {
    throw new Error('API smoke failed: expected status=ok');
  }

  console.log('API smoke test passed');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
