import { Platform } from 'react-native';
import { openBrowserAsync } from 'expo-web-browser';

export const guideAddress = 'https://readyoufife.com/app-guide/index.html';
export async function openWebpage(address: string) {
  const target = new URL(address);
  if (target.protocol !== 'https:' || target.username || target.password) throw new Error('invalid_webpage');
  if (Platform.OS === 'web') {
    window.location.assign(target.href === guideAddress ? '/app-guide/index.html' : target.href);
    return;
  }
  await openBrowserAsync(target.href, {enableBarCollapsing:true});
}
