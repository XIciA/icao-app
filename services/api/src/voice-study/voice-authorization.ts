/** Recheck long-lived calls without holding a DB transaction or checking each PCM frame. */
export class VoiceAuthorizationMonitor {
  private allowed = true;
  private stopped = false;
  private checking = false;
  private readonly timer: ReturnType<typeof setInterval>;
  constructor(private readonly authorize: () => Promise<void>, private readonly onFailure: () => void, intervalMs = 30_000, private readonly renewed: () => void = () => {}) {
    this.timer = setInterval(() => { void this.check(); }, intervalMs);
  }
  get canForward() { return this.allowed && !this.stopped; }
  async check() {
    if (this.stopped || this.checking) return;
    this.checking = true; this.allowed = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.authorize(), new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error('voice_auth_timeout')), 5_000); })]);
      if (!this.stopped) { this.allowed = true; this.renewed(); }
    } catch {
      if (!this.stopped) { this.stop(); this.onFailure(); }
    } finally { clearTimeout(timeout); this.checking = false; }
  }
  stop() { this.stopped = true; this.allowed = false; clearInterval(this.timer); }
}
