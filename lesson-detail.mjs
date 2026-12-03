const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=2000;
export function validateLessonDetails(d){
  if(!d||typeof d!=='object'||Array.isArray(d)||d.schema!==1||!text(d.explanationZh))throw Error('详细讲解结构损坏。');
  for(const [name,keys,max]of [['examples',['en','zh'],3],['usage',['en','zh'],8],['forms',['form','noteZh'],12],['confusion',['word','differenceZh'],8]])
    if(!Array.isArray(d[name])||d[name].length>max||!d[name].every(r=>r&&typeof r==='object'&&Object.keys(r).length===keys.length&&keys.every(k=>text(r[k]))))throw Error('详细讲解字段损坏。');
}
const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function lessonDetailMarkup(details){
  if(!details)return '';validateLessonDetails(details);
  const rows=(title,items,keys)=>items.length?`<details class="lesson-detail-section"><summary>${title}</summary><ul>${items.map(r=>`<li><span lang="en">${escape(r[keys[0]])}</span><br><span>${escape(r[keys[1]])}</span></li>`).join('')}</ul></details>`:'';
  return `<details class="lesson-details"><summary>详细讲解</summary><div class="lesson-detail-intro"><p>${escape(details.explanationZh)}</p></div>${rows('更多例句',details.examples,['en','zh'])}${rows('搭配与用法',details.usage,['en','zh'])}${rows('词形',details.forms,['form','noteZh'])}${rows('容易混淆',details.confusion,['word','differenceZh'])}</details>`;
}
