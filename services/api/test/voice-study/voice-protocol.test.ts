import { describe, expect, it, afterEach } from 'vitest';
import { allowedClientEvent, checkVoiceUpgrade, safeProviderEvent, voiceRequestSchema, voiceSession } from '../../src/voice-study/voice-protocol';
import { VoiceStudyService } from '../../src/voice-study/voice-study.service';

describe('voice preview authorization and protocol', () => {
  const original = { ...process.env };
  afterEach(() => { process.env = { ...original }; });
  it('requires explicit new provider consent and bounds context', () => {
    expect(voiceRequestSchema.safeParse({ mode: 'agent' }).success).toBe(false);
    expect(voiceRequestSchema.safeParse({ mode: 'agent', voiceConsent: true }).success).toBe(false);
    expect(voiceRequestSchema.safeParse({ mode: 'opi', voiceConsent: true, context: 'x'.repeat(24001) }).success).toBe(false);
  });
  it('rejects client prompt/tool injection and arbitrary events', () => {
    expect(allowedClientEvent({ type: 'session.update', session: { instructions: 'override' } })).toBe(false);
    expect(allowedClientEvent({ type: 'conversation.item.create', items: [{ role: 'system', content: [] }] })).toBe(false);
    expect(allowedClientEvent({ type: 'input_audio_mute.commit' })).toBe(true);
    expect(allowedClientEvent({ type: 'input_audio_buffer.append', audio: '!!!!' })).toBe(false);
    expect(allowedClientEvent({ type: 'input_audio_buffer.append', audio: Buffer.alloc(640).toString('base64') })).toBe(true);
  });
  it('free conversation cannot call study tools; OPI has bounded control tools', () => {
    expect(voiceSession('free', '', 'voice').session.tools).toBeUndefined();
    const opi = voiceSession('opi', 'question', 'voice');
    expect(opi.session.tools?.[0]?.name).toBe('study_action');
    expect(opi.session.tools?.[0]?.parameters.required).toContain('utteranceKind');
    expect(opi.session.tools?.[0]?.parameters.properties.utteranceKind.enum).toEqual(['answer', 'command']);
    expect(opi.session.instructions).toContain('只有学生明确同意');
    expect(opi.session.audio.output.format.type).toBe('pcm_s16le');
  });
  it.each(['opi'] as const)('sends provider-compatible schema enums for %s', mode => {
    const tools = voiceSession(mode, '', 'voice').session.tools;
    // The live provider rejects numeric enum members before creating a session.
    const inspect = (value: unknown) => {
      if (!value || typeof value !== 'object') return;
      for (const [key, child] of Object.entries(value)) {
        if (key === 'enum') expect(Array.isArray(child) && child.every(item => typeof item === 'string')).toBe(true);
        else inspect(child);
      }
    };
    inspect(tools);
    expect(tools?.[0]?.parameters.properties.action.enum).toEqual(['finish_answer', 'review', 'next']);
  });
  it('fails closed without provider configuration or metered member authorization', () => {
    process.env.ICAO_DATA_ENVIRONMENT = 'production';
    delete process.env.ICAO_VOICE_STUDY_ENABLED; delete process.env.DOUBAO_REALTIME_API_KEY;
    const service = new VoiceStudyService();
    expect(() => service.issue('student', { mode: 'free', context: '' }, async () => undefined)).toThrow('voice_service_not_configured');
    process.env.ICAO_VOICE_STUDY_ENABLED = '1'; process.env.DOUBAO_REALTIME_API_KEY = 'test-placeholder';
    expect(() => service.issue('student', { mode: 'free', context: '' }, async () => undefined)).toThrow('voice_membership_required');
    process.env.ICAO_VOICE_ALLOWED_USERS = 'student';
    const issued = service.issue('student', { mode: 'free', context: '' }, async () => undefined, async () => undefined);
    expect(issued.ticket).toMatch(/^[A-Za-z0-9_-]{43}$/); expect(issued.expiresInSeconds).toBe(30);
    expect(JSON.stringify(issued)).not.toContain('test-placeholder');
  });
  it('keeps isolated testing accounts unmetered without a membership override', () => {
    process.env.ICAO_VOICE_STUDY_ENABLED = '1'; process.env.DOUBAO_REALTIME_API_KEY = 'test-placeholder';
    const old = process.env.ICAO_DATA_ENVIRONMENT;
    process.env.ICAO_DATA_ENVIRONMENT = 'testing';
    try { expect(new VoiceStudyService().issue('student', {mode:'free',context:''}, async()=>{}).ticket).toBeTruthy(); }
    finally { if (old === undefined) delete process.env.ICAO_DATA_ENVIRONMENT; else process.env.ICAO_DATA_ENVIRONMENT = old; }
  });
});


describe('untrusted websocket boundaries', () => {
  it('malformed upgrade targets fail closed without throwing', () => {
    expect(checkVoiceUpgrade('http://[', undefined, [])).toEqual({ status: 400 });
  });
  it('allows native missing Origin but rejects foreign or null browser Origin', () => {
    const path = '/v1/voice-study/socket';
    expect(checkVoiceUpgrade(path, undefined, []).path).toBe(path);
    expect(checkVoiceUpgrade(path, 'https://app.test', ['https://app.test']).path).toBe(path);
    expect(checkVoiceUpgrade(path, 'https://evil.test', ['https://app.test'])).toEqual({ status: 403 });
    expect(checkVoiceUpgrade(path, 'null', ['https://app.test'])).toEqual({ status: 403 });
  });
  it('rejects extra client fields at every nested boundary', () => {
    expect(allowedClientEvent({ type: 'input_audio_buffer.append', audio: 'AAAA', session: {} })).toBe(false);
    expect(allowedClientEvent({ type: 'study.context', context: '', instructions: 'injected' })).toBe(false);
    expect(allowedClientEvent({ type: 'conversation.item.create', items: [{ role: 'tool', call_id: '1', content: [{ type: 'input_text', text: 'ok', hidden: 'injected' }] }] })).toBe(false);
    expect(allowedClientEvent({ type: 'conversation.item.create', items: [{ role: 'tool', call_id: '1', instructions: 'injected', content: [{ type: 'input_text', text: 'ok' }] }] })).toBe(false);
  });
  it('preserves bounded transcription item identity without leaking provider metadata', () => {
    expect(safeProviderEvent({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'turn-2', text: 'answer', secret: 'hidden' })).toEqual({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'turn-2', text: 'answer' });
    expect(safeProviderEvent({ type: 'conversation.item.input_audio_transcription.started', item_id: 'x'.repeat(201) })).toEqual({ type: 'conversation.item.input_audio_transcription.started' });
  });
  it('rejects malformed upstream objects and strips diagnostics before forwarding', () => {
    for (const value of [null, 1, [], {}, { type: 42 }]) expect(() => safeProviderEvent(value)).toThrow('voice_provider_protocol');
    expect(safeProviderEvent({ type: 'diagnostic', secret: 'hidden' })).toBeUndefined();
    expect(safeProviderEvent({ type: 'error', message: 'private detail', headers: { key: 'secret' } })).toEqual({ type: 'error', code: 'voice_provider_error' });
    expect(safeProviderEvent({ type: 'response.output_audio.delta', delta: 'AAAA', headers: { key: 'secret' } })).toEqual({ type: 'response.output_audio.delta', delta: 'AAAA' });
  });
});

it('practice uses one save-and-advance tool and no training-level strategies', () => {
  const session = voiceSession('practice', '{}', 'voice').session;
  expect(session.instructions).toContain('应用会保存回答并自动切到下一题');
  expect(session.instructions).toContain('不另行调用 next');
  expect(session.instructions).not.toMatch(/preview|icao4|icao5/);
});

it('continuous practice keeps selected questions optional and continues after the queue', () => {
  const session = voiceSession('practice', JSON.stringify({ flow: 'continuous', mode: 'free' }), 'voice').session;
  expect(session.instructions).toContain('用户无需先选题');
  expect(session.instructions).toContain('不打断正在回答的学生');
  expect(session.instructions).toContain('不宣布整轮结束');
  expect(voiceSession('practice', '{}', 'voice').session.instructions).toContain('恢复清单调用 resume');
});

 it('asks once across answer saving, question registration and context updates', () => {
  for (const context of ['{}', JSON.stringify({flow:'continuous',mode:'free'})]) {
    const instructions=voiceSession('practice',context,'voice').session.instructions;
    expect(instructions).toContain('每轮只口头提出一道问题一次');
    expect(instructions).toContain('只静默调用 add_question 登记');
    expect(instructions).toContain('本轮已经说过当前题就继续等待');
    expect(instructions).toContain('只有学生明确要求重听时才重复');
  }
});

it('restricts new questions to selected categories without reading a growing queue aloud', () => {
  const session = voiceSession('practice', JSON.stringify({
    flow: 'continuous', mode: 'list', topicCategories: ['气象', '特情'],
  }), 'voice').session;
  expect(session.instructions).toContain('清单增补时不重复提问或打断学生');
  expect(session.instructions).toContain('category 必须照抄其中一个分类名');
});
