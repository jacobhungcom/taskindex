import { describe, expect, it } from 'vitest';
import { replay } from '../src/core/state';
import { criticalPath, handsOnLoad, scopeCriticalPath, criticalPathReport } from '../src/core/critical-path';
import type { Dependency } from '../src/core/dependencies';
import type { Op } from '../src/core/types';
import type { StoredTransaction } from '../src/protocol';

const tx = (ops: Op[]): StoredTransaction => ({seq: 1, id: 't1', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}});
const task = (id: string, fields: Record<string, unknown> = {}): Op => ({op: 'create', entity: 'task', id, fields: {name: id, location: {kind: 'project', id: 'p'}, ...fields}});
const dep = (taskId: string, type: Dependency['type'] = 'FS', lagDays = 0): Dependency => ({taskId, type, lagDays});
const NOW = '2026-11-02T09:00';
const run = (ops: Op[], now = NOW) => { const s = replay([tx([{op: 'create', entity: 'project', id: 'p', fields: {name: 'p'}}, ...ops])]); return {s, r: criticalPath(s, Object.keys(s.entities.task), now)}; };
const bar = (from: string, to: string, extra: Record<string, unknown> = {}) => ({plannedAt: `${from}T09:00`, plannedEndAt: `${to}T17:00`, ...extra});

describe('critical path', () => {
  // TaskIndex release: build → submit → review (waiting) → launch; the site can slip.
  const release = [
    task('build', bar('2026-11-02', '2026-11-04')),
    task('submit', {...bar('2026-11-05', '2026-11-05'), dependsOn: [dep('build')]}),
    task('review', {...bar('2026-11-05', '2026-11-08'), dependsOn: [dep('submit')]}),
    task('launch', {plannedAt: '2026-11-10T09:00', milestone: true, dependsOn: [dep('review')]}),
    task('site', {...bar('2026-11-02', '2026-11-03'), dependsOn: []}),
    task('pages', {...bar('2026-11-04', '2026-11-05'), dependsOn: [dep('site')]}),
  ];

  it('forward and backward pass: inclusive working-day FS chain is critical and the side chain shows its float', () => {
    const {r} = run(release);
    expect(r.finish).toBe('2026-11-10');
    // Inclusive working days: review starts Friday 11/6, ends Monday 11/9; launch follows Tuesday.
    expect(r.path).toEqual(['build', 'submit', 'review', 'launch']);
    expect(r.tasks.get('launch')).toMatchObject({es: '2026-11-10', ef: '2026-11-10', float: 0, critical: true});
    expect(r.tasks.get('build')).toMatchObject({float: 0, critical: true}); // next-working-day FS consumes the gap
    expect(r.tasks.get('review')).toMatchObject({es: '2026-11-06', ef: '2026-11-09', lf: '2026-11-09', float: 0});
    expect(r.tasks.get('site')).toMatchObject({es: '2026-11-02', ef: '2026-11-03', float: 3, critical: false});
    expect(r.tasks.get('pages')).toMatchObject({es: '2026-11-04', ef: '2026-11-05', ls: '2026-11-09', float: 3});
  });

  it('without the fixed launch day, the whole release chain has no float', () => {
    const {r} = run(release.map(op => (op as {id: string}).id === 'launch' ? task('launch', {milestone: true, dependsOn: [dep('review')]}) : op));
    expect(r.finish).toBe('2026-11-10');
    // The full chain is contiguous in working days, including the milestone FS transition.
    expect(r.path).toEqual(['build', 'submit', 'review', 'launch']);
    expect(r.tasks.get('build')!.float).toBe(0);
    expect(r.tasks.get('pages')!.float).toBe(3);
  });

  it('a due day is a deadline: missing it gives negative float', () => {
    const {r} = run([task('a', bar('2026-11-02', '2026-11-06')), task('b', {...bar('2026-11-07', '2026-11-08'), dueAt: '2026-11-07T17:00', dependsOn: [dep('a')]})]);
    expect(r.tasks.get('b')).toMatchObject({lf: '2026-11-06', float: -1, critical: true});
    // Weekend b starts Monday; its Saturday deadline caps LF at Friday and propagates through FS.
    expect(r.tasks.get('a')).toMatchObject({lf: '2026-11-05', float: -1, critical: true});
  });

  it('due-only and undated tasks start today; estimate gives the length in 8-hour days', () => {
    const {r} = run([task('due', {dueAt: '2026-11-09T17:00', estimateMinutes: 960}), task('bare'), task('next', {dependsOn: [dep('due')]})]);
    expect(r.tasks.get('due')).toMatchObject({es: '2026-11-02', ef: '2026-11-03', noDuration: false});
    expect(r.tasks.get('bare')).toMatchObject({es: '2026-11-02', ef: '2026-11-02', noDuration: true});
    expect(r.tasks.get('next')).toMatchObject({es: '2026-11-04', noDuration: true});
  });

  it('SS, FF and SF with lag and lead push the successor', () => {
    const base = task('a', bar('2026-11-02', '2026-11-05'));
    const at = (d: Dependency, own = bar('2026-11-02', '2026-11-03')) => run([base, task('b', {...own, dependsOn: [d]})]).r.tasks.get('b')!;
    expect(at(dep('a', 'SS', 2))).toMatchObject({es: '2026-11-04', ef: '2026-11-05'});
    expect(at(dep('a', 'FF', 1))).toMatchObject({es: '2026-11-05', ef: '2026-11-06'});
    expect(at(dep('a', 'SF', 0))).toMatchObject({es: '2026-11-02', ef: '2026-11-03'}); // already satisfied
    expect(at(dep('a', 'FS', -2))).toMatchObject({es: '2026-11-04'});
  });

  it('defer is a floor, and open work starts no earlier than today', () => {
    const {r} = run([task('late', bar('2026-10-20', '2026-10-25')), task('held', {deferAt: '2026-11-06T08:00', estimateMinutes: 30})]);
    expect(r.tasks.get('late')).toMatchObject({es: '2026-11-02', ef: '2026-11-05'});
    expect(r.tasks.get('held')).toMatchObject({es: '2026-11-06', ef: '2026-11-06'});
  });

  it('completed tasks keep their real dates and are never critical; dropped and on-hold are left out', () => {
    const {r} = run([
      task('done', {...bar('2026-10-28', '2026-10-29'), status: 'completed', completedAt: '2026-10-31T10:00'}),
      task('after', {...bar('2026-10-30', '2026-11-03'), dependsOn: [dep('done')]}),
      task('gone', {status: 'dropped', droppedAt: '2026-10-30T10:00'}),
      task('wait', {status: 'onHold'}),
      task('x', {dependsOn: [dep('gone')]}),
    ]);
    expect(r.tasks.get('done')).toMatchObject({es: '2026-10-28', ef: '2026-10-31', float: null, critical: false, done: true});
    expect(r.tasks.get('after')!.es).toBe('2026-11-02');
    expect(r.tasks.has('gone')).toBe(false);
    expect(r.tasks.has('wait')).toBe(false);
    expect(r.tasks.get('x')!.es).toBe('2026-11-02');
  });

  it('a predecessor outside the scope still constrains with its own dates', () => {
    const {s} = run([task('other', bar('2026-11-02', '2026-11-12')), task('mine', {...bar('2026-11-03', '2026-11-04'), dependsOn: [dep('other')]})]);
    const r = criticalPath(s, ['mine'], NOW);
    expect(r.tasks.get('mine')).toMatchObject({es: '2026-11-13', ef: '2026-11-16', float: 0});
    expect(r.tasks.has('other')).toBe(false);
  });

  it('a loop is reported and the rest still computes', () => {
    const {r} = run([task('a', {dependsOn: [dep('b')]}), task('b', {dependsOn: [dep('a')]}), task('c', {...bar('2026-11-04', '2026-11-05'), dependsOn: [dep('a')]})]);
    expect(r.cycles).toHaveLength(1);
    expect(new Set(r.cycles[0])).toEqual(new Set(['a', 'b']));
    expect(r.tasks.get('a')!.cycle).toBe(true);
    // Planned dates set the length only: c follows a (no length, today) on the next working day.
    expect(r.tasks.get('c')).toMatchObject({es: '2026-11-03', cycle: false});
  });

  it('a parent with no dates uses its subtasks; hands-on load skips waiting work and summary rows', () => {
    const waiting: Op = {op: 'create', entity: 'tag', id: 'w', fields: {name: 'Waiting'}};
    const {r} = run([waiting,
      task('parent'),
      task('k1', {...bar('2026-11-02', '2026-11-03'), location: {kind: 'task', id: 'parent'}}),
      task('k2', {...bar('2026-11-03', '2026-11-04'), location: {kind: 'task', id: 'parent'}}),
      {op: 'create', entity: 'task', id: 'vendor', fields: {name: 'vendor', location: {kind: 'project', id: 'p'}, ...bar('2026-11-02', '2026-11-04')}},
      {op: 'tagAdd', taskId: 'vendor', tagId: 'w'},
    ]);
    // A parent with no plan of its own is a summary row: the span of its subtasks' computed dates, no work itself.
    expect(r.tasks.get('parent')).toMatchObject({es: '2026-11-02', ef: '2026-11-03', summary: true, critical: false});
    expect(r.tasks.get('vendor')!.waiting).toBe(true);
    const load = handsOnLoad(r);
    expect(load.get('2026-11-03')).toEqual(expect.arrayContaining(['k1', 'k2']));
    expect(load.get('2026-11-03')).toHaveLength(2);
  });

  it('20,000 tasks in a chain finish quickly', () => {
    const ops: Op[] = Array.from({length: 20000}, (_, i) => task(`n${i}`, {estimateMinutes: 60, ...(i ? {dependsOn: [dep(`n${i - 1}`)]} : {})}));
    // A payload holds at most 500 ops: one transaction per 500 tasks.
    const chunks = [[{op: 'create', entity: 'project', id: 'p', fields: {name: 'p'}} as Op], ...Array.from({length: 40}, (_, i) => ops.slice(i * 500, i * 500 + 500))];
    const big = replay(chunks.map((c, i) => ({...tx(c), seq: i + 1, id: `t${i + 1}`, parents: i ? [`t${i}`] : [], hlc: `${i + 1}.0000.test`})));
    const t = performance.now();
    const r = criticalPath(big, Object.keys(big.entities.task), NOW);
    expect(r.path).toHaveLength(20000);
    const ms = performance.now() - t;
    console.log(`PERF critical path 20,000 chain: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1500); // about 250 ms alone; headroom for the full parallel suite
  });
});

function reproduce(label: string, options: {aEnd?: string; bEnd?: string; projectDue?: string | null; taskDue?: string; lags?: number[]} = {}) {
  const {aEnd = '2027-03-12', bEnd = '2027-03-23', projectDue = null, taskDue, lags = [0, 0]} = options;
  const ops: Op[] = [{op: 'create', entity: 'project', id: 'p', fields: {name: 'p', kind: 'parallel', ...(projectDue ? {dueAt: projectDue} : {})}}];
  for (const [i, [id, start, end]] of [['A', '2027-03-08', aEnd], ['B', '2027-03-15', bEnd], ['C', '2027-03-24', '2027-04-04']].entries()) {
    ops.push({op: 'create', entity: 'task', id, fields: {name: id, location: {kind: 'project', id: 'p'}, ...(id === 'A' ? {deferAt: `${start}T08:00`} : {}), plannedAt: `${start}T08:00`, plannedEndAt: `${end}T17:00`, ...(i ? {dependsOn: [{taskId: i === 1 ? 'A' : 'B', type: 'FS', lagDays: lags[i - 1]}]} : {}), ...(id === 'C' && taskDue ? {dueAt: taskDue} : {})}});
  }
  const tx: StoredTransaction = {seq: 1, id: 'repro', parents: [], hlc: '1.0000.test', deviceId: 'test', receivedAt: '', payload: {v: 1, ops}};
  const state = replay([tx]);
  const r = criticalPath(state, ['A', 'B', 'C'], NOW);
  const scope = {kind: 'project' as const, id: 'p'};
  const report = criticalPathReport(state, NOW, scope);
  const web = scopeCriticalPath(state, NOW, scope);
  for (const id of ['A', 'B', 'C']) {
    expect(web.tasks.get(id)?.float).toBe(r.tasks.get(id)?.float);
    expect(r.tasks.get(id)?.critical).toBe(true);
    expect(web.tasks.get(id)?.critical).toBe(true);
    expect(report.projects[0]?.tasks.find(t => t.id === id)).toMatchObject({float: r.tasks.get(id)?.float, critical: true});
  }
  console.log(JSON.stringify({label, finish: r.finish, tasks: [...r.tasks.values()].map(({id, es, ef, lf, float, critical}) => ({id, es, ef, lf, float, critical}))}));
  return [...r.tasks.values()].map(t => t.float);
}
it('anonymous A/B/C reproduction: working-day chain and project/task deadlines', () => {
  expect(reproduce('baseline')).toEqual([0, 0, 0]);
  expect(reproduce('B ends on C start', {bEnd: '2027-03-24'})).toEqual([0, 0, 0]);
  expect(reproduce('A ends Sunday before B Monday', {aEnd: '2027-03-14'})).toEqual([0, 0, 0]);
  expect(reproduce('both edges same-day', {aEnd: '2027-03-15', bEnd: '2027-03-24'})).toEqual([0, 0, 0]);
  expect(reproduce('explicit working-day lags 3 and 1', {lags: [3, 1]})).toEqual([0, 0, 0]);
  expect(reproduce('early project deadline', {projectDue: '2027-01-09T17:00'})).toEqual([-60, -60, -60]);
  // Float runs to the deadline (P6 must-finish-by): C ends Fri 4/2, the Saturday 5/1 deadline caps at Fri 4/30.
  expect(reproduce('late project deadline', {projectDue: '2027-05-01T17:00'})).toEqual([20, 20, 20]);
  expect(reproduce('C task deadline Jan 9', {taskDue: '2027-01-09T17:00'})).toEqual([-60, -60, -60]);
});

it('the longest path is critical; deadlines give negative float on and off it', () => {
  const {r} = run([
    task('a', {...bar('2026-11-02', '2026-11-04'), dueAt: '2026-11-02T17:00'}),
    task('b', {...bar('2026-11-02', '2026-11-03'), dueAt: '2026-11-02T17:00'}),
    task('c', bar('2026-11-02', '2026-11-04')),
  ]);
  expect(r.tasks.get('a')).toMatchObject({float: -2, critical: true});
  expect(r.tasks.get('b')).toMatchObject({float: -1, critical: false});
  // c finishes last with a and has no deadline: on the longest path, measured to the earliest finish.
  expect(r.tasks.get('c')).toMatchObject({float: 0, critical: true});
});

it('weekend floors, inclusive durations and zero-duration milestone FS match draft scheduling', () => {
  const {r} = run([
    task('a', {...bar('2026-11-07', '2026-11-10'), deferAt: '2026-11-07T08:00'}),
    task('m', {milestone: true, dependsOn: [dep('a')]}),
    task('b', {estimateMinutes: 960, dependsOn: [dep('m')]}),
  ]);
  expect(r.tasks.get('a')).toMatchObject({es: '2026-11-09', ef: '2026-11-10', float: 0});
  expect(r.tasks.get('m')).toMatchObject({es: '2026-11-11', ef: '2026-11-11', float: 0});
  expect(r.tasks.get('b')).toMatchObject({es: '2026-11-12', ef: '2026-11-13', float: 0});
});

it('SS/FF/SF offsets use inclusive working days in both passes', () => {
  for (const [type, start, finish, lag] of [
    ['SS', '2026-11-10', '2026-11-11', 2],
    ['FF', '2026-11-09', '2026-11-10', 1],
    ['SF', '2026-11-05', '2026-11-06', 0],
  ] as const) {
    const {r} = run([task('a', {...bar('2026-11-06', '2026-11-09'), deferAt: '2026-11-06T08:00'}), task('b', {...bar('2026-11-02', '2026-11-03'), dependsOn: [dep('a', type, lag)]})]);
    expect(r.tasks.get('b')).toMatchObject({es: start, ef: finish});
    expect(r.tasks.get('a')!.float).toBe(0);
  }
});

it('project deadlines reach nested tasks and are independent across projects in a folder', () => {
  const state = replay([tx([
    {op: 'create', entity: 'folder', id: 'f', fields: {name: 'f'}},
    {op: 'create', entity: 'project', id: 'p', fields: {name: 'p', folderId: 'f', dueAt: '2026-11-03T17:00'}},
    {op: 'create', entity: 'project', id: 'q', fields: {name: 'q', folderId: 'f', dueAt: '2026-12-31T17:00'}},
    task('parent'),
    task('nested', {...bar('2026-11-02', '2026-11-04'), location: {kind: 'task', id: 'parent'}}),
    task('other', {...bar('2026-11-02', '2026-11-03'), location: {kind: 'project', id: 'q'}}),
  ])]);
  const scope = {kind: 'folder' as const, id: 'f'};
  const web = scopeCriticalPath(state, NOW, scope);
  expect(web.tasks.get('nested')).toMatchObject({float: -1, critical: true});
  // q's own deadline: 11/3 to 12/31 is 42 working days to spare.
  expect(web.tasks.get('other')).toMatchObject({float: 42, critical: true});
  const report = criticalPathReport(state, NOW, scope);
  expect(report.projects.find(p => p.id === 'p')?.tasks.find(t => t.id === 'nested')).toMatchObject({float: -1, critical: true});
  expect(report.projects.find(p => p.id === 'q')?.tasks.find(t => t.id === 'other')).toMatchObject({float: 42, critical: true});
});

describe('PMP scheduling (docs/timeline.md 要徑，2026-11-23)', () => {
  it('schedule checks: no successor, a fixed milestone with no predecessor, float above 44 working days (batch 3)', () => {
    const {r} = run([
      task('work', bar('2026-11-02', '2026-11-03')),
      task('end', {milestone: true, dependsOn: [dep('work')], dueAt: '2027-03-31T17:00'}),
      task('loose', bar('2026-11-02', '2026-11-02')),
      task('sign', {milestone: true, dueAt: '2026-11-20T17:00'}),
    ]);
    // work feeds the end milestone but has float far above 44; the end milestone itself is a fine end of the network.
    expect(r.tasks.get('work')).toMatchObject({openEnd: false, openStart: false, highFloat: true});
    expect(r.tasks.get('end')).toMatchObject({openEnd: false, highFloat: true});
    // loose has no successor: flagged for that, not again for its float.
    expect(r.tasks.get('loose')).toMatchObject({openEnd: true, highFloat: false});
    expect(r.tasks.get('sign')).toMatchObject({openStart: true, openEnd: false, highFloat: false});
  });

  it('flags a plan that ends after the latest finish, in working days (batch 2)', () => {
    const {r} = run([task('late', {...bar('2026-11-02', '2026-11-10'), dueAt: '2026-11-06T17:00'}), task('fine', bar('2026-11-02', '2026-11-03'))]);
    // Planned end 11/10 (Tue) is 2 working days past the 11/06 (Fri) deadline.
    expect(r.tasks.get('late')).toMatchObject({lf: '2026-11-06', plannedEnd: '2026-11-10', planLate: 2});
    expect(r.tasks.get('fine')).toMatchObject({planLate: null});
  });

  it('busy days count the user\'s planned working days, not the CPM dates', () => {
    const {r} = run([task('a', bar('2026-11-06', '2026-11-09')), task('b', bar('2026-11-09', '2026-11-09')), task('free', {estimateMinutes: 480})]);
    const load = handsOnLoad(r);
    expect([...load.keys()].sort()).toEqual(['2026-11-06', '2026-11-09']);
    expect(load.get('2026-11-09')).toEqual(['a', 'b']);
  });

  it('planned dates give the length only; defer is the start-no-earlier-than', () => {
    const {r} = run([task('plan', bar('2026-11-09', '2026-11-10')), task('held', {...bar('2026-11-09', '2026-11-10'), deferAt: '2026-11-09T08:00'})]);
    expect(r.tasks.get('plan')).toMatchObject({es: '2026-11-02', ef: '2026-11-03'});
    expect(r.tasks.get('held')).toMatchObject({es: '2026-11-09', ef: '2026-11-10', critical: true});
  });

  it('a milestone with no predecessors stays on its own date: no float, never on the longest path', () => {
    const {r} = run([task('sign', {milestone: true, dueAt: '2026-11-20T17:00'}), task('work', bar('2026-11-02', '2026-11-04'))]);
    expect(r.tasks.get('sign')).toMatchObject({es: '2026-11-20', ef: '2026-11-20', float: null, pinned: true, critical: false});
    expect(r.finish).toBe('2026-11-04');
    // Not linked to the work, so its date is no deadline for it: the work is measured to its own earliest finish.
    expect(r.tasks.get('work')).toMatchObject({critical: true, lf: '2026-11-04', float: 0});
    // With a predecessor it is scheduled like any milestone.
    const linked = run([task('work', bar('2026-11-02', '2026-11-04')), task('sign', {milestone: true, dueAt: '2026-11-20T17:00', dependsOn: [dep('work')]})]).r;
    expect(linked.tasks.get('sign')).toMatchObject({es: '2026-11-05', float: 11, pinned: false, critical: true});
  });

  it('float runs to the deadline at the end of the chain (handover shape)', () => {
    const {r} = run([
      task('clear', bar('2026-11-02', '2026-11-06')),
      task('handover', {...bar('2026-11-23', '2026-11-27'), dueAt: '2026-11-27T17:00', dependsOn: [dep('clear')]}),
      task('deadline', {milestone: true, dueAt: '2026-12-04T17:00', dependsOn: [dep('handover')]}),
      task('bills', bar('2026-11-02', '2026-11-03')),
    ]);
    expect(r.finish).toBe('2026-11-16');
    expect(r.path).toEqual(['clear', 'handover', 'deadline']);
    expect(r.tasks.get('handover')).toMatchObject({es: '2026-11-09', lf: '2026-11-27', float: 10});
    expect(r.tasks.get('deadline')).toMatchObject({es: '2026-11-16', lf: '2026-12-04', float: 14});
    // No successor and no deadline: measured to the project's latest finish (the latest deadline at an end).
    expect(r.tasks.get('bills')).toMatchObject({lf: '2026-12-04', float: 23, critical: false});
  });

  it('a summary row is not work: links to it reach its subtasks, its links and dates pass down', () => {
    const {r} = run([
      task('first', bar('2026-11-02', '2026-11-03')),
      task('group', {dependsOn: [dep('first')], deferAt: '2026-11-05T08:00', dueAt: '2026-11-13T17:00'}),
      task('k1', {...bar('2026-11-02', '2026-11-02'), location: {kind: 'task', id: 'group'}}),
      task('k2', {...bar('2026-11-02', '2026-11-04'), location: {kind: 'task', id: 'group'}}),
      task('after', {...bar('2026-11-02', '2026-11-02'), dependsOn: [dep('group')]}),
      task('half', {plannedEndAt: '2026-11-30T17:00'}),
      task('h1', {...bar('2026-11-02', '2026-11-03'), location: {kind: 'task', id: 'half'}}),
    ]);
    // after waits for both subtasks; the group's 11/13 due date is later than that chain, so it does not bind.
    expect(r.tasks.get('k1')).toMatchObject({es: '2026-11-05', ef: '2026-11-05', lf: '2026-11-09', float: 2});
    expect(r.tasks.get('k2')).toMatchObject({es: '2026-11-05', ef: '2026-11-09', lf: '2026-11-09', float: 0, critical: true});
    expect(r.tasks.get('after')).toMatchObject({es: '2026-11-10', ef: '2026-11-10'});
    expect(r.tasks.get('group')).toMatchObject({es: '2026-11-05', ef: '2026-11-09', summary: true, critical: false, float: 0});
    // Only an end date of its own: still a summary of its subtasks, not a task with no length.
    expect(r.tasks.get('half')).toMatchObject({es: '2026-11-02', ef: '2026-11-03', summary: true, noDuration: false});
    expect(r.path).not.toContain('group');
  });
});
