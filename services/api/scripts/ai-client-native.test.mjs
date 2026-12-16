import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
const root = new URL('../../../', import.meta.url);
function evaluate(path, modules, extras = {}) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(new URL(path, root), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  vm.runInNewContext(source, { exports, require: (name) => { if (!(name in modules)) throw new Error(`unexpected_import:${name}`); return modules[name]; },
    Map, Set, Date, Error, DOMException, AbortController, Headers, Response, setTimeout, clearTimeout, __DEV__: false, ...extras });
  return exports;
}
const response = (data) => new Response(JSON.stringify({ data }), { status: 200 });
const failure = (code, status) => new Response(JSON.stringify({ error: { code } }), { status });
function fixture() {
  const fetch = vi.fn(); const storage = new Map(); const listeners = new Set(); let token = 'token-a';
  let owner = { accountId: 'a', generation: 1, status: 'active', environment: 'sandbox' };
  const api = evaluate('src/platform/api-client.ts', { '@/config/teaching-workbench':{isTeachingWorkbench:()=>false}, '@/config/directory-client.json': JSON.parse(readFileSync(new URL('src/config/directory-client.json', root), 'utf8')) }, { process: { env: { EXPO_PUBLIC_ICAO_API_URL: 'https://api.test' } }, fetch });
  api.setApiAccessTokenProvider(async () => token);
  const errors = evaluate('src/features/ai/ai-operation-failure.native.ts', { '@/platform/api-client': api });
  const { createAudioForm } = evaluate('src/platform/audio-upload-form.ts', {}, { FormData });
  const client = evaluate('src/features/ai/ai-client.native.ts', {
    '@icao/contracts': { COMMERCE_ENVIRONMENT_HEADER: 'x-icao-commerce-environment', CURRENT_AI_CONSENT_POLICY_VERSION: 'v1', CURRENT_AI_CONSENT_FLOW_REVISION: '1' },
    '@icao/contracts/learning-ai': evaluate('packages/contracts/src/learning-ai.ts', {}),
    'expo-crypto': { randomUUID: () => 'new-operation-id' }, '@/platform/api-client': api,
    '@/platform/audio/audio-diagnostics': { emitAudioDiagnostic: vi.fn() },
    '@/platform/storage': { getItem: async (key) => storage.get(key), setItem: async (key, value) => storage.set(key, value), removeItem: async (key) => storage.delete(key) },
    '@/platform/audio-upload': { createAudioUploadForm: async (uri, fields) => {
      const form = createAudioForm(fields);
      form.append('audio', uri);
      return { fetch, form };
    } },
    '@/features/native-commercial-testflight/commerce-environment.native': {
      getNativeCommerceEnvironmentState: () => owner,
      subscribeNativeCommerceEnvironment: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    },
    './ai-operation-failure.native': errors,
  });
  function switchAccount(accountId, status = 'active') { token = `token-${accountId}`; owner = { ...owner, accountId, status, generation: owner.generation + 1 }; for (const listener of listeners) listener(); }
  return { client, api, fetch, switchAccount, errors };
}
const review = { grammar: { correctedText: 'We are ready.', issues: [] }, promptVersion: 'deepseek-review:v1' };
const banks = ['sentences900', 'radiotelephony', 'storytelling', 'opi'];
const sourceFor = (bankId) => ({ bankId, categoryId: 'other', topicId: 'weather', version: 17, checksum: 'a'.repeat(64) });
const answer = (bankId, basis) => ({
  source: sourceFor(bankId), questionId: 'original-q',
  ...(basis === 'audio' ? { recordingUri: 'file:///recording.m4a' } : { transcript: 'We ready.' }),
});
const scored = (basis) => ({
  transcript: 'We ready.',
  review: { grammar: review.grammar, promptVersion: 'learning-review:v3', display: {
    version: 1, basis, status: 'completed', answerText: 'We ready.',
    blocks: [{ kind: 'correction', before: 'We ready.', after: 'We are ready.', fallback: 'We are ready.' }],
  } },
});
describe('native metered AI requests', () => {
  it.each(banks)('sends just the edited answer with sandbox ownership and stable operation id for %s', async bank => {
    const f = fixture(); const result = scored('text'); f.fetch.mockResolvedValue(response(result));
    const input = answer(bank, 'text');
    expect(await f.client.reviewLearningAnswer(input, undefined, 'fixed-op')).toEqual(result);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = f.fetch.mock.calls[0];
    expect(url).toBe('https://api.test/v1/ai/learning-review');
    expect(init.method).toBe('POST');
    expect(init.headers.get('content-type')).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual(input);
    expect(init.headers.get('x-icao-commerce-environment')).toBe('sandbox');
    expect(init.headers.get('x-ai-operation-id')).toBe('fixed-op');
    expect(init.headers.get('authorization')).toBe('Bearer token-a');
  });
  it.each(banks)('uploads a single recording with signed material identity and returns answer and feedback for %s', async bank => {
    const f = fixture(); const result = scored('audio');
    f.fetch.mockResolvedValue(response(result));
    expect(await f.client.reviewLearningAnswer(answer(bank, 'audio'), undefined, 'combo-op')).toEqual(result);
    expect(f.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = f.fetch.mock.calls[0];
    expect(url).toBe('https://api.test/v1/ai/learning-review');
    expect(init.method).toBe('POST');
    expect([...init.body.entries()]).toEqual([
      ['source', JSON.stringify(sourceFor(bank))], ['questionId', 'original-q'], ['audio', 'file:///recording.m4a'],
    ]);
    expect(init.headers.authorization).toBe('Bearer token-a');
    expect(init.headers['x-ai-operation-id']).toBe('combo-op');
    expect(init.headers['x-icao-commerce-environment']).toBe('sandbox');
  });
  it.each(['audio', 'text'])('keeps the same %s scoring task across a token refresh', async basis => {
    const f = fixture(); const result = scored(basis);
    f.api.setApiAuthRecovery({ refresh: async () => 'token-a-refreshed', onInvalidated: vi.fn() });
    f.fetch.mockResolvedValueOnce(failure('invalid_session', 401)).mockResolvedValueOnce(response(result));
    expect(await f.client.reviewLearningAnswer(answer('opi', basis), undefined, 'retry-op')).toEqual(result);
    expect(f.fetch).toHaveBeenCalledTimes(2);
    const requests = f.fetch.mock.calls.map(([, init]) => new Headers(init.headers));
    expect(requests.map(h => h.get('authorization'))).toEqual(['Bearer token-a', 'Bearer token-a-refreshed']);
    expect(requests.map(h => h.get('x-ai-operation-id'))).toEqual(['retry-op', 'retry-op']);
    expect(requests.map(h => h.get('x-icao-commerce-environment'))).toEqual(['sandbox', 'sandbox']);
  });
  it('shows authoritative quota reset or expiry without internal units', async () => {
    const f = fixture(); f.fetch.mockResolvedValueOnce(failure('insufficient_ai_points', 402)).mockResolvedValueOnce(response({ environment: 'sandbox', allowance: { mode: 'weekly', resetAt: '2026-10-02T03:04:00Z', membershipExpiresAt: '2026-11-01T00:00:00Z' } }));
    const error = await f.client.reviewLearningAnswer(answer('sentences900', 'audio')).catch((value) => value);
    expect(error.code).toBe('insufficient_ai_points'); expect(error.userMessage).toContain('恢复'); expect(error.userMessage).not.toMatch(/点数|扣|500|余额/);
    expect(f.errors.aiFailureDisplayMessage(error)).toBe(error.userMessage);
    expect(f.fetch.mock.calls[1][0]).toBe('https://api.test/v1/commerce/allowance/current');
    expect(f.fetch.mock.calls[1][1].headers.get('x-icao-commerce-environment')).toBe('sandbox');
    expect(f.client.allowanceFailureMessage({ allowance: { mode: 'expired' } })).toContain('会员已到期');
    expect(f.client.allowanceFailureMessage({ allowance: { mode: 'trial' } })).not.toContain('每周');
  });
  it('does not upload an old recording under a new account on 401 retry', async () => {
    const f = fixture(); f.fetch.mockImplementationOnce(async () => { f.switchAccount('b'); return failure('invalid_session', 401); });
    const error = await f.client.reviewLearningAnswer(answer('radiotelephony', 'audio'), undefined, 'a-op').catch((value) => value);
    expect(error.cancelled).toBe(true); expect(f.fetch).toHaveBeenCalledTimes(1);
  });
  it('aborts JSON replay and rejects late success from a previous owner', async () => {
    const f = fixture();
    f.fetch.mockImplementationOnce(async () => { f.switchAccount('b'); return failure('invalid_session', 401); })
      .mockImplementationOnce(async (_url, init) => { if (init.signal.aborted) throw new DOMException('Aborted', 'AbortError'); return response(scored('text')); });
    const error = await f.client.reviewLearningAnswer(answer('radiotelephony', 'text')).catch((value) => value);
    expect(error.cancelled).toBe(true);
    if (f.fetch.mock.calls.length > 1) expect(f.fetch.mock.calls[1][1].signal.aborted).toBe(true);
    const g = fixture(); g.fetch.mockImplementationOnce(async () => { g.switchAccount('b'); return response(scored('audio')); });
    expect((await g.client.reviewLearningAnswer(answer('storytelling', 'audio')).catch((value) => value)).cancelled).toBe(true);
  });
  it('does not fall back to production while account environment activates', async () => {
    const f = fixture(); f.switchAccount('a', 'activating');
    const error = await f.client.reviewLearningAnswer(answer('opi', 'audio')).catch((value) => value);
    expect(error.code).toBe('commerce_environment_unavailable'); expect(f.fetch).not.toHaveBeenCalled();
  });
});

function recoveryFixture() {
  const values = new Map(); let epoch = 1;
  let owner = { accountId: 'account-a', generation: 1, status: 'active', environment: 'sandbox' };
  const context = () => ({ ownerToken: String(epoch), aiToken: epoch });
  const assert = (captured) => { if (captured.ownerToken !== String(epoch) || captured.aiToken !== epoch) throw new Error('learning_owner_or_generation_changed'); };
  const storage = {
    getItem: async (key) => values.get(key) ?? null, setItem: async (key, value) => values.set(key, value),
    multiSet: async (entries) => entries.forEach(([key, value]) => values.set(key, value)),
    multiRemove: async (keys) => keys.forEach((key) => values.delete(key)), getAllKeys: async () => [...values.keys()],
  };
  const records = evaluate('src/features/question-bank/platform/learning-record-storage.native.ts', {
    'react-native': { Platform: { OS: 'ios' } },
    '@/platform/storage': storage, '../lib/study-review.native': { captureStudyReview: (value) => value, getStudyReview: () => undefined },
  });
  const lookup = vi.fn(); const enqueue = vi.fn();
  const sync = vi.fn(async () => ({ boundUserId: 'account-a' }));
  const recovery = evaluate('src/features/ai/ai-operation-recovery.native.ts', {
    '@/features/native-commercial-testflight/commerce-environment.native': { getNativeCommerceEnvironmentState: () => owner },
    '@/features/sync/learning-sync.native': { assertLearningWriteContext: assert, captureLearningWriteContext: context, enqueueLearningRecord: enqueue, runLearningSync: sync },
    '@/features/question-bank/platform/learning-store.native': { sqliteLearningStore: { addRecord: (record, captured) => records.upsertLearningRecord(record, () => assert(captured)) } },
    '@/features/question-bank/platform/learning-record-storage.native': records,
    './ai-client.native': { lookupAiOperation: lookup },
  });
  const record = { id: 'ai-study-1-q1', recordType: 'ai_result', sessionId: 'study-1', cardId: 'q1', bankId: 'opi', createdAt: new Date().toISOString(),
    aiResult: { questionId: 'q1', itemId: 'item1', transcript: 'Manual answer.' } };
  return { recovery, records, record, context, lookup, enqueue, sync,
    switchOwner: () => { epoch++; owner = { ...owner, accountId: 'account-b', generation: 2 }; },
  };
}
describe('AI result recovery inside the existing learning rows', () => {
  it.each(['audio', 'text'])('restores the unified %s feedback without changing a newer edit', async basis => {
    const f = recoveryFixture(); const result = scored(basis);
    await f.recovery.savePendingAiOperation(f.record, 'op1', f.context(), basis === 'text' ? result.transcript : undefined);
    f.lookup.mockResolvedValue({
      state: 'completed', capability: basis === 'audio' ? 'transcription_opi' : 'opi_refinement', result,
    });
    await f.recovery.recoverPendingAiOperations();
    const saved = await f.records.loadLearningAiRecord(f.record.id);
    expect(saved.aiOperation.status).toBe('complete');
    expect(saved.aiResult.transcript).toBe('Manual answer.');
    expect(saved.aiResult.analyzedTranscript).toBe(result.transcript);
    expect(saved.aiResult.display).toEqual(result.review.display);
    expect(f.enqueue).toHaveBeenCalledTimes(1);
  });
  it('recovers both outputs without overwriting manual answers or creating another record', async () => {
    const f = recoveryFixture();
    await f.recovery.savePendingAiOperation(f.record, 'op1', f.context());
    f.lookup.mockResolvedValue({ state: 'completed', capability: 'opi_with_transcription', result: { transcript: 'Recorded answer.', review } });
    await f.recovery.recoverPendingAiOperations();
    const saved = await f.records.loadLearningAiRecord(f.record.id);
    expect(saved.aiOperation.status).toBe('complete'); expect(saved.aiResult.transcript).toBe('Manual answer.');
    expect(saved.aiResult.rawTranscript).toBe('Recorded answer.'); expect(saved.aiResult.analyzedTranscript).toBe('Recorded answer.');
    expect((await f.records.getLearningRecords()).length).toBe(1); expect(f.enqueue).toHaveBeenCalledTimes(1);
    await f.recovery.recoverPendingAiOperations(); expect(f.lookup).toHaveBeenCalledTimes(1);
  });
  it('ties recovered text analysis to its exact original input', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op1', f.context(), 'Original text submitted.');
    f.lookup.mockResolvedValue({ state: 'completed', capability: 'grammar_correction', result: review });
    await f.recovery.recoverPendingAiOperations();
    expect((await f.records.loadLearningAiRecord(f.record.id)).aiResult.analyzedTranscript).toBe('Original text submitted.');
  });
  it('uses a queued compare-and-set so an old operation cannot replace a newer pending request', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op-a', f.context());
    f.lookup.mockImplementationOnce(async () => {
      await f.recovery.savePendingAiOperation(f.record, 'op-b', f.context());
      return { state: 'completed', capability: 'transcription', result: { transcript: 'Old A' } };
    });
    await f.recovery.recoverPendingAiOperations();
    const saved = await f.records.loadLearningAiRecord(f.record.id);
    expect(saved.aiOperation.operationId).toBe('op-b'); expect(saved.aiOperation.status).toBe('pending');
    expect(saved.aiResult.rawTranscript).toBeUndefined(); expect(f.enqueue).not.toHaveBeenCalled();
  });
  it('honours a parent history deletion received while the result lookup was in flight', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op1', f.context());
    f.lookup.mockImplementationOnce(async () => {
      await f.records.deleteLearningRecord('parent-history', { sessionId: 'study-1', recordType: 'study' });
      return { state: 'completed', capability: 'transcription', result: { transcript: 'Deleted answer' } };
    });
    await f.recovery.recoverPendingAiOperations();
    expect(await f.records.loadLearningAiRecord(f.record.id)).toBeUndefined(); expect(f.enqueue).not.toHaveBeenCalled();
  });
  it('runs the existing sync before recovery so privacy resets remove old pending rows', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op1', f.context());
    f.sync.mockImplementationOnce(async () => { await f.records.clearAiResultRecords(); return { boundUserId: 'account-a' }; });
    await f.recovery.recoverPendingAiOperations(); expect(f.lookup).not.toHaveBeenCalled();
  });
  it('retains pending metadata on network failure and rejects late cross-account delivery', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op1', f.context());
    f.lookup.mockRejectedValueOnce(new Error('offline'));
    await expect(f.recovery.recoverPendingAiOperations()).rejects.toThrow('offline');
    expect((await f.records.loadLearningAiRecord(f.record.id)).aiOperation.status).toBe('pending');
    f.lookup.mockImplementationOnce(async () => { f.switchOwner(); return { state: 'completed', capability: 'transcription', result: { transcript: 'A private text' } }; });
    await expect(f.recovery.recoverPendingAiOperations()).rejects.toThrow('learning_owner_or_generation_changed');
    expect(f.enqueue).not.toHaveBeenCalled();
  });
  it('marks released tasks complete without new charging and ignores other environments', async () => {
    const f = recoveryFixture(); await f.recovery.savePendingAiOperation(f.record, 'op1', f.context());
    f.lookup.mockResolvedValue({ state: 'released' });
    await f.recovery.recoverPendingAiOperations();
    expect((await f.records.loadLearningAiRecord(f.record.id)).aiOperation.status).toBe('complete');
    const other = { ...f.record, id: 'other-env', aiOperation: { operationId: 'production-op', status: 'pending', environment: 'production' } };
    await f.records.upsertLearningRecord(other); await f.recovery.recoverPendingAiOperations();
    expect(f.lookup).toHaveBeenCalledTimes(1);
  });
});
