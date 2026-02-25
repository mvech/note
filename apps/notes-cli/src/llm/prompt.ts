import type { SummaryRequest } from './types.js';

function serializeNotes(request: SummaryRequest) {
  return request.notes
    .map((note, index) => {
      const tags = note.tags.length ? note.tags.map((tag) => `#${tag}`).join(' ') : '(none)';
      return [
        `Note ${index + 1}`,
        `id: ${note.id}`,
        `created_at: ${note.createdAt}`,
        `kind: ${note.kind}`,
        `tags: ${tags}`,
        `text: ${note.rawText}`
      ].join('\n');
    })
    .join('\n\n---\n\n');
}

export function buildNotesSummaryPrompt(request: SummaryRequest) {
  const preset = request.preset ?? 'summary';
  const userGoal = request.userPrompt?.trim() ? `Additional instruction: ${request.userPrompt.trim()}\n\n` : '';
  const notesBlock = serializeNotes(request);

  const presetInstruction: Record<string, string[]> = {
    summary: [
      'Produce a concise summary with:',
      '- key themes',
      '- open tasks/reminders',
      '- notable questions',
      '- suggested next actions (if any)'
    ],
    'weekly-review': [
      'Produce a weekly review style summary with:',
      '- main themes by frequency/importance',
      '- decisions implied by the notes',
      '- unresolved questions',
      '- next-week focus suggestions'
    ],
    'action-items': [
      'Extract action-oriented output only.',
      'Return:',
      '- open tasks/reminders',
      '- blockers/questions requiring follow-up',
      '- immediate next actions'
    ]
  };

  return [
    'You are summarizing a personal CLI notes stream.',
    ...presetInstruction[preset],
    'Do not invent facts beyond the notes provided.',
    '',
    userGoal,
    `Total notes: ${request.notes.length}`,
    '',
    notesBlock
  ].join('\n');
}

export function buildThemesPrompt(request: SummaryRequest) {
  const notesBlock = serializeNotes(request);
  const userGoal = request.userPrompt?.trim() ? `Additional instruction: ${request.userPrompt.trim()}\n\n` : '';

  return [
    'Analyze the notes and extract themes.',
    'Return ONLY valid JSON (no markdown, no prose) with this exact shape:',
    '{"themes":[{"label":"...","description":"...","noteIds":["id1","id2"]}]}',
    'Rules:',
    '- 3 to 8 themes',
    '- use noteIds that exist in the provided notes',
    '- group notes by recurring topics/problems/workstreams',
    '- keep descriptions concise',
    '',
    userGoal,
    `Total notes: ${request.notes.length}`,
    '',
    notesBlock
  ].join('\n');
}
