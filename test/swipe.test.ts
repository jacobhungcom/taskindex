import { describe, expect, it } from 'vitest';
import { swipeAction, swipeAxis } from '../src/web/swipe';
describe('touch swipe decisions',()=>{
 it('locks only clear directions after slop, and never changes a locked axis',()=>{
  expect(swipeAxis(9,2)).toBe('pending');expect(swipeAxis(12,10)).toBe('pending');
  expect(swipeAxis(20,5)).toBe('horizontal');expect(swipeAxis(5,20)).toBe('vertical');
  expect(swipeAxis(0,100,'horizontal')).toBe('horizontal');expect(swipeAxis(100,0,'vertical')).toBe('vertical');
 });
 it('uses width-relative release thresholds symmetrically',()=>{
  expect(swipeAction(99,400,true,true)).toBeNull();expect(swipeAction(-99,400,true,true)).toBeNull();
  expect(swipeAction(100,400,true,true)).toBe('indent');expect(swipeAction(-100,400,true,true)).toBe('outdent');
  expect(swipeAction(240,400,true,true)).toBe('indent');expect(swipeAction(241,400,true,true)).toBe('complete');
  expect(swipeAction(-241,400,true,true)).toBe('delete');expect(swipeAction(0,0,true,true)).toBeNull();
 });
 it('does nothing on a half swipe when moving is unavailable, but a full swipe still completes or deletes',()=>{
  expect(swipeAction(150,400,false,true)).toBeNull();expect(swipeAction(-150,400,true,false)).toBeNull();
  expect(swipeAction(350,400,false,true,false)).toBeNull();
  expect(swipeAction(350,400,false,true)).toBe('complete');expect(swipeAction(-350,400,true,false)).toBe('delete');
 });
});
