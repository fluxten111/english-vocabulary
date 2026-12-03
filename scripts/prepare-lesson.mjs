import {norm} from '../core.mjs';import {contentDigest} from '../content.mjs';
export async function prepareLesson(word,hint,{generate,candidate,store,generationVersion='20261130.3'}){
  if(!candidate||(!candidate.matchedForm&&norm(candidate.headword||'')!==norm(word))||
    (candidate.matchedForm&&candidate.matchedForm!==norm(word))||
    !candidate.pronunciations?.some(p=>p.accent==='US'&&p.ipa&&p.audioId)||!candidate.definition)throw Error('DICTIONARY_MATERIAL_REQUIRED');
  const examples=(candidate.examples||[]).filter(x=>typeof x==='string'&&x.trim()).slice(0,4).map(x=>x.slice(0,500));
  const dictionaryContext=Object.fromEntries(['entryId','senseId','partOfSpeech','definition'].map(k=>[k,candidate[k]]));
  dictionaryContext.examples=examples;
  if(candidate.contrastSenses?.length)dictionaryContext.contrastSenses=candidate.contrastSenses;
  const fingerprint=await contentDigest({dictionaryContext,targetSenseHint:hint,pronunciations:candidate.pronunciations});
  const identity={word:norm(word),senseId:candidate.senseId,accent:'US',difficulty:'basic',version:'qwen-'+generationVersion+'-'+fingerprint};
  return store.getOrCreate(identity,async()=>({candidate,generated:await generate({word,targetSenseHint:hint,dictionaryContext})}));
}
