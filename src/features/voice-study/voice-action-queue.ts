/** One user intent mutates a study session at a time. Stale intents are rejected. */
export class VoiceActionQueue {
  private pending: Promise<unknown> = Promise.resolve();
  run<T>(isCurrent: () => boolean, action: () => Promise<T>) {
    const job = this.pending.catch(() => undefined).then(async () => {
      if (!isCurrent()) throw new Error('voice_stale_action');
      return action();
    });
    this.pending = job;
    return job;
  }
}
