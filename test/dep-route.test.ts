import { describe, expect, it } from 'vitest';
import { depColumn } from '../src/core/dep-route';

// Web numbers: pad 4, 24px before the successor, 10px stub, 24px back at most.
const base = {pad: 4, entryGap: 24, stub: 10, maxBack: 24, minX: 2, narrow: 60, clear: 16};
describe('depColumn', () => {
  it('keeps the plain L when nothing is in the way', () => {
    expect(depColumn({...base, finish: true, barLeft: 100, barRight: 500, entry: 600, preferred: 490, obstacles: [[700, 800]]})).toEqual({x: 490, moved: false, cross: false});
  });
  it('uses the gap between a bar and its due flag instead of going round on the left (2026-11-12 screenshot)', () => {
    // 提供工程進度 100–500 → 紙本報告 at 652; 電子報告 100–560, its flag 600–620.
    const r = depColumn({...base, finish: true, barLeft: 100, barRight: 500, entry: 652, preferred: 490, obstacles: [[100, 560], [600, 620]]});
    expect(r.moved).toBe(true);
    // A narrow gap (564–596 here, the flag's own 4px and the 24px before 紙本報告 leave 32px): its middle.
    expect(r.x).toBe(580);
  });
  it('drops from under the predecessor when the bar in between starts later', () => {
    const r = depColumn({...base, finish: true, barLeft: 100, barRight: 300, entry: 600, preferred: 290, obstacles: [[150, 560]]});
    // 104–146 is narrow: its middle.
    expect(r).toEqual({x: 125, moved: true, cross: false});
  });
  it('keeps clear of another line in the same rows', () => {
    const r = depColumn({...base, finish: true, barLeft: 100, barRight: 300, entry: 600, preferred: 290, obstacles: [[150, 560]], taken: [130]});
    // 130 ± 8 is kept free: 104–122 and 138–146 are left, the nearer middle wins.
    expect(r.x).toBe(142);
  });
  it('never goes far back left of an FS bar: no free column means through, with a break', () => {
    const r = depColumn({...base, finish: true, barLeft: 300, barRight: 500, entry: 600, preferred: 490, obstacles: [[50, 700]]});
    expect(r).toEqual({x: 490, moved: false, cross: true});
  });
  it('SS goes left of its start, at most stub + 24px', () => {
    expect(depColumn({...base, finish: false, barLeft: 200, barRight: 400, entry: 500, preferred: 206, obstacles: [[195, 450]]}).x).toBeCloseTo(178.5);
    expect(depColumn({...base, finish: false, barLeft: 200, barRight: 400, entry: 500, preferred: 206, obstacles: [[150, 450]]}).cross).toBe(true);
  });
});
