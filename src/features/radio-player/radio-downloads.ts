/** Product Web streams discovery audio. Native also projects the account's local library. */
export type RadioDownload = { id: string; title: string; kind: string };
export function useRadioDownloads(_account?: string) {
  return { items: undefined as RadioDownload[] | undefined, loading: false };
}
