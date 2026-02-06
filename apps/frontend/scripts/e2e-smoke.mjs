const frontendUrl = process.env.FRONTEND_URL ?? 'http://frontend:3000';
const apiUrl = process.env.API_URL ?? 'http://api:4000/health';

async function check(url, match) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed for ${url}: ${response.status}`);
  }
  const body = await response.text();
  if (match && !body.includes(match)) {
    throw new Error(`Response for ${url} did not contain expected text: ${match}`);
  }
}

await check(frontendUrl, 'docWiz');
await check(apiUrl, 'ok');

console.log('E2E smoke check passed');
