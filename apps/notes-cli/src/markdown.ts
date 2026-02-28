import path from 'node:path';
import type { ItemRecord } from './types.js';

export type MarkdownLinkKind = 'note_uri' | 'path' | 'anchor' | 'url' | 'unknown';

export type MarkdownHeading = {
  level: number;
  text: string;
  id: string | null;
  slug: string;
};

export type MarkdownLink = {
  text: string | null;
  rawTarget: string;
  kind: MarkdownLinkKind;
  resolvedItemId: string | null;
  resolvedAnchor: string | null;
};

export type MarkdownTask = {
  text: string;
  checked: boolean;
};

export type MarkdownIndex = {
  version: 1;
  headings: MarkdownHeading[];
  links: MarkdownLink[];
  tasks: MarkdownTask[];
};

type ParsedLinkTarget = {
  kind: MarkdownLinkKind;
  itemId: string | null;
  anchor: string | null;
  pathPart: string | null;
};

function slugifyHeading(input: string) {
  const normalized = input
    .toLowerCase()
    .replace(/[`*_~[\]{}()<>]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'section';
}

function classifyLinkTarget(rawTarget: string): ParsedLinkTarget {
  const target = rawTarget.trim();
  const noteUriMatch = /^note:\/\/([^#\s]+)(?:#(.+))?$/i.exec(target);
  if (noteUriMatch) {
    return {
      kind: 'note_uri',
      itemId: noteUriMatch[1],
      anchor: noteUriMatch[2] ? noteUriMatch[2].trim() : null,
      pathPart: null
    };
  }

  if (target.startsWith('#')) {
    return {
      kind: 'anchor',
      itemId: null,
      anchor: target.slice(1).trim() || null,
      pathPart: null
    };
  }

  if (/^https?:\/\//i.test(target)) {
    return {
      kind: 'url',
      itemId: null,
      anchor: null,
      pathPart: null
    };
  }

  const [candidatePath, hashPart] = target.split('#', 2);
  if (/\.md(?:$|[?#])/i.test(candidatePath) || /^\.{1,2}\//.test(candidatePath) || candidatePath.startsWith('/')) {
    return {
      kind: 'path',
      itemId: null,
      anchor: hashPart ? hashPart.trim() || null : null,
      pathPart: candidatePath
    };
  }

  return {
    kind: 'unknown',
    itemId: null,
    anchor: null,
    pathPart: null
  };
}

function normalizeLinkTarget(rawTarget: string) {
  const trimmed = rawTarget.trim();
  if (!trimmed) return '';
  let normalized = trimmed;
  if (normalized.startsWith('<') && normalized.endsWith('>')) {
    normalized = normalized.slice(1, -1).trim();
  }
  const split = normalized.split(/\s+/);
  return split[0] ?? normalized;
}

export function buildMarkdownIndex(content: string): MarkdownIndex {
  const headings: MarkdownHeading[] = [];
  const links: MarkdownLink[] = [];
  const tasks: MarkdownTask[] = [];
  const slugCounts = new Map<string, number>();

  for (const line of content.split(/\r?\n/)) {
    const headingMatch = /^\s{0,3}(#{1,6})\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      let headingText = headingMatch[2].trim();
      let headingId: string | null = null;
      const explicitIdMatch = /^(.*?)\s*\{#([a-zA-Z0-9_-]+)\}\s*$/.exec(headingText);
      if (explicitIdMatch) {
        headingText = explicitIdMatch[1].trim();
        headingId = explicitIdMatch[2];
      }
      const baseSlug = slugifyHeading(headingText);
      const nextCount = (slugCounts.get(baseSlug) ?? 0) + 1;
      slugCounts.set(baseSlug, nextCount);
      const slug = nextCount === 1 ? baseSlug : `${baseSlug}-${nextCount}`;
      headings.push({ level, text: headingText, id: headingId, slug });
    }

    const taskMatch = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/.exec(line);
    if (taskMatch) {
      tasks.push({
        checked: taskMatch[1].toLowerCase() === 'x',
        text: taskMatch[2].trim()
      });
    }
  }

  const linkPattern = /\[([^\]]*)\]\(([^)]+)\)/g;
  for (const match of content.matchAll(linkPattern)) {
    const text = match[1]?.trim() || null;
    const rawTarget = normalizeLinkTarget(match[2] ?? '');
    const parsedTarget = classifyLinkTarget(rawTarget);
    links.push({
      text,
      rawTarget,
      kind: parsedTarget.kind,
      resolvedItemId: parsedTarget.kind === 'note_uri' ? parsedTarget.itemId : null,
      resolvedAnchor: parsedTarget.anchor
    });
  }

  return {
    version: 1,
    headings,
    links,
    tasks
  };
}

export function resolveMarkdownIndexLinks(index: MarkdownIndex, sourceUri: string | null, workspaceItems: ItemRecord[]): MarkdownIndex {
  const normalizedSource = sourceUri ? path.normalize(sourceUri) : null;
  const links = index.links.map((link) => {
    const parsedTarget = classifyLinkTarget(link.rawTarget);
    if (parsedTarget.kind === 'note_uri') {
      const exists = workspaceItems.some((item) => item.id === parsedTarget.itemId);
      return {
        ...link,
        kind: parsedTarget.kind,
        resolvedItemId: exists ? parsedTarget.itemId : null,
        resolvedAnchor: parsedTarget.anchor
      };
    }

    if (parsedTarget.kind === 'anchor') {
      return {
        ...link,
        kind: parsedTarget.kind,
        resolvedItemId: null,
        resolvedAnchor: parsedTarget.anchor
      };
    }

    if (parsedTarget.kind === 'path' && normalizedSource && parsedTarget.pathPart) {
      const resolvedPath = path.isAbsolute(parsedTarget.pathPart)
        ? path.normalize(parsedTarget.pathPart)
        : path.normalize(path.resolve(path.dirname(normalizedSource), parsedTarget.pathPart));
      const matched = workspaceItems.find((item) => item.sourceUri && path.normalize(item.sourceUri) === resolvedPath);
      return {
        ...link,
        kind: parsedTarget.kind,
        resolvedItemId: matched?.id ?? null,
        resolvedAnchor: parsedTarget.anchor
      };
    }

    return {
      ...link,
      kind: parsedTarget.kind,
      resolvedItemId: null,
      resolvedAnchor: parsedTarget.anchor
    };
  });

  return { ...index, links };
}

function parseMetadataObject(metadataJson: string | null): Record<string, unknown> {
  if (!metadataJson) return {};
  try {
    const parsed = JSON.parse(metadataJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Ignore invalid JSON to avoid blocking write paths.
  }
  return {};
}

export function mergeMarkdownIndexIntoMetadata(metadataJson: string | null, markdownIndex: MarkdownIndex): string {
  const metadata = parseMetadataObject(metadataJson);
  return JSON.stringify({
    ...metadata,
    markdownIndex
  });
}

export function getMarkdownIndexFromMetadata(metadataJson: string | null): MarkdownIndex | null {
  const metadata = parseMetadataObject(metadataJson);
  const raw = metadata.markdownIndex;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Partial<MarkdownIndex>;
  if (candidate.version !== 1 || !Array.isArray(candidate.headings) || !Array.isArray(candidate.links) || !Array.isArray(candidate.tasks)) {
    return null;
  }
  return {
    version: 1,
    headings: candidate.headings
      .filter((heading): heading is MarkdownHeading => Boolean(heading) && typeof heading === 'object')
      .map((heading) => ({
        level: typeof heading.level === 'number' ? heading.level : 1,
        text: typeof heading.text === 'string' ? heading.text : '',
        id: typeof heading.id === 'string' ? heading.id : null,
        slug: typeof heading.slug === 'string' ? heading.slug : ''
      })),
    links: candidate.links
      .filter((link): link is MarkdownLink => Boolean(link) && typeof link === 'object')
      .map((link) => ({
        text: typeof link.text === 'string' ? link.text : null,
        rawTarget: typeof link.rawTarget === 'string' ? link.rawTarget : '',
        kind: typeof link.kind === 'string' ? link.kind : 'unknown',
        resolvedItemId: typeof link.resolvedItemId === 'string' ? link.resolvedItemId : null,
        resolvedAnchor: typeof link.resolvedAnchor === 'string' ? link.resolvedAnchor : null
      })),
    tasks: candidate.tasks
      .filter((task): task is MarkdownTask => Boolean(task) && typeof task === 'object')
      .map((task) => ({
        text: typeof task.text === 'string' ? task.text : '',
        checked: Boolean(task.checked)
      }))
  };
}
