import { isWideLayout } from '@/components/platform/adaptive-layout';
import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { usePathname } from 'expo-router';
import { Pause, Play, SkipForward, X } from '@/components/ui/icons';
import { Pressable, StyleSheet, View } from 'react-native';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppViewportDimensions } from '@/components/platform/useAppViewportDimensions';
import { AppText } from '@/components/ui';
import { RadioArtwork } from './RadioArtwork';
import { GlassSurface, glassShell } from '@/components/visual/GlassSurface';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors } from '@/theme';
import { radioPresentation } from './presentation';
import { useRadioPlayer } from './RadioPlayerProvider';

export function RadioMiniPlayer() {
  const radio = useRadioPlayer();
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useAppViewportDimensions();
  const track = radio.currentTrack;
  const stopAndClear = radio.stopAndClear;
  useEffect(() => {
    if (!auth.restoring && !auth.session) stopAndClear();
  }, [auth.restoring, auth.session, stopAndClear]);
  // Focused study, exams and forms own their bottom actions.
  const onTabs = ['/', '/tools', '/discover', '/profile'].includes(pathname.replace(/\/$/, '') || '/');
  if (!onTabs || !auth.session || !radio.sessionVisible || !track) return null;
  const { title } = radioPresentation(track);
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <View style={[styles.shell, { bottom: Math.max(insets.bottom, 12) + 68, width: Math.min(width - 32, isWideLayout(width) ? 392 : 356) }]}>
        <GlassSurface />
        <Pressable accessibilityRole="button" accessibilityLabel="返回随身听" accessibilityValue={{ text: title }} onPress={() => router.push('/content/radio')} style={styles.main}>
          <RadioArtwork track={track} radius={10} style={styles.cover} />
          <View style={styles.copy}>
            <AppText numberOfLines={1} style={styles.title}>{title}</AppText>
            <AppText numberOfLines={1} style={styles.detail}>{radio.waitingForNext ? `间隔 · ${radio.intervalRemaining}s` : track.series ? track.bankTitle : track.title}</AppText>
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={radio.playing ? '暂停随身听' : '播放随身听'} onPress={() => void radio.toggle()} style={styles.action}>
          {radio.playing ? <Pause color={colors.foreground} fill={colors.foreground} size={18} /> : <Play color={colors.foreground} fill={colors.foreground} size={18} />}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="下一首" onPress={() => void radio.next(true)} style={styles.action}>
          <SkipForward color={colors.foreground} fill={colors.foreground} size={18} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="关闭随身听" onPress={stopAndClear} style={styles.action}>
          <X color="#8e8e93" size={16} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { ...glassShell, position: 'absolute', alignSelf: 'center', alignItems: 'center', flexDirection: 'row', gap: 1, paddingLeft: 8, paddingRight: 4, paddingVertical: 4 },
  main: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  cover: { width: 38, height: 38, borderRadius: 10 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 13.5, lineHeight: 17, fontWeight: '600' },
  detail: { fontSize: 11.5, lineHeight: 15, color: '#6e6e73' },
  action: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
