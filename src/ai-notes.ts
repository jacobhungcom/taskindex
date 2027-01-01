// Notes for AI clients: "rules" only the user writes, "notes" the AI keeps up to date over MCP (docs/ai-notes.md).
// Kept in their own table, not in the transaction log: the log can never forget, and a pasted secret must be removable.
export const AI_NOTES_LIMIT = 4000;
const HISTORY = 20;
export type NoteSection = 'rules' | 'notes';
interface VersionRow { id: number; content: string; summary: string; token_id: string; at: string; name: string | null; kind: string | null }
export class NotesError extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }

/** Characters as people count them: an emoji or a rare Chinese character is one, not two. */
export const noteLength = (text: string) => [...text].length;

const KNOWN_KEYS = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}|\bxai-[A-Za-z0-9]{16,}|\bgh[pousr]_[A-Za-z0-9]{20,}|\bgithub_pat_\w{20,}|\bA(?:KIA|SIA)[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\bxox[a-z]-[\w-]{10,}|\beyJ[\w-]{8,}\.[\w-]{8,}|\b[ut]_[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{20,}|\bBearer\s+[A-Za-z0-9._~+/=-]{16,}|:\/\/[^\s/:@]+:[^\s/@]+@/i;
// "密碼：abc123", "API key = …". The value has to look like one: "密碼：在密碼管理器" and "token: stored elsewhere" are fine.
// The value is only looked at, not consumed, so every label on a line is checked, also one inside a skipped value or URL.
const LABELLED = /(?:密碼|密码|口令|金鑰|密鑰|權杖|救援碼|驗證碼|設定碼|pass(?:word|wd|code|phrase)|\bpwd|\bpin(?:\s?code)?\b|secret|token|api[\s_-]?key|access[\s_-]?key)["'`*]*\s*(?:[:=]|是|為|\bis\b)\s*["'`*]*(?=([\x21-\x7e]{4,})([^\n]*))/gi;
const TASKINDEX_ID = /\b(?:task|project|folder|tag|perspective)-[a-f0-9]{32}\b|\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/gi;

/** Best effort: catches keys with a known shape, long random strings and labelled passwords. A plain word used as a password gets through. */
export function looksSecret(input: string): boolean {
  const text = input.normalize('NFKC');
  if (KNOWN_KEYS.test(text)) return true;
  for (const [, value = '', rest = ''] of text.matchAll(LABELLED)) {
    if (/^https?:\/\//i.test(value)) continue;
    if (/[^A-Za-z.,;]/.test(value) || !rest.trim()) return true;
  }
  const plain = text.replace(/https?:\/\/\S+/gi, ' ').replace(TASKINDEX_ID, ' ');
  for (const [word] of plain.matchAll(/[A-Za-z0-9+/_=-]{24,}/g)) {
    if (/^[a-f0-9]{32,}$/i.test(word)) return true;
    if (/[a-z]/.test(word) && /[A-Z]/.test(word) && /\d/.test(word) && !word.includes('/')) return true;
  }
  return false;
}

export class AiNotes {
  constructor(private readonly sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS ai_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, section TEXT NOT NULL, content TEXT NOT NULL,
      summary TEXT NOT NULL, token_id TEXT NOT NULL, at TEXT NOT NULL
    )`);
  }
  private versions(section: NoteSection): VersionRow[] {
    return this.sql.exec('SELECT n.id, n.content, n.summary, n.token_id, n.at, t.name, t.kind FROM ai_notes n LEFT JOIN tokens t ON t.id = n.token_id WHERE n.section = ? ORDER BY n.id DESC', section).toArray() as unknown as VersionRow[];
  }
  /** What an AI client gets: the texts and the version to send back with a change. */
  forAi() {
    const rules = this.versions('rules')[0], notes = this.versions('notes')[0];
    const used = noteLength(rules?.content ?? '') + noteLength(notes?.content ?? '');
    return { rules: rules?.content ?? '', notes: notes?.content ?? '', version: notes?.id ?? 0, updatedAt: notes?.at ?? null, updatedBy: notes?.name ?? null, used, limit: AI_NOTES_LIMIT };
  }
  forWeb() {
    const shape = (row: VersionRow) => ({ version: row.id, content: row.content, summary: row.summary, at: row.at, by: row.name, ai: row.kind === 'ai' });
    const empty = { version: 0, content: '', summary: '', at: null, by: null, ai: false };
    const [rules] = this.versions('rules'), [notes, ...older] = this.versions('notes');
    return { rules: rules ? shape(rules) : empty, notes: notes ? shape(notes) : empty, older: older.map(shape), limit: AI_NOTES_LIMIT };
  }
  save(section: NoteSection, input: unknown, baseVersion: unknown, summaryInput: unknown, tokenId: string): void {
    if (typeof input !== 'string') throw new NotesError(400, 'invalid', 'content must be text');
    const summary = typeof summaryInput === 'string' ? summaryInput.trim() : '';
    if (noteLength(summary) > 100) throw new NotesError(400, 'invalid', 'summary must be 100 characters or fewer');
    const content = input.replace(/\r\n?/g, '\n').trim(), current = this.versions(section)[0];
    // A retry of a change that already went through.
    if (content === (current?.content ?? '')) return;
    if (baseVersion !== (current?.id ?? 0)) throw new NotesError(409, 'changed', 'The notes changed since you read them. Read them again, merge your change into the new text, then send it with the new version.');
    const other = noteLength(this.versions(section === 'rules' ? 'notes' : 'rules')[0]?.content ?? '');
    if (noteLength(content) + other > AI_NOTES_LIMIT) throw new NotesError(400, 'too_long', `Rules and notes together may have ${AI_NOTES_LIMIT} characters; the other part uses ${other} and this text has ${noteLength(content)}. Shorten or drop outdated entries.`);
    if (looksSecret(content) || looksSecret(summary)) throw new NotesError(400, 'secret', 'Not saved: this looks like it contains a password, key or token. Remove it; never put secrets in these notes.');
    this.sql.exec('INSERT INTO ai_notes (section, content, summary, token_id, at) VALUES (?, ?, ?, ?, ?)', section, content, summary, tokenId, new Date().toISOString());
    // Rules keep only the current text; notes keep earlier versions to go back to.
    this.sql.exec('DELETE FROM ai_notes WHERE section = ? AND id NOT IN (SELECT id FROM ai_notes WHERE section = ? ORDER BY id DESC LIMIT ?)', section, section, section === 'rules' ? 1 : HISTORY + 1);
  }
  /** The current text of both parts for the daily backup and the export; null when nothing was ever saved here. */
  markdown(): string | null {
    const rules = this.versions('rules')[0], notes = this.versions('notes')[0];
    return rules || notes ? `# 我的規則 / My rules\n\n${rules?.content ?? ''}\n\n# AI 筆記 / AI notes\n\n${notes?.content ?? ''}\n` : null;
  }
  /** Removes an earlier version for good, for example one that held something private. The current text stays. */
  forget(version: unknown): void {
    if (typeof version !== 'number' || version === this.versions('notes')[0]?.id || version === this.versions('rules')[0]?.id) throw new NotesError(400, 'invalid', 'Only earlier versions can be deleted');
    this.sql.exec('DELETE FROM ai_notes WHERE id = ?', version);
  }
}
