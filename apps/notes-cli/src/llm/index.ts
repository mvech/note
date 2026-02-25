import { buildNotesSummaryPrompt } from './prompt.js';
import type { LlmClient, LlmDoctorResult, LlmProviderName, PromptPreset, SummaryRequest, SummaryResult } from './types.js';

type ProviderOverrides = {
  provider?: LlmProviderName;
  model?: string;
};

type ResolvedLlmConfig = {
  provider: LlmProviderName;
  model: string;
  ollamaBaseUrl: string;
  openaiApiKey?: string;
  openaiBaseUrl: string;
  geminiApiKey?: string;
  geminiBaseUrl: string;
};

function firstDefined(...values: Array<string | undefined>) {
  return values.find((value) => value && value.trim())?.trim();
}

export function resolveLlmConfig(env: NodeJS.ProcessEnv = process.env, overrides: ProviderOverrides = {}): ResolvedLlmConfig {
  const provider = overrides.provider ?? (firstDefined(env.DOCWIZ_LLM_PROVIDER) as LlmProviderName | undefined);
  if (!provider || !['ollama', 'openai', 'gemini'].includes(provider)) {
    throw new Error('LLM provider not configured. Set DOCWIZ_LLM_PROVIDER to ollama, openai, or gemini, or pass --provider.');
  }

  const sharedModel = firstDefined(overrides.model, env.DOCWIZ_LLM_MODEL);
  const modelByProvider: Record<LlmProviderName, string | undefined> = {
    ollama: firstDefined(sharedModel, env.DOCWIZ_OLLAMA_MODEL, 'llama3.1:8b'),
    openai: firstDefined(sharedModel, env.OPENAI_MODEL, 'gpt-4.1-mini'),
    gemini: firstDefined(sharedModel, env.GEMINI_MODEL, 'gemini-2.5-flash')
  };

  const config: ResolvedLlmConfig = {
    provider,
    model: modelByProvider[provider]!,
    ollamaBaseUrl: firstDefined(env.OLLAMA_BASE_URL, 'http://127.0.0.1:11434')!,
    openaiBaseUrl: firstDefined(env.OPENAI_BASE_URL, 'https://api.openai.com/v1')!,
    geminiBaseUrl: firstDefined(env.GEMINI_BASE_URL, 'https://generativelanguage.googleapis.com/v1beta')!,
    openaiApiKey: firstDefined(env.OPENAI_API_KEY),
    geminiApiKey: firstDefined(env.GEMINI_API_KEY)
  };

  if (provider === 'openai' && !config.openaiApiKey) throw new Error('OPENAI_API_KEY is required for provider=openai');
  if (provider === 'gemini' && !config.geminiApiKey) throw new Error('GEMINI_API_KEY is required for provider=gemini');
  return config;
}

async function requestOllama(config: ResolvedLlmConfig, prompt: string): Promise<SummaryResult> {
  const response = await fetch(`${config.ollamaBaseUrl}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: config.model, prompt, stream: false })
  });
  if (!response.ok) throw new Error(`Ollama request failed (${response.status})`);
  const data = (await response.json()) as { response?: string };
  return { provider: 'ollama', model: config.model, text: (data.response ?? '').trim() };
}

async function requestOpenAI(config: ResolvedLlmConfig, prompt: string): Promise<SummaryResult> {
  const response = await fetch(`${config.openaiBaseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.openaiApiKey}` },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: 'You are a helpful assistant for summarizing and structuring user notes.' },
        { role: 'user', content: prompt }
      ]
    })
  });
  if (!response.ok) throw new Error(`OpenAI request failed (${response.status})`);
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return { provider: 'openai', model: config.model, text: (data.choices?.[0]?.message?.content ?? '').trim() };
}

async function requestGemini(config: ResolvedLlmConfig, prompt: string): Promise<SummaryResult> {
  const response = await fetch(
    `${config.geminiBaseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey!)}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
    }
  );
  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(`Gemini request failed (${response.status})${errorBody ? `: ${errorBody}` : ''}`);
  }
  const data = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('\n').trim() ?? '';
  return { provider: 'gemini', model: config.model, text };
}

async function requestText(config: ResolvedLlmConfig, prompt: string): Promise<SummaryResult> {
  if (config.provider === 'ollama') return requestOllama(config, prompt);
  if (config.provider === 'openai') return requestOpenAI(config, prompt);
  return requestGemini(config, prompt);
}

async function doctorOllama(config: ResolvedLlmConfig): Promise<LlmDoctorResult> {
  const endpoint = `${config.ollamaBaseUrl}/api/tags`;
  try {
    const response = await fetch(endpoint);
    if (!response.ok) return { provider: 'ollama', model: config.model, ok: false, endpoint, detail: `HTTP ${response.status}` };
    const text = await response.text();
    return { provider: 'ollama', model: config.model, ok: true, endpoint, detail: text.slice(0, 200) };
  } catch (error) {
    return { provider: 'ollama', model: config.model, ok: false, endpoint, detail: error instanceof Error ? error.message : String(error) };
  }
}

async function doctorOpenAI(config: ResolvedLlmConfig): Promise<LlmDoctorResult> {
  const endpoint = `${config.openaiBaseUrl}/models`;
  try {
    const response = await fetch(endpoint, { headers: { authorization: `Bearer ${config.openaiApiKey}` } });
    if (!response.ok) return { provider: 'openai', model: config.model, ok: false, endpoint, detail: `HTTP ${response.status}` };
    const text = await response.text();
    return { provider: 'openai', model: config.model, ok: true, endpoint, detail: text.slice(0, 200) };
  } catch (error) {
    return { provider: 'openai', model: config.model, ok: false, endpoint, detail: error instanceof Error ? error.message : String(error) };
  }
}

async function doctorGemini(config: ResolvedLlmConfig): Promise<LlmDoctorResult> {
  const endpoint = `${config.geminiBaseUrl}/models`;
  const requestUrl = `${endpoint}?key=${encodeURIComponent(config.geminiApiKey!)}`;
  try {
    const response = await fetch(requestUrl);
    if (!response.ok) return { provider: 'gemini', model: config.model, ok: false, endpoint, detail: `HTTP ${response.status}` };
    const text = await response.text();
    return { provider: 'gemini', model: config.model, ok: true, endpoint, detail: text.slice(0, 200) };
  } catch (error) {
    return { provider: 'gemini', model: config.model, ok: false, endpoint, detail: error instanceof Error ? error.message : String(error) };
  }
}

export function createLlmClient(overrides: ProviderOverrides = {}, env: NodeJS.ProcessEnv = process.env): LlmClient {
  const config = resolveLlmConfig(env, overrides);

  return {
    async generateText(prompt: string) {
      return requestText(config, prompt);
    },
    async summarize(request: SummaryRequest) {
      const preset = (request.preset ?? 'summary') as PromptPreset;
      return requestText(config, buildNotesSummaryPrompt({ ...request, preset }));
    },
    async doctor() {
      if (config.provider === 'ollama') return doctorOllama(config);
      if (config.provider === 'openai') return doctorOpenAI(config);
      return doctorGemini(config);
    }
  };
}

export type { LlmProviderName, SummaryRequest, SummaryResult, PromptPreset } from './types.js';
