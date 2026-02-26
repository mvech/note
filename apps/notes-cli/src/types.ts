export type NoteKind = 'note' | 'task' | 'reminder' | 'question';

export type NoteRecord = {
  id: string;
  rawText: string;
  tags: string[];
  kind: NoteKind;
  createdAt: string;
  updatedAt: string;
};

export type GetByIdResult =
  | { status: 'found'; note: NoteRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: NoteRecord[] };

export type SummaryRecord = {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  queryText: string | null;
  sinceWindow: string | null;
  kindFilter: NoteKind | null;
  preset: string | null;
  noteCount: number;
  summaryText: string;
};

export type GetSummaryByIdResult =
  | { status: 'found'; summary: SummaryRecord; notes: NoteRecord[] }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: SummaryRecord[] };

export type ThemeItem = {
  label: string;
  description: string;
  noteIds: string[];
};

export type ThemeRunRecord = {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  queryText: string | null;
  sinceWindow: string | null;
  kindFilter: NoteKind | null;
  noteCount: number;
  themesJson: ThemeItem[];
  rawOutput: string;
};

export interface NoteStore {
  add(rawText: string, tags: string[], kind: NoteKind): Promise<NoteRecord>;
  listAll(): Promise<NoteRecord[]>;
  find(query: string): Promise<NoteRecord[]>;
  getById(idOrPrefix: string): Promise<GetByIdResult>;
  updateNote(id: string, rawText: string, tags: string[], kind: NoteKind): Promise<NoteRecord>;
  deleteNote(id: string): Promise<void>;
  listTags(): Promise<Array<{ tag: string; count: number }>>;
  saveSummary(input: {
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: NoteKind | null;
    preset: string | null;
    noteIds: string[];
    summaryText: string;
  }): Promise<SummaryRecord>;
  listSummaries(limit?: number): Promise<SummaryRecord[]>;
  getSummaryById(idOrPrefix: string): Promise<GetSummaryByIdResult>;
  saveThemesRun(input: {
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: NoteKind | null;
    noteIds: string[];
    themesJson: ThemeItem[];
    rawOutput: string;
  }): Promise<ThemeRunRecord>;
}
