// Shared by generation and both independent reviewers. Coverage is a structural
// gate, never a claim that the teaching assertions themselves are correct.
export const TEACHING_CONTRACT_VERSION='20261210.layers.2';
export const TEACHING_LAYER_REQUIREMENTS=`Required two-layer teaching contract for EVERY input word, including revisions:
The BASIC layer is definitionZh (ordinary Chinese translation and concise meaning), definitionEn
(simple English meaning), and examples[0] (one natural sentence and its faithful Chinese translation).
The DETAILED layer is explanationZh, examples[1..2], and exactly two usage rows. It must teach
how to understand and use this selected sense, rather than repeat the basic definition or merely
list phrases. Optional forms/confusion remain optional: do not invent facts to fill categories.
Write explanationZh as three short, separated Chinese paragraphs with these exact leading labels:
词义与场景： explain the selected meaning in learner-friendly terms and a concrete situation in
which it fits. Distinguish a typical scene from a necessary defining property.
用法一： quote the actual English phrase from usage[0].en, explain what it means and how the
construction works, and connect it to one actual lesson example (why the word fits that sentence).
用法二： quote usage[1].en, teach another useful construction or contextual use, and explain a
different actual lesson example. Distinct contexts are enough when the word has little grammar
variation; never invent a false grammatical distinction just to make the two uses look different.
Each paragraph should be a few short sentences focused on the learner, not background facts.
Use ordinary Chinese rather than unexplained technical labels. Explain only relevant grammar
or usage limits supported by this sense and the actual sentences. Keep paragraph lengths natural:
no fixed character quota, no definition padding, no encyclopedia, no unsupported exclusions.
All three paired examples must use meaningfully different situations; changing only a person's
name or one object is not a new context. Explain every English expression accurately in Chinese.
Never claim this contract alone proves semantic correctness; the independent reviewers decide.`;
export function teachingLayerIssues(lesson){
 const paragraphs=typeof lesson?.explanationZh==='string'?lesson.explanationZh.split(/\n\s*\n/u).map(x=>x.trim()).filter(Boolean):[];
 const labels=['词义与场景：','用法一：','用法二：'];
 const complete=paragraphs.length===3&&labels.every((label,i)=>paragraphs[i].startsWith(label)&&paragraphs[i].slice(label.length).trim().length>0)&&Array.isArray(lesson?.usage)&&lesson.usage.length===2;
 return complete?[]:[{code:'TEACHING_LAYERS_INCOMPLETE',message:'基础与详细讲解须完整：保留中文释义、英文解释和三组双语例句；详细说明分为“词义与场景：”“用法一：”“用法二：”三个独立段落，配两条实际搭配，讲清含义、用法及例句。'}];
}
