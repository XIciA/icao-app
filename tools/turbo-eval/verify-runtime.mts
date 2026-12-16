// Offline verification against the actual runtime. No account, API credential or network calls.
// Run from the project root with services/api/node_modules/.bin/tsx tools/turbo-eval/verify-runtime.mts
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { hasSustainedInterference, recordingWav, TURBO_MODEL } from '../../services/api/src/ai/turbo-provider';
import { parseTurboReview, turboMaterials } from '../../services/api/src/ai/turbo-review';
import { overallContentSchema, practiceReviewSchema } from '../../services/api/src/voice-study/practice.schemas';
import { cases } from '../ai-review/cases.mjs';
import { bankTests } from './bank.mjs';
import { checkObservation } from '../ai-review/check.mjs';

const root = 'content/question-banks/banks';
const audioRoot = 'output/asr900-baseline-20260920/audio';
const pairs = new Map(bankTests.map(test => [test.id, test]));
let checked = 0;
let replayed = 0;
const audio = new Set<string>();
for (const bankId of ['sentences900','radiotelephony','storytelling','opi'] as const) {
  const dir = join(root, bankId,'topics');
  let count = 0;
  let pictures = 0;
  let longest = 0;
  for (const file of readdirSync(dir).filter(name => name.endsWith('.json'))) {
    const topic = JSON.parse(readFileSync(join(dir,file),'utf8'));
    for (const card of topic.cards) {
      if (card.kind === 'image') continue;
      const source = {bankId,categoryId:'local',topicId:topic.id,version:1,checksum:'a'.repeat(64)};
      const input = {source,questionId:card.id};
      const materials = turboMaterials(input,topic);
      assert.ok(materials.question.trim());
      longest = Math.max(longest,materials.prompt.length);
      count++;
      if (materials.images.length) pictures++;
      if (bankId !== 'sentences900') continue;
      const filename = basename(card.audio);
      assert.match(filename,/^sentence900-main-\d{3}-[a-f0-9]{12}\.mp3$/);
      audio.add(filename);
      for (const prefix of ['bank','swap']) {
        const id = prefix+'-'+card.id.slice(-3);
        const test = pairs.get(id);
        if (!test) continue;
        assert.equal(test.bankAudio,filename);
        const rubric = turboMaterials(input,{cards:[{...card,audioText:test.input.question}]});
        // Select by the exact prompt material, including the correction for duplicated printed annotations.
        const round = rubric.question !== test.input.question ? 'r12-spoken-' : test.holdout ? 'r10-balanced-' : 'r9-balanced-';
        const saved = JSON.parse(readFileSync(join('.generated/ai-review/turbo',round+id+'.json'),'utf8'));
        assert.equal(saved.model,TURBO_MODEL);
        assert.deepEqual(checkObservation(test,saved.result),[],id);
        const grade = parseTurboReview(saved.result,input,rubric);
        assert.equal(grade.review.display?.answerText,saved.result.answer);
        assert.ok(grade.review.display?.blocks.length);
        replayed++;
      }
    }
  }
  console.log({bankId,count,pictures,longest});
}
assert.equal(replayed,pairs.size);
// Recheck the end-to-end transport probes separately from the historical paired trials.
function responseFor(id: string) {
  const record = JSON.parse(readFileSync(join('.generated/ai-review/turbo',id+'.json'),'utf8'));
  assert.equal(record.model,TURBO_MODEL);
  return record.result;
}
for (const id of ['bank-001','swap-001','atc-fuel','story-audio','opi-image-audio','opi-image-mismatch']) {
  const test = [...cases,...bankTests].find(item => item.id === id);
  const bankId = ({atc:'radiotelephony',story:'storytelling',opi:'opi',sentences900:'sentences900'} as const)[test.module];
  const source = {bankId,categoryId:'synthetic',topicId:'synthetic',version:1,checksum:'b'.repeat(64)};
  const input = {source,questionId:id,transcript:test.input.answer};
  const cards = [...(test.input.imageId ? [{id:'picture',kind:'image',image:'/question-bank-assets/images/opi/synthetic.png'}] : []),
    {id,audioText:test.input.question}];
  const material = turboMaterials(input,{cards});
  if (id === 'atc-fuel') assert.throws(() => parseTurboReview(responseFor('r13-service-atc-fuel'),input,material));
  const result = responseFor((id === 'atc-fuel' ? 'r15' : 'r13')+'-service-'+id);
  assert.deepEqual(checkObservation(test,result),[],id);
  assert.equal(parseTurboReview(result,input,material).transcript,result.answer);
}
assert.equal(practiceReviewSchema.parse(responseFor('r13-service-practice-greeting')).polished,'');
practiceReviewSchema.parse(responseFor('r13-service-practice-audio'));
assert.equal(overallContentSchema.safeParse(responseFor('r13-service-overall')).success,false);
overallContentSchema.parse(responseFor('r14-service-overall'));

const queue = [...audio];
async function checkClips() {
  while (queue.length) {
    const name = queue.pop()!;
    const bytes = readFileSync(join(audioRoot,name));
    assert.ok(createHash('sha256').update(bytes).digest('hex').startsWith(name.slice(-16,-4)), name);
    const wav = await recordingWav({bytes,mimeType:'audio/mpeg'});
    assert.equal(hasSustainedInterference(wav),false,name);
    checked++;
  }
}
await Promise.all([checkClips(),checkClips()]);
assert.equal(checked,900);
console.log({replayed,checked});
