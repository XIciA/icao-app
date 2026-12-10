import { classifyRequestError, type RequestErrorAction, type RequestErrorStateKind } from '@/platform/request-error';

/** Shared meaning for content failures; callers only choose navigation. */
export function contentFailure(error: unknown): {
  title: string;
  description: string;
  action: RequestErrorAction;
  kind: Exclude<RequestErrorStateKind, 'failure'>;
} | undefined {
  const classified = classifyRequestError(error);
  if (classified.category === 'unknown' || classified.category === 'cancelled') return undefined;
  if (classified.kind === 'failure') return undefined;
  return {
    title: classified.title,
    description: classified.description,
    action: classified.action,
    kind: classified.kind,
  };
}
