// Parse only the requested headword's senses; never mix first definitions/examples.
import {norm} from './core.mjs';
import {contentDigest,checkReviewedContent} from './content.mjs';
export function audioUrl(audioId) {
  if(typeof audioId!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(audioId))throw Error('Invalid audio id');
  const folder=audioId.startsWith('bix')?'bix':audioId.startsWith('gg')?'gg':/^[a-z]/i.test(audioId)?audioId[0].toLowerCase():'number';
  return `https://media.merriam-webster.com/audio/prons/en/us/mp3/${folder}/${encodeURIComponent(audioId)}.mp3`;
}
export function plain(value) {
  if(typeof value!=='string')return '';
  return value.replace(/\{(?:a_link|d_link|et_link|i_link|mat|sx)\|([^|}]+)[^}]*\}/g,'$1')
    .replace(/\{dxt\|([^|}]+)[^}]*\}/g,'$1').replace(/\{bc\}/g,'')
    .replace(/\{ldquo\}|\{rdquo\}/g,'"').replace(/\{[^}]*\}/g,'').trim();
}
const array=value=>Array.isArray(value)?value:[];
const writtenForm=value=>typeof value==='string'?value.replace(/\*/g,''):'';
function pronunciationsFor(value) {
  return array(value).filter(p=>p&&typeof p.ipa==='string'&&p.ipa.trim()&&
    typeof p.sound?.audio==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(p.sound.audio)&&
    !/\b(?:British|Brit|UK)\b/i.test([p.l,p.l2].filter(x=>typeof x==='string').join(' ')))
    .map(p=>({ipa:p.ipa,audioId:p.sound.audio,label:[p.l,p.l2].filter(x=>typeof x==='string').join(' ')}));
}
function entrySenses(entry,overridePronunciations,inspection=false) {
    const candidates=[];
    const pronunciations=overridePronunciations??pronunciationsFor(entry.hwi?.prs);
    const walk=(value,path,inheritedPronunciations)=>{
      if(!Array.isArray(value))return;
      if(value[0]==='sense'&&value[1]&&typeof value[1]==='object'){
        const sense=value[1],dt=Array.isArray(sense.dt)?sense.dt:[];
        // Inflections must use only that written form's recordings, never the lemma's.
        const localPronunciations=overridePronunciations??
          (Object.hasOwn(sense,'prs')?pronunciationsFor(sense.prs):inheritedPronunciations);
        let textItems=dt;
        if(inspection){
          textItems=[];
          const collect=value=>{if(!Array.isArray(value))return;if(['text','vis'].includes(value[0])){textItems.push(value);return;}value.forEach(collect);};
          dt.filter(x=>Array.isArray(x)&&['text','vis','uns'].includes(x[0])).forEach(collect);
        }
        const definition=textItems.filter(x=>Array.isArray(x)&&x[0]==='text').map(x=>plain(inspection&&typeof x[1]==='string'?x[1].replace(/\{dx\}[\s\S]*?\{\/dx\}/g,''):x[1])).filter(Boolean).join(' ');
        const examples=textItems.filter(x=>Array.isArray(x)&&x[0]==='vis'&&Array.isArray(x[1]))
          .flatMap(x=>x[1]).map(x=>plain(x?.t)).filter(Boolean);
        const senseId=entry.meta.id+'#'+(typeof sense.sn==='string'?sense.sn:'path:'+path.join('.'));
        if(definition)candidates.push({entryId:entry.meta.id,senseId,definition,examples,
          pronunciations:localPronunciations,headword:writtenForm(entry.hwi?.hw),
          partOfSpeech:typeof entry.fl==='string'?entry.fl:'',...(inspection?{sensePath:path.join('.')}:{})});
        if(sense.sdsense)walk(['sense',sense.sdsense],[...path,'sdsense'],localPronunciations);
        return;
      }
      value.forEach((x,i)=>walk(x,[...path,i],inheritedPronunciations));
    };
    array(entry.def).forEach((definition,i)=>walk(definition?.sseq,[i],pronunciations));
    return candidates;
}
export function candidatesFor(raw,normalizedForm) {
  const candidates=[];
  for(const entry of array(raw)){
    if(!entry||typeof entry!=='object'||typeof entry.meta?.id!=='string')continue;
    const headword=writtenForm(entry.hwi?.hw);
    if(!headword||norm(headword)!==normalizedForm)continue;
    candidates.push(...entrySenses(entry));
  }
  return candidates;
}
// Operator/local inspection only. Never returns checked content or bypasses review.
// meta.stems can contain unrelated phrases, so it is not proof of a matching sense.
export function inspectDictionaryResponse(raw,word) {
  if(typeof word!=='string'||word.length>500||!/^[a-zA-Z]+(?:[ '\-’][a-zA-Z]+)*$/.test(norm(word)))
    throw Error('INVALID_WORD');
  if(!Array.isArray(raw))throw Error('INVALID_DICTIONARY_RESPONSE');
  const normalizedForm=norm(word);
  let candidates=[];
  for(const entry of raw){
    if(!entry||typeof entry.meta?.id!=='string')continue;
    if(writtenForm(entry.hwi?.hw)&&norm(writtenForm(entry.hwi.hw))===normalizedForm)
      candidates.push(...entrySenses(entry,undefined,true).map(c=>({...c,matchKind:'exact',matchedForm:normalizedForm})));
    for(const phrase of array(entry.dros)){
      if(typeof phrase?.drp!=='string'||norm(writtenForm(phrase.drp))!==normalizedForm)continue;
      const nested={...phrase,meta:{id:entry.meta.id+'::'+normalizedForm},hwi:{hw:phrase.drp,prs:phrase.prs},fl:phrase.gram||entry.fl};
      candidates.push(...entrySenses(nested,undefined,true).map(c=>({...c,matchKind:'exact_phrase',matchedForm:normalizedForm,matchEvidence:'dros.drp'})));
    }
  }
  if(!candidates.length){
    for(const entry of raw){
      if(!entry||typeof entry!=='object'||typeof entry.meta?.id!=='string'||!writtenForm(entry.hwi?.hw))continue;
      array(entry.ins).forEach((inflection,index)=>{
        if(norm(writtenForm(inflection?.if))!==normalizedForm)return;
        candidates.push(...entrySenses(entry,pronunciationsFor(inflection.prs),true).map(c=>({...c,
          matchKind:'inflection',matchedForm:normalizedForm,matchEvidence:`ins[${index}].if`})));
      });
    }
  }
  const counts=new Map();for(const c of candidates)counts.set(c.senseId,(counts.get(c.senseId)||0)+1);
  candidates=candidates.map(c=>({...c,senseId:counts.get(c.senseId)>1?c.senseId+'@path:'+c.sensePath:c.senseId,audioStatus:c.pronunciations.length?'candidate':'missing',
    pronunciations:c.pronunciations.map(p=>({...p,accent:'US',url:audioUrl(p.audioId)}))}));
  return {schema:1,normalizedForm,provider:'merriam-webster/learners',
    status:candidates.length?'candidates':'not_found',checked:false,candidates};
}
export function assembleReviewedContent(candidate,record) {
  const pronunciation=candidate.pronunciations.find(p=>p.audioId===record.audioId);
  if(!pronunciation||!Number.isInteger(record.exampleIndex)||record.exampleIndex<0||
    !candidate.examples[record.exampleIndex]||typeof record.cue!=='string'||
    typeof record.license!=='string'||!record.license)throw Error('Incomplete review');
  const source='Merriam-Webster Learner’s Dictionary · '+candidate.senseId;
  const content={checked:true,entryId:candidate.entryId,senseId:candidate.senseId,
    reviewId:record.id,reviewVersion:record.version,cue:record.cue,
    audio:{kind:'dictionary',id:pronunciation.audioId,url:audioUrl(pronunciation.audioId),
      source:'Merriam-Webster Learner’s Dictionary',accent:'US',license:record.license},
    ipa:pronunciation.ipa,ipaAccent:'US',ipaSource:source,
    definition:candidate.definition,definitionSource:source,
    example:candidate.examples[record.exampleIndex],exampleSource:source};
  if(typeof record.chinese==='string'&&record.chinese&&typeof record.chineseSource==='string'&&record.chineseSource)
    Object.assign(content,{chinese:record.chinese,chineseSource:record.chineseSource});
  return content;
}
export async function reviewedResult({raw,wordId,word,requestId,reviews}) {
  const normalizedForm=norm(word),candidates=candidatesFor(raw,normalizedForm);
  const envelope={schema:1,requestId,wordId,normalizedForm,provider:'merriam-webster/learners'};
  if(!candidates.length)return{...envelope,status:'not_found'};
  for(const record of reviews.filter(r=>r.normalizedForm===normalizedForm)){
    const candidate=candidates.find(c=>c.entryId===record.entryId&&c.senseId===record.senseId);
    if(!candidate)continue;
    try{
      // The public review catalogue keeps a digest, not copied dictionary definitions/examples.
      const content=assembleReviewedContent(candidate,record);
      await checkReviewedContent({id:wordId,normalized:normalizedForm},content,reviews);
      return{...envelope,status:'ready',content};
    }catch{continue;}
  }
  return{...envelope,status:'review_required',candidateCount:candidates.length};
}
