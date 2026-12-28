import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { enrichVocabulary, indexVocabularyDocuments, vocabularyDocumentCandidates } from './vocabulary-enrichment.mjs';
import { compileRule, matchOccurrences, normalizeText } from './question-bank-vocabulary.mjs';
import { canonicalVocabularyJson, validateVocabularyLiveContent, validateVocabularyPolicyTransition } from '../packages/contracts/src/vocabulary-live.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const folder=resolve(root,'content/vocabulary/live'),out=resolve(root,'.generated/vocabulary-live');
const hash=value=>createHash('sha256').update(value).digest('hex');
const read=async path=>JSON.parse(await readFile(resolve(root,path),'utf8'));
const assert=(condition,message)=>{if(!condition)throw new Error(message)};

// The bundled v9 predates the independent live v10 release. Its collocations and
// derivatives must remain reproducible when the app's lookup dictionary grows.
// The snapshot contains only the two fields of the 655 original candidate rows.
export function parseV9LookupSnapshot(bytes) {
 assert(hash(bytes)==='92c3184a73d522080aae26a8dd3bff67a0c006fa83acf63c85d6bb6f1f7d2f70','vocabulary_v9_lookup_changed');
 return JSON.parse(bytes);
}

export async function buildLiveVocabulary(){
 const sourceBytes=await readFile(resolve(folder,'source.json')),source=JSON.parse(sourceBytes);
 assert(source.reviewChecksum===hash(await readFile(resolve(root,'content/vocabulary/reviewed-20261026/decisions.json'))),'vocabulary_review_changed');
 for(const name of ['editorial.tsv','meanings.tsv','decompositions.tsv'])assert(source.editorialChecksums?.[name]===hash(await readFile(resolve(folder,name))),`vocabulary_editorial_changed:${name}`);
 const baseline=source.publishedBaseline?await read(source.publishedBaseline.path):undefined;
 if(baseline){
  validateVocabularyLiveContent(baseline);
  assert(baseline.version===source.publishedBaseline.version&&hash(canonicalVocabularyJson(baseline))===source.publishedBaseline.checksum,'vocabulary_published_baseline_changed');
  const baselineWords=baseline.dataset.books.flatMap(book=>book.words),sourceById=new Map(source.entries.map(entry=>[entry.id,entry]));
  assert(sourceById.size===baselineWords.length,'vocabulary_published_inventory_changed');
  for(const word of baselineWords)for(const [key,value] of Object.entries(word))assert(canonicalVocabularyJson(sourceById.get(word.id)?.[key])===canonicalVocabularyJson(value),`vocabulary_published_field_changed:${word.id}:${key}`);
 }
 const registry=await read('content/question-banks/registry.json'),docs=[],exampleDocs=[],files=[];
 const input=async path=>{const bytes=await readFile(resolve(root,path));files.push({path,checksum:hash(bytes)});return JSON.parse(bytes)};
 await input('content/question-banks/registry.json');
 for(const bankId of registry.bankIds){
  const base=`content/question-banks/banks/${bankId}`,bank=await input(`${base}/bank.json`);
  for(const categoryId of bank.categoryIds){
   const category=await input(`${base}/categories/${categoryId}.json`);
   for(const topicId of category.topicIds){
    const topic=await input(`${base}/topics/${topicId}.json`);
    for(const card of topic.cards){
     if(card.kind==='image')continue;
     const add=(field,text)=>{if(text?.trim())docs.push({bankId,cardId:card.id,field,text:normalizeText(text)})};
     for(const field of ['audioText','referenceText'])if(card[field])exampleDocs.push({bankId,topicId,cardId:card.id,taskTitle:card.taskTitle,field,text:card[field],translation:card[field+'Zh']});
     add('audioText',card.audioText);if(bankId!=='listening')add('referenceText',card.referenceText);
     (card.choices??[]).forEach((text,index)=>add(`choices[${index}]`,text));
    }
   }
  }
 }
 const corpusChecksum=hash(JSON.stringify(files)),audit=[];
 const derivations=await read('content/vocabulary/live/enrichment/derivations.json'),roots=await read('content/vocabulary/live/enrichment/roots.json');
 const lookup=source.version===9
  ?parseV9LookupSnapshot(await readFile(resolve(folder,'enrichment/lookup-v9.json')))
  :await read('content/word-lookup/dataset.json');
 const catalogTerms=new Set(source.entries.flatMap(entry=>entry.word.toLowerCase().split(' / ')));
 const derivativeTargets=new Set(derivations.relations.map(relation=>relation.toId));
 const additionalEntries=lookup.entries.filter(entry=>!catalogTerms.has(entry.word.toLowerCase())).map(entry=>({id:'lookup-'+hash(entry.word.toLowerCase()).slice(0,16),word:entry.word,meaning:entry.aviationMeaning,frequencyRules:{forms:[entry.word]}})).filter(entry=>/[ -]/u.test(entry.word)||derivativeTargets.has(entry.id));
 const exclusions=await read('content/vocabulary/live/enrichment/derivation-exclusions.json');
 const enrichment=enrichVocabulary(source.entries,exampleDocs,derivations,roots,additionalEntries,exclusions);
 const documentIndex=indexVocabularyDocuments(docs);
 const generatedWords=source.entries.map((entry,index)=>{
  const rule=compileRule(entry.frequencyRules),cards=new Set(),byBank={};let occurrences=0;
  const samples=[];
  for(const doc of vocabularyDocumentCandidates(documentIndex,entry.frequencyRules)){const match=matchOccurrences(doc.text,rule,true);if(!match.hits.length)continue;occurrences+=match.hits.length;cards.add(`${doc.bankId}:${doc.cardId}`);byBank[doc.bankId]=(byBank[doc.bankId]??0)+match.hits.length;if(samples.length<2)samples.push({...doc,match:match.hits[0]})}
  audit.push({id:entry.id,word:entry.word,occurrences,samples});
  return {id:entry.id,bookId:entry.bookId,level:entry.level,word:entry.word,meaning:entry.meaning,example:entry.example,exampleTranslation:entry.exampleTranslation,pronunciationText:entry.pronunciationText,...(entry.relatedExpressions?.length?{relatedExpressions:entry.relatedExpressions}:{}),
   learningContent:enrichment.result.get(entry.id),frequency:{scope:'question-bank-english-content',occurrences,cardCount:cards.size,byBank,corpusVersion:registry.releaseVersion,corpusChecksum},source:{name:'用户人工复审与逐词编辑',rowIndex:index+1,sourceNo:entry.id}};
 });
 // Preserve live editorial fields, frequency and metadata; only enrichment is new.
 const words=baseline?baseline.dataset.books.flatMap(book=>book.words.map(word=>({...word,learningContent:enrichment.result.get(word.id)}))):generatedWords;
 const dataset=baseline?{...baseline.dataset,version:source.version,books:baseline.dataset.books.map(book=>({...book,words:words.filter(word=>word.bookId===book.id)}))}:{schemaVersion:1,catalogId:'three-books-v3',version:source.version,source:{name:'2026-10-26用户人工复审词库',generatedAt:'2026-10-27T00:00:00.000Z',sourceRows:words.length,validRows:words.length,ignoredRows:0,invalidRows:0},books:source.books.map(book=>({...book,words:words.filter(word=>word.bookId===book.id)}))};
 const content={schemaVersion:1,catalogId:'vocabulary-live-v1',version:source.version,dataset,policy:baseline?{...baseline.policy,version:source.version}:{schemaVersion:1,version:source.version,retiredIds:source.retiredIds,retiredFavoriteKeys:source.retiredFavoriteKeys,testWords:Object.fromEntries(words.map(word=>[word.id,{word:word.word,meaning:word.meaning}]))}};
 validateVocabularyLiveContent(content);
 if(baseline)validateVocabularyPolicyTransition(baseline,content);
 assert(hash(await readFile(resolve(folder,'source.json')))===hash(sourceBytes),'vocabulary_source_changed_during_build');
 return {content,report:{enrichment:{summary:enrichment.summary,entries:enrichment.audit},words:words.length,books:Object.fromEntries(dataset.books.map(book=>[book.id,book.words.length])),sourceChecksum:hash(sourceBytes),reviewChecksum:source.reviewChecksum,corpusChecksum,sourceFiles:files,entries:audit,retiredIds:Object.keys(content.policy.retiredIds).length}};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const command=process.argv[2]??'check';assert(['build','check'].includes(command),'unknown_command');
 const {content,report}=await buildLiveVocabulary();const bytes=JSON.stringify(content,null,2)+'\n';
 if(command==='check')assert(await readFile(resolve(folder,'release.json'),'utf8')===bytes,'vocabulary_live_release_stale');
 else{await writeFile(resolve(folder,'release.tmp'),bytes);await rename(resolve(folder,'release.tmp'),resolve(folder,'release.json'))}
 await mkdir(out,{recursive:true});await writeFile(resolve(out,'build-report.json'),JSON.stringify(report,null,2)+'\n');
 const coverageBytes=JSON.stringify(report.enrichment,null,2)+'\n';
 if(command==='check')assert(await readFile(resolve(folder,'enrichment/coverage.json'),'utf8')===coverageBytes,'vocabulary_enrichment_coverage_stale');
 else await writeFile(resolve(folder,'enrichment/coverage.json'),coverageBytes);
 console.log(JSON.stringify({command,enrichment:report.enrichment.summary,words:report.words,books:report.books,retiredIds:report.retiredIds,checksum:hash(canonicalVocabularyJson(content))}));
}
