import { VOICE_BILLING_POLICY } from '@icao/contracts/voice-practice';

/** Serial, bounded billing. A failed/slow wallet never silently grants unlimited streaming. */
export class VoiceMeter {
  private stopped = false;
  private sequence = 0;
  private paid = 0;
  private started = false;
  private timer?: ReturnType<typeof setTimeout>;
  private expiresAt = 0;
  constructor(private readonly charge: (sequence: number, open: () => boolean) => Promise<void>,
    private readonly failed: (code: string) => void, private readonly renewed: () => void = () => {}, private readonly intervalMs: number = VOICE_BILLING_POLICY.intervalMs) {}

  get pointsCharged() { return this.paid; }

  get canForward() { return !this.stopped && performance.now() < this.expiresAt; }

  async start() { if (this.started) return; this.started = true; await this.next(); }

  private async next() {
    if (this.stopped) return;
    const sequence = this.sequence++;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.charge(sequence, () => !this.stopped),
        new Promise<never>((_, reject) => { timeout = setTimeout(() => { this.stopped = true; reject(new Error('voice_billing_unavailable')); }, 5000); }),
      ]);
      this.paid++;
      if (this.stopped) return;
      this.expiresAt = performance.now() + this.intervalMs;
      this.renewed();
      if (this.stopped) return;
      this.timer = setTimeout(() => { void this.next(); }, this.intervalMs);
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      this.stop();
      this.failed(['voice_membership_required', 'insufficient_ai_points', 'ai_operation_in_progress'].includes(code) ? code : 'voice_billing_unavailable');
    } finally { clearTimeout(timeout); }
  }

  stop() { this.stopped = true; this.expiresAt = 0; clearTimeout(this.timer); }
}
