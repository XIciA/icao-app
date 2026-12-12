import { applicationId, nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { getIcaoDistributionEnvironment } from '@icao/distribution-environment';
import { Linking, Platform } from 'react-native';
import { withApiRequestTimeout } from '@/platform/api-client';
import { ANDROID_UPDATE_PAGE_URL, APP_UPDATE_MANIFEST_URL, newerAppUpdate, parseAppUpdates, type AppUpdate } from './update-model';

let inFlight: Promise<AppUpdate | undefined> | undefined;
// Dismissal is scoped to this process. A cold launch always checks again.
let sessionCache: { channel: string; checkedAt: number; result?: AppUpdate } | undefined;
let failureAt = 0;
let dismissedKey: string | undefined;
const updateKey = (update: AppUpdate) => `${update.channel}:${update.version}:${update.build}`;
export function resetAppUpdateSessionForTests() { sessionCache = undefined; failureAt = 0; dismissedKey = undefined; inFlight = undefined; }
export async function checkAppUpdate(manual = false): Promise<AppUpdate | undefined> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return undefined;
  const channel = Platform.OS === 'android' ? applicationId?.endsWith('.test') ? 'android-test' : 'android-apk' : getIcaoDistributionEnvironment() === 'sandbox' ? 'ios-testflight' : 'ios-app-store';
  if (!manual && !inFlight) {
    if (sessionCache?.channel === channel && Date.now() - sessionCache.checkedAt < 60 * 60 * 1000) {
      return sessionCache.result && updateKey(sessionCache.result) !== dismissedKey ? sessionCache.result : undefined;
    }
    if (failureAt && Date.now() - failureAt < 60_000) return undefined;
  }
  if (!inFlight) {
    inFlight = (async () => {
      const response = await withApiRequestTimeout((signal) => fetch(APP_UPDATE_MANIFEST_URL, { signal, cache: 'no-store' }), undefined, 8000);
      if (!response.ok) throw new Error('update_check_unavailable');
      const result = newerAppUpdate(parseAppUpdates(await response.json()), channel, nativeApplicationVersion, nativeBuildVersion);
      sessionCache = { channel, checkedAt: Date.now(), result }; failureAt = 0;
      return result;
    })().catch(error => { failureAt = Date.now(); throw error; }).finally(() => { inFlight = undefined; });
  }
  const result = await inFlight;
  if (!manual && result && updateKey(result) === dismissedKey) return undefined;
  return result;
}
export function dismissAppUpdate(update: AppUpdate) {
  dismissedKey = updateKey(update); return Promise.resolve();
}
export async function openAppUpdate(update: AppUpdate) {
  await Linking.openURL(update.channel === 'android-apk' ? ANDROID_UPDATE_PAGE_URL : update.url);
}
