export type SourceProvider = 'google-drive' | 'onedrive';

export interface HealthResponse {
  status: 'ok';
  service: string;
  timestamp: string;
}

export interface DocumentRecord {
  id: string;
  title: string;
  sourceProvider: SourceProvider;
  updatedAt: string;
}
