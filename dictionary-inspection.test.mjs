import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as provider from './dictionary-provider.mjs';
const {candidatesFor,inspectDictionaryResponse}=provider;

test('inspection reads functional-word definitions inside uns without changing the legacy public parser',()=>{
  const raw=[{meta:{id:'you'},hwi:{hw:'you',prs:[{ipa:'juː',sound:{audio:'you00001'}}]},fl:'pronoun',def:[{sseq:[[['sense',{sn:'1',dt:[['uns',[[['text','used to address a person'],['vis',[{t:'You are here.'}]]]]]]}]]]}]}];
  const r=inspectDictionaryResponse(raw,'you');assert.equal(r.status,'candidates');assert.equal(r.candidates[0].definition,'used to address a person');assert.deepEqual(r.candidates[0].examples,['You are here.']);
  assert.equal(candidatesFor(raw,'you').length,0);
});
test('cross references cannot hide same-sense usage definitions or leak into inspected meanings',()=>{
 const raw=[{meta:{id:'they'},hwi:{hw:'they'},fl:'pronoun',def:[{sseq:[[['sense',{sn:'1',dt:[['uns',[[['text','used to refer to people already mentioned'],['vis',[{t:'They are here.'}]]]]],['text','{dx}compare {dxt|he||}{/dx}']]}]],[['sense',{sn:'2',dt:[['text','{bc}people in general'],['uns',[[['text','especially when the speaker is not included'],['vis',[{t:'They say it will rain.'}]]]]]]}]]]}]}];
 const inspected=inspectDictionaryResponse(raw,'they');assert.equal(inspected.candidates[0].definition,'used to refer to people already mentioned');assert.deepEqual(inspected.candidates[0].examples,['They are here.']);
 assert.equal(inspected.candidates[1].definition,'people in general especially when the speaker is not included');assert.deepEqual(inspected.candidates[1].examples,['They say it will rain.']);
 assert.equal(candidatesFor(raw,'they')[0].definition,'compare he','legacy reviewed catalogue parsing remains stable');
});
test('different meanings with repeated sense numbers have unique inspection identifiers',()=>{
 const raw=[{meta:{id:'ice'},hwi:{hw:'ice'},fl:'noun',def:[{sseq:[[['sense',{sn:'b',dt:[['text','frozen water']]}]],[['sense',{sn:'b',dt:[['text','a dessert']]}]]]}]}];
 const r=inspectDictionaryResponse(raw,'ice');assert.equal(new Set(r.candidates.map(c=>c.senseId)).size,2);
});
test('exact nested phrasal entry is found but never borrows the base word audio',()=>{
 const raw=[{meta:{id:'look:1'},hwi:{hw:'look',prs:[{ipa:'lʊk',sound:{audio:'look0001'}}]},fl:'verb',dros:[{drp:'look after',gram:'phrasal verb',def:[{sseq:[[['sense',{dt:[['text','to take care of someone']]}]]]}]}]}];
 const r=inspectDictionaryResponse(raw,'look after');assert.equal(r.status,'candidates');assert.equal(r.candidates[0].headword,'look after');assert.equal(r.candidates[0].audioStatus,'missing');
 assert.equal(inspectDictionaryResponse(raw,'look before').status,'not_found');
});

// Synthetic provider-shaped data, not real dictionary content or verified lessons.
const pronunciation=(ipa,audio)=>({ipa,sound:{audio}});
const sense=(sn,text,extra={})=>['sense',{sn,dt:[['text',text]],...extra}];
const entry=(extra={})=>({meta:{id:'record:1',stems:['record','records']},
  hwi:{hw:'rec*ord',prs:[pronunciation('noun-ipa','record-noun')]},fl:'noun',
  def:[{sseq:[[sense('1','Information kept for later.')]]}],...extra});

test('sense-specific pronunciation replaces entry pronunciation; subsense inherits its parent',()=>{
  const rows=candidatesFor([entry({def:[{sseq:[[sense('1','A specific meaning.',{
    prs:[pronunciation('sense-ipa','record-sense')],
    sdsense:{sd:'especially',dt:[['text','A narrower meaning.']]}
  })]]}]})],'record');
  assert.deepEqual(rows.map(r=>r.pronunciations.map(p=>p.audioId)),[['record-sense'],['record-sense']]);
  assert.equal(new Set(rows.map(r=>r.senseId)).size,2);
});

test('malformed unrelated fields cannot crash a valid dictionary sense',()=>{
  const rows=candidatesFor([entry({hwi:{hw:'rec*ord',prs:{broken:true}},def:[null,{sseq:[[sense('1','A meaning.',{
    dt:[null,['text','A meaning.'],['vis',[null,{t:'A sample.'}]]]
  })]]}]})],'record');
  assert.equal(rows.length,1);assert.equal(rows[0].definition,'A meaning.');
  assert.deepEqual(rows[0].examples,['A sample.']);assert.deepEqual(rows[0].pronunciations,[]);
});

test('inspection keeps noun/verb entries and their audio separate, without marking ready',()=>{
  const raw=[entry(),entry({meta:{id:'record:2'},fl:'verb',hwi:{hw:'re*cord',prs:[pronunciation('verb-ipa','record-verb')]}})];
  const r=inspectDictionaryResponse(raw,'record');
  assert.equal(r.status,'candidates');assert.equal(r.checked,false);
  assert.deepEqual(r.candidates.map(c=>[c.entryId,c.partOfSpeech,c.pronunciations[0].audioId]),
    [['record:1','noun','record-noun'],['record:2','verb','record-verb']]);
  assert.equal('content' in r,false);
});

test('suggestions and stems containing a phrase are not exact word/phrase matches',()=>{
  assert.equal(inspectDictionaryResponse(['ice','nice'],'icee').status,'not_found');
  const r=inspectDictionaryResponse([entry({meta:{id:'ice',stems:['ice','ice cream']},hwi:{hw:'ice'}})],'ice cream');
  assert.equal(r.status,'not_found');assert.deepEqual(r.candidates,[]);
});

test('explicit inflection is linked with evidence but never borrows the base-word pronunciation',()=>{
  const raw=[entry({meta:{id:'go'},hwi:{hw:'go',prs:[pronunciation('go-ipa','go-audio')]},
    ins:[{if:'went',il:'past',prs:[pronunciation('went-ipa','went-audio')]}]})];
  const r=inspectDictionaryResponse(raw,'went');
  assert.equal(r.candidates[0].matchKind,'inflection');
  assert.equal(r.candidates[0].headword,'go');
  assert.deepEqual(r.candidates[0].pronunciations.map(p=>p.audioId),['went-audio']);
  raw[0].ins[0].prs=[];
  const missing=inspectDictionaryResponse(raw,'went');
  assert.deepEqual(missing.candidates[0].pronunciations,[]);
  assert.equal(missing.candidates[0].audioStatus,'missing');
  assert.deepEqual(candidatesFor(raw,'went'),[]); // Existing production lookup remains exact-only.
});

test('invalid audio ids and unsupported UK-only audio are never offered as US recordings',()=>{
  const r=inspectDictionaryResponse([entry({hwi:{hw:'record',prs:[
    pronunciation('unsafe','../../key'),{...pronunciation('uk-ipa','valid-uk'),l:'British'},
    pronunciation('us-ipa','valid-us')
  ]}})],'record');
  assert.deepEqual(r.candidates[0].pronunciations.map(p=>p.audioId),['valid-us']);
  assert.match(r.candidates[0].pronunciations[0].url,/\/v\/valid-us.mp3$/);
});

test('malformed response and empty input are distinguished from an honest no-match',()=>{
  assert.throws(()=>inspectDictionaryResponse({error:'upstream failure'},'ice'),/INVALID_DICTIONARY_RESPONSE/);
  assert.throws(()=>inspectDictionaryResponse([],''),/INVALID_WORD/);
  assert.equal(inspectDictionaryResponse([],'well-known').status,'not_found');
  const r=inspectDictionaryResponse([entry({meta:{id:'ice cream'},hwi:{hw:'ice cream'}})],' ICE   CREAM ');
  assert.equal(r.normalizedForm,'ice cream');assert.equal(r.candidates[0].matchKind,'exact');
});
