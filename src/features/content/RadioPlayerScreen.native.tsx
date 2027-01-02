import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useAuth } from '@/features/auth/AuthProvider';
import { isRadioSeries } from '@/features/radio-player/types';
import { useDiscoveryCatalog } from '@/features/discovery-next/catalog';
import { useLocalSearchParams } from 'expo-router';
import { RadioCover, RadioStage } from '@/features/radio-player/RadioStage';
import { playbackModes } from '@/features/radio-player/presentation';
import { RadioQueueSheet } from '@/features/radio-player/RadioQueueSheet';
import { GlobalLoadingScreen } from '@/components/states/GlobalLoadingScreen';
import { studyBankIcons as radioBankIcons } from '@/features/profile/StudyBankIcon';
import {
  Captions,
  CaptionsOff,
  BookOpen,
  Clock3,
  Headphones,
  Languages,
  ListMusic,
  Pause,
  Play,
  Repeat1,
  Repeat2,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
} from '@/components/ui/icons';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { ScreenSafeArea as SafeAreaView } from '@/components/platform/ScreenSafeArea';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { CenteredState } from '@/components/states/CenteredState';
import { isVercelLegacyWeb } from '@/config/web-runtime';
import { AppContentFrame } from '@/components/platform/AppContentFrame';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AudioTimeline } from '@/features/question-bank/components/AudioTimeline';
import { QuestionBankSwitcherHeader, type QuestionBankSwitcherItem } from '@/features/question-bank/components/QuestionBankSwitcherHeader';
import { RADIO_INTERVAL_MAX_SECONDS, RADIO_INTERVAL_PRESETS } from '@/features/radio-player/radio-interval';
import { useRadioPlayer } from '@/features/radio-player/RadioPlayerProvider';
import type { RadioBankId, RadioPlaybackMode, RadioSubtitleMode } from '@/features/radio-player/types';
import { colors, radii, spacing } from '@/theme';

const modeShortCopy: Record<RadioPlaybackMode, string> = { order: '顺序', repeatOne: '单曲', shuffle: '随机' };
const subtitleCopy: Record<RadioSubtitleMode, string> = { english: '仅英文', bilingual: '中英字幕', off: '字幕关闭' };
const subtitleShortCopy: Record<RadioSubtitleMode, string> = { english: '英文', bilingual: '中英', off: '字幕关' };
const modes: RadioPlaybackMode[] = ['order', 'repeatOne', 'shuffle'];
const subtitleModes: RadioSubtitleMode[] = ['bilingual', 'english', 'off'];

function ModeIcon({ mode, color = colors.primary, size = 18 }: { mode: RadioPlaybackMode; color?: string; size?: number }) {
  if (mode === 'repeatOne') return <Repeat1 color={color} size={size} />;
  if (mode === 'shuffle') return <Shuffle color={color} size={size} />;
  return <Repeat2 color={color} size={size} />;
}

function SubtitleIcon({ mode, color = colors.primary }: { mode: RadioSubtitleMode; color?: string }) {
  if (mode === 'bilingual') return <Languages color={color} size={18} />;
  if (mode === 'off') return <CaptionsOff color={color} size={18} />;
  return <Captions color={color} size={18} />;
}

export function RadioPlayerScreen() {
  const radio = useRadioPlayer();
  const auth = useAuth();
  const { catalog: directory, loaded: directoryLoaded } = useDiscoveryCatalog();
  const router = useRouter();
  const { height, width } = useAppViewportDimensions();
  const wide = isWideLayout(width);
  const { bankId, queue, play } = useLocalSearchParams<{ bankId?: string; queue?: string; play?: string }>();
  const requested = useRef({ bank: false, queue: false, play: false });
  const [queueOpen, setQueueOpen] = useState(false);
  const [intervalOpen, setIntervalOpen] = useState(false);
  const compact = height < 650;
  const coverSize = wide ? Math.min(width * 0.31, 292, Math.max(80, height - 208)) : Math.min(width * 0.62, 232, Math.max(52, height - 466));
  const tone = (active: boolean) => active ? colors.primary : '#6e6e73';
  const activateSession = radio.activateSession;
  const intervalSeconds = radio.intervalSeconds ?? 0;

  useEffect(() => activateSession(), [activateSession]);
  // Consume route actions once. A late snapshot must never overwrite a requested
  // bank, and going back from a study card must not replay an old command.
  useEffect(() => {
    if (radio.selectionReady === false || !radio.catalogs.length) return;
    const bank = radio.catalogs.find(c => c.bankId === bankId);
    if (bankId && !bank && (radio.catalogLoading || (bankId.startsWith('series-') && !directoryLoaded))) return;
    if (!requested.current.bank) {
      requested.current.bank = true;
      if (bank && bank.bankId !== radio.currentCatalog?.bankId) {
        radio.selectBank(bank.bankId);
        return;
      }
    }
    if (bank && radio.currentCatalog?.bankId !== bank.bankId) return;
    if (queue === '1' && !requested.current.queue) {
      requested.current.queue = true;
      setQueueOpen(true);
    }
    if (play === '1' && !requested.current.play && !radio.loading && radio.currentTrack && (!bankId || radio.currentTrack.bankId === bankId)) {
      requested.current.play = true;
      if (!radio.playing && !radio.error) void radio.play();
    }
  }, [bankId, queue, play, radio, directoryLoaded]);

  const switcherItems = useMemo<QuestionBankSwitcherItem<RadioBankId>[]>(() => [
    ...radio.catalogs.map((catalog) => ({
      icon: isRadioSeries(catalog.bankId) ? (catalog.seriesKind === 'read' ? BookOpen : Headphones) : radioBankIcons[catalog.bankId] ?? Headphones,
      label: catalog.title,
      summary: catalog.seriesKind ? `${catalog.tracks.length} ${catalog.seriesKind === 'read' ? '篇' : '条'} · 连续播放`
        : catalog.complete === false ? '目录尚未加载完整' : catalog.tracks.length ? `${catalog.tracks.length} 题` : '选择后加载题目',
      value: catalog.bankId,
    })),
    ...(!auth.canAccessApp && !radio.offline ? directory.sections.filter(s => (s.kind === 'listen' || s.kind === 'read') && s.items.length > 0)
      .map(s => ({ icon: s.kind === 'listen' ? Headphones : BookOpen, label: s.title, summary: '登录后免费收听', value: `series-${s.id}` as const })) : []),
  ], [auth.canAccessApp, radio.catalogs, radio.offline, directory]);
  const selectSource = (bank: RadioBankId) => {
    if (isRadioSeries(bank) && !auth.canAccessApp) {
      const next = '/content/radio?bankId=' + encodeURIComponent(bank);
      auth.rememberPendingPath(next);
      router.push({ pathname: '/auth/[slug]', params: { slug: 'login', next, intent: 'feature', returnTo: '/content/radio' } });
      return;
    }
    radio.selectBank(bank);
  };
  const cycleMode = () => { radio.setMode(modes[(modes.indexOf(radio.mode) + 1) % modes.length]);  };
  const cycleSubtitle = () => { radio.setSubtitleMode(subtitleModes[(subtitleModes.indexOf(radio.subtitleMode) + 1) % subtitleModes.length]);  };
  const cycleRate = () => {
    const index = radio.speedOptions.indexOf(radio.rate);
    radio.setRate(radio.speedOptions[(index + 1) % radio.speedOptions.length]);
  };
  const enterStudy = () => {
    const track = radio.currentTrack;
    if (!track) return;
    radio.pause();
    if (track.series) {
      router.push({ pathname: '/discovery-item', params: { id: track.series.id, fromRadio: String(radio.position) } });
      return;
    }
    router.push({
      pathname: '/question-bank/[bankId]/study/[categoryId]/[topicId]',
      params: {
        bankId: track.bankId,
        categoryId: track.categoryId,
        topicId: track.topicId,
        cardId: track.id,
        returnTo: 'radio',
      },
    });
  };

  const manual = (action: () => void) => {
    requested.current.play = true;
    action();
  };
  if (!radio.catalogs.length && (radio.loading || radio.catalogLoading)) return <GlobalLoadingScreen />;
  if (!isVercelLegacyWeb(Platform.OS) && radio.catalogs.length === 0 && !radio.loading && !radio.catalogLoading) {
    return <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <AppContentFrame style={styles.contentFrame}>
        <CenteredState  kind={radio.error || radio.catalogError ? 'failure' : radio.offline ? 'download' : 'empty'}
          actionLabel={radio.catalogError ? '重新加载' : radio.offline ? '前往下载管理' : radio.error || radio.catalogError ? '重新加载' : '返回题库'} onAction={radio.catalogError ? radio.retryCatalog ?? radio.retry : radio.offline ? () => router.push('/account/downloads') : radio.error || radio.catalogError ? radio.retryCatalog ?? radio.retry : () => router.push('/(tabs)')} />
      </AppContentFrame>
    </SafeAreaView>;
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <AppContentFrame style={styles.contentFrame}>
      <QuestionBankSwitcherHeader
        sheetTitle="选择播放内容"
        items={switcherItems}
        onBack={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/tools')}
        onSelect={bank => manual(() => selectSource(bank))}
        accessibilityLabel="切换随身听内容"
        showDivider={false}
        value={radio.currentCatalog?.bankId ?? switcherItems[0]?.value ?? 'listening'}
      />

      <View style={[styles.playerBody, wide && styles.wide]}>
        {wide && <View style={styles.wideArt}><RadioCover radio={radio} size={coverSize}/></View>}
        <View style={[styles.main, wide && styles.wideMain, compact && styles.compact]}>
          <RadioStage key={auth.canAccessApp ? auth.account?.accountId : undefined} radio={radio} readOnly={!auth.canAccessApp} wide={wide} compact={compact} coverSize={coverSize}/>
          {radio.error || radio.catalogError ? <View style={styles.errorRow}>
            <AppText style={styles.errorCopy} variant="caption" numberOfLines={3}>{radio.error || radio.catalogError}</AppText>
            {!radio.error && radio.recoverSelection && <Pressable accessibilityRole="button" hitSlop={6} onPress={() => manual(radio.recoverSelection!)}>
              <AppText variant="button" color={colors.primary}>{radio.currentCatalog?.seriesKind ? '选第一首' : '选第一道可听题'}</AppText>
            </Pressable>}
            <Pressable accessibilityRole="button" hitSlop={6} onPress={radio.error ? radio.retry : radio.retryCatalog ?? radio.retry}>
              <AppText variant="button" color={colors.primary}>重试</AppText>
            </Pressable>
          </View> : null}
          <View style={[styles.controlDock, compact && styles.compact]}>
            <View style={styles.secondaryControls}>
              <Pressable accessibilityRole="button" accessibilityLabel={`播放模式：${playbackModes[radio.mode]}`} onPress={cycleMode} style={styles.secondaryAction}>
                <ModeIcon mode={radio.mode} color={tone(radio.mode !== 'order')} size={19}/>
                <AppText color={tone(radio.mode !== 'order')} style={styles.toolLabel}>{modeShortCopy[radio.mode]}</AppText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`播放倍速：${radio.rate}倍`} onPress={cycleRate} style={styles.secondaryAction}>
                <AppText color={tone(radio.rate !== 1)} style={styles.speed}>{radio.rate === 1 ? '1.0' : radio.rate}×</AppText>
                <AppText color={tone(radio.rate !== 1)} style={styles.toolLabel}>倍速</AppText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`播放间隔：${intervalSeconds}秒`} onPress={() => setIntervalOpen(true)} style={styles.secondaryAction}>
                <Clock3 color={tone(intervalSeconds > 0)} size={19}/>
                <AppText color={tone(intervalSeconds > 0)} style={styles.toolLabel}>{radio.waitingForNext ? `${radio.intervalRemaining}s` : intervalSeconds ? `${intervalSeconds}s` : '间隔'}</AppText>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`字幕模式：${radio.currentTrack?.series && radio.subtitleMode === 'off' ? '纯听' : subtitleCopy[radio.subtitleMode]}`} onPress={cycleSubtitle} style={styles.secondaryAction}>
                <SubtitleIcon mode={radio.subtitleMode} color={tone(radio.subtitleMode !== 'off')}/>
                <AppText color={tone(radio.subtitleMode !== 'off')} style={styles.toolLabel}>{radio.currentTrack?.series && radio.subtitleMode === 'off' ? '纯听' : subtitleShortCopy[radio.subtitleMode]}</AppText>
              </Pressable>
            </View>
            <View style={styles.timelineWrap}><AudioTimeline radio disabled={!radio.currentTrack || radio.loading || radio.waitingForNext || Boolean(radio.error)} duration={radio.duration} onScrubEnd={radio.seek} position={radio.position} testID="radio-timeline" /></View>
            <View style={[styles.transport, wide && styles.wideTransport]}>
              <Pressable accessibilityRole="button" accessibilityLabel="打开播放队列" onPress={() => manual(() => setQueueOpen(true))} style={styles.side}>
                <ListMusic color="#3a3a3c" size={21}/>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="上一首" disabled={!radio.currentTrack} onPress={() => manual(() => void radio.previous())} style={styles.skip}>
                <SkipBack color={colors.foreground} size={24}/>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityHint={radio.error} accessibilityLabel={radio.error ? '重试音频' : radio.playing ? '暂停' : '播放'}
                disabled={!radio.currentTrack || (radio.loading && !radio.error)}
                onPress={() => manual(() => { if (radio.error) radio.retry(); else void radio.toggle(); })}
                style={({ pressed }) => [styles.playButton, pressed && styles.playPressed]}>
                {(radio.loading || radio.buffering) && !radio.waitingForNext ? <ActivityIndicator color="#fff" /> : radio.error ? <RotateCcw color="#fff" size={25}/> : radio.playing ? <Pause color="#fff" size={25}/> : <Play color="#fff" size={25} style={styles.playIcon}/>}
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="下一首" disabled={!radio.currentTrack} onPress={() => manual(() => void radio.next(true))} style={styles.skip}>
                <SkipForward color={colors.foreground} size={24}/>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={radio.currentTrack?.series ? radio.currentTrack.series.kind === 'read' ? '进入当前文章' : '进入当前通话' : '进入当前题目学习'} disabled={!radio.currentTrack} onPress={() => manual(enterStudy)} style={styles.side}>
                <BookOpen color="#3a3a3c" size={21}/>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
      </AppContentFrame>

      <BottomSheet accessibilityLabel="播放间隔" onClose={() => setIntervalOpen(false)} visible={intervalOpen}>
        <View style={styles.intervalSheet}>
          <AppText variant="sectionTitle">播放间隔</AppText>
          <View style={styles.intervalValueRow}><AppText color={colors.primary} style={styles.intervalValue}>{intervalSeconds}</AppText><AppText color={colors.mutedForeground} style={styles.intervalUnit}>秒</AppText></View>
          <View style={styles.intervalTimeline}>
            <AudioTimeline
              accessibilityLabel="播放间隔秒数"
              duration={RADIO_INTERVAL_MAX_SECONDS}
              formatValue={(value) => `${Math.round(value)}秒`}
              onScrubEnd={radio.setIntervalSeconds}
              position={intervalSeconds}
              showLabels={false}
              step={1}
              testID="radio-interval-timeline"
            />
          </View>
          <View style={styles.intervalRange}><AppText variant="micro">0s</AppText><AppText variant="micro">30s</AppText></View>
          <View style={styles.intervalPresets}>
            {RADIO_INTERVAL_PRESETS.map((preset) => <Pressable accessibilityLabel={`设置播放间隔${preset}秒`} accessibilityState={{ selected: preset === intervalSeconds }} key={preset} onPress={() => radio.setIntervalSeconds(preset)} style={[styles.intervalPreset, preset === intervalSeconds ? styles.intervalPresetActive : null]}><AppText color={preset === intervalSeconds ? colors.primary : colors.mutedForeground} variant="button">{preset}s</AppText></Pressable>)}
          </View>
          <Button onPress={() => setIntervalOpen(false)}>完成</Button>
        </View>
      </BottomSheet>

      <RadioQueueSheet radio={radio} visible={queueOpen} onClose={() => setQueueOpen(false)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.background, flex: 1 },
  contentFrame: { flex: 1 },
  playerBody: { width: '100%', maxWidth: 476, alignSelf: 'center', flex: 1, minHeight: 0, paddingTop: 2, paddingHorizontal: 18, paddingBottom: 16 },
  wide: { maxWidth: 916, flexDirection: 'row', alignItems: 'center', gap: 40, paddingTop: 18, paddingBottom: 32 },
  wideArt: { flex: 0.86, alignItems: 'center', gap: 16, minWidth: 0 },
  main: { flex: 1, minHeight: 0, minWidth: 0, gap: 12 },
  wideMain: { flex: 1.14, height: '100%', maxHeight: 520, justifyContent: 'space-between' },
  compact: { gap: 4 },
  errorRow: { alignItems: 'center', flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff2f2', borderRadius: 14 },
  errorCopy: { flex: 1, color: colors.destructive },
  controlDock: { paddingTop: 6, gap: 14, width: '100%' },
  timelineWrap: { height: 38, marginTop: -14 },
  transport: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', width: '100%', maxWidth: 344, alignSelf: 'center', paddingTop: 2, paddingBottom: 4 },
  wideTransport: { maxWidth: 380 },
  side: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 22 },
  skip: { alignItems: 'center', justifyContent: 'center', width: 48, height: 48, borderRadius: 24 },
  playButton: { alignItems: 'center', backgroundColor: '#1d1d1f', borderRadius: 32, height: 64, justifyContent: 'center', width: 64, boxShadow: '0 10px 24px rgba(15,23,42,0.18)' },
  playPressed: { opacity: 0.86, transform: [{ scale: 0.96 }] },
  playIcon: { marginLeft: 3 },
  secondaryControls: { flexDirection: 'row', gap: 4 },
  secondaryAction: { alignItems: 'center', borderRadius: 12, gap: 3, paddingVertical: 4, paddingHorizontal: 2, justifyContent: 'center', minHeight: 46, flex: 1 },
  toolLabel: { fontSize: 11, lineHeight: 13.2, fontWeight: '500', fontVariant: ['tabular-nums'] },
  speed: { fontSize: 14.5, lineHeight: 19, fontWeight: '700', letterSpacing: -0.29, fontVariant: ['tabular-nums'] },
  intervalSheet: { gap: spacing[4], paddingBottom: spacing[2] },
  intervalValueRow: { alignItems: 'baseline', flexDirection: 'row', justifyContent: 'center' },
  intervalValue: { fontVariant: ['tabular-nums'], fontWeight: '700', fontSize: 42, lineHeight: 45 },
  intervalUnit: { fontWeight: '500', fontSize: 14, marginLeft: spacing[2] },
  intervalTimeline: { height: 44 },
  intervalRange: { flexDirection: 'row', justifyContent: 'space-between', marginTop: -spacing[4] },
  intervalPresets: { flexDirection: 'row', gap: spacing[2], justifyContent: 'space-between' },
  intervalPreset: { alignItems: 'center', backgroundColor: colors.secondary, borderColor: 'transparent', borderRadius: radii.full, borderWidth: 1, flex: 1, justifyContent: 'center', minHeight: 36 },
  intervalPresetActive: { backgroundColor: colors.primary08, borderColor: colors.primary20 },
});
