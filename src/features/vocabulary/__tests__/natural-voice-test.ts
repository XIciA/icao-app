import type { OfflineManifest } from '@icao/contracts';
import { naturalVoiceFile, withNaturalVoice } from '../natural-voice';

const a = '1'.repeat(64), b = '2'.repeat(64), c = '3'.repeat(64), x = '4'.repeat(64);
const index = [a, b, c].map(key => key + x + '0000001a').join('');
const path = (id: string) => `/pronunciation-assets/${id}.mp3`;
const manifest: OfflineManifest = {
  bankId: 'vocabulary', scope: 'icao4', version: 1, checksum: b, fingerprint: a,
  sizeBytes: 50, topics: [], vocabulary: { bookId: 'icao4', wordChecksums: { one: c } },
  resources: [a, b, 'f'.repeat(64)].map(key => ({ publicPath: path(key), checksum: c, sizeBytes: 10 })),
};
test('looks up the first, middle and final normalized text without guessing unknown ones', () => {
  for (const hash of [a, b, c]) expect(naturalVoiceFile(hash, index)).toEqual({ publicPath: path(x), checksum: x, sizeBytes: 26 });
  for (const unknown of ['invalid', '0'.repeat(64), x, b.slice(0, 63)+'0']) expect(naturalVoiceFile(unknown, index)).toBeUndefined();
});
test('an update only switches covered files, retaining old book progress and accounting for shared audio', () => {
  const adapted = withNaturalVoice(manifest, index, 'v2');
  expect(adapted.resources).toEqual([naturalVoiceFile(a, index), manifest.resources[2]]);
  expect(adapted.sizeBytes).toBe(56);
  expect(adapted.fingerprint).not.toBe(manifest.fingerprint);
  expect(adapted.vocabulary).toBe(manifest.vocabulary);
  expect(manifest.resources[0].publicPath).toBe(path(a));
  expect(withNaturalVoice(adapted, index, 'v2')).toBe(adapted);
  const bank = { ...manifest, bankId: 'radiotelephony' };
  expect(withNaturalVoice(bank, index)).toBe(bank);
});
