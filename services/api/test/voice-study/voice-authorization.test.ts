import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceAuthorizationMonitor } from '../../src/voice-study/voice-authorization';
afterEach(() => vi.useRealTimers());
describe('voice authority renewal', () => {
  it('stops both directions on revoked session or consent and never reopens', async () => {
    vi.useFakeTimers(); const failure = vi.fn(); const check = vi.fn(async () => { throw new Error('revoked'); });
    const authority = new VoiceAuthorizationMonitor(check, failure);
    expect(authority.canForward).toBe(true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(authority.canForward).toBe(false); expect(failure).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000); expect(check).toHaveBeenCalledTimes(1);
  });
  it('pauses forwarding during renewal and closes if authorization hangs', async () => {
    vi.useFakeTimers(); const failure = vi.fn();
    const authority = new VoiceAuthorizationMonitor(() => new Promise(() => {}), failure);
    await vi.advanceTimersByTimeAsync(30_000); expect(authority.canForward).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000); expect(failure).toHaveBeenCalledTimes(1); expect(authority.canForward).toBe(false);
  });
  it('successful bounded renewal keeps the same session active', async () => {
    vi.useFakeTimers(); const authority = new VoiceAuthorizationMonitor(async () => undefined, vi.fn());
    await vi.advanceTimersByTimeAsync(30_000); expect(authority.canForward).toBe(true);
    authority.stop(); expect(authority.canForward).toBe(false);
  });
});

it('resumes buffered transport only after authorization succeeds', async () => {
  vi.useFakeTimers(); let resolve!: () => void; const resumed = vi.fn();
  const authority = new VoiceAuthorizationMonitor(() => new Promise<void>(r => { resolve = r; }), vi.fn(), 30_000, resumed);
  await vi.advanceTimersByTimeAsync(30_000); expect(authority.canForward).toBe(false); expect(resumed).not.toHaveBeenCalled();
  resolve(); await vi.advanceTimersByTimeAsync(0); expect(authority.canForward).toBe(true); expect(resumed).toHaveBeenCalledTimes(1);
  authority.stop();
});
