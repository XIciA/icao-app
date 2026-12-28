import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import { AppText } from '@/components/ui';
import { RadioArtwork } from './RadioArtwork';
import { findLine } from '../discovery-next/timeline';
import { OfflineBadge } from '@/features/question-bank/components/OfflineBadge';
import { colors } from '@/theme';
import { RadioSubtitles } from './RadioSubtitles';
import { radioPresentation } from './presentation';
import type { RadioPlayerContextValue } from './types';

type Props = { radio: RadioPlayerContextValue; wide: boolean; compact: boolean; readOnly?: boolean };

function WaveBar({ index, active }: { index: number; active: boolean }) {
  const motionOff = useReducedMotion();
  const progress = useSharedValue(1);
  useEffect(() => {
    progress.value = 1;
    if (active && !motionOff) {
      progress.value = withDelay(index * 120, withRepeat(withTiming(0, { duration: 1100 }), -1, true));
    }
    return () => cancelAnimation(progress);
  }, [active, motionOff, index, progress]);
  const style = useAnimatedStyle(() => ({
    opacity: 0.55 + progress.value * 0.45,
    transform: [{ scaleY: 0.45 + progress.value * 0.55 }],
  }));
  return <Animated.View style={[styles.bar, { height: 8 + index * 4, backgroundColor: active ? colors.primary : 'rgba(29,29,31,0.22)' }, style]}/>;
}

function metadata(radio: RadioPlayerContextValue) {
  const { title } = radioPresentation(radio.currentTrack);
  return {
    unit: radio.currentTrack?.series?.kind === 'read' ? '篇' : radio.currentTrack?.series ? '条' : '题',
    title: radio.currentTrack ? title : radio.catalogLoading ? '正在准备曲目' : '暂无匹配曲目',
    bank: radio.currentTrack?.bankTitle || radio.currentCatalog?.title,
    count: radio.currentTrack ? `${radio.currentIndex + 1} / ${radio.currentCatalog?.complete === false ? '…' : radio.currentCatalog?.tracks.length ?? 0}` : '—',
  };
}

export function RadioCover({ radio, size }: { radio: RadioPlayerContextValue; size: number }) {
  const { unit, bank, title, count } = metadata(radio);
  const motionOff = useReducedMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.value = withTiming(!motionOff && radio.playing ? 1.03 : 1, { duration: 320 });
    return () => cancelAnimation(scale);
  }, [motionOff, radio.playing, scale]);
  const artStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <>
    <Animated.View style={[styles.art, { width: size, height: size }, radio.playing && styles.playing, artStyle]}>
      <RadioArtwork track={radio.currentTrack} radius={22} style={styles.image}/>
    </Animated.View>
    <View style={styles.meta}>
      <AppText style={styles.title} numberOfLines={2}>{title}</AppText>
      <AppText style={styles.detail}>{bank} · 第 {count} {unit}</AppText>
      <OfflineBadge offline={Boolean(radio.offline)}/>
    </View>
  </>;
}

export function RadioStage({ radio, wide, compact, coverSize, readOnly }: Props & { coverSize: number }) {
  const { unit, bank, title, count } = metadata(radio);
  const lines = radio.currentTrack?.series?.lines;
  if (radio.subtitleMode === 'off') {
    const active = radio.playing && !radio.waitingForNext;
    return <View style={[styles.blind, compact && styles.compact]} accessibilityLabel={radio.waitingForNext ? `等待下一${unit}，剩余${radio.intervalRemaining}秒` : active ? '正在播放' : '已暂停'}>
      {!wide && <RadioCover radio={radio} size={coverSize}/>}
      <View style={styles.waveform}>
        {[0,1,2,3,2,1,0].map((index, i) => <WaveBar key={i} index={index} active={active} />)}
        {radio.waitingForNext && <AppText style={styles.waiting}>下一{unit} · {radio.intervalRemaining}s</AppText>}
      </View>
    </View>;
  }
  return <View style={[styles.lyrics, compact && styles.compact]}>
    {!wide && <View style={styles.header}>
      <RadioArtwork track={radio.currentTrack} radius={10} style={styles.thumb}/>
      <View style={styles.copy}>
        <AppText numberOfLines={1} style={styles.category}>{title}</AppText>
        <AppText numberOfLines={1} style={styles.bank}>{bank}</AppText>
      </View>
      <OfflineBadge offline={Boolean(radio.offline)}/>
      <AppText style={styles.counter}>{count}</AppText>
    </View>}
    <RadioSubtitles key={radio.currentTrack?.id} mode={radio.subtitleMode} track={radio.currentTrack} onLookup={radio.pause} readOnly={readOnly} lineIndex={lines ? findLine(lines, radio.position) : 0}/>
  </View>;
}

const styles = StyleSheet.create({
  blind: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center', gap: 18, paddingVertical: 8 },
  art: { borderRadius: 22, backgroundColor: '#f5f5f7', boxShadow: '0 18px 42px rgba(15,23,42,0.16), 0 4px 12px rgba(15,23,42,0.07)' },
  playing: { boxShadow: '0 24px 52px rgba(15,23,42,0.20), 0 6px 16px rgba(15,23,42,0.08)' },
  image: { borderRadius: 22, width: '100%', height: '100%' },
  meta: { gap: 4, alignItems: 'center' },
  title: { fontSize: 20, lineHeight: 25, letterSpacing: -0.44, fontWeight: '700', textAlign: 'center' },
  detail: { color: '#6e6e73', fontSize: 13.5, lineHeight: 19, fontVariant: ['tabular-nums'] },
  waveform: { height: 22, flexDirection: 'row', alignItems: 'center', gap: 4 },
  bar: { width: 3, borderRadius: 2 },
  waiting: { color: colors.primary, fontSize: 12, marginLeft: 6 },
  lyrics: { flex: 1, minHeight: 0, gap: 14, paddingTop: 4 },
  compact: { gap: 7 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: '#f5f5f7' },
  thumb: { width: 44, height: 44, borderRadius: 10 },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  category: { fontSize: 15, fontWeight: '600', lineHeight: 19 },
  bank: { fontSize: 12, color: '#6e6e73', lineHeight: 16 },
  counter: { fontSize: 12, fontWeight: '600', color: '#6e6e73', fontVariant: ['tabular-nums'], paddingVertical: 4, paddingHorizontal: 9, borderRadius: 99, overflow: 'hidden', backgroundColor: '#fff', lineHeight: 16 },
});
