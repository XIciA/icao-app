/**
 * Preview: node services/api/scripts/update-ai-legal.mjs
 * Apply a reviewed preview with --apply --from-version N --from-checksum SHA256
 * --to-checksum SHA256 --checkpoint NEW_FILE. Uses the existing content publisher
 * and its rollback format. Never publishes the repository's help or hotspot data.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { assertLegalDocumentVersions, prepareAppContent, publishAppContent } from './import-app-content.mjs';

const seed = JSON.parse(readFileSync(new URL('../../../content/app-content/text.json', import.meta.url), 'utf8'));
// Previous heading, new heading and hash of the superseded paragraph. Do not
// overwrite an independently edited section even when its heading is unchanged.
const changes = [
  ['agreement', '学习服务与 AI 边界', '学习服务与 AI 边界', '90b42d94920f52c4db61b993b2f69f311b2a2998b8c1e05a67e7ab730ccade22'],
  ['agreement', 'AI 生成内容标识', 'AI 生成内容标识', 'f5f938db7df7ee6fbd22efadeccf024ac38867f364dc0ec4e3c049a92cc5fb3e'],
  ['agreement', '用户内容与反馈', '用户内容与反馈', 'df93134d3f762289ca5bf438957c88a40a44cf7fe4730c4988f47040da213b85'],
  ['privacy', '学习与本地数据', '学习与本地数据', '62c85194c221976050a14e10688060d1c0943f6c9bdf5cf0d1c0999a6855475f'],
  ['privacy', '麦克风、录音与 AI', '麦克风、录音与 AI', 'a8f773b75ade9627d408002eff50f3530be2f259d15385b702f32c038e6a5db4'],
  ['privacy', 'AI 记录与保存期限', 'AI 记录与保存期限', 'baee9c84c9df4caadc86ed648eacdf9f239765e8e288704f2280c3a863864a67'],
  ['privacy', '第三方处理与共享', '第三方处理与共享', 'ca3073e494bb2e3098239197f48e428fa478d6be2d6001a248ad41e10363cba8'],
  ['thirdPartyServices', '语音识别', '口语对练', '03cc8bdb8f8faf77661ff505b8a194f6d9560cd2e73c459ad8b629460e8a3ff8'],
  ['thirdPartyServices', '文本 AI', '题库与模考 AI 评分', 'd3592201b60d3d5844ba6b1a29ede42b304c0cd1d4bc378e72836ca720b8b7c9'],
];

function identity({ version, checksum }) {
  return { version, checksum };
}

function assertIdentity(expected, actual) {
  if (!expected || !actual || expected.version !== actual.version || expected.checksum !== actual.checksum) {
    throw new Error('ai_legal_release_changed');
  }
}

export function prepareAiLegal(active) {
  if (!active?.payload) throw new Error('ai_legal_active_release_missing');
  assertIdentity(active, prepareAppContent(active.payload));
  const payload = structuredClone(active.payload);
  const updated = [];
  for (const [id, before, after, previousHash] of changes) {
    const doc = payload.legal[id];
    const source = seed.legal[id];
    const found = doc.sections.filter(section => section.title === before || section.title === after);
    const target = source.sections.find(section => section.title === after);
    if (found.length !== 1 || !target) throw new Error('ai_legal_section_missing:' + id + '/' + before);
    const [current] = found;
    if (current.title === after && current.body === target.body) continue;
    if (current.title !== before || createHash('sha256').update(current.body).digest('hex') !== previousHash) {
      throw new Error('ai_legal_section_edited:' + id + '/' + before);
    }
    Object.assign(current, target);
    // Preserve each active consentVersion. The narrower AI consent is versioned separately.
    doc.version = source.version;
    doc.effectiveAt = source.effectiveAt;
    doc.changeSummary = source.changeSummary;
    updated.push(id + '/' + after);
  }
  if (updated.length) {
    payload.version++;
    payload.publishedAt = new Date(Math.max(Date.parse(seed.publishedAt), Date.parse(payload.publishedAt) + 1)).toISOString();
    assertLegalDocumentVersions([active.payload], payload);
  }
  return { previous: identity(active), release: prepareAppContent(payload), updated };
}

export async function updateAiLegal(database, approval) {
  const [active] = await database`select version, checksum, payload from app_content_releases where active = true`;
  const { previous, release, updated } = prepareAiLegal(active);
  const summary = { previous, next: identity(release), updated };
  if (!updated.length) return { ...summary, activated: false };
  const published = await database`select payload->'legal' as legal from app_content_releases`;
  assertLegalDocumentVersions(published, release.payload);
  if (!approval) return { ...summary, activated: false };
  assertIdentity(approval.previous, previous);
  if (approval.nextChecksum !== release.checksum) throw new Error('ai_legal_candidate_changed');
  if (typeof approval.checkpoint !== 'function') throw new Error('ai_legal_checkpoint_required');
  const { activated } = await publishAppContent(database, release, {
    // Re-check under the publisher's advisory lock, immediately before activation.
    beforeActivation: async checkpoint => {
      assertIdentity(previous, checkpoint.previous);
      assertIdentity(release, checkpoint.next);
      await approval.checkpoint(checkpoint);
    },
  });
  return { ...summary, activated };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: {
    apply: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, checkpoint: { type: 'string' },
    'from-version': { type: 'string' }, 'from-checksum': { type: 'string' }, 'to-checksum': { type: 'string' },
  } });
  const expected = values.apply ? {
    previous: { version: Number(values['from-version']), checksum: values['from-checksum'] },
    nextChecksum: values['to-checksum'],
    checkpoint: value => writeFileSync(resolve(values.checkpoint), JSON.stringify(value) + '\n', { mode: 0o600, flag: 'wx' }),
  } : undefined;
  if (expected && (values['dry-run'] || !values.checkpoint || !Number.isSafeInteger(expected.previous.version)
    || ![expected.previous.checksum, expected.nextChecksum].every(hash => /^[0-9a-f]{64}$/.test(hash)))) {
    throw new Error('ai_legal_reviewed_preview_required');
  }
  if (!process.env.DATABASE_URL) throw new Error('missing_DATABASE_URL');
  const database = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
  try {
    console.log(JSON.stringify(await updateAiLegal(database, expected)));
  } finally {
    await database.end({ timeout: 5 });
  }
}
