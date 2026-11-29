/** The focused learning screen saves locally before auth removes its owner. */
type RecoveryHandler = () => Promise<string | undefined>;
let activeHandler: RecoveryHandler | undefined;
let pending: Promise<string | undefined> | undefined;

export function registerSessionRecovery(handler: RecoveryHandler) {
  activeHandler = handler;
  return () => { if (activeHandler === handler) activeHandler = undefined; };
}

export function prepareSessionRecovery(): Promise<string | undefined> {
  if (pending) return pending;
  const operation = Promise.resolve().then(() => activeHandler?.());
  pending = operation;
  void operation.finally(() => { if (pending === operation) pending = undefined; }).catch(() => undefined);
  return operation;
}
