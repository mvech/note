import type { NoteRecord } from '../types.js';

export type LlmProviderName = 'ollama' | 'openai' | 'gemini';
export type PromptPreset = 'summary' | 'weekly-review' | 'action-items';

export type SummaryRequest = {
  notes: NoteRecord[];
  userPrompt?: string | null;
  preset?: PromptPreset;
};

export type SummaryResult = {
  provider: LlmProviderName;
  model: string;
  text: string;
};

export type GenerateTextResult = SummaryResult;

export type LlmDoctorResult = {
  provider: LlmProviderName;
  model: string;
  ok: boolean;
  endpoint: string;
  detail: string;
};

export interface LlmClient {
  summarize(request: SummaryRequest): Promise<SummaryResult>;
  generateText(prompt: string): Promise<GenerateTextResult>;
  doctor(): Promise<LlmDoctorResult>;
}
