// Settings › AI notes: rules you write, notes the AI keeps, and earlier versions (docs/ai-notes.md).
// Not part of the synced log, so it is fetched when the page opens and never shown from the offline cache.
import { t, getLanguage } from './i18n';
import { esc } from './html';
type Section = 'rules' | 'notes';
interface Version { version: number; content: string; summary: string; at: string | null; by: string | null; ai: boolean }
interface Data { rules: Version; notes: Version; older: Version[]; limit: number }
interface Hooks { api: (path: string, init?: RequestInit) => Promise<Response>; render: () => void; visible: () => boolean; notify: (text: string) => void }
let hooks: Hooks, data: Data | null = null, loading = false, failed = false, busy = false, error = '';
let editing: { section: Section; text: string; base: number } | null = null;
let openVersion: number | null = null, confirmDelete: number | null = null, generation = 0;
const length = (text: string) => [...text].length;
const when = (at: string | null) => at ? new Date(at).toLocaleString(getLanguage() === 'en' ? 'en-US' : 'zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const button = (action: string, key: string, extra = '', primary = false) => `<button type="button" class="conflict-button${primary ? ' primary' : ''}" data-ai-notes="${action}" ${extra} ${busy ? 'disabled' : ''}>${esc(t(key))}</button>`;

/** Fetch again each time the page is opened; an open editor keeps its text and its base version. */
export function openAiNotes(): void {
  if (loading) return;
  const mine = ++generation; loading = true; failed = false;
  void hooks.api('/v1/ai-notes').then(async response => {
    if (!response.ok) throw Error(String(response.status));
    const next = await response.json() as Data; if (mine === generation) data = next;
  }).catch(() => { if (mine === generation) failed = true; }).finally(() => { if (mine === generation) { loading = false; if (hooks.visible()) hooks.render(); } });
}
export function clearAiNotes(): void { generation++; data = null; loading = false; failed = false; busy = false; error = ''; editing = null; openVersion = null; confirmDelete = null; }

const total = () => data ? length(editing?.section === 'rules' ? editing.text.trim() : data.rules.content) + length(editing?.section === 'notes' ? editing.text.trim() : data.notes.content) : 0;
const count = () => t('aiNotes.count', { used: total().toLocaleString('en-US'), limit: (data?.limit ?? 0).toLocaleString('en-US') });
function part(section: Section): string {
  const value = data![section], edit = editing?.section === section, title = t(`aiNotes.${section}`);
  const foot = section === 'notes' && value.at ? `<span>${esc(t('aiNotes.last'))} <b class="${value.ai ? 'by-ai' : ''}">${esc(value.by ?? '—')}</b> · ${esc(when(value.at))}</span>` : '<span></span>';
  const over = total() > data!.limit;
  return `<section class="ai-notes-box" data-notes-section="${section}"><div class="ai-notes-top"><div><h2 id="ai-notes-${section}-title">${esc(title)}</h2><small>${esc(t(`aiNotes.${section}Hint`))}</small></div>${editing ? '' : button('edit', 'aiNotes.edit', `data-section="${section}" aria-label="${esc(`${t('aiNotes.edit')} ${title}`)}"`)}</div>
  ${edit ? `<div class="ai-notes-edit"><textarea id="ai-notes-text" rows="10" spellcheck="false" aria-labelledby="ai-notes-${section}-title" aria-describedby="ai-notes-error" placeholder="${esc(t(`aiNotes.${section}Example`))}">${esc(editing!.text)}</textarea><p class="error" id="ai-notes-error" role="alert">${esc(error)}</p><div class="conflict-actions">${button('save', 'aiNotes.save', '', true)}${button('cancel', 'aiNotes.cancel')}</div></div>`
    : value.content ? `<pre>${esc(value.content)}</pre>` : `<p class="ai-notes-empty">${esc(t(`aiNotes.${section}Empty`))}</p>`}
  ${edit || section === 'notes' ? `<div class="ai-notes-foot">${foot}<span id="${edit ? 'ai-notes-count' : ''}" class="${over ? 'over' : ''}">${esc(count())}</span></div>` : ''}</section>`;
}
function history(): string {
  if (!data!.older.length) return '';
  return `<section class="ai-notes-box" id="ai-notes-history"><div class="ai-notes-top"><div><h2>${esc(t('aiNotes.history'))}</h2><small>${esc(t('aiNotes.historyHint'))}</small></div></div><ul>${data!.older.map(row => {
    const open = openVersion === row.version, id = `data-version="${row.version}"`;
    return `<li><div class="ai-notes-row"><div>${esc(row.summary || t('aiNotes.noSummary'))}<small>${esc(row.by ?? '—')} · ${esc(when(row.at))}</small></div>${button('toggle', open ? 'aiNotes.hide' : 'aiNotes.show', `${id} aria-expanded="${open}"`)}</div>${open ? `<pre>${esc(row.content || t('aiNotes.blank'))}</pre><div class="conflict-actions">${confirmDelete === row.version ? `<span>${esc(t('aiNotes.deleteAsk'))}</span>${button('delete-confirm', 'aiNotes.delete', id, true)}${button('delete-cancel', 'aiNotes.cancel')}` : `${button('restore', 'aiNotes.restore', id)}${button('delete', 'aiNotes.deleteMore', id)}`}</div>` : ''}</li>`;
  }).join('')}</ul></section>`;
}
export function aiNotesMarkup(): string {
  const intro = `<p class="muted ai-note">${esc(t('aiNotes.intro'))}</p><p class="ai-notes-warning"><strong>${esc(t('aiNotes.warning'))}</strong> ${esc(t('aiNotes.warningMore'))}</p>`;
  if (!data) return `${intro}<p role="status">${esc(t(failed ? 'aiNotes.failed' : 'auth.loading'))}</p>${failed ? button('retry', 'aiNotes.retry') : ''}`;
  return `${intro}${!editing && error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}${part('rules')}${part('notes')}${editing ? '' : history()}`;
}
async function send(method: 'PUT' | 'DELETE', body: unknown): Promise<boolean> {
  const mine = generation; busy = true; error = ''; hooks.render();
  try {
    const response = await hooks.api('/v1/ai-notes', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const value = await response.json() as Data & { error?: string };
    if (mine !== generation) return false;
    if (response.ok) { data = value; return true; }
    error = t(['changed', 'too_long', 'secret'].includes(value.error ?? '') ? `aiNotes.error.${value.error}` : 'aiNotes.error.failed');
    // Someone else saved first: show their text next time, and let a second Save overwrite it knowingly.
    if (value.error === 'changed') { const latest = await hooks.api('/v1/ai-notes'); if (latest.ok && mine === generation) { data = await latest.json() as Data; if (editing) editing.base = data[editing.section].version; } }
    return false;
  } catch { if (mine === generation) error = t('aiNotes.error.failed'); return false; }
  finally { if (mine === generation) { busy = false; hooks.render(); } }
}
async function act(button: HTMLElement): Promise<void> {
  const action = button.dataset.aiNotes, version = Number(button.dataset.version);
  if (action === 'retry') { openAiNotes(); hooks.render(); return; }
  if (!data || busy) return;
  if (action === 'edit') { const section = button.dataset.section as Section; editing = { section, text: data[section].content, base: data[section].version }; error = ''; hooks.render(); document.getElementById('ai-notes-text')?.focus(); return; }
  if (action === 'cancel') { editing = null; error = ''; }
  if (action === 'toggle') { openVersion = openVersion === version ? null : version; confirmDelete = null; }
  if (action === 'delete') confirmDelete = version;
  if (action === 'delete-cancel') confirmDelete = null;
  if (action === 'save' && editing) {
    const { section, text, base } = editing;
    if (await send('PUT', { section, content: text, baseVersion: base, summary: section === 'notes' ? t('aiNotes.byHand') : '' })) { editing = null; hooks.notify(t('aiNotes.saved')); }
  }
  if (action === 'restore') { const old = data.older.find(row => row.version === version); if (old && await send('PUT', { section: 'notes', content: old.content, baseVersion: data.notes.version, summary: t('aiNotes.restored', { at: when(old.at) }) })) { openVersion = null; hooks.notify(t('aiNotes.saved')); } }
  if (action === 'delete-confirm' && await send('DELETE', { version })) { openVersion = null; confirmDelete = null; }
  hooks.render();
}
export function installAiNotes(next: Hooks): void {
  hooks = next;
  document.addEventListener('click', event => { const target = (event.target as HTMLElement).closest<HTMLElement>('[data-ai-notes]'); if (target) void act(target); });
  document.addEventListener('input', event => {
    const input = event.target as HTMLTextAreaElement; if (input.id !== 'ai-notes-text' || !editing) return;
    editing.text = input.value; const counter = document.getElementById('ai-notes-count');
    if (counter) { counter.textContent = count(); counter.classList.toggle('over', total() > (data?.limit ?? 0)); }
  }, true);
}
