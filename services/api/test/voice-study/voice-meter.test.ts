import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceMeter } from '../../src/voice-study/voice-meter';
afterEach(() => vi.useRealTimers());
describe('server-controlled realtime meter', () => {
  it('charges one point per locked interval and stops immediately', async () => {
    vi.useFakeTimers(); const charge = vi.fn<(sequence: number, open: () => boolean) => Promise<void>>().mockResolvedValue(undefined); const failure = vi.fn();
    const meter = new VoiceMeter(charge, failure, undefined, 2000);
    await meter.start(); await meter.start();
    expect(charge).toHaveBeenCalledTimes(1); expect(meter.canForward).toBe(true);
    await vi.advanceTimersByTimeAsync(1999); expect(charge).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); expect(charge.mock.calls[1]?.[0]).toBe(1);
    meter.stop(); await vi.advanceTimersByTimeAsync(60_000);
    expect(meter.canForward).toBe(false); expect(charge).toHaveBeenCalledTimes(2); expect(failure).not.toHaveBeenCalled();
  });
  it('blocks unpaid streaming while the next debit is pending, without overlapping debits', async () => {
    vi.useFakeTimers(); let resolve!: () => void;
    const charge = vi.fn<(sequence: number, open: () => boolean) => Promise<void>>()
      .mockResolvedValueOnce(undefined).mockImplementation(() => new Promise(r => { resolve = r; }));
    const renewed = vi.fn(); const meter = new VoiceMeter(charge, vi.fn(), renewed);
    await meter.start(); await vi.advanceTimersByTimeAsync(3000);
    expect(meter.canForward).toBe(false); await vi.advanceTimersByTimeAsync(500);
    expect(charge).toHaveBeenCalledTimes(2); resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(meter.canForward).toBe(true); expect(renewed).toHaveBeenCalledTimes(2); meter.stop();
  });
  it.each(['insufficient_ai_points', 'voice_membership_required'])('ends on %s without further charges', async code => {
    vi.useFakeTimers(); const failed = vi.fn(); const charge = vi.fn(async () => { throw new Error(code); });
    const meter = new VoiceMeter(charge, failed); await meter.start(); await vi.advanceTimersByTimeAsync(60_000);
    expect(failed).toHaveBeenCalledWith(code); expect(charge).toHaveBeenCalledTimes(1); expect(meter.canForward).toBe(false);
  });
  it('cancels an in-flight transaction on timeout and never reopens after a late result', async () => {
    vi.useFakeTimers(); let open!: () => boolean; let resolve!: () => void;
    const failed = vi.fn(); const meter = new VoiceMeter(async (_, check) => { open = check; await new Promise<void>(r => { resolve = r; }); }, failed);
    const start = meter.start(); await vi.advanceTimersByTimeAsync(5000); await start;
    expect(open()).toBe(false); expect(failed).toHaveBeenCalledWith('voice_billing_unavailable');
    resolve(); await vi.advanceTimersByTimeAsync(10000); expect(meter.canForward).toBe(false);
  });
  it('invalidates an in-flight debit when the socket closes', async () => {
    vi.useFakeTimers(); let open!: () => boolean; let resolve!: () => void;
    const renewed = vi.fn(); const meter = new VoiceMeter(async (_, check) => { open = check; await new Promise<void>(r => { resolve = r; }); }, vi.fn(), renewed);
    const start = meter.start(); meter.stop(); expect(open()).toBe(false); resolve(); await start;
    expect(renewed).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
  });
});
