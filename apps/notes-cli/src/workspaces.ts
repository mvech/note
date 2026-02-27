import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type WorkspaceConfig = {
  activeWorkspaceSlug: string;
};

function defaultWorkspaceConfigPath() {
  return process.env.DOCWIZ_NOTE_CONFIG_PATH ?? path.join(os.homedir(), '.config', 'docwiz', 'config.json');
}

function readConfigFile(configPath: string): WorkspaceConfig | null {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WorkspaceConfig>;
    if (typeof parsed.activeWorkspaceSlug !== 'string' || !parsed.activeWorkspaceSlug.trim()) {
      return null;
    }
    return { activeWorkspaceSlug: parsed.activeWorkspaceSlug.trim().toLowerCase() };
  } catch {
    return null;
  }
}

export function getActiveWorkspaceSlug() {
  const configPath = defaultWorkspaceConfigPath();
  const config = readConfigFile(configPath);
  return config?.activeWorkspaceSlug ?? 'default';
}

export function setActiveWorkspaceSlug(slug: string) {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) throw new Error('Workspace slug is required.');
  const configPath = defaultWorkspaceConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const payload: WorkspaceConfig = { activeWorkspaceSlug: normalized };
  fs.writeFileSync(configPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

