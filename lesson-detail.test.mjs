import {test} from 'node:test';import assert from 'node:assert/strict';
import {validateContent} from './core.mjs';import {reviewedLessons} from './review-catalog.mjs';
import {lessonDetailMarkup} from './lesson-detail.mjs';
const details={schema:1,explanationZh:'解释<script>alert(1)</script>',examples:[{en:'The ice melted.',zh:'冰融化了。'}],usage:[{en:'a piece of ice',zh:'一块冰'}],forms:[],confusion:[]};
test('old content remains valid; malformed or oversized optional details fail backup validation',()=>{
  assert.doesNotThrow(()=>validateContent(reviewedLessons.apple));
  assert.doesNotThrow(()=>validateContent({...reviewedLessons.apple,details}));
  assert.throws(()=>validateContent({...reviewedLessons.apple,details:{...details,examples:[{en:'test',zh:{html:'bad'}}]}}));
  assert.throws(()=>validateContent({...reviewedLessons.apple,details:{...details,explanationZh:'x'.repeat(20001)}}));
});
test('detail panel is collapsed initially, has useful sections, and escapes all model text',()=>{
  const html=lessonDetailMarkup(details);assert.match(html,/<summary>详细讲解<\/summary>/);assert(!/<details[^>]*\bopen\b/.test(html));
  assert(!html.includes('<script>'));assert(html.includes('&lt;script&gt;'));assert(html.includes('a piece of ice'));assert(html.includes('冰融化了。'));
});
