import { offlineScopeValid, validContentScopeId, type OfflineDownloadScope, type OfflineManifest, type OfflineTopic } from '@icao/contracts';

const checksum = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
export const topicKey = (topic: OfflineTopic) => `${topic.categoryId}/${topic.topicId}`;

/** A bad or truncated response must never be interpreted as a list of retired
 * resources. Match the batch resolver and native member-cache file bounds. */
export function validDownloadManifest(value: OfflineManifest, bankId: string, scope: OfflineDownloadScope) {
  if (!value || value.bankId !== bankId || value.scope !== scope || !offlineScopeValid(bankId, scope)
    || !positive(value.version) || !checksum(value.checksum) || typeof value.fingerprint !== 'string' || !value.fingerprint
    || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes < 0 || !Array.isArray(value.resources) || !Array.isArray(value.topics)) return false;
  const vocabulary = bankId === 'vocabulary';
  if (vocabulary) {
    if (value.topics.length || value.vocabulary?.bookId !== scope || !value.vocabulary.wordChecksums
      || Array.isArray(value.vocabulary.wordChecksums) || typeof value.vocabulary.wordChecksums !== 'object'
      || !Object.values(value.vocabulary.wordChecksums).every(checksum)) return false;
  } else if (value.vocabulary || !value.topics.length && !value.resources.length) return false;
  const paths = new Set<string>();
  let bytes = 0;
  for (const resource of value.resources) {
    if (!resource || typeof resource.publicPath !== 'string' || paths.has(resource.publicPath)
      || !checksum(resource.checksum) || !positive(resource.sizeBytes) || resource.sizeBytes > 52_428_800) return false;
    if (vocabulary ? !/^\/pronunciation-assets\/[a-f0-9]{64}\.mp3$/.test(resource.publicPath)
      : !resource.publicPath.startsWith('/question-bank-assets/')) return false;
    paths.add(resource.publicPath);
    bytes += resource.sizeBytes;
  }
  const topics = new Set<string>();
  for (const topic of value.topics) {
    if (!topic || topic.bankId !== bankId || !validContentScopeId(topic.categoryId) || !validContentScopeId(topic.topicId)
      || topics.has(topicKey(topic)) || !checksum(topic.metadataChecksum) || !checksum(topic.checksum) || !positive(topic.sizeBytes)
      || !Array.isArray(topic.cardIds) || !topic.cardIds.length || new Set(topic.cardIds).size !== topic.cardIds.length) return false;
    topics.add(topicKey(topic));
    for (const id of topic.cardIds) {
      if (typeof id !== 'string' || !id || !checksum(topic.cardChecksums?.[id]) || !Array.isArray(topic.cardResources?.[id])
        || topic.cardResources[id].some(path => typeof path !== 'string' || path.startsWith('/question-bank-assets/') && !paths.has(path))) return false;
    }
    bytes += topic.sizeBytes;
  }
  return bytes <= value.sizeBytes;
}
