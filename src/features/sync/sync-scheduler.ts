/** One foreground timer. Local writes are already durable before scheduling. */
export function createSyncScheduler(run: () => Promise<unknown>, enabled: () => boolean) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dueAt = 0;
  let generation = 0;
  let failures = 0;
  let retryAt = 0;
  let lastActivityAt = 0;
  let active: { generation: number; pendingAt?: number } | undefined;

  function cancel() {
    generation += 1;
    if (timer) clearTimeout(timer);
    timer = undefined;
    dueAt = 0;
    failures = 0;
    retryAt = 0;
  }

  function arm(requestedAt: number) {
    if (!enabled()) return;
    const due = Math.max(requestedAt, retryAt);
    if (active?.generation === generation) {
      active.pendingAt = Math.min(active.pendingAt ?? Infinity, due);
      return;
    }
    // A stream of edits cannot postpone an already scheduled batch.
    if (timer && dueAt <= due) return;
    if (timer) clearTimeout(timer);
    dueAt = due;
    const expected = generation;
    timer = setTimeout(async () => {
      timer = undefined;
      if (expected !== generation || !enabled()) return;
      const current = { generation: expected, pendingAt: undefined as number | undefined };
      active = current;
      let succeeded = false;
      try { await run(); succeeded = true; } catch { /* Durable outbox is retried. */ }
      if (active === current) active = undefined;
      if (expected !== generation || !enabled()) return;
      failures = succeeded ? 0 : failures + 1;
      const now = Date.now();
      retryAt = succeeded ? 0 : now + Math.min(2_000 * 2 ** Math.min(failures - 1, 6), 120_000);
      const pollDelay = now - lastActivityAt < 120_000 ? 30_000 : 120_000;
      // Changes arriving during HTTP get one follow-up; never parallel timers.
      arm(succeeded ? Math.min(current.pendingAt ?? Infinity, now + pollDelay) : retryAt);
    }, Math.max(0, due - Date.now()));
  }

  function schedule(delay = 2_000) {
    lastActivityAt = Date.now();
    arm(Date.now() + delay);
  }
  return { schedule, cancel };
}
