import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readVocabularyImport } from '../services/api/scripts/import-vocabulary-live.mjs';
import { normalizeVocabularyPronunciation } from '../packages/contracts/src/vocabulary-live.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canonicalVocabularyJson,validateVocabularyLiveContent,validateVocabularyPolicyTransition,vocabularyTerms} from '../packages/contracts/src/vocabulary-live.ts';
import {migrateVocabularyDocument} from '../packages/contracts/src/vocabulary-migration.ts';
import {compileRule,matchOccurrences} from './question-bank-vocabulary.mjs';
import {parseV9LookupSnapshot} from './build-vocabulary-live.mjs';
const json=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url),'utf8'));
const release=json('content/vocabulary/live/release.json'),source=json('content/vocabulary/live/source.json');
const words=release.dataset.books.flatMap(book=>book.words),find=term=>words.find(word=>vocabularyTerms(word).some(value=>value.toLowerCase()===term.toLowerCase()));

test('bundled v9 uses only verified lookup candidates from its original dictionary',()=>{
 const bytes=readFileSync(new URL('../content/vocabulary/live/enrichment/lookup-v9.json',import.meta.url));
 const snapshot=parseV9LookupSnapshot(bytes);
 assert.equal(snapshot.sourceSha256,'090b317e0f39d79ea855253b3f72d3abeb042b48394d51df3ceb2370d1624c8e');
 assert.equal(snapshot.entries.length,655);
 const terms=new Set(snapshot.entries.map(entry=>entry.word.toLowerCase()));
 assert.equal(terms.size,snapshot.entries.length);
 for(const term of ['call-sign','build-ups','very-high-frequency'])assert.equal(terms.has(term),false);
 const revised=bytes.toString().replace(snapshot.entries[0].aviationMeaning,'新释义');
 assert.throws(()=>parseV9LookupSnapshot(revised),/vocabulary_v9_lookup_changed/u);
});

test('enrichment preserves the complete published catalog, editorial updates and migration history',()=>{
 const baseline=json(source.publishedBaseline.path);
 assert.equal(validateVocabularyPolicyTransition(baseline,release),release);
 const before=structuredClone(release);
 before.version=baseline.version;before.dataset.version=baseline.version;before.policy.version=baseline.version;
 for(const book of before.dataset.books)for(const word of book.words)delete word.learningContent;
 assert.equal(canonicalVocabularyJson(before),canonicalVocabularyJson(baseline));
 assert.equal(words.length,1667);
 for(const term of ['company','Hudson','group','solid','development','Daxing','popular','interest','flag carrier','clean aircraft','division','stabilized approach','illustrate','organic','miscellaneous'])assert.ok(find(term)?.learningContent,term);
 assert.ok(find('development').learningContent.derivatives.some(word=>word.word==='develop'));
 assert.match(find('haul').meaning,/航程/u);
});

test('all reviewed live cards have complete bilingual content, valid frequency and a matching example',()=>{
 assert.equal(validateVocabularyLiveContent(release),release);
 assert.equal(words.length,source.entries.length);
 for(const row of source.entries){
  assert.ok(matchOccurrences(row.example,compileRule(row.frequencyRules)).hits.length,`example does not illustrate ${row.word}`);
  assert.match(row.meaning,/[\u4e00-\u9fff]/u);assert.match(row.exampleTranslation,/[\u4e00-\u9fff]/u);
  assert.doesNotMatch(row.meaning,/^[；;，,]|^短语\s|英文全称|相关表达/u);
 }
});

test('dictated splits retain useful standalone words instead of redundant combinations',()=>{
 for(const term of ['a badly sick passenger','adverse weather','aircraft proximity','moderate turbulence','minor bruise','port engine','starboard engine','AC generator','fog is coming down','fog is clearing up'])assert.equal(find(term),undefined,term);
 for(const term of ['aircraft','passenger','sick','proximity','minor','bruise','moderate','turbulence','port','starboard','engine','in progress','clear up','come down'])assert.ok(find(term),term);
 assert.equal(find('aircraft').bookId,'preview');
 assert.equal(find('radar'),undefined);assert.ok(find('radar vector'));
 assert.equal(find('cockpit').word,"cockpit / pilot's cabin");
 for(const pair of [['stand','bay'],['adverse','unfavorable'],['baggage compartment','baggage hold'],['breaking up','cut in and out'],['supplemental','supplementary']])assert.equal(find(pair[0]).id,find(pair[1]).id,pair.join('/'));
});

test('abbreviations, synonyms and related forms use the approved presentation',()=>{
 for(const term of ['ATC','CAT','MSA']){const word=find(term);assert.equal(word.word,term);assert.match(word.meaning,new RegExp(`（[^）]+，${term}）`));}
 assert.equal(find('minimum safe altitude'),undefined);assert.ok(find('MSA').meaning.includes('最低安全高度'));
 assert.equal(find('line up and wait').word,'line up and wait');
 const bus=find('airport shuttle bus');assert.equal(bus.word,'airport shuttle bus / airport passenger bus / ferry bus');assert.equal(bus.meaning,'机场摆渡车');
 assert.ok(find('radar vector').relatedExpressions.includes('vectoring'));
 assert.doesNotMatch(find('abeam').meaning,/^；/u);
});

test('explicit same-level families and their logical peers remain consistent',()=>{
 for(const group of [['VOR','NDB','DME','ILS'],['V1','V2','VR','VREF','VAPP'],['inbound','outbound'],['CVR','FDR'],['port','starboard'],['updraft','downdraft'],['extend','retract'],['extension','retraction'],['deploy','deployment'],['inspect','inspection'],['ascend','ascent'],['combust','combustion'],['compress','compression'],['disperse','dispersal']]){
  const levels=new Set(group.map(term=>{assert.ok(find(term),term);return find(term).bookId}));assert.equal(levels.size,1,group.join('/'));
 }
});

test('every retired catalog record and favorite migrates without orphan IDs, preserving surviving learning',()=>{
 const old=json('content/vocabulary/three-books/dataset.json').books.flatMap(book=>book.words),ids=new Set(words.map(word=>word.id));
 const doc={words:Object.fromEntries(old.map(word=>[word.id,{status:'known',favorite:true,updatedAt:'2026-10-26T00:00:00.000Z'}])),updatedAt:'2026-10-26T00:00:00.000Z'};
 const next=migrateVocabularyDocument(doc,release.policy);
 assert.ok(Object.keys(next.words).every(id=>ids.has(id)));
 for(const word of old.filter(word=>ids.has(word.id))){assert.equal(next.words[word.id].status,'known');assert.equal(next.words[word.id].favorite,true);}
 assert.equal(migrateVocabularyDocument(next,release.policy),next);
});

test('every live word carries auditable enrichment without altering reviewed pronunciation content',()=>{
 const coverage=json('content/vocabulary/live/enrichment/coverage.json');
 assert.equal(coverage.summary.words,words.length);
 for(const word of words){
  const original=source.entries.find(row=>row.id===word.id),content=word.learningContent;
  assert.ok(content,word.id);assert.equal(word.example,original.example);assert.equal(word.exampleTranslation,original.exampleTranslation);
  assert.ok(content.examples.length >= 1 && content.examples.length <= 2);
  const example=content.examples[0];
  assert.ok(matchOccurrences(example.text,compileRule(original.frequencyRules)).hits.length,`enriched example does not illustrate ${word.word}`);
  if(example.source.kind==='question-bank'){
   const topic=json(`content/question-banks/banks/${example.source.bankId}/topics/${example.source.topicId}.json`);
   const card=topic.cards.find(row=>row.id===example.source.cardId);assert.ok(card,word.id);
   assert.equal(example.text,card[example.source.field].trim().replace(/\s+/gu,' '));
   assert.equal(example.translation,card[example.source.field+'Zh'].trim().replace(/\s+/gu,' '));

   assert.ok(['audioText','referenceText'].includes(example.source.field));
  }else{
   assert.equal(example.text,original.example);assert.equal(example.translation,original.exampleTranslation);
  }
  for(const key of ['collocations','derivatives','roots'])assert.equal(content.coverage[key],content[key].length?'available':'unverified');
 }
});

test('source priority outranks length, excludes distractors and requires paired aviation context',async()=>{
 const {enrichVocabulary}=await import('./vocabulary-enrichment.mjs');
 const entry={id:'test-airport',word:'airport',meaning:'机场',example:'The aircraft is at the airport.',exampleTranslation:'飞机在机场。',frequencyRules:{forms:['airport']}};
 const doc=(bankId,field,text,translation='机场运行。')=>({bankId,topicId:'topic',cardId:`${bankId}-${field}`,field,text,translation});
 const corpus=[doc('sentences900','audioText','Airport.'),doc('radiotelephony','referenceText','Airport.'),doc('listening','choices[0]','Airport.'),doc('radiotelephony','audioText','Request return to the departure airport.')];
 const run=docs=>enrichVocabulary([entry],docs,{relations:[]},{entries:[]}).result.get(entry.id).examples[0];
 assert.equal(run(corpus).source.bankId,'radiotelephony');assert.equal(run(corpus).source.field,'audioText');
 assert.equal(run(corpus.filter(row=>row.field!=='audioText'||row.bankId!=='radiotelephony')).source.bankId,'sentences900');
 assert.equal(run([doc('listening','choices[0]','Airport.')]).source.kind,'reviewed-vocabulary');
 assert.equal(run([doc('opi','audioText','What season do you prefer?')]).source.kind,'reviewed-vocabulary');
 assert.equal(run([{...doc('radiotelephony','audioText','Airport.'),translation:''}]).source.kind,'reviewed-vocabulary');
});

test('untrusted enrichment is rejected as part of the atomic live release',()=>{
 const copy=structuredClone(release);copy.dataset.books[0].words[0].learningContent.examples[0].text='<script>bad</script>';
 assert.throws(()=>validateVocabularyLiveContent(copy),/invalid_vocabulary_examples/u);
 const incomplete=structuredClone(release);incomplete.dataset.books[0].words[0].learningContent.roots=[];incomplete.dataset.books[0].words[0].learningContent.coverage.roots='available';
 assert.throws(()=>validateVocabularyLiveContent(incomplete),/vocabulary_coverage_mismatch/u);
});

test('candidate indexing preserves exact matches, case, compound boundaries and local sense exclusions',async()=>{
 const {indexVocabularyDocuments,vocabularyDocumentCandidates}=await import('./vocabulary-enrichment.mjs');
 const docs=['CABIN pressure is low.','Check non-precision approach.','Precision approach available.','Re-enter the area.','Hold position.','a held aircraft','hydroplaning occurs','Read the pressure gauge.'].map((text,index)=>({text,id:index}));
 const index=indexVocabularyDocuments(docs);
 for(const frequencyRules of [{forms:['pressure'],excludeAfter:['gauge']},{forms:['precision']},{forms:['CABIN'],caseSensitive:true},{forms:['cabin'],caseSensitive:true},{forms:['re enter']},{forms:['hold','held']},{forms:['hydroplaning']}]){
  const rule=compileRule(frequencyRules);
  const exact=rows=>rows.filter(row=>matchOccurrences(row.text,rule,true).hits.length).map(row=>row.id);
  assert.deepEqual(exact(vocabularyDocumentCandidates(index,frequencyRules)),exact(docs));
 }
});

test('does not attach dictionary homonyms to a different aviation meaning',()=>{
 for(const [from,to] of [['tow','tower'],['damp','damper'],['patient','patience'],['seize','seizure'],['frequency','frequent'],['explode','explosion']]){
  const word=find(from);assert.ok(word);
  assert.equal(word.learningContent.derivatives.some(item=>item.word===to),false,`${from} should not teach the unrelated ${to} meaning`);
 }
});

test('publication requires all question-bank audio used by the offline books', () => {
  const candidate = readVocabularyImport(fileURLToPath(new URL('../content/vocabulary/live/release.json', import.meta.url)));
  const paths = new Set(candidate.audioPaths);
  for (const word of words) {
    for (const example of word.learningContent?.examples ?? []) {
      if (example.source.kind !== 'question-bank') continue;
      const hash = createHash('sha256').update(normalizeVocabularyPronunciation(example.text)).digest('hex');
      assert.ok(paths.has(`/pronunciation-assets/${hash}.mp3`), word.id);
    }
  }
});
