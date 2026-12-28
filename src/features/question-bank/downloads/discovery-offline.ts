import type { EditorialDetailResponse } from '@icao/contracts';
import type { Detail } from '@/features/discovery-next/catalog';

// Web reads the live resource. Offline copies stay in the native account container.
export async function readEditorialDownload(_slug: string, _expectedAccount?: string): Promise<(EditorialDetailResponse & { coverUrl?: string }) | undefined> {
  return undefined;
}
export async function readDiscoveryDownload(_id: string, _expectedAccount?: string): Promise<Detail | undefined> {
  return undefined;
}
