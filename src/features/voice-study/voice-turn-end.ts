/** A fallback for a provider turn that has started but has not been finalized.
 * Uses delivered PCM duration (16 kHz mono), never a background wall-clock timeout.
 * Provider endpointing wins; each utterance may be committed only once.
 */
export class VoiceTurnEnd {
  private active = false;
  private silence = 0;
  start() { this.active = true; this.silence = 0; }
  complete() { this.active = false; this.silence = 0; }
  commit() {
    if (!this.active) return false;
    this.complete();
    return true;
  }
  observe(level: number, durationMs: number) {
    if (!this.active) return false;
    // pcmLevel is RMS × 6. ASR started has already confirmed speech, so idle
    // microphone/background noise alone never opens or submits an answer.
    this.silence = level >= 0.06 ? 0 : this.silence + durationMs;
    return this.silence >= 1800 && this.commit();
  }
}
