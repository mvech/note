import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCli } from '../src/cli.js';

function createIo() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      out: (line: string) => out.push(line),
      err: (line: string) => err.push(line)
    },
    out,
    err
  };
}

async function withTempStore(fn: (storePath: string) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-note-cli-'));
  const storePath = path.join(dir, 'notes.sqlite');
  const configPath = path.join(dir, 'config.json');
  const prevPath = process.env.DOCWIZ_NOTE_STORE_PATH;
  const prevConfigPath = process.env.DOCWIZ_NOTE_CONFIG_PATH;
  delete process.env.DOCWIZ_NOTE_STORE_BACKEND;
  process.env.DOCWIZ_NOTE_STORE_PATH = storePath;
  process.env.DOCWIZ_NOTE_CONFIG_PATH = configPath;
  try {
    await fn(storePath);
  } finally {
    if (prevPath === undefined) delete process.env.DOCWIZ_NOTE_STORE_PATH;
    else process.env.DOCWIZ_NOTE_STORE_PATH = prevPath;
    if (prevConfigPath === undefined) delete process.env.DOCWIZ_NOTE_CONFIG_PATH;
    else process.env.DOCWIZ_NOTE_CONFIG_PATH = prevConfigPath;
    delete process.env.DOCWIZ_NOTE_STORE_BACKEND;
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test('capture and list notes', async () => {
  await withTempStore(async () => {
    const first = createIo();
    const code1 = await runCli(['I', 'need', 'to', 'email', 'AWS', '#infra', '#reminder'], first.io);
    assert.equal(code1, 0);
    assert.match(first.out.join('\n'), /Saved note .*\[reminder\].*#infra #reminder/);

    const second = createIo();
    const code2 = await runCli(['ls'], second.io);
    assert.equal(code2, 0);
    assert.equal(second.err.length, 0);
    assert.equal(second.out.length, 1);
    assert.match(second.out[0], /AWS/);
    assert.match(second.out[0], /\[reminder\]/);
  });
});

test('workspace commands create/use/current and isolate item listings', async () => {
  await withTempStore(async () => {
    const currentDefault = createIo();
    const currentDefaultCode = await runCli(['ws', 'current', '--json'], currentDefault.io);
    assert.equal(currentDefaultCode, 0);
    const currentDefaultParsed = JSON.parse(currentDefault.out.join('\n')) as { active: string };
    assert.equal(currentDefaultParsed.active, 'default');

    await runCli(['Note', 'in', 'default', '#d'], createIo().io);

    const createWs = createIo();
    const createCode = await runCli(['ws', 'create', 'Team Architecture', '--json'], createWs.io);
    assert.equal(createCode, 0);
    const created = JSON.parse(createWs.out.join('\n')) as { slug: string };
    assert.equal(created.slug, 'team-architecture');

    const useWs = createIo();
    const useCode = await runCli(['ws', 'use', 'team-architecture'], useWs.io);
    assert.equal(useCode, 0);

    const emptyLs = createIo();
    const emptyLsCode = await runCli(['ls', '--json'], emptyLs.io);
    assert.equal(emptyLsCode, 0);
    assert.deepEqual(JSON.parse(emptyLs.out.join('\n')), []);

    await runCli(['Note', 'in', 'team', '#t'], createIo().io);

    const teamLs = createIo();
    const teamLsCode = await runCli(['ls', '--json'], teamLs.io);
    assert.equal(teamLsCode, 0);
    const teamItems = JSON.parse(teamLs.out.join('\n')) as Array<{ content: string }>;
    assert.equal(teamItems.length, 1);
    assert.match(teamItems[0]?.content ?? '', /Note in team/);

    await runCli(['ws', 'use', 'default'], createIo().io);
    const defaultLs = createIo();
    const defaultLsCode = await runCli(['ls', '--json'], defaultLs.io);
    assert.equal(defaultLsCode, 0);
    const defaultItems = JSON.parse(defaultLs.out.join('\n')) as Array<{ content: string }>;
    assert.equal(defaultItems.length, 1);
    assert.match(defaultItems[0]?.content ?? '', /Note in default/);
  });
});

test('ws use without slug can select interactively via injected selector', async () => {
  await withTempStore(async () => {
    await runCli(['ws', 'create', 'Product Team'], createIo().io);

    const io = createIo();
    const code = await runCli(['ws', 'use'], io.io, {
      selectWorkspaceSlug: async (workspaces) => {
        const picked = workspaces.find((ws) => ws.slug === 'product-team');
        return picked?.slug ?? null;
      }
    });
    assert.equal(code, 0);
    assert.match(io.out.join('\n'), /Active workspace: product-team/);

    const currentIo = createIo();
    const currentCode = await runCli(['ws', 'current', '--json'], currentIo.io);
    assert.equal(currentCode, 0);
    const current = JSON.parse(currentIo.out.join('\n')) as { active: string };
    assert.equal(current.active, 'product-team');
  });
});

test('show/edit/rm can run without id via injected item selector', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Interactive', 'candidate', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const showIo = createIo();
    const showCode = await runCli(['show'], showIo.io, {
      selectItemId: async (items) => items[0]?.id ?? null
    });
    assert.equal(showCode, 0);
    assert.match(showIo.out.join('\n'), /Interactive candidate/);

    const editIo = createIo();
    const editCode = await runCli(['edit'], editIo.io, {
      selectItemId: async (items) => items[0]?.id ?? null,
      editTextInEditor: async () => 'Interactive edited #ops #reminder'
    });
    assert.equal(editCode, 0);
    assert.match(editIo.out.join('\n'), /Updated note/);

    const rmIo = createIo();
    const rmCode = await runCli(['rm', '--yes', '--json'], rmIo.io, {
      selectItemId: async (items) => items[0]?.id ?? null
    });
    assert.equal(rmCode, 0);
    const removed = JSON.parse(rmIo.out.join('\n')) as { deleted: boolean; id: string };
    assert.equal(removed.deleted, true);
    assert.equal(removed.id, id);
  });
});

test('mv can run without id and target via injected selectors', async () => {
  await withTempStore(async () => {
    await runCli(['ws', 'create', 'Target Workspace'], createIo().io);
    const cap = createIo();
    await runCli(['Move', 'this', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const mvIo = createIo();
    const mvCode = await runCli(['mv', '--json'], mvIo.io, {
      selectItemId: async (items) => items[0]?.id ?? null,
      selectWorkspaceSlug: async (workspaces) => workspaces.find((ws) => ws.slug === 'target-workspace')?.slug ?? null
    });
    assert.equal(mvCode, 0);
    const moved = JSON.parse(mvIo.out.join('\n')) as { moved: boolean; id: string; toWorkspace: string };
    assert.equal(moved.moved, true);
    assert.equal(moved.id, id);
    assert.equal(moved.toWorkspace, 'target-workspace');
  });
});

test('mv moves items between workspaces', async () => {
  await withTempStore(async () => {
    await runCli(['ws', 'create', 'Archive'], createIo().io);

    const cap = createIo();
    await runCli(['Move', 'me', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const mvIo = createIo();
    const mvCode = await runCli(['mv', id!, '--to', 'archive', '--json'], mvIo.io);
    assert.equal(mvCode, 0);
    const mvParsed = JSON.parse(mvIo.out.join('\n')) as { moved: boolean; toWorkspace: string };
    assert.equal(mvParsed.moved, true);
    assert.equal(mvParsed.toWorkspace, 'archive');

    const defaultLs = createIo();
    await runCli(['ls', '--json'], defaultLs.io);
    assert.deepEqual(JSON.parse(defaultLs.out.join('\n')), []);

    await runCli(['ws', 'use', 'archive'], createIo().io);
    const archiveLs = createIo();
    await runCli(['ls', '--json'], archiveLs.io);
    const items = JSON.parse(archiveLs.out.join('\n')) as Array<{ id: string }>;
    assert.equal(items.length, 1);
    assert.equal(items[0]?.id, id);
  });
});

test('mv with explicit invalid --to fails fast without interactive workspace selection', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Move', 'me', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const mvIo = createIo();
    const mvCode = await runCli(['mv', id!, '--to', 'does-not-exist'], mvIo.io, {
      selectWorkspaceSlug: async () => {
        throw new Error('selectWorkspaceSlug should not be called when --to is provided');
      }
    });
    assert.equal(mvCode, 1);
    assert.match(mvIo.err.join('\n'), /Workspace not found: does-not-exist/);
  });
});

test('archive and unarchive affect ls/find visibility flags', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Need', 'cleanup', 'later', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const archiveIo = createIo();
    const archiveCode = await runCli(['archive', id!, '--json'], archiveIo.io);
    assert.equal(archiveCode, 0);
    const archived = JSON.parse(archiveIo.out.join('\n')) as { archived: boolean };
    assert.equal(archived.archived, true);

    const defaultLs = createIo();
    await runCli(['ls', '--json'], defaultLs.io);
    assert.deepEqual(JSON.parse(defaultLs.out.join('\n')), []);

    const archivedLs = createIo();
    await runCli(['ls', '--archived', '--json'], archivedLs.io);
    const archivedItems = JSON.parse(archivedLs.out.join('\n')) as Array<{ id: string }>;
    assert.equal(archivedItems.length, 1);
    assert.equal(archivedItems[0]?.id, id);

    const findDefault = createIo();
    await runCli(['find', 'cleanup', '--json'], findDefault.io);
    assert.deepEqual(JSON.parse(findDefault.out.join('\n')), []);

    const findArchived = createIo();
    await runCli(['find', 'cleanup', '--archived', '--json'], findArchived.io);
    const findArchivedItems = JSON.parse(findArchived.out.join('\n')) as Array<{ id: string }>;
    assert.equal(findArchivedItems.length, 1);

    const unarchiveIo = createIo();
    const unarchiveCode = await runCli(['unarchive', id!, '--json'], unarchiveIo.io);
    assert.equal(unarchiveCode, 0);
    const unarchived = JSON.parse(unarchiveIo.out.join('\n')) as { archived: boolean };
    assert.equal(unarchived.archived, false);

    const lsAfter = createIo();
    await runCli(['ls', '--json'], lsAfter.io);
    const activeItems = JSON.parse(lsAfter.out.join('\n')) as Array<{ id: string }>;
    assert.equal(activeItems.length, 1);
    assert.equal(activeItems[0]?.id, id);
  });
});

test('ls supports text/tag filters plus --kind and --since', async () => {
  await withTempStore(async () => {
    await runCli(['AWS', 'invoice', 'follow-up', '#infra', '#admin', '#task'], createIo().io);
    await runCli(['AWS', 'access', 'review', '#infra', '#reminder'], createIo().io);
    await runCli(['Plan', 'vacation', '#personal'], createIo().io);

    const byTag = createIo();
    const code1 = await runCli(['ls', '#infra'], byTag.io);
    assert.equal(code1, 0);
    assert.equal(byTag.out.length, 2);

    const byTextTagLimit = createIo();
    const code2 = await runCli(['ls', '1', 'aws', '#infra'], byTextTagLimit.io);
    assert.equal(code2, 0);
    assert.equal(byTextTagLimit.out.length, 1);
    assert.match(byTextTagLimit.out[0], /AWS/);

    const byKind = createIo();
    const code3 = await runCli(['ls', '--kind', 'reminder'], byKind.io);
    assert.equal(code3, 0);
    assert.equal(byKind.out.length, 1);
    assert.match(byKind.out[0], /\[reminder\]/);

    const bySince = createIo();
    const code4 = await runCli(['ls', '--since', '1d'], bySince.io);
    assert.equal(code4, 0);
    assert.equal(bySince.out.length, 3);
  });
});

test('output modes support --long and --json on ls/find/show/tags', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Review', 'AWS', 'bill', '#infra', '#question'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const lsLong = createIo();
    const lsLongCode = await runCli(['ls', '--long'], lsLong.io);
    assert.equal(lsLongCode, 0);
    assert.match(lsLong.out.join('\n'), /kind: question/);

    const findJson = createIo();
    const findJsonCode = await runCli(['find', 'aws', '--json'], findJson.io);
    assert.equal(findJsonCode, 0);
    const findJsonParsed = JSON.parse(findJson.out.join('\n')) as Array<{ id: string; kind: string }>;
    assert.equal(findJsonParsed.length, 1);
    assert.equal(findJsonParsed[0].kind, 'note');

    const showJson = createIo();
    const showJsonCode = await runCli(['show', id!, '--json'], showJson.io);
    assert.equal(showJsonCode, 0);
    const showJsonParsed = JSON.parse(showJson.out.join('\n')) as { id: string; kind: string };
    assert.equal(showJsonParsed.id, id);
    assert.equal(showJsonParsed.kind, 'question');

    const tagsJson = createIo();
    const tagsJsonCode = await runCli(['tags', '--json'], tagsJson.io);
    assert.equal(tagsJsonCode, 0);
    const tagsParsed = JSON.parse(tagsJson.out.join('\n')) as Array<{ tag: string; count: number }>;
    assert.ok(tagsParsed.some((row) => row.tag === 'infra'));
  });
});

test('summarize reports missing provider when not configured', async () => {
  await withTempStore(async () => {
    await runCli(['Remember', 'AWS', 'invoice', '#infra', '#reminder'], createIo().io);
    const previousProvider = process.env.DOCWIZ_LLM_PROVIDER;
    delete process.env.DOCWIZ_LLM_PROVIDER;

    try {
      const io = createIo();
      const code = await runCli(['summarize', '#infra'], io.io);
      assert.equal(code, 1);
      assert.match(io.err.join('\n'), /LLM provider not configured/);
    } finally {
      if (previousProvider === undefined) delete process.env.DOCWIZ_LLM_PROVIDER;
      else process.env.DOCWIZ_LLM_PROVIDER = previousProvider;
    }
  });
});

test('summarize uses mocked ollama provider and supports --json output', async () => {
  await withTempStore(async () => {
    await runCli(['Remember', 'AWS', 'invoice', '#infra', '#reminder'], createIo().io);
    await runCli(['Why', 'did', 'deploy', 'fail', '#infra', '#question'], createIo().io);

    const originalFetch = globalThis.fetch;
    let calledUrl = '';
    let requestBody = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calledUrl = String(input);
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ response: 'Mock summary output' }), { status: 200 });
    }) as typeof fetch;

    const prevProvider = process.env.DOCWIZ_LLM_PROVIDER;
    const prevModel = process.env.DOCWIZ_OLLAMA_MODEL;

    try {
      process.env.DOCWIZ_LLM_PROVIDER = 'ollama';
      process.env.DOCWIZ_OLLAMA_MODEL = 'test-model';

      const io = createIo();
      const code = await runCli(['summarize', '#infra', '--json'], io.io);
      assert.equal(code, 0);
      const parsed = JSON.parse(io.out.join('\n')) as { provider: string; model: string; noteCount: number; summary: string };
      assert.equal(parsed.provider, 'ollama');
      assert.equal(parsed.model, 'test-model');
      assert.equal(parsed.noteCount, 2);
      assert.equal(parsed.summary, 'Mock summary output');
      assert.match(calledUrl, /\/api\/generate$/);
      assert.match(requestBody, /AWS invoice/);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevProvider === undefined) delete process.env.DOCWIZ_LLM_PROVIDER;
      else process.env.DOCWIZ_LLM_PROVIDER = prevProvider;
      if (prevModel === undefined) delete process.env.DOCWIZ_OLLAMA_MODEL;
      else process.env.DOCWIZ_OLLAMA_MODEL = prevModel;
    }
  });
});

test('summarize accepts item kinds such as document via --kind', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-summarize-doc-kind-'));
    const filePath = path.join(dir, 'infra.md');
    await fs.writeFile(filePath, '# Infra\n\nArchitecture review notes for aws networking #infra\n', 'utf8');

    await runCli(['import', 'md', filePath], createIo().io);

    const originalFetch = globalThis.fetch;
    let requestBody = '';
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({ response: 'Document summary output' }), { status: 200 });
    }) as typeof fetch;

    const prevProvider = process.env.DOCWIZ_LLM_PROVIDER;
    const prevModel = process.env.DOCWIZ_OLLAMA_MODEL;

    try {
      process.env.DOCWIZ_LLM_PROVIDER = 'ollama';
      process.env.DOCWIZ_OLLAMA_MODEL = 'test-model';

      const io = createIo();
      const code = await runCli(['summarize', '#infra', '--kind', 'document', '--json'], io.io);
      assert.equal(code, 0);
      const parsed = JSON.parse(io.out.join('\n')) as { noteCount: number; summary: string };
      assert.equal(parsed.noteCount, 1);
      assert.equal(parsed.summary, 'Document summary output');
      assert.match(requestBody, /Architecture review notes/);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevProvider === undefined) delete process.env.DOCWIZ_LLM_PROVIDER;
      else process.env.DOCWIZ_LLM_PROVIDER = prevProvider;
      if (prevModel === undefined) delete process.env.DOCWIZ_OLLAMA_MODEL;
      else process.env.DOCWIZ_OLLAMA_MODEL = prevModel;
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('summarize --save persists summary and supports summaries/summary retrieval', async () => {
  await withTempStore(async () => {
    await runCli(['Remember', 'AWS', 'invoice', '#infra', '#reminder'], createIo().io);
    await runCli(['Why', 'did', 'deploy', 'fail', '#infra', '#question'], createIo().io);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(JSON.stringify({ response: 'Persisted mock summary' }), { status: 200 });
    }) as typeof fetch;

    const prevProvider = process.env.DOCWIZ_LLM_PROVIDER;
    const prevModel = process.env.DOCWIZ_OLLAMA_MODEL;

    try {
      process.env.DOCWIZ_LLM_PROVIDER = 'ollama';
      process.env.DOCWIZ_OLLAMA_MODEL = 'test-model';

      const summarizeIo = createIo();
      const summarizeCode = await runCli(['summarize', '#infra', '--save', '--json'], summarizeIo.io);
      assert.equal(summarizeCode, 0);
      const summarizeParsed = JSON.parse(summarizeIo.out.join('\n')) as { savedSummaryId: string | null; summary: string };
      assert.equal(summarizeParsed.summary, 'Persisted mock summary');
      assert.ok(summarizeParsed.savedSummaryId);

      const summariesIo = createIo();
      const summariesCode = await runCli(['summaries', '--json'], summariesIo.io);
      assert.equal(summariesCode, 0);
      const summariesParsed = JSON.parse(summariesIo.out.join('\n')) as Array<{ id: string; noteCount: number }>;
      assert.equal(summariesParsed.length, 1);
      assert.equal(summariesParsed[0].id, summarizeParsed.savedSummaryId);
      assert.equal(summariesParsed[0].noteCount, 2);

      const summaryIo = createIo();
      const summaryCode = await runCli(['summary', summarizeParsed.savedSummaryId!, '--json'], summaryIo.io);
      assert.equal(summaryCode, 0);
      const summaryParsed = JSON.parse(summaryIo.out.join('\n')) as {
        summary: { id: string; summaryText: string };
        notes: Array<{ id: string }>;
      };
      assert.equal(summaryParsed.summary.id, summarizeParsed.savedSummaryId);
      assert.equal(summaryParsed.summary.summaryText, 'Persisted mock summary');
      assert.equal(summaryParsed.notes.length, 2);
    } finally {
      globalThis.fetch = originalFetch;
      if (prevProvider === undefined) delete process.env.DOCWIZ_LLM_PROVIDER;
      else process.env.DOCWIZ_LLM_PROVIDER = prevProvider;
      if (prevModel === undefined) delete process.env.DOCWIZ_OLLAMA_MODEL;
      else process.env.DOCWIZ_OLLAMA_MODEL = prevModel;
    }
  });
});

test('legacy summary_notes links are migrated to summary_items automatically', async () => {
  await withTempStore(async (storePath) => {
    const now = new Date().toISOString();
    const sql = [
      'PRAGMA journal_mode=WAL;',
      'CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NULL, content TEXT NOT NULL, source_type TEXT NOT NULL, source_uri TEXT NULL, metadata_json TEXT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);',
      'CREATE TABLE IF NOT EXISTS item_tags (item_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (item_id, tag));',
      'CREATE TABLE IF NOT EXISTS summaries (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, query_text TEXT NULL, since_window TEXT NULL, kind_filter TEXT NULL, preset TEXT NULL, note_count INTEGER NOT NULL, summary_text TEXT NOT NULL);',
      'CREATE TABLE IF NOT EXISTS summary_notes (summary_id TEXT NOT NULL, note_id TEXT NOT NULL, PRIMARY KEY (summary_id, note_id));',
      `INSERT INTO items (id, kind, title, content, source_type, source_uri, metadata_json, created_at, updated_at) VALUES ('item-note-1', 'note', NULL, 'Legacy linked note #infra', 'cli', NULL, NULL, '${now}', '${now}');`,
      "INSERT INTO item_tags (item_id, tag) VALUES ('item-note-1', 'infra');",
      `INSERT INTO summaries (id, created_at, provider, model, query_text, since_window, kind_filter, preset, note_count, summary_text) VALUES ('sum-legacy-1', '${now}', 'ollama', 'test-model', '#infra', NULL, 'note', 'summary', 1, 'Legacy summary text');`,
      "INSERT INTO summary_notes (summary_id, note_id) VALUES ('sum-legacy-1', 'item-note-1');"
    ].join('\n');
    const seeded = spawnSync('sqlite3', ['-cmd', '.timeout 2000', storePath, sql], { encoding: 'utf8' });
    assert.equal(seeded.status, 0, seeded.stderr);

    const io = createIo();
    const code = await runCli(['summary', 'sum-legacy-1', '--json'], io.io);
    assert.equal(code, 0);
    const parsed = JSON.parse(io.out.join('\n')) as {
      summary: { id: string };
      notes: Array<{ id: string; rawText: string }>;
    };
    assert.equal(parsed.summary.id, 'sum-legacy-1');
    assert.equal(parsed.notes.length, 1);
    assert.equal(parsed.notes[0]?.id, 'item-note-1');
    assert.match(parsed.notes[0]?.rawText ?? '', /Legacy linked note/);
  });
});

test('themes --save accepts fenced JSON output and persists theme run', async () => {
  await withTempStore(async () => {
    await runCli(['Investigate', 'latency', '#infra', '#question'], createIo().io);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          response:
            '```json\n{"themes":[{"label":"Infra","description":"Infra work","noteIds":["n-placeholder"]}]}\n```'
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const prevProvider = process.env.DOCWIZ_LLM_PROVIDER;
    const prevModel = process.env.DOCWIZ_OLLAMA_MODEL;

    try {
      process.env.DOCWIZ_LLM_PROVIDER = 'ollama';
      process.env.DOCWIZ_OLLAMA_MODEL = 'test-model';

      const io = createIo();
      const code = await runCli(['themes', '#infra', '--save', '--json'], io.io);
      assert.equal(code, 0);
      const parsed = JSON.parse(io.out.join('\n')) as {
        savedThemeRunId: string | null;
        themes: Array<{ label: string }>;
      };
      assert.ok(parsed.savedThemeRunId);
      assert.equal(parsed.themes[0]?.label, 'Infra');
    } finally {
      globalThis.fetch = originalFetch;
      if (prevProvider === undefined) delete process.env.DOCWIZ_LLM_PROVIDER;
      else process.env.DOCWIZ_LLM_PROVIDER = prevProvider;
      if (prevModel === undefined) delete process.env.DOCWIZ_OLLAMA_MODEL;
      else process.env.DOCWIZ_OLLAMA_MODEL = prevModel;
    }
  });
});

test('find and show notes', async () => {
  await withTempStore(async () => {
    const capture1 = createIo();
    await runCli(['Review', 'AWS', 'bill', '#infra', '#admin', '#question'], capture1.io);
    const createdLine = capture1.out[0] ?? '';
    const idMatch = /Saved note ([^\s]+)/.exec(createdLine);
    assert.ok(idMatch);
    const noteId = idMatch[1];

    await runCli(['Buy', 'coffee', '#personal'], createIo().io);

    const find = createIo();
    const findCode = await runCli(['find', 'aws', '#infra', '--kind', 'question'], find.io);
    assert.equal(findCode, 0);
    assert.equal(find.out.length, 1);
    assert.match(find.out[0], /\[question\]/);

    const show = createIo();
    const showCode = await runCli(['show', noteId], show.io);
    assert.equal(showCode, 0);
    assert.match(show.out.join('\n'), /Review AWS bill/);
    assert.match(show.out.join('\n'), /kind: question/);
    assert.match(show.out.join('\n'), /#infra #admin #question/);
  });
});

test('show returns ambiguity error for non-unique prefix', async () => {
  await withTempStore(async (storePath) => {
    const now = new Date().toISOString();
    const sql = [
      'PRAGMA journal_mode=WAL;',
      'CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NULL, content TEXT NOT NULL, source_type TEXT NOT NULL, source_uri TEXT NULL, metadata_json TEXT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);',
      'CREATE TABLE IF NOT EXISTS item_tags (item_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (item_id, tag));',
      `INSERT INTO items (id, kind, title, content, source_type, source_uri, metadata_json, created_at, updated_at) VALUES ('abc111-one', 'note', NULL, 'First note #x', 'cli', NULL, NULL, '${now}', '${now}');`,
      `INSERT INTO items (id, kind, title, content, source_type, source_uri, metadata_json, created_at, updated_at) VALUES ('abc222-two', 'note', NULL, 'Second note #y', 'cli', NULL, NULL, '${now}', '${now}');`,
      "INSERT INTO item_tags (item_id, tag) VALUES ('abc111-one', 'x');",
      "INSERT INTO item_tags (item_id, tag) VALUES ('abc222-two', 'y');"
    ].join('\n');
    const seeded = spawnSync('sqlite3', ['-cmd', '.timeout 2000', storePath, sql], { encoding: 'utf8' });
    assert.equal(seeded.status, 0, seeded.stderr);

    const io = createIo();
    const code = await runCli(['show', 'abc'], io.io);
    assert.equal(code, 1);
    assert.match(io.err.join('\n'), /Ambiguous item id prefix/);
    assert.match(io.err.join('\n'), /abc111-one/);
    assert.match(io.err.join('\n'), /abc222-two/);
  });
});

test('rm deletes a note with --yes and removes it from listings', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Cleanup', 'candidate', '#ops', '#reminder'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const rmIo = createIo();
    const rmCode = await runCli(['rm', id!, '--yes', '--json'], rmIo.io);
    assert.equal(rmCode, 0);
    const rmParsed = JSON.parse(rmIo.out.join('\n')) as { deleted: boolean; id: string };
    assert.equal(rmParsed.deleted, true);
    assert.equal(rmParsed.id, id);

    const lsIo = createIo();
    const lsCode = await runCli(['ls', '--json'], lsIo.io);
    assert.equal(lsCode, 0);
    const notes = JSON.parse(lsIo.out.join('\n')) as Array<{ id: string }>;
    assert.equal(notes.length, 0);
  });
});

test('rm asks for confirmation and can cancel deletion', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Do', 'not', 'delete', 'me', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const io = createIo();
    const code = await runCli(['rm', id!], io.io, {
      confirm: async () => false
    });
    assert.equal(code, 1);
    assert.match(io.out.join('\n'), /Delete cancelled/);

    const showIo = createIo();
    const showCode = await runCli(['show', id!], showIo.io);
    assert.equal(showCode, 0);
  });
});

test('edit updates raw text, tags, kind and updatedAt', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Initial', 'note', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const beforeShow = createIo();
    await runCli(['show', id!, '--json'], beforeShow.io);
    const before = JSON.parse(beforeShow.out.join('\n')) as { updatedAt: string; kind: string; tags: string[] };

    const editIo = createIo();
    const editCode = await runCli(['edit', id!], editIo.io, {
      editTextInEditor: async () => 'Updated content for follow-up #infra #reminder'
    });
    assert.equal(editCode, 0);
    assert.match(editIo.out.join('\n'), /Updated note .* \[reminder\]/);

    const afterShow = createIo();
    const afterCode = await runCli(['show', id!, '--json'], afterShow.io);
    assert.equal(afterCode, 0);
    const after = JSON.parse(afterShow.out.join('\n')) as {
      rawText: string;
      tags: string[];
      kind: string;
      updatedAt: string;
    };
    assert.equal(after.rawText, 'Updated content for follow-up #infra #reminder');
    assert.deepEqual(after.tags, ['infra', 'reminder']);
    assert.equal(after.kind, 'reminder');
    assert.notEqual(after.updatedAt, before.updatedAt);
  });
});

test('edit rejects empty content and no-op edits', async () => {
  await withTempStore(async () => {
    const cap = createIo();
    await runCli(['Keep', 'same', '#ops'], cap.io);
    const id = /Saved note ([^\s]+)/.exec(cap.out[0] ?? '')?.[1];
    assert.ok(id);

    const noOpIo = createIo();
    const noOpCode = await runCli(['edit', id!], noOpIo.io, {
      editTextInEditor: async (text) => text
    });
    assert.equal(noOpCode, 0);
    assert.match(noOpIo.out.join('\n'), /No changes/);

    const emptyIo = createIo();
    const emptyCode = await runCli(['edit', id!], emptyIo.io, {
      editTextInEditor: async () => '   \n   '
    });
    assert.equal(emptyCode, 1);
    assert.match(emptyIo.err.join('\n'), /empty/);
  });
});

test('migrate command is rejected after legacy compatibility removal', async () => {
  await withTempStore(async () => {
    const io = createIo();
    const code = await runCli(['migrate', 'notes-to-items'], io.io);
    assert.equal(code, 1);
    assert.match(io.err.join('\n'), /migrate.*removed/i);

    const lsIo = createIo();
    const lsCode = await runCli(['ls', '--json'], lsIo.io);
    assert.equal(lsCode, 0);
    assert.deepEqual(JSON.parse(lsIo.out.join('\n')), []);
  });
});

test('import md imports a single markdown file and show returns item details', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-import-md-'));
    const filePath = path.join(dir, 'architecture.md');
    await fs.writeFile(filePath, '# Architecture Notes\n\nDecision draft for API gateway. #architecture #decision\n', 'utf8');

    try {
      const importIo = createIo();
      const importCode = await runCli(['import', 'md', filePath, '--json'], importIo.io);
      assert.equal(importCode, 0);
      const importParsed = JSON.parse(importIo.out.join('\n')) as {
        importedCount: number;
        skippedCount: number;
        items: Array<{ id: string; kind: string; title: string | null; tags: string[]; metadataJson: string | null }>;
      };
      assert.equal(importParsed.importedCount, 1);
      assert.equal(importParsed.skippedCount, 0);
      assert.equal(importParsed.items[0].kind, 'document');
      assert.equal(importParsed.items[0].title, 'Architecture Notes');
      assert.deepEqual(importParsed.items[0].tags, ['architecture', 'decision']);
      assert.match(importParsed.items[0].metadataJson ?? '', /fileHashSha256/);

      const showIo = createIo();
      const showCode = await runCli(['show', importParsed.items[0].id, '--json'], showIo.io);
      assert.equal(showCode, 0);
      const shown = JSON.parse(showIo.out.join('\n')) as { sourceType: string; sourceUri: string; content: string };
      assert.equal(shown.sourceType, 'import_md');
      assert.equal(shown.sourceUri, filePath);
      assert.match(shown.content, /Decision draft/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('import md imports directories and ls/find support unified item browsing with --kind filters', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-import-dir-'));
    await fs.mkdir(path.join(dir, 'nested'));
    await fs.writeFile(path.join(dir, 'one.md'), '# Infra\nAWS invoice follow-up #infra #admin\n', 'utf8');
    await fs.writeFile(path.join(dir, 'nested', 'two.md'), 'Latency investigation #infra #question\n', 'utf8');
    await fs.writeFile(path.join(dir, 'ignore.txt'), 'not markdown', 'utf8');

    try {
      const importIo = createIo();
      const importCode = await runCli(['import', 'md', dir], importIo.io);
      assert.equal(importCode, 0);
      assert.match(importIo.out.join('\n'), /Imported 2 markdown items/);

      const listIo = createIo();
      const listCode = await runCli(['ls', '#infra', '--kind', 'document', '--json'], listIo.io);
      assert.equal(listCode, 0);
      const listed = JSON.parse(listIo.out.join('\n')) as Array<{ id: string; kind: string; tags: string[] }>;
      assert.equal(listed.length, 2);
      assert.ok(listed.every((item) => item.kind === 'document'));
      assert.ok(listed.every((item) => item.tags.includes('infra')));

      const findIo = createIo();
      const findCode = await runCli(['find', 'latency', '#infra', '--kind', 'document', '--json'], findIo.io);
      assert.equal(findCode, 0);
      const filtered = JSON.parse(findIo.out.join('\n')) as Array<{ content: string }>;
      assert.equal(filtered.length, 1);
      assert.match(filtered[0].content, /Latency investigation/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('show returns ambiguity error for non-unique item prefix', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-import-ambig-'));
    await fs.writeFile(path.join(dir, 'a.md'), 'A content #x', 'utf8');
    await fs.writeFile(path.join(dir, 'b.md'), 'B content #y', 'utf8');

    try {
      const imported = createIo();
      await runCli(['import', 'md', dir, '--json'], imported.io);
      const parsed = JSON.parse(imported.out.join('\n')) as { items: Array<{ id: string }> };
      assert.equal(parsed.items.length, 2);
      const prefix = parsed.items[0].id.slice(0, 2);

      const io = createIo();
      const code = await runCli(['show', prefix], io.io);
      assert.equal(code, 1);
      assert.match(io.err.join('\n'), /Ambiguous item id prefix/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('import md skips duplicates by source_uri + file hash and imports changed file as new item', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-import-dedupe-'));
    const filePath = path.join(dir, 'dedupe.md');
    await fs.writeFile(filePath, '# Dedupe\nsame content #x\n', 'utf8');

    try {
      const firstIo = createIo();
      const firstCode = await runCli(['import', 'md', filePath, '--json'], firstIo.io);
      assert.equal(firstCode, 0);
      const firstParsed = JSON.parse(firstIo.out.join('\n')) as { importedCount: number; skippedCount: number };
      assert.equal(firstParsed.importedCount, 1);
      assert.equal(firstParsed.skippedCount, 0);

      const secondIo = createIo();
      const secondCode = await runCli(['import', 'md', filePath, '--json'], secondIo.io);
      assert.equal(secondCode, 0);
      const secondParsed = JSON.parse(secondIo.out.join('\n')) as {
        importedCount: number;
        skippedCount: number;
        skipped: Array<{ reason: string }>;
      };
      assert.equal(secondParsed.importedCount, 0);
      assert.equal(secondParsed.skippedCount, 1);
      assert.equal(secondParsed.skipped[0]?.reason, 'duplicate_source_and_hash');

      await fs.writeFile(filePath, '# Dedupe\nchanged content #x #y\n', 'utf8');

      const thirdIo = createIo();
      const thirdCode = await runCli(['import', 'md', filePath, '--json'], thirdIo.io);
      assert.equal(thirdCode, 0);
      const thirdParsed = JSON.parse(thirdIo.out.join('\n')) as { importedCount: number; skippedCount: number };
      assert.equal(thirdParsed.importedCount, 1);
      assert.equal(thirdParsed.skippedCount, 0);

      const itemsIo = createIo();
      await runCli(['ls', '--kind', 'document', '--json'], itemsIo.io);
      const items = JSON.parse(itemsIo.out.join('\n')) as Array<{ sourceUri: string }>;
      assert.equal(items.filter((item) => item.sourceUri === filePath).length, 2);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('note links resolves markdown path links and reports backlinks', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-links-path-'));
    await fs.writeFile(path.join(dir, 'source.md'), '# Source\nSee [target](./target.md#decision).\n', 'utf8');
    await fs.writeFile(path.join(dir, 'target.md'), '# Target {#decision}\nBody.\n', 'utf8');
    try {
      const importedIo = createIo();
      const importedCode = await runCli(['import', 'md', dir, '--json'], importedIo.io);
      assert.equal(importedCode, 0);
      const imported = JSON.parse(importedIo.out.join('\n')) as {
        items: Array<{ id: string; title: string | null; sourceUri: string | null }>;
      };
      const target = imported.items.find((item) => item.sourceUri?.endsWith('/target.md'));
      assert.ok(target);

      const linksIo = createIo();
      const linksCode = await runCli(['links', target!.id, '--json'], linksIo.io);
      assert.equal(linksCode, 0);
      const links = JSON.parse(linksIo.out.join('\n')) as {
        item: { id: string };
        outboundLinks: Array<{ rawTarget: string; resolvedItemId: string | null }>;
        backlinks: Array<{ sourceItemId: string; rawTarget: string }>;
      };
      assert.equal(links.item.id, target!.id);
      assert.equal(links.backlinks.length, 1);
      assert.equal(links.backlinks[0]?.rawTarget, './target.md#decision');
      assert.equal(links.outboundLinks.length, 0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('note links resolves note:// references after edit and emits stable json shape', async () => {
  await withTempStore(async () => {
    const itemA = createIo();
    await runCli(['Primary', 'item', '#infra'], itemA.io);
    const idA = /Saved note ([^\s]+)/.exec(itemA.out[0] ?? '')?.[1];
    assert.ok(idA);

    const itemB = createIo();
    await runCli(['Secondary', 'item', '#infra'], itemB.io);
    const idB = /Saved note ([^\s]+)/.exec(itemB.out[0] ?? '')?.[1];
    assert.ok(idB);

    const editIo = createIo();
    const editCode = await runCli(['edit', idB!], editIo.io, {
      editTextInEditor: async () => `Secondary item update #infra\n\nSee [primary](note://${idA}#context).`
    });
    assert.equal(editCode, 0);

    const linksIo = createIo();
    const linksCode = await runCli(['links', idA!, '--json'], linksIo.io);
    assert.equal(linksCode, 0);
    const links = JSON.parse(linksIo.out.join('\n')) as {
      item: { id: string };
      outboundLinks: Array<unknown>;
      backlinks: Array<{ sourceItemId: string; rawTarget: string; text: string | null }>;
    };
    assert.equal(links.item.id, idA);
    assert.ok(Array.isArray(links.outboundLinks));
    assert.ok(Array.isArray(links.backlinks));
    assert.equal(links.backlinks.length, 1);
    assert.equal(links.backlinks[0]?.sourceItemId, idB);
    assert.equal(links.backlinks[0]?.rawTarget, `note://${idA}#context`);
    assert.equal(links.backlinks[0]?.text, 'primary');
  });
});

test('note links uses same id resolution semantics as show', async () => {
  await withTempStore(async () => {
    const importedIo = createIo();
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-links-ambig-'));
    await fs.writeFile(path.join(dir, 'a.md'), '# A\nA content\n', 'utf8');
    await fs.writeFile(path.join(dir, 'b.md'), '# B\nB content\n', 'utf8');
    try {
      await runCli(['import', 'md', dir, '--json'], importedIo.io);
      const parsed = JSON.parse(importedIo.out.join('\n')) as { items: Array<{ id: string }> };
      assert.equal(parsed.items.length, 2);

      const ids = parsed.items.map((item) => item.id);
      let ambiguousPrefix: string | null = null;
      for (let len = 1; len <= Math.min(ids[0]!.length, ids[1]!.length); len += 1) {
        const candidate = ids[0]!.slice(0, len);
        if (ids.filter((id) => id.startsWith(candidate)).length > 1) {
          ambiguousPrefix = candidate;
          break;
        }
      }
      assert.ok(ambiguousPrefix);

      const ambiguousIo = createIo();
      const ambiguousCode = await runCli(['links', ambiguousPrefix!], ambiguousIo.io);
      assert.equal(ambiguousCode, 1);
      assert.match(ambiguousIo.err.join('\n'), /Ambiguous item id prefix/);

      const missingIo = createIo();
      const missingCode = await runCli(['links', 'does-not-exist'], missingIo.io);
      assert.equal(missingCode, 1);
      assert.match(missingIo.err.join('\n'), /Item not found/);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('edit and rm work for imported document items', async () => {
  await withTempStore(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-item-edit-rm-'));
    const filePath = path.join(dir, 'doc.md');
    await fs.writeFile(filePath, '# Imported Doc\noriginal body #arch\n', 'utf8');
    try {
      const importedIo = createIo();
      await runCli(['import', 'md', filePath, '--json'], importedIo.io);
      const imported = JSON.parse(importedIo.out.join('\n')) as { items: Array<{ id: string }> };
      const id = imported.items[0]?.id;
      assert.ok(id);

      const editIo = createIo();
      const editCode = await runCli(['edit', id!], editIo.io, {
        editTextInEditor: async () => '# Imported Doc\nedited body #architecture #decision\n'
      });
      assert.equal(editCode, 0);
      assert.match(editIo.out.join('\n'), /Updated item .* \[document\]/);

      const showIo = createIo();
      await runCli(['show', id!, '--json'], showIo.io);
      const shown = JSON.parse(showIo.out.join('\n')) as { content: string; tags: string[]; itemKind?: string; kind?: string };
      const content = 'content' in shown ? shown.content : '';
      assert.match(content, /edited body/);

      const rmIo = createIo();
      const rmCode = await runCli(['rm', id!, '--yes', '--json'], rmIo.io);
      assert.equal(rmCode, 0);
      const rmParsed = JSON.parse(rmIo.out.join('\n')) as { deleted: boolean };
      assert.equal(rmParsed.deleted, true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

test('bin wrapper can execute help via tsx without build', async () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const binPath = path.resolve(testDir, '../bin/note.mjs');
  const result = spawnSync(process.execPath, [binPath, 'help'], {
    cwd: path.resolve(testDir, '../../..'),
    env: process.env,
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /--since/);
  assert.match(result.stdout, /--json/);
});

test('bin wrapper captures piped stdin (no args and dash arg)', async () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(testDir, '../../..');
  const binPath = path.resolve(testDir, '../bin/note.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docwiz-note-cli-bin-'));
  const storePath = path.join(dir, 'notes.sqlite');
  const configPath = path.join(dir, 'config.json');

  try {
    const env = { ...process.env, DOCWIZ_NOTE_STORE_PATH: storePath, DOCWIZ_NOTE_CONFIG_PATH: configPath };

    const pipedNoArgs = spawnSync(process.execPath, [binPath], {
      cwd: repoRoot,
      env,
      encoding: 'utf8',
      input: 'Piped note one #pipe #stdin #reminder\n'
    });
    assert.equal(pipedNoArgs.status, 0, pipedNoArgs.stderr);
    assert.match(pipedNoArgs.stdout, /Saved note .*\[reminder\]/);

    const pipedDash = spawnSync(process.execPath, [binPath, '-'], {
      cwd: repoRoot,
      env,
      encoding: 'utf8',
      input: 'Piped note two #pipe #task\n'
    });
    assert.equal(pipedDash.status, 0, pipedDash.stderr);
    assert.match(pipedDash.stdout, /Saved note .*\[task\]/);

    const listed = spawnSync(process.execPath, [binPath, 'ls', '#pipe', '--json'], {
      cwd: repoRoot,
      env,
      encoding: 'utf8'
    });
    assert.equal(listed.status, 0, listed.stderr);
    const listedParsed = JSON.parse(listed.stdout) as Array<{ rawText: string }>;
    assert.equal(listedParsed.length, 2);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
