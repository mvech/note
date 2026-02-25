import test from 'node:test';
import assert from 'node:assert/strict';
import { createLlmClient, resolveLlmConfig } from '../src/llm/index.js';
import type { NoteRecord } from '../src/types.js';

const sampleNotes: NoteRecord[] = [
  {
    id: 'n1',
    rawText: 'Remember AWS invoice #infra #reminder',
    tags: ['infra', 'reminder'],
    kind: 'reminder',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }
];

test('resolveLlmConfig requires provider unless override is passed', () => {
  assert.throws(() => resolveLlmConfig({}), /LLM provider not configured/);
});

test('resolveLlmConfig validates provider-specific credentials', () => {
  assert.throws(() => resolveLlmConfig({ DOCWIZ_LLM_PROVIDER: 'openai' }), /OPENAI_API_KEY/);
  assert.throws(() => resolveLlmConfig({ DOCWIZ_LLM_PROVIDER: 'gemini' }), /GEMINI_API_KEY/);
});

test('ollama provider summarize request uses local endpoint and returns text', async () => {
  const originalFetch = globalThis.fetch;
  let calledUrl = '';
  let requestBody = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calledUrl = String(input);
    requestBody = String(init?.body ?? '');
    return new Response(JSON.stringify({ response: 'Summary from ollama' }), { status: 200 });
  }) as typeof fetch;

  try {
    const client = createLlmClient(
      { provider: 'ollama', model: 'llama3.1:8b' },
      { OLLAMA_BASE_URL: 'http://localhost:11434' } as NodeJS.ProcessEnv
    );
    const result = await client.summarize({ notes: sampleNotes });
    assert.equal(result.provider, 'ollama');
    assert.equal(result.text, 'Summary from ollama');
    assert.match(calledUrl, /\/api\/generate$/);
    assert.match(requestBody, /llama3\.1:8b/);
    assert.match(requestBody, /AWS invoice/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('openai and gemini providers construct requests when configured', async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: string; auth?: string | null }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      body: String(init?.body ?? ''),
      auth: (init?.headers as Record<string, string> | undefined)?.authorization ?? null
    });

    if (String(input).includes('/chat/completions')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OpenAI summary' } }] }), { status: 200 });
    }

    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Gemini summary' }] } }] }),
      { status: 200 }
    );
  }) as typeof fetch;

  try {
    const openai = createLlmClient(
      { provider: 'openai', model: 'gpt-test' },
      { OPENAI_API_KEY: 'test-key', OPENAI_BASE_URL: 'https://api.openai.test/v1' } as NodeJS.ProcessEnv
    );
    const openaiResult = await openai.summarize({ notes: sampleNotes });
    assert.equal(openaiResult.text, 'OpenAI summary');

    const gemini = createLlmClient(
      { provider: 'gemini', model: 'gemini-test' },
      { GEMINI_API_KEY: 'gem-key', GEMINI_BASE_URL: 'https://gemini.test/v1beta' } as NodeJS.ProcessEnv
    );
    const geminiResult = await gemini.summarize({ notes: sampleNotes });
    assert.equal(geminiResult.text, 'Gemini summary');

    assert.ok(calls.some((call) => call.url.includes('/chat/completions')));
    assert.ok(calls.some((call) => call.url.includes(':generateContent')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
