import { expect, it } from 'vitest';
import { pickerMatches } from '../src/web/view-logic';
it('matches full paths, width and case without requiring an exact name',()=>{
 expect(pickerMatches('Alex › ＬＩＦＥ › 採買清單','life')).toBe(true);
 expect(pickerMatches('People › ACME › 王小明','ａｃｍｅ')).toBe(true);
 expect(pickerMatches('收件匣','INBOX',['inbox','收件匣'])).toBe(true);
 expect(pickerMatches('Inbox','收件',['inbox','收件匣'])).toBe(true);
 expect(pickerMatches('Alex › LIFE',' work ')).toBe(false);
 expect(pickerMatches('Alex › LIFE','  ')).toBe(true);
});
