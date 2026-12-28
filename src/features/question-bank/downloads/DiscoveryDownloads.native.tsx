import { useFocusEffect } from '@react-navigation/native';
import * as Network from 'expo-network';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useDiscoveryCatalog } from '@/features/discovery-next/catalog';
import { useOpenResource } from '@/features/discovery-next/navigation';
import { useResourceEditorial } from '@/features/editorial/use-editorial.native';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { currentQuestionBankContentAccountId } from '../data/member-content-cache.native';
import { colors } from '@/theme';
import { DiscoveryDownloadRows, type DiscoveryDownloadRowItem } from './DiscoveryDownloadRows';
import { discoveryOwner, downloadKey, type DownloadEntry } from './discovery-library.native';
import { deleteDiscoveryDownload, discoveryDownloads, inspectDiscoveryDownloads, pauseDiscoveryDownload,
  startDiscoveryDownload, subscribeDiscoveryDownloads } from './discovery-offline.native';

const groups = { listen: '陆空通话精听', read: '航空英语精读', article: '普通文章', editorial: '普通文章' };
const size = (bytes: number) => bytes < 1e6 ? Math.max(1, Math.round(bytes / 1000)) + ' KB' : (bytes / 1e6).toFixed(1) + ' MB';

async function begin(entry: DownloadEntry, identity: string) {
  const enqueue = (cellular: boolean) => {
    try { startDiscoveryDownload(entry, identity, cellular); }
    catch { Alert.alert('请登录后再下载'); }
  };
  try {
    const network = await Network.getNetworkStateAsync();
    if (identity !== discoveryOwner()) return;
    if (network.type === Network.NetworkStateType.CELLULAR) {
      Alert.alert('使用移动网络下载？', entry.title, [
        { text: '取消', style: 'cancel' }, { text: '继续下载', onPress: () => enqueue(true) },
      ]);
    } else enqueue(false);
  } catch { Alert.alert('无法检查网络，请稍后重试'); }
}
function remove(entry: DownloadEntry, identity: string) {
  Alert.alert('删除这份下载？', '仅删除本机的《' + entry.title + '》，保留收藏和学习记录。', [
    { text: '取消', style: 'cancel' },
    { text: '删除', style: 'destructive', onPress: () => {
      try { deleteDiscoveryDownload(entry, identity); }
      catch { Alert.alert('删除失败，请稍后重试'); }
    } },
  ]);
}

export function DiscoveryDownloads() {
  const accountId = useAuth().account?.accountId;
  useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const identity = discoveryOwner();
  if (!accountId || !identity || accountId !== currentQuestionBankContentAccountId()) return null;
  return <Library key={identity} identity={identity} />;
}

function Library({ identity }: { identity: string }) {
  const router = useAppRouter();
  const open = useOpenResource();
  const { catalog, loaded, failed, refreshing, refresh } = useDiscoveryCatalog();
  const [attempt, setAttempt] = useState(0);
  const articles = useResourceEditorial(0, attempt);
  const { saved, jobs } = useSyncExternalStore(subscribeDiscoveryDownloads, discoveryDownloads, discoveryDownloads);
  const [diskError, setDiskError] = useState(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (attempt) setDiskError(false);
    void inspectDiscoveryDownloads().then(
      () => { if (active) setDiskError(false); },
      () => { if (active) setDiskError(true); },
    );
    return () => { active = false; };
  }, [attempt]));

  const available = new Map<string, DownloadEntry>();
  for (const section of catalog.sections) for (const { id, title, kind, href } of section.items) {
    if (href || !(kind === 'listen' || kind === 'read' || kind === 'article')) continue;
    available.set(downloadKey({ id, kind }), { id, title, kind, version: catalog.version });
  }
  if (articles.status === 'ready') for (const { slug: id, title, version } of articles.value) {
    if (!/^[a-z0-9-]{1,128}$/.test(id)) continue;
    available.set(downloadKey({ id, kind: 'editorial' }), { id, title, kind: 'editorial', version: String(version) });
  }
  const rows: DiscoveryDownloadRowItem[] = [];
  const keys = new Set([...available.keys(), ...Object.keys(saved), ...Object.keys(jobs)]);
  for (const key of keys) {
    const entry = available.get(key);
    const local = saved[key];
    const job = jobs[key];
    const target = entry ?? local ?? job.entry;
    const { id, title, kind } = target;
    const withdrawn = !entry && (kind === 'editorial'
      ? (articles.status === 'empty' || articles.status === 'ready') && articles.verified === true
      : loaded && !failed && catalog.version !== 'local');
    const busy = job?.status === '等待下载' || job?.status === '下载中';
    const outdated = local && entry && local.version !== entry.version;
    const status = withdrawn ? '已下架' : job?.status ?? (outdated ? (kind === 'editorial' ? '有更新' : '待核对') : local ? '已下载' : '未下载');
    const action = busy ? '暂停' : withdrawn ? undefined : job ? (job.status === '已暂停' ? '继续' : '重试')
      : outdated ? (kind === 'editorial' ? '更新' : '检查更新') : local ? undefined : '下载';
    rows.push({
      key, group: groups[kind], title, status, downloaded: !!local && !withdrawn, progress: job?.progress, action,
      subtitle: local ? (job || outdated ? '本机已存 · ' : '') + size(local.bytes) : undefined,
      onAction: action ? () => busy ? pauseDiscoveryDownload(target, identity) : void begin(target, identity) : undefined,
      onRemove: !busy && (job || local) ? () => remove(target, identity) : undefined,
      onOpen: local && !withdrawn ? () => {
        if (identity !== discoveryOwner()) return;
        if (kind === 'editorial') router.push({ pathname: '/content/resources/[articleSlug]', params: { articleSlug: id } });
        else open({ id, kind, title });
      } : undefined,
    });
  }
  const total = Object.values(saved).reduce((sum, item) => sum + item.bytes, 0);
  const stale = failed || articles.status === 'error' || (articles.status === 'ready' && articles.warning);
  return <>
    <View style={s.header}>
      <AppText style={s.title} accessibilityRole="header">发现资源{total ? ' · ' + size(total) : ''}</AppText>
      <Pressable accessibilityRole="button" disabled={refreshing} hitSlop={10} onPress={() => {
        setAttempt(value => value + 1);
        void refresh();
      }}><AppText variant="caption" color={colors.primary}>{refreshing ? '刷新中' : '刷新列表'}</AppText></Pressable>
    </View>
    {(diskError || stale || !rows.length) && <AppText variant="caption" color={colors.mutedForeground}>
      {diskError ? '无法读取本机下载，请刷新重试。' : stale ? '列表未能更新，已下载的内容仍可打开。'
        : !loaded || articles.status === 'loading' ? '正在加载…' : '暂无可下载的资源'}
    </AppText>}
    <DiscoveryDownloadRows rows={rows} />
  </>;
}
const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 14, marginTop: 8 },
  title: { fontSize: 13, lineHeight: 18, color: colors.mutedForeground, fontWeight: '500' },
});
