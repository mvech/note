export type NoteKind = 'note' | 'task' | 'reminder' | 'question';
export type ItemKind = 'note' | 'web_clip' | 'email' | 'llm_output' | 'document' | 'decision';
export type QueryKind = NoteKind | ItemKind;

export type NoteRecord = {
  id: string;
  rawText: string;
  tags: string[];
  kind: NoteKind;
  createdAt: string;
  updatedAt: string;
};

export type ItemRecord = {
  id: string;
  kind: ItemKind;
  title: string | null;
  content: string;
  sourceType: string;
  sourceUri: string | null;
  metadataJson: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
};

export type GetItemByIdResult =
  | { status: 'found'; item: ItemRecord }
  | { status: 'not_found' }
  | { status: 'ambiguous'; matches: ItemRecord[] };

export type SummaryRecord = {
  id: string;
  createdAt: string;
  provider: string;
  model: string;
  queryText: string | null;
  sinceWindow: string | null;
  kindFilter: QueryKind | null;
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
  kindFilter: QueryKind | null;
  noteCount: number;
  themesJson: ThemeItem[];
  rawOutput: string;
};

export interface NoteStore {
  addItem(input: {
    kind: ItemKind;
    title: string | null;
    content: string;
    sourceType: string;
    sourceUri: string | null;
    metadataJson: string | null;
    tags: string[];
  }): Promise<ItemRecord>;
  listItems(): Promise<ItemRecord[]>;
  findItems(query: string): Promise<ItemRecord[]>;
  getItemById(idOrPrefix: string): Promise<GetItemByIdResult>;
  updateItem(id: string, input: { title: string | null; content: string; metadataJson: string | null; tags: string[] }): Promise<ItemRecord>;
  deleteItem(id: string): Promise<void>;
  listTags(): Promise<Array<{ tag: string; count: number }>>;
  saveSummary(input: {
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: QueryKind | null;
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
    kindFilter: QueryKind | null;
    noteIds: string[];
    themesJson: ThemeItem[];
    rawOutput: string;
  }): Promise<ThemeRunRecord>;
}
