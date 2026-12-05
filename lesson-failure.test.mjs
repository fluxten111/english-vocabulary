import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicLessonFailure} from './lesson-failure.mjs';
test('failure metadata is allowlisted and bounded, without raw drafts or configuration',()=>{
 const input={stage:'quality',code:'PROGRAM_QUALITY_REJECTED',checks:['EXPLANATION_LANGUAGE','PRIVATE'],issues:[{field:'explanationZh',reasonZh:'详细说明格式需要调整。',quote:'private draft',apiKey:'PRIVATE'},{field:'apiKey',reasonZh:'PRIVATE'}],rawOutput:'PRIVATE',password:'PRIVATE'};
 assert.deepEqual(publicLessonFailure(input),{stage:'quality',code:'PROGRAM_QUALITY_REJECTED',checks:['EXPLANATION_LANGUAGE'],issues:[{field:'explanationZh',reasonZh:'详细说明格式需要调整。'}]});
 assert.equal(input.rawOutput,'PRIVATE');
});
test('unknown stages/codes and malformed issue details fail closed',()=>{
 assert.equal(publicLessonFailure({stage:'storage',code:'DUMP_CACHE'}),undefined);assert.equal(publicLessonFailure(null),undefined);
 const r=publicLessonFailure({stage:'review',code:'CONTENT_REJECTED',issues:[{field:'examples[0].zh',reasonZh:'x'.repeat(401)},{field:'usage[0].en',reasonZh:'需要核对所选词义。'}]});
 assert.deepEqual(r.issues,[{field:'usage[0].en',reasonZh:'需要核对所选词义。'}]);
});
