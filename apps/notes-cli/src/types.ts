export type NoteKind = 'note' | 'task' | 'reminder' | 'question';
export type ItemKind = 'note' | 'web_clip' | 'email' | 'llm_output' | 'document' | 'decision';
export type QueryKind = NoteKind | ItemKind;

export type WorkspaceRecord = {
  id: string;
  slug: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type ItemVisibility = 'active' | 'archived' | 'all';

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
  archivedAt: string | null;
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
  listWorkspaces(): Promise<WorkspaceRecord[]>;
  createWorkspace(name: string): Promise<WorkspaceRecord>;
  getWorkspaceBySlug(slug: string): Promise<WorkspaceRecord | null>;
  addItem(input: {
    workspaceId: string;
    kind: ItemKind;
    title: string | null;
    content: string;
    sourceType: string;
    sourceUri: string | null;
    metadataJson: string | null;
    tags: string[];
  }): Promise<ItemRecord>;
  listItems(workspaceId: string, visibility?: ItemVisibility): Promise<ItemRecord[]>;
  findItems(workspaceId: string, query: string, visibility?: ItemVisibility): Promise<ItemRecord[]>;
  getItemById(workspaceId: string, idOrPrefix: string): Promise<GetItemByIdResult>;
  updateItem(
    workspaceId: string,
    id: string,
    input: { title: string | null; content: string; metadataJson: string | null; tags: string[] }
  ): Promise<ItemRecord>;
  deleteItem(workspaceId: string, id: string): Promise<void>;
  moveItem(workspaceId: string, id: string, targetWorkspaceId: string): Promise<ItemRecord>;
  archiveItem(workspaceId: string, id: string): Promise<ItemRecord>;
  unarchiveItem(workspaceId: string, id: string): Promise<ItemRecord>;
  listTags(workspaceId: string): Promise<Array<{ tag: string; count: number }>>;
  saveSummary(input: {
    workspaceId: string;
    provider: string;
    model: string;
    queryText: string | null;
    sinceWindow: string | null;
    kindFilter: QueryKind | null;
    preset: string | null;
    noteIds: string[];
    summaryText: string;
  }): Promise<SummaryRecord>;
  listSummaries(workspaceId: string, limit?: number): Promise<SummaryRecord[]>;
  getSummaryById(workspaceId: string, idOrPrefix: string): Promise<GetSummaryByIdResult>;
  saveThemesRun(input: {
    workspaceId: string;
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
