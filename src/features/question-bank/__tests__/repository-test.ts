/* eslint-disable import/first */
const mockStorageValues = new Map<string, string>();
const mockSecureValues = new Map<string, string>();
const mockFiles = new Set<string>();
const mockFileBytes = new Map<string, Uint8Array>();
function mockValidSecureKey(key: string) {
  if (!/^[\w.-]+$/.test(key)) throw new Error('Invalid key provided to SecureStore');
}

jest.mock('expo-sqlite/kv-store', () => ({
  getItem: jest.fn(async (key: string) => mockStorageValues.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => { mockStorageValues.set(key, value); }),
  removeItem: jest.fn(async (key: string) => { mockStorageValues.delete(key); }),
  getAllKeys: jest.fn(async () => [...mockStorageValues.keys()]),
  multiGet: jest.fn(async (keys: string[]) => keys.map(key => [key, mockStorageValues.get(key) ?? null])),
  multiSet: jest.fn(async (entries: [string, string][]) => { entries.forEach(([key, value]) => mockStorageValues.set(key, value)); }),
  multiRemove: jest.fn(async (keys: string[]) => { keys.forEach((key) => mockStorageValues.delete(key)); }),
}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'after-first-unlock-this-device-only',
  getItemAsync: jest.fn(async (key: string) => { mockValidSecureKey(key); return mockSecureValues.get(key) ?? null; }),
  setItemAsync: jest.fn(async (key: string, value: string) => { mockValidSecureKey(key); mockSecureValues.set(key, value); }),
  deleteItemAsync: jest.fn(async (key: string) => { mockValidSecureKey(key); mockSecureValues.delete(key); }),
}));
jest.mock('expo-crypto', () => {
  const encode = (value: Uint8Array) => btoa(Array.from(value, (byte) => String.fromCharCode(byte)).join(''));
  const decode = (value: string) => new Uint8Array(Array.from(atob(value), (character) => character.charCodeAt(0)));
  class TestKey {
    static async generate() { return new TestKey(); }
    static async import() { return new TestKey(); }
    async encoded() { return 'dGVzdC1rZXk='; }
  }
  return {
    AESKeySize: { AES256: 256 },
    AESEncryptionKey: TestKey,
    AESSealedData: { fromCombined: (value: string | Uint8Array) => value },
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: jest.fn(async () => new Uint8Array(32).fill(0xab)),
    digestStringAsync: jest.fn(async (_algorithm: string, value: string) => `digest-${value.replaceAll('/', '-')}`),
    aesEncryptAsync: jest.fn(async (value: Uint8Array) => ({ combined: async (encoding?: string) => encoding === 'base64' ? encode(value) : new Uint8Array([...new Uint8Array(16), ...value]) })),
    aesDecryptAsync: jest.fn(async (value: string | Uint8Array) => typeof value === 'string' ? decode(value) : value.slice(16)),
  };
});
jest.mock('expo-file-system', () => {
  class MockDirectory {
    uri: string;
    constructor(first: MockDirectory | string, ...parts: string[]) { this.uri = [typeof first === 'string' ? first : first.uri, ...parts].join('/'); }
    get exists() { return [...mockFiles].some((value) => value.startsWith(this.uri)); }
    create() { return undefined; }
    delete() { [...mockFiles].filter((value) => value.startsWith(this.uri)).forEach((value) => mockFiles.delete(value)); }
    list() { return [...mockFiles].filter((value) => value.startsWith(`${this.uri}/`)).map((uri) => new MockFile(uri)); }
  }
  class MockFile {
    uri: string;
    constructor(first: MockDirectory | string, ...parts: string[]) { this.uri = [typeof first === 'string' ? first : first.uri, ...parts].join('/'); }
    get exists() { return mockFiles.has(this.uri); }
    get size() { return mockFileBytes.get(this.uri)?.length ?? 10; }
    get name() { return this.uri.split('/').pop()!; }
    get modificationTime() { return 0; }
    async bytes() { return mockFileBytes.get(this.uri) ?? new Uint8Array(10); }
    write(bytes: Uint8Array) { mockFileBytes.set(this.uri, bytes); mockFiles.add(this.uri); }
    delete() { mockFiles.delete(this.uri); }
    move(destination: MockFile) { mockFiles.delete(this.uri); this.uri = destination.uri; mockFiles.add(this.uri); }
    static async downloadFileAsync(_url: string, file: MockFile) { mockFiles.add(file.uri); return file; }
  }
  return { Directory: MockDirectory, File: MockFile, Paths: { document: new MockDirectory('file:///document'), cache: new MockDirectory('file:///cache') } };
});

// Cancellable native primitive; reuse the fixture's controllable filesystem I/O
// so the existing late-write/corruption tests exercise the real transfer layer.
jest.mock('expo-file-system/legacy', () => ({
  createDownloadResumable: (url: string, uri: string, _options: unknown, progress: (value: { totalBytesWritten: number }) => void) => {
    const { File: TestFile } = jest.requireMock('expo-file-system');
    let cancelled = false;
    let settleCancellation!: (value: undefined) => void;
    const cancellation = new Promise<undefined>(resolve => { settleCancellation = resolve; });
    return {
      cancelAsync: async () => { cancelled = true; settleCancellation(undefined); },
      downloadAsync: () => Promise.race([
        TestFile.downloadFileAsync(url, new TestFile(uri)).then(() => {
          const file = new TestFile(uri);
          if (cancelled) { if (file.exists) file.delete(); return undefined; }
          progress({ totalBytesWritten: file.size });
          return { status: 200, uri };
        }),
        cancellation,
      ]),
    };
  },
}));

import NativeStorage from 'expo-sqlite/kv-store';
import { beginCommerceEntitlementGeneration, publishCommerceEntitlementChange, resetCommerceEntitlementEventsForTests } from '@/features/native-commercial-testflight/commerce-entitlement-events';
import { remoteQuestionBankRepository } from '../data/repository.native';
import { embeddedQuestionBankRepository, getEmbeddedQuestionBankIds, loadQuestionBank, questionBankRepository } from '../data/repository';
import {
  activateQuestionBankContentAccount,
  clearQuestionBankMemberContent,
  readMemberTopicCache,
  writeMemberTopicCache,
  inspectOfflineMemberTopicAccess,
  cacheMemberResource,
  resolveOfflineMemberResource,
  hasValidOfflineMemberResourceAccess,
  removeOfflineResources,
  renewOfflineCredentials,
} from '../data/member-content-cache.native';
import { resolveRemoteQuestionBankAsset } from '../platform/resource-service';
import resourceManifest from '../../../../content/question-banks/resources/manifest.source.json';
import { AESSealedData, AESEncryptionKey, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { waitFor } from '@testing-library/react-native';
import { File } from 'expo-file-system';
import Storage from '@/platform/storage';
import completeQuestionBanks from '../data/question-bank.json';
import type { QuestionBankDataset } from '../types';
import { buildMockExamSession } from '@/features/mock-exam/build-session.native';
import { loadHotspotAccess } from '@/features/content/hotspot/access-loader.native';
import * as hotspotRepository from '@/features/content/hotspot/repository.native';
import hotspotIndex from '../../../../content/question-banks/opi-hotspots.json';

type TestScope = { bankId: string; categoryId: string; topicId: string };
function testContentCredential(
  accountId: string,
  scope: TestScope | TestScope[],
) {
  const scopes = Array.isArray(scope) ? scope : [scope];
  const issuedAtSeconds = Math.floor(Date.now() / 1_000) - 5;
  const expiresAtSeconds = issuedAtSeconds + 60 * 60;
  const claims = {
    aud: 'icao-content-offline',
    entitlementSegmentId: '00000000-0000-4000-8000-000000000099',
    environment: 'production' as const,
    exp: expiresAtSeconds,
    iat: issuedAtSeconds,
    iss: 'icao-api',
    jti: '00000000-0000-4000-8000-000000000098',
    policyVersion: 'content-access-v2' as const,
    scopes,
    sub: accountId,
  };
  return {
    token: `header.${btoa(Array.from(new TextEncoder().encode(JSON.stringify(claims)), byte => String.fromCharCode(byte)).join('')).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '')}.signature`,
    issuedAt: new Date(issuedAtSeconds * 1_000).toISOString(),
    expiresAt: new Date(expiresAtSeconds * 1_000).toISOString(),
    policyVersion: 'content-access-v2' as const,
    environment: 'production' as const,
    scopes,
  };
}

describe('embeddedQuestionBankRepository', () => {
  const originalApiUrl = process.env.EXPO_PUBLIC_ICAO_API_URL;
  const originalSupabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const originalWebContentBaseUrl = process.env.EXPO_PUBLIC_ICAO_WEB_CONTENT_BASE_URL;
  const originalPlatform = Platform.OS;

  async function authenticatedContentApi({ cacheUnavailable = false, credentialStatus = 200 } = {}) {
    const accountId = '00000000-0000-4000-8000-000000000001';
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'https://api.readyoufife.com';
    await activateQuestionBankContentAccount(accountId);
    const access = { policyVersion: 'content-access-v2', environment: 'production', membershipActive: true, membershipExpiresAt: '2099-01-01T00:00:00.000Z' };
    const response = (data: unknown, status = 200) => ({ ok: status === 200, status, json: async () => status === 200
      ? { requestId: 'content-integration', data }
      : { requestId: 'content-integration', error: { code: status === 403 ? 'membership_required' : 'content_credentials_unavailable' } } }) as Response;
    if (cacheUnavailable) jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('local_keychain_write_failed'));
    const request = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      const bankId = /^\/v1\/question-banks\/([^/]+)/.exec(url.pathname)?.[1];
      if (bankId) {
        const full = (completeQuestionBanks as QuestionBankDataset[]).find((bank) => bank.id === bankId)!;
        const categoryParam = /\/categories\/([^/]+)/.exec(url.pathname)?.[1];
        const categoryId = categoryParam ? decodeURIComponent(categoryParam) : undefined;
        const topicParam = /\/topics\/([^/]+)/.exec(url.pathname)?.[1];
        const topicId = topicParam ? decodeURIComponent(topicParam) : undefined;
        if (categoryId && topicId) {
          const topic = full.categories.find((category) => category.id === categoryId)!.topics.find((topic) => topic.id === topicId)!;
          return response({ bankId, categoryId, version: 12, checksum: 'ab'.repeat(32), access,
            topic: { ...topic, access: { level: 'member', declaredCardCount: topic.cards.length, availableCardCount: topic.cards.length } } });
        }
        // Native catalog is a directory with only free cards, even for members.
        const catalog = await embeddedQuestionBankRepository.getDataset(full.id);
        return response({ bankId, version: 12, checksum: 'ab'.repeat(32), dataset: { ...catalog, access } });
      }
      if (url.pathname === '/v1/content-access/credentials') {
        // The real service signs the entire batch. Concurrent requests share
        // one credential covering every requested topic.
        const scopes = JSON.parse(String(init?.body)).scopes;
        const credential = testContentCredential(accountId, scopes);
        credential.issuedAt = new Date(Date.parse(credential.issuedAt) + 437).toISOString();
        credential.expiresAt = new Date(Date.parse(credential.expiresAt) + 437).toISOString();
        return response(credential, credentialStatus);
      }
      if (url.pathname === '/v1/resources/resolve') {
        const path = url.searchParams.get('path')!;
        return response({ publicPath: path, objectKey: `v1${path}`, checksum: 'ab'.repeat(32), sizeBytes: 10,
          mimeType: 'audio/mpeg', url: `https://cloud.readyoufife.com/storage/v1/object/sign/question-bank-assets${path}?token=fixture`, expiresIn: 300 });
      }
      throw new Error(`unexpected_content_request:${url.pathname}`);
    });
    return { accountId, request };
  }

  it('retries legacy cleanup, removes an orphan device-bound credential, and preserves the later v2 key', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    const legacyCredentialKey = `icao.content.credential.v1.${accountId}.production.opi.opi-category-01.opi-topic-0004`;
    const legacyTopicKey = `icao.content.member-topic.v1.${accountId}.production.opi.opi-category-01.opi-topic-0004`;
    const unrelatedSecureKey = 'unrelated.secure.key';
    mockSecureValues.set('icao.content.device.v1', '00000000-0000-4000-8000-000000000010');
    mockSecureValues.set(`icao.content.key.v1.${accountId}`, 'legacy-account-key');
    mockSecureValues.set(legacyCredentialKey, 'legacy-device-bound-credential');
    mockSecureValues.set(unrelatedSecureKey, 'must-remain');
    // Deliberately omit the credential index to reproduce a crash between
    // SecureStore credential persistence and index registration.
    mockStorageValues.set(legacyTopicKey, 'legacy-topic');
    mockFiles.add(`file:///document/icao-member-content/${accountId}/production/legacy.mp3`);
    (SecureStore.deleteItemAsync as jest.Mock).mockRejectedValueOnce(new Error('transient-keychain-error'));

    await expect(activateQuestionBankContentAccount(accountId)).rejects.toThrow('transient-keychain-error');
    await expect(readMemberTopicCache(accountId, scope)).resolves.toBeUndefined();

    expect(mockSecureValues.has('icao.content.device.v1')).toBe(false);
    expect(mockSecureValues.has(`icao.content.key.v1.${accountId}`)).toBe(false);
    expect(mockSecureValues.has(legacyCredentialKey)).toBe(false);
    expect(mockSecureValues.get(unrelatedSecureKey)).toBe('must-remain');
    expect(mockStorageValues.has(legacyTopicKey)).toBe(false);
    expect([...mockFiles].some((path) => path.includes(`/icao-member-content/${accountId}/`))).toBe(false);

    mockSecureValues.set(`icao.content.key.v1.${accountId}`, 'v2-account-key');
    await activateQuestionBankContentAccount(accountId);
    expect(mockSecureValues.get(`icao.content.key.v1.${accountId}`)).toBe('v2-account-key');
  });

  afterEach(async () => {
    resetCommerceEntitlementEventsForTests();
    await activateQuestionBankContentAccount(undefined);
    mockStorageValues.clear();
    mockSecureValues.clear();
    mockFiles.clear();
    mockFileBytes.clear();
    jest.restoreAllMocks();
    if (originalApiUrl === undefined) delete process.env.EXPO_PUBLIC_ICAO_API_URL;
    else process.env.EXPO_PUBLIC_ICAO_API_URL = originalApiUrl;
    if (originalSupabaseUrl === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
    else process.env.EXPO_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
    if (originalWebContentBaseUrl === undefined) delete process.env.EXPO_PUBLIC_ICAO_WEB_CONTENT_BASE_URL;
    else process.env.EXPO_PUBLIC_ICAO_WEB_CONTENT_BASE_URL = originalWebContentBaseUrl;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
  });

  it('keeps the canonical five-bank registry intact', () => {
    expect(getEmbeddedQuestionBankIds()).toEqual([
      'listening',
      'sentences900',
      'radiotelephony',
      'storytelling',
      'opi',
    ]);
  });

  it('embeds only the fixed free listening set while retaining the complete directory counts', async () => {
    const listening = await embeddedQuestionBankRepository.getDataset('listening');
    const listeningCards = listening?.categories.flatMap((category) =>
      category.topics.flatMap((topic) => topic.cards),
    ) ?? [];

    expect(listening?.declaredTopicCount).toBe(4);
    expect(listening?.declaredCardCount).toBe(1502);
    expect(listening?.categories).toHaveLength(4);
    expect(listeningCards).toHaveLength(40);
    expect(listeningCards.every((card) =>
      card.kind !== 'image'
      && Array.isArray(card.choices)
      && Array.isArray(card.choicesZh)
      && card.choices.length === 4
      && card.choicesZh.length === card.choices.length
      && card.choicesZh.every((choice) => choice.trim().length > 0),
    )).toBe(true);
    expect(listeningCards.reduce((total, card) =>
      total + (card.kind !== 'image' && Array.isArray(card.choicesZh) ? card.choicesZh.length : 0), 0)).toBe(160);
    expect(listeningCards[0]).toMatchObject({ id: 'listening-main-950', taskTitle: '10秒航空英语-1' });
    expect(resourceManifest.files[0]).toMatchObject({
      publicPath: '/question-bank-assets/audio/listening/main/001.mp3',
      sizeBytes: 152876,
    });
  });

  it('embeds only release-order free cards and their existing media, while retaining full directory counts', async () => {
    const resources = new Set(resourceManifest.files.map(resource => resource.publicPath));
    const banks = await Promise.all(getEmbeddedQuestionBankIds().map(id => embeddedQuestionBankRepository.getDataset(id)));
    const cards = banks.flatMap(bank => bank?.categories.flatMap(category => category.topics.flatMap(topic => topic.cards)) ?? []);
    expect(banks.map(bank => bank?.declaredCardCount)).toEqual([1502, 900, 5750, 382, 2365]);
    expect(banks.map(bank => bank!.categories.flatMap(category => category.topics.flatMap(topic => topic.cards)).length)).toEqual([40, 900, 17, 3, 23]);
    expect(cards).toHaveLength(983);
    expect(cards.filter(card => card.audio && !resources.has(card.audio))).toEqual([]);
    expect(cards.filter(card => card.kind === 'image' && !resources.has(card.image))).toEqual([]);
    expect(resourceManifest.files).toHaveLength(12651);
    const full = require('../data/question-bank.json') as QuestionBankDataset[];
    for (const bank of banks) {
      const source = full.find(item => item.id === bank!.id)!;
      if (source.id === 'listening') expect(bank!.categories.map(category => category.topics.flatMap(topic => topic.cards).map(card => card.id)))
        .toEqual(bank!.categories.map(category => source.categories.find(item => item.id === category.id)!.topics.flatMap(topic => topic.cards).filter(card => !card.retired).slice(0, 10).map(card => card.id)));
    }
  });

  it('loads and caches a remote release through the unified repository', async () => {
    const dataset = await embeddedQuestionBankRepository.getDataset('listening');
    const accountId = '00000000-0000-4000-8000-000000000001';
    await activateQuestionBankContentAccount(accountId);
    mockStorageValues.set('icao.content.v1.bank.listening', JSON.stringify({ dataset: { id: 'listening', private: true } }));
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ requestId: 'test', data: { bankId: 'listening', version: 1, checksum: 'ab'.repeat(32), dataset } }),
    } as Response);

    const result = await loadQuestionBank('listening');
    expect(result).toMatchObject({ source: 'remote', dataset: { id: 'listening' } });
    expect(mockStorageValues.has('icao.content.v1.bank.listening')).toBe(false);
    expect(mockStorageValues.has(`icao.content.v5.catalog.${accountId}.production.listening`)).toBe(true);
  });

  it('refetches catalogs cached from an older API rather than advertising the new directory ETag', async () => {
    const original = (await embeddedQuestionBankRepository.getDataset('listening'))!;
    const dataset = { ...original, categories: original.categories.map(category => ({ ...category, topics: category.topics.map(({ radioEntries: _entries, ...topic }) => topic) })) };
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    const request = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200,
      json: async () => ({ data: { bankId: 'listening', version: 1, checksum: 'ab'.repeat(32), dataset } }),
    } as Response);
    await remoteQuestionBankRepository.getDataset('listening');
    await remoteQuestionBankRepository.getDataset('listening');
    expect(request.mock.calls.at(-1)?.[1]?.headers).not.toHaveProperty('if-none-match');
  });

  it('falls back to the embedded release when the remote API fails without cache', async () => {
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const result = await loadQuestionBank('opi');
    expect(result).toMatchObject({ source: 'embedded', warning: 'question_bank_remote_unavailable', dataset: { id: 'opi' } });
  });

  it('obtains a server credential before caching a member topic for the active account', async () => {
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    await activateQuestionBankContentAccount('00000000-0000-4000-8000-000000000001');
    const topic = {
      id: 'listening-topic-01',
      name: '10s航空英语',
      declaredCardCount: 2,
      cards: [
        { id: 'listening-main-001', taskTitle: 'free', audioText: 'free' },
        { id: 'listening-main-999', taskTitle: 'member', audioText: 'member', audio: '/question-bank-assets/audio/listening/main/999.mp3' },
      ],
      access: { level: 'member', availableCardCount: 2, declaredCardCount: 2 },
    };
    const credential = testContentCredential(
      '00000000-0000-4000-8000-000000000001',
      { bankId: 'listening', categoryId: 'listening-category-01', topicId: 'listening-topic-01' },
    );
    jest.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ requestId: 'topic', data: {
          bankId: 'listening', categoryId: 'listening-category-01', version: 1, checksum: 'ab'.repeat(32), topic,
          access: { policyVersion: 'content-access-v2', environment: 'production', membershipActive: true, membershipExpiresAt: '2026-09-25T00:00:00.000Z' },
        } }),
      } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ requestId: 'credential', data: credential }) } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ requestId: 'resource', data: {
          publicPath: '/question-bank-assets/audio/listening/main/999.mp3',
          objectKey: 'v1/audio/listening/main/999.mp3',
          checksum: 'ab'.repeat(32),
          sizeBytes: 10,
          mimeType: 'audio/mpeg',
          url: 'https://cloud.readyoufife.com/storage/signed/999.mp3',
          expiresIn: 300,
        } }),
      } as Response);

    await expect(questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01')).resolves.toEqual({
      ...topic, contentRelease: { bankId: 'listening', version: 1, checksum: 'ab'.repeat(32) },
    });
    expect([...mockStorageValues.keys()].some((key) => key.startsWith('icao.content.member-topic.v2.'))).toBe(true);
    expect([...mockSecureValues.keys()].some((key) => key.startsWith('icao.content.credential.v2.'))).toBe(true);
    await expect(resolveRemoteQuestionBankAsset('/question-bank-assets/audio/listening/main/999.mp3', { forceRefresh: true }))
      .resolves.toBe('https://cloud.readyoufife.com/storage/signed/999.mp3');
    await waitFor(() => expect(mockFiles.size).toBe(1));
  });

  it('batches a large audio index, skips unchanged writes and validates every playback request', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    await activateQuestionBankContentAccount(accountId);
    const scope = { bankId: 'listening', categoryId: 'listening-category-01', topicId: 'listening-topic-01' };
    const cards = Array.from({ length: 597 }, (_, index) => ({
      id: 'audio-' + index, taskTitle: 'test', audioText: 'test', audio: '/question-bank-assets/audio/listening/main/' + index + '.mp3',
    }));
    const topic = { id: scope.topicId, name: 'member topic', declaredCardCount: cards.length, cards };
    jest.mocked(NativeStorage.multiGet).mockClear();
    jest.mocked(NativeStorage.multiSet).mockClear();
    await writeMemberTopicCache(accountId, scope, topic, testContentCredential(accountId, scope));
    expect(NativeStorage.multiGet).toHaveBeenCalledTimes(10);
    expect(NativeStorage.multiSet).toHaveBeenCalledTimes(10);
    expect(jest.mocked(NativeStorage.multiSet).mock.calls.flatMap(([entries]) => entries)).toHaveLength(597);
    await writeMemberTopicCache(accountId, scope, topic, testContentCredential(accountId, scope));
    expect(NativeStorage.multiSet).toHaveBeenCalledTimes(10);
    const decrypt = jest.mocked(aesDecryptAsync);
    decrypt.mockClear();
    expect(await hasValidOfflineMemberResourceAccess(cards[0]!.audio)).toBe(true);
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(await hasValidOfflineMemberResourceAccess(cards[0]!.audio)).toBe(true);
    expect(decrypt).toHaveBeenCalledTimes(2);
  });

  it('uses only an unexpired account-scoped cache when the topic service is offline', async () => {
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    const accountId = '00000000-0000-4000-8000-000000000001';
    await activateQuestionBankContentAccount(accountId);
    const cached = { id: 'opi-topic-0004', name: 'member topic', declaredCardCount: 1, cards: [] };
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    await writeMemberTopicCache(accountId, scope, cached, testContentCredential(accountId, scope));
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    await expect(questionBankRepository.getTopic('opi', 'opi-category-01', 'opi-topic-0004')).resolves.toEqual(cached);
  });

  it.each(['android', 'ios'] as const)('reads existing Base64 topic caches through the %s native input contract', async platform => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    const accountId = '00000000-0000-4000-8000-000000000001';
    await activateQuestionBankContentAccount(accountId);
    // Match the actual Android ByteArray converter, rather than the permissive
    // cross-platform crypto mock which concealed this failure.
    const parse = jest.spyOn(AESSealedData, 'fromCombined').mockImplementation(value => {
      if (platform === 'android' && !(value instanceof Uint8Array)) throw new TypeError('Expected Uint8Array');
      if (platform === 'ios' && typeof value !== 'string') throw new TypeError('iOS input changed');
      return value as never;
    });
    for (const bankId of getEmbeddedQuestionBankIds()) {
      const scope = { bankId, categoryId: '分类-01', topicId: 'topic-01' };
      const topic = { id: scope.topicId, name: '离线题目', declaredCardCount: 0, cards: [] };
      await writeMemberTopicCache(accountId, scope, topic, testContentCredential(accountId, scope));
      const before = new Map(mockStorageValues);
      // This fixture's ciphertext is Base64(JSON). Native AES remains exercised
      // by the installed release; here test the bridge input and cache contract.
      jest.mocked(aesDecryptAsync).mockImplementationOnce(async sealed => {
        const value = sealed as unknown as string | Uint8Array;
        return typeof value === 'string'
          ? Uint8Array.from(atob(value), character => character.charCodeAt(0)) : value;
      });
      await expect(readMemberTopicCache(accountId, scope)).resolves.toEqual(topic);
      expect(parse).toHaveBeenLastCalledWith(platform === 'android' ? expect.any(Uint8Array) : expect.any(String));
      expect(mockStorageValues).toEqual(before);
    }
  });

  it('reports an expired offline authorization without decrypting or returning member content', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    const credential = testContentCredential(accountId, scope);
    await activateQuestionBankContentAccount(accountId);
    await writeMemberTopicCache(
      accountId,
      scope,
      { id: scope.topicId, name: 'member topic', declaredCardCount: 1, cards: [] },
      credential,
    );

    await expect(inspectOfflineMemberTopicAccess(scope)).resolves.toBe('valid');
    await expect(inspectOfflineMemberTopicAccess(
      scope,
      Date.parse(credential.expiresAt) + 1,
    )).resolves.toBe('expired');
  });

  it('does not misclassify an invalid signature with a past expiresAt as expired', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    const validCredential = testContentCredential(accountId, scope);
    await activateQuestionBankContentAccount(accountId);
    await writeMemberTopicCache(
      accountId,
      scope,
      { id: scope.topicId, name: 'member topic', declaredCardCount: 1, cards: [] },
      validCredential,
    );
    const storedCredentialKey = [...mockSecureValues.keys()]
      .find((key) => key.startsWith('icao.content.credential.v2.'))!;
    mockSecureValues.set(storedCredentialKey, JSON.stringify({
      ...validCredential,
      token: 'invalid-signature',
      expiresAt: '2020-01-01T00:00:00.000Z',
    }));
    const decryptCallsBeforeInspection = jest.mocked(aesDecryptAsync).mock.calls.length;

    await expect(inspectOfflineMemberTopicAccess(scope)).resolves.toBe('invalid');
    expect(jest.mocked(aesDecryptAsync).mock.calls).toHaveLength(decryptCallsBeforeInspection);
  });

  it('creates one stable account encryption key when topics are cached concurrently', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    await activateQuestionBankContentAccount(accountId);
    const generate = jest.spyOn(AESEncryptionKey, 'generate');
    const scopes = [
      { bankId: 'listening', categoryId: 'listening-category-01', topicId: 'listening-topic-01' },
      { bankId: 'listening', categoryId: 'listening-category-02', topicId: 'listening-topic-02' },
    ];

    await Promise.all(scopes.map((scope) => writeMemberTopicCache(
      accountId,
      scope,
      { id: scope.topicId, name: scope.topicId, declaredCardCount: 0, cards: [] },
      testContentCredential(accountId, scope),
    )));

    expect(generate).toHaveBeenCalledTimes(1);
    expect([...mockStorageValues.keys()].filter((key) => key.startsWith('icao.content.member-topic.v2.'))).toHaveLength(2);
  });

  it('does not let an old account request write member content back after account switching starts', async () => {
    const oldAccountId = '00000000-0000-4000-8000-000000000001';
    const nextAccountId = '00000000-0000-4000-8000-000000000002';
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    await activateQuestionBankContentAccount(oldAccountId);
    let releaseTopicWrite!: () => void;
    let topicWriteStarted!: () => void;
    const started = new Promise<void>((resolve) => { topicWriteStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseTopicWrite = resolve; });
    jest.spyOn(Storage, 'setItem').mockImplementation(async (key, value) => {
      if (key.startsWith('icao.content.member-topic.v2.')) {
        topicWriteStarted();
        await release;
      }
      if (typeof value !== 'string') throw new Error('unexpected_storage_updater');
      mockStorageValues.set(key, value);
    });
    const writing = writeMemberTopicCache(
      oldAccountId,
      scope,
      { id: scope.topicId, name: 'member', declaredCardCount: 1, cards: [] },
      testContentCredential(oldAccountId, scope),
    );
    await started;
    const switching = activateQuestionBankContentAccount(nextAccountId);
    releaseTopicWrite();

    await expect(writing).rejects.toThrow('content_account_changed');
    await switching;
    expect([...mockStorageValues.keys()].some((key) => key.includes(oldAccountId))).toBe(false);
    expect([...mockSecureValues.keys()].some((key) => key.includes(oldAccountId))).toBe(false);
  });

  it('does not return member plaintext when revocation cleanup wins a concurrent cache read', async () => {
    const accountId = '00000000-0000-4000-8000-000000000001';
    const scope = { bankId: 'opi', categoryId: 'opi-category-01', topicId: 'opi-topic-0004' };
    const topic = { id: scope.topicId, name: 'member', declaredCardCount: 1, cards: [] };
    await activateQuestionBankContentAccount(accountId);
    await writeMemberTopicCache(accountId, scope, topic, testContentCredential(accountId, scope));
    let releaseDecryption!: () => void;
    let decryptionStarted!: () => void;
    const started = new Promise<void>((resolve) => { decryptionStarted = resolve; });
    const release = new Promise<void>((resolve) => { releaseDecryption = resolve; });
    jest.mocked(aesDecryptAsync).mockImplementationOnce(async (value) => {
      decryptionStarted();
      await release;
      return new Uint8Array(Array.from(atob(String(value)), (character) => character.charCodeAt(0)));
    });
    const reading = readMemberTopicCache(accountId, scope);
    await started;
    await clearQuestionBankMemberContent(accountId);
    releaseDecryption();

    await expect(reading).resolves.toBeUndefined();
  });

  it('rewrites a cached signed URL to the current tunnel origin', async () => {
    const path = '/question-bank-assets/audio/listening/main/001.mp3';
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://192.168.1.2:3101';
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'http://192.168.1.2:8000';
    await activateQuestionBankContentAccount('00000000-0000-4000-8000-000000000001');
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ requestId: 'resource', data: {
        publicPath: path,
        objectKey: 'v1/audio/listening/main/001.mp3',
        checksum: 'ab'.repeat(32),
        sizeBytes: 10,
        mimeType: 'audio/mpeg',
        url: 'http://127.0.0.1:8000/storage/v1/object/sign/question-bank-assets/v1/audio/listening/main/001.mp3?token=signed',
        expiresIn: 900,
      } }),
    } as Response);

    await expect(resolveRemoteQuestionBankAsset(path)).resolves.toBe(
      'http://192.168.1.2:8000/storage/v1/object/sign/question-bank-assets/v1/audio/listening/main/001.mp3?token=signed',
    );
  });

  it('never reuses a cached signed URL after its offline membership credential expires', async () => {
    const path = '/question-bank-assets/audio/listening/main/999.mp3';
    const accountId = '00000000-0000-4000-8000-000000000001';
    const scope = { bankId: 'listening', categoryId: 'listening-category-01', topicId: 'listening-topic-01' };
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'http://127.0.0.1:3101';
    await activateQuestionBankContentAccount(accountId);
    await writeMemberTopicCache(accountId, scope, {
      id: scope.topicId,
      name: 'member topic',
      declaredCardCount: 1,
      cards: [{ id: 'listening-main-999', taskTitle: 'member', audioText: 'member', audio: path }],
    }, testContentCredential(accountId, scope));
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ requestId: 'resource', data: {
        publicPath: path,
        objectKey: 'v1/audio/listening/main/999.mp3',
        checksum: 'ab'.repeat(32),
        sizeBytes: 10,
        mimeType: 'audio/mpeg',
        url: 'https://cloud.readyoufife.com/storage/signed/999.mp3',
        expiresIn: 10_000,
      } }),
    } as Response);
    await expect(resolveRemoteQuestionBankAsset(path)).resolves.toBe('https://cloud.readyoufife.com/storage/signed/999.mp3');
    await waitFor(() => expect([...mockStorageValues.keys()].some(key => key.endsWith('.checksum'))).toBe(true));
    fetch.mockRejectedValueOnce(new Error('offline'));
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 2 * 60 * 60 * 1_000);

    await expect(resolveRemoteQuestionBankAsset(path)).rejects.toThrow('offline');
  });
  it('builds the 20-question Native listening paper from directory, authorized topics and the same signed audio source', async () => {
    const { request } = await authenticatedContentApi();
    const paper = await buildMockExamSession({ examType: 'icao4-first', modules: ['listening'] }, 73);
    expect(paper.sections.map((section) => section.items.length)).toEqual([5, 5, 5, 5]);
    expect(new Set(paper.items.map((item) => item.card.id)).size).toBe(20);
    const resources = new Set(resourceManifest.files.map((resource) => resource.publicPath));
    expect(paper.items.every((item) => item.card.audio && resources.has(item.card.audio))).toBe(true);
    for (const item of paper.items) {
      expect(item.card).toBe(item.topic.cards.find((card) => card.id === item.source.cardId));
      expect(item.source.bankId).toBe('listening');
    }
    const path = paper.items[0].card.audio!;
    await expect(resolveRemoteQuestionBankAsset(path)).resolves.toMatch(/^https:\/\/cloud.readyoufife.com\//);
    expect(request.mock.calls.some(([url]) => String(url).includes(`/v1/resources/resolve?path=${encodeURIComponent(path)}`))).toBe(true);
    expect(request.mock.calls.filter(([url]) => String(url).includes('/topics/'))).toHaveLength(4);
    expect([...mockSecureValues.keys()].filter((key) => key.startsWith('icao.content.credential.v2.'))).toHaveLength(4);
  });

  it('opens the July 10 Native hotspot as all 18 original questions after authorized hydration', async () => {
    const { request } = await authenticatedContentApi();
    const brief = hotspotIndex.briefs.find((brief) => brief.id === 'hotspot-2026-07-10')!;
    jest.spyOn(hotspotRepository, 'loadHotspotBrief').mockResolvedValue(brief);
    const result = await loadHotspotAccess(brief.id);
    expect(result.status).toBe('ready');
    if (result.status !== 'ready') throw new Error('hotspot_not_ready');
    expect(result.session.items.map((item) => item.card.id)).toEqual(brief.topics.flatMap((topic) => topic.cardIds));
    expect(result.session.items).toHaveLength(18);
    expect(result.session.progressMode).toBe('persistent');
    expect(request.mock.calls.filter(([url]) => String(url).includes('/topics/'))).toHaveLength(3);
  });

  it.each(['listening', 'sentences900', 'radiotelephony', 'opi', 'storytelling'] as const)(
    'loads and persists %s through the real native repository with SecureStore key restrictions', async bankId => {
      const { accountId } = await authenticatedContentApi();
      const bank = (completeQuestionBanks as QuestionBankDataset[]).find(item => item.id === bankId)!;
      const category = bank.categories[0]; const summary = category.topics[0];
      const scope = { bankId, categoryId: category.id, topicId: summary.id };
      const topic = await remoteQuestionBankRepository.getTopic(bankId, category.id, summary.id);
      expect(topic?.cards.length).toBeGreaterThan(0);
      await expect(readMemberTopicCache(accountId, scope)).resolves.toMatchObject({ id: summary.id });
      await expect(inspectOfflineMemberTopicAccess(scope)).resolves.toBe('valid');
      const path = topic!.cards.find(card => card.audio)?.audio;
      if (path) {
        await expect(cacheMemberResource(path, 'https://example.test/audio', { checksum: 'ab'.repeat(32), sizeBytes: 10 })).resolves.toMatch(/^file:/);
        await expect(resolveOfflineMemberResource(path)).resolves.toMatch(/^file:/);
      }
      await removeOfflineResources(path ? [path] : [], [scope]);
      await expect(readMemberTopicCache(accountId, scope)).resolves.toBeUndefined();
      expect([...mockSecureValues.keys()].filter(key => key.startsWith('icao.content.credential.'))).toHaveLength(0);
    });

  it('continues the authorized online request when the device keychain read fails', async () => {
    const { request } = await authenticatedContentApi();
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('keychain_temporarily_unavailable'));
    const bank = (completeQuestionBanks as QuestionBankDataset[]).find(item => item.id === 'sentences900')!;
    const category = bank.categories[0];
    await expect(remoteQuestionBankRepository.getTopic(bank.id, category.id, category.topics[0].id))
      .resolves.toMatchObject({ id: category.topics[0].id });
    expect(request.mock.calls.some(([url]) => String(url).includes('/topics/'))).toBe(true);
  });

  it.each(['3级', '4级', '5级'])('round-trips the %s credential through refresh, audio index and deletion', async level => {
    const { accountId } = await authenticatedContentApi();
    const scope = { bankId: 'sentences900', categoryId: `sentence900-${level}`, topicId: `sentence900-${level}-main` };
    const topic = await remoteQuestionBankRepository.getTopic('sentences900', scope.categoryId, scope.topicId);
    const path = topic!.cards.find(card => card.audio)!.audio!;
    await renewOfflineCredentials(testContentCredential(accountId, scope));
    await expect(inspectOfflineMemberTopicAccess(scope)).resolves.toBe('valid');
    await expect(cacheMemberResource(path, 'https://example.test/audio', { checksum: 'ab'.repeat(32), sizeBytes: 10 })).resolves.toMatch(/^file:/);
    await expect(resolveOfflineMemberResource(path)).resolves.toMatch(/^file:/);
    await clearQuestionBankMemberContent(accountId);
    expect([...mockSecureValues.keys()].filter(key => key.startsWith('icao.content.credential.'))).toHaveLength(0);
  });

  it('retains the authenticated online question when only offline keychain persistence fails', async () => {
    await authenticatedContentApi({ cacheUnavailable: true });
    const paper = await buildMockExamSession({ examType: 'icao4-first', modules: ['listening'] }, 73);
    expect(paper.items).toHaveLength(20);
  });

  it('does not discard an online paper for a temporary offline-credential service failure, but preserves revoked-access errors', async () => {
    await authenticatedContentApi({ credentialStatus: 503 });
    await expect(buildMockExamSession({ examType: 'icao4-first', modules: ['listening'] }, 73)).resolves.toMatchObject({ items: expect.any(Array) });
    expect([...mockSecureValues.keys()].filter((key) => key.startsWith('icao.content.credential.v2.'))).toHaveLength(0);
    jest.restoreAllMocks();
    await authenticatedContentApi({ credentialStatus: 403 });
    await expect(buildMockExamSession({ examType: 'icao4-first', modules: ['listening'] }, 73)).rejects.toMatchObject({ code: 'membership_required', status: 403 });
  });

  it('preserves online member content when the separate offline credential request is malformed', async () => {
    await authenticatedContentApi({ credentialStatus: 400 });
    await expect(buildMockExamSession({ examType: 'icao4-first', modules: ['listening'] }, 73)).resolves.toMatchObject({ items: expect.any(Array) });
    expect([...mockSecureValues.keys()].filter(key => key.startsWith('icao.content.credential.v2.'))).toHaveLength(0);
  });

  it('returns authorized Web member text without requesting native offline credentials', async () => {
    const { request } = await authenticatedContentApi({ credentialStatus: 503 });
    Platform.OS = 'web';
    const topic = await remoteQuestionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    expect(topic?.cards.length).toBeGreaterThan(0);
    expect(request.mock.calls.some(([url]) => String(url).endsWith('/v1/content-access/credentials'))).toBe(false);
  });

  it('rejects a late authorized topic when its account changes during optional credential loading', async () => {
    const { accountId, request } = await authenticatedContentApi();
    const route = request.getMockImplementation()!;
    let release!: (response: Response) => void;
    let started!: () => void;
    const credentialRequested = new Promise<void>((resolve) => { started = resolve; });
    request.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/v1/content-access/credentials')) {
        started();
        return new Promise<Response>((resolve) => { release = resolve; });
      }
      return route(input, init);
    });
    const loading = questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    await credentialRequested;
    await activateQuestionBankContentAccount('00000000-0000-4000-8000-000000000002');
    release({ ok: true, status: 200, json: async () => ({ data: testContentCredential(accountId,
      { bankId: 'listening', categoryId: 'listening-category-01', topicId: 'listening-topic-01' }) }) } as Response);
    await expect(loading).rejects.toMatchObject({ code: 'content_account_changed' });
    expect([...mockSecureValues.keys()].filter((key) => key.startsWith('icao.content.credential.v2.'))).toHaveLength(0);
  });

  it('rejects a late free catalog before it can overwrite the refreshed member cache', async () => {
    const { accountId, request } = await authenticatedContentApi();
    const owner = beginCommerceEntitlementGeneration(accountId);
    let release!: (value: Response) => void;
    let started!: () => void;
    const requested = new Promise<void>(resolve => { started = resolve; });
    request.mockImplementationOnce(async () => { started(); return new Promise<Response>(resolve => { release = resolve; }); });
    const oldRequest = remoteQuestionBankRepository.getDataset('opi');
    await requested;
    publishCommerceEntitlementChange({ ...owner, reason: 'purchase', snapshot: {
      serverTime: '2026-10-25T01:00:00Z', membership: { active: true },
    } as never });
    const member = await remoteQuestionBankRepository.getDataset('opi');
    const key = `icao.content.v5.catalog.${accountId}.production.opi`;
    const cached = mockStorageValues.get(key);
    expect(member?.access?.membershipActive).toBe(true);
    release({ ok: true, status: 200, json: async () => ({ data: {
      bankId: 'opi', version: 12, checksum: 'ab'.repeat(32),
      dataset: { ...member, access: { ...member!.access, membershipActive: false } },
    } }) } as Response);
    await expect(oldRequest).rejects.toMatchObject({ code: 'content_account_changed' });
    expect(mockStorageValues.get(key)).toBe(cached);
  });

  it('never writes or trusts an invalidly signed offline credential even when the authenticated online topic succeeds', async () => {
    const { request } = await authenticatedContentApi();
    const route = request.getMockImplementation()!;
    request.mockImplementation(async (input, init) => String(input).endsWith('/v1/content-access/credentials')
      ? { ok: true, status: 200, json: async () => ({ data: { token: 'invalid', scopes: [] } }) } as Response
      : route(input, init));
    const topic = await questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    expect(topic?.cards).toHaveLength(597);
    expect([...mockStorageValues.keys()].filter((key) => key.startsWith('icao.content.member-topic.v2.'))).toHaveLength(0);
    expect([...mockSecureValues.keys()].filter((key) => key.startsWith('icao.content.credential.v2.'))).toHaveLength(0);
  });

  it('still opens authorized free questions after expiring the previous member cache', async () => {
    process.env.EXPO_PUBLIC_ICAO_API_URL = 'https://api.readyoufife.com';
    await activateQuestionBankContentAccount('00000000-0000-4000-8000-000000000001');
    const topic = await embeddedQuestionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: {
      bankId: 'listening', categoryId: 'listening-category-01', version: 12, checksum: 'ab'.repeat(32), topic,
      access: { policyVersion: 'content-access-v2', environment: 'production', membershipActive: false, membershipExpiresAt: null },
    } }) } as Response);
    const results = await Promise.all([
      questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01'),
      questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01'),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({ cards: expect.arrayContaining([expect.objectContaining({ id: 'listening-main-950' })]) });
    }
    expect(results[0]).not.toBe(results[1]);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('returns authorized online audio before optional offline download completes, then retains the verified offline copy', async () => {
    const { request } = await authenticatedContentApi();
    const topic = await questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    const path = topic!.cards[0].audio!;
    const download = File.downloadFileAsync;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const downloading = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => {
      await held;
      return download(...args);
    });
    try {
      await expect(resolveRemoteQuestionBankAsset(path)).resolves.toMatch(/^https:\/\/cloud.readyoufife.com\//);
      await waitFor(() => expect(downloading).toHaveBeenCalledTimes(1));
      expect(mockFiles.size).toBe(0);
    } finally { release(); }
    await waitFor(() => expect([...mockStorageValues.keys()].some(key => key.endsWith('.checksum'))).toBe(true));
    request.mockRejectedValue(new Error('offline'));
    await expect(resolveRemoteQuestionBankAsset(path)).resolves.toMatch(/^file:\/\/\/cache\/icao-authorized-content\//);
  });

  it('keeps authorized online audio playable when the optional local URL cache cannot be written', async () => {
    await authenticatedContentApi();
    const topic = await questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    jest.mocked(NativeStorage.setItem).mockRejectedValueOnce(new Error('disk_full'));
    await expect(resolveRemoteQuestionBankAsset(topic!.cards[0].audio!)).resolves.toMatch(/^https:\/\/cloud.readyoufife.com\//);
  });

  it('deduplicates the same verified resource while allowing a different track to download concurrently', async () => {
    await authenticatedContentApi();
    const topic = await questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    const paths = topic!.cards.slice(0, 2).map(card => card.audio!);
    const download = File.downloadFileAsync;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let notifyDownloadsStarted!: () => void;
    const downloadsStarted = new Promise<void>(resolve => { notifyDownloadsStarted = resolve; });
    let starts = 0;
    const downloading = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => {
      if (++starts === 2) notifyDownloadsStarted();
      await held;
      return download(...args);
    });
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    const first = cacheMemberResource(paths[0], 'https://example.test/first', metadata);
    const duplicate = cacheMemberResource(paths[0], 'https://example.test/first-refreshed', metadata);
    const second = cacheMemberResource(paths[1], 'https://example.test/second', metadata);
    // Observe completion immediately, including failures, before account cleanup.
    // A 1-second polling window races native hashing under full-suite load.
    const completed = Promise.all([first, duplicate, second]);
    try {
      await Promise.race([downloadsStarted, completed.then(() => { throw new Error('downloads_completed_before_two_transfers_started'); })]);
      expect(downloading).toHaveBeenCalledTimes(2);
    } finally {
      release();
      await Promise.allSettled([first, duplicate, second]);
    }
    const results = await completed;
    expect(results[0]).toBe(results[1]);
    expect(results[0]).not.toBe(results[2]);
    expect(mockFiles.size).toBe(2);
    expect([...mockFiles].some(path => path.endsWith('.part'))).toBe(false);
  });

  it('signs out without waiting for a stalled transfer and discards its late downloaded file', async () => {
    await authenticatedContentApi();
    const topic = await questionBankRepository.getTopic('listening', 'listening-category-01', 'listening-topic-01');
    const download = File.downloadFileAsync;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const downloading = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => {
      await held;
      return download(...args);
    });
    const pending = cacheMemberResource(topic!.cards[0].audio!, 'https://example.test/slow', {
      checksum: 'ab'.repeat(32), sizeBytes: 10,
    });
    const rejected = expect(pending).rejects.toThrow('content_account_changed');
    try {
      await waitFor(() => expect(downloading).toHaveBeenCalledTimes(1));
      let signedOut = false;
      const signingOut = activateQuestionBankContentAccount(undefined).then(() => { signedOut = true; });
      await waitFor(() => expect(signedOut).toBe(true));
      await signingOut;
    } finally { release(); }
    await rejected;
    expect(mockFiles.size).toBe(0);
    expect([...mockStorageValues.keys()].some(key => key.endsWith('.checksum'))).toBe(false);
  });

  it('keeps explicitly downloaded public pronunciation encrypted, account-bound and deletable without member credentials', async () => {
    await activateQuestionBankContentAccount('words-account');
    const path = `/pronunciation-assets/${'a'.repeat(64)}.mp3`;
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    await cacheMemberResource(path, 'https://example.test/audio', metadata, { publicDownload: true });
    expect([...mockFiles].some(file => file.endsWith('.sealed'))).toBe(true);
    await expect(resolveOfflineMemberResource(path)).resolves.toBeDefined();
    await expect(cacheMemberResource('/question-bank-assets/protected.mp3', 'https://example.test/audio', metadata, { publicDownload: true })).rejects.toThrow('invalid_public_download_path');
    await removeOfflineResources([path], []);
    await expect(resolveOfflineMemberResource(path)).resolves.toBeUndefined();
    await cacheMemberResource(path, 'https://example.test/audio', metadata, { publicDownload: true });
    await activateQuestionBankContentAccount('other-words-account');
    await expect(resolveOfflineMemberResource(path)).resolves.toBeUndefined();
  });

  it('bounds temporary authorized public copies, keeps recent hits, and never turns them into offline member access', async () => {
    await activateQuestionBankContentAccount('temporary-account');
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    const copies: string[] = [];
    for (let index = 0; index < 8; index++) {
      copies.push((await cacheMemberResource(`/public/${index}.mp3`, 'https://example.test/audio', metadata, { temporary: true }))!);
    }
    await cacheMemberResource('/public/0.mp3', 'https://example.test/refreshed', metadata, { temporary: true });
    await cacheMemberResource('/public/8.mp3', 'https://example.test/audio', metadata, { temporary: true });
    expect(mockFiles.size).toBe(8);
    expect(mockFiles.has(copies[0])).toBe(true);
    expect(mockFiles.has(copies[1])).toBe(false);
    await expect(resolveOfflineMemberResource('/public/0.mp3')).resolves.toBeUndefined();
    await activateQuestionBankContentAccount(undefined);
    expect(mockFiles.size).toBe(0);
  });

  it('rejects oversized and corrupted temporary copies without leaving files or granting offline access', async () => {
    await activateQuestionBankContentAccount('temporary-account');
    await expect(cacheMemberResource('/public/large.mp3', 'https://example.test/audio', {
      checksum: 'ab'.repeat(32), sizeBytes: 17 * 1_024 * 1_024,
    }, { temporary: true })).resolves.toBeUndefined();
    await expect(cacheMemberResource('/public/corrupt.mp3', 'https://example.test/audio', {
      checksum: 'cd'.repeat(32), sizeBytes: 10,
    }, { temporary: true })).rejects.toThrow('resource_checksum_mismatch');
    expect(mockFiles.size).toBe(0);
  });

  it('caps native transfer concurrency so rapid track changes can fall back without accumulating download jobs', async () => {
    await activateQuestionBankContentAccount('temporary-account');
    const download = File.downloadFileAsync;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const downloading = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => {
      await held;
      return download(...args);
    });
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    const pending = Array.from({ length: 6 }, (_, index) => cacheMemberResource(
      `/public/${index}.mp3`, 'https://example.test/slow', metadata, { temporary: true },
    ));
    try {
      await waitFor(() => expect(downloading).toHaveBeenCalledTimes(6));
      await expect(cacheMemberResource('/public/overflow.mp3', 'https://example.test/slow', metadata, { temporary: true }))
        .resolves.toBeUndefined();
      expect(downloading).toHaveBeenCalledTimes(6);
    } finally { release(); }
    await Promise.all(pending);
    expect(mockFiles.size).toBe(6);
  });

  it('applies the temporary byte budget even before reaching the file count limit', async () => {
    await activateQuestionBankContentAccount('temporary-account');
    const sizeBytes = 16 * 1_024 * 1_024;
    jest.spyOn(File.prototype, 'size', 'get').mockReturnValue(sizeBytes);
    for (let index = 0; index < 5; index++) {
      await cacheMemberResource(`/public/large-${index}.mp3`, 'https://example.test/audio', {
        checksum: 'ab'.repeat(32), sizeBytes,
      }, { temporary: true });
    }
    expect(mockFiles.size).toBe(4);
    expect([...mockFiles].some(uri => uri.includes('large-0.mp3'))).toBe(false);
  });

  it('prepares authorized radio audio as a temporary local file without granting offline member access', async () => {
    await authenticatedContentApi();
    const path = '/radio/free-audio.mp3';
    await expect(resolveRemoteQuestionBankAsset(path, { preferDownloaded: true }))
      .resolves.toMatch(/^file:\/\/\/cache\/icao-authorized-content\//);
    await expect(resolveOfflineMemberResource(path)).resolves.toBeUndefined();
    expect([...mockStorageValues.keys()].some(key => key.endsWith('.checksum'))).toBe(false);
  });

  it('keeps authorized radio streaming available when temporary caching fails', async () => {
    await authenticatedContentApi();
    jest.spyOn(File, 'downloadFileAsync').mockRejectedValue(new Error('disk_full'));
    await expect(resolveRemoteQuestionBankAsset('/radio/free-audio.mp3', { preferDownloaded: true }))
      .resolves.toMatch(/^https:\/\/cloud.readyoufife.com\//);
    expect(mockFiles.size).toBe(0);
  });

  it('does not reuse a temporary radio copy after the resource API denies access', async () => {
    const { request } = await authenticatedContentApi();
    const path = '/radio/free-audio.mp3';
    await expect(resolveRemoteQuestionBankAsset(path, { preferDownloaded: true }))
      .resolves.toMatch(/^file:\/\/\/cache\//);
    request.mockResolvedValue({ ok: false, status: 403, json: async () => ({
      error: { code: 'membership_required', message: 'Membership required' },
    }) } as Response);
    await expect(resolveRemoteQuestionBankAsset(path, { preferDownloaded: true }))
      .rejects.toMatchObject({ status: 403 });
    expect(mockFiles.size).toBe(0);
  });

  it('discards obsolete radio downloads but preserves a newer subscriber sharing the same bytes', async () => {
    await activateQuestionBankContentAccount('temporary-account');
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    const download = File.downloadFileAsync;
    for (const hasNewSubscriber of [false, true]) {
      let current = true;
      let release!: () => void;
      let started!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const downloading = new Promise<void>((resolve) => { started = resolve; });
      const spy = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => {
        started();
        await held;
        return download(...args);
      });
      const path = `/public/stale-${hasNewSubscriber}.mp3`;
      const old = cacheMemberResource(path, 'https://example.test/old', metadata, {
        temporary: true, isCurrent: () => current,
      });
      await downloading;
      current = false;
      let newer: Promise<string | undefined> | undefined;
      if (hasNewSubscriber) {
        let subscribed!: () => void;
        const subscription = new Promise<void>((resolve) => { subscribed = resolve; });
        newer = cacheMemberResource(path, 'https://example.test/new', metadata, {
          temporary: true, isCurrent: () => { subscribed(); return true; },
        });
        await subscription;
      }
      release();
      await expect(old).resolves.toBeUndefined();
      if (newer) await expect(newer).resolves.toMatch(/^file:\/\/\/cache\/icao-authorized-content\//);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(mockFiles.size).toBe(hasNewSubscriber ? 1 : 0);
      expect([...mockFiles].some(uri => uri.endsWith('.part'))).toBe(false);
      spy.mockRestore();
    }
  });


  it('shares native bytes between temporary playback and persistent download without moving or deleting the other consumer file', async () => {
    await activateQuestionBankContentAccount('shared-playback-download');
    const path = `/pronunciation-assets/${'a'.repeat(64)}.mp3`;
    const metadata = { checksum: 'ab'.repeat(32), sizeBytes: 10 };
    let release!: () => void;
    const held = new Promise<void>(done => { release = done; });
    const nativeDownload = File.downloadFileAsync;
    const spy = jest.spyOn(File, 'downloadFileAsync').mockImplementation(async (...args) => { await held; return nativeDownload(...args); });
    const playback = cacheMemberResource(path, 'https://example.test/play', metadata, { temporary: true });
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const progress = jest.fn();
    const persistent = cacheMemberResource(path, 'https://example.test/save', metadata, { publicDownload: true, required: true, onProgress: progress });
    await waitFor(() => expect(progress).toHaveBeenCalledWith(0)); release();
    const [playable, sealed] = await Promise.all([playback, persistent]);
    expect(playable).toMatch(/^file:\/\/\/cache\/icao-authorized-content\//);
    expect(sealed).toMatch(/\.sealed$/); expect(playable).not.toBe(sealed);
    expect(mockFiles.has(playable!)).toBe(true); expect(mockFiles.has(sealed!)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1); expect([...mockFiles].some(uri => uri.endsWith('.part'))).toBe(false);
    await expect(resolveOfflineMemberResource(path)).resolves.toMatch(/^file:\/\/\/cache\//);
  });

  it('cancellation while sealed bytes are materializing cannot commit a late file or checksum', async () => {
    await activateQuestionBankContentAccount('cancel-sealing');
    let current = true, release!: () => void;
    const held = new Promise<void>(done => { release = done; });
    const originalEncrypt = aesEncryptAsync;
    const originalImplementation = jest.mocked(aesEncryptAsync).getMockImplementation()!;
    const combined = jest.fn();
    jest.mocked(aesEncryptAsync).mockImplementationOnce(async (...args) => {
      const sealed = await originalImplementation(...args);
      return { ...sealed, combined: async (...options: Parameters<typeof sealed.combined>) => {
        combined(); await held; return sealed.combined(...options);
      } } as typeof sealed;
    });
    const task = cacheMemberResource(`/pronunciation-assets/${'c'.repeat(64)}.mp3`, 'https://example.test/audio', {
      checksum: 'ab'.repeat(32), sizeBytes: 10,
    }, { publicDownload: true, isCurrent: () => current });
    await waitFor(() => expect(combined).toHaveBeenCalled()); current = false; release();
    await expect(task).resolves.toBeUndefined();
    expect(mockFiles.size).toBe(0);
    expect([...mockStorageValues.keys()].some(key => key.endsWith('.checksum'))).toBe(false);
    expect(originalEncrypt).toHaveBeenCalled();
  });

});
