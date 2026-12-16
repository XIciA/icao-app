import { Pressable, StyleSheet, View } from 'react-native';
import { BookMarked, Bot, ChevronRight, Flame, FolderOpen, Highlighter, Radio, Download, NotebookPen } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen } from '@/components/ui';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { colors } from '@/theme';
import { GUIDE_ENTRIES } from './guide-flows';
import { useGuide } from './GuideBindings';

export const GUIDE_FEATURES = GUIDE_ENTRIES;
const GUIDE_ICONS = { study: Highlighter, vocab: BookMarked, radio: Radio, hotspot: Flame, resources: FolderOpen, 'mock-exam': Bot, recap: NotebookPen, records: NotebookPen, export: Download };
export function UserGuideScreen() {
  const guide = useGuide();
  return <Screen canvas="#f2f2f7" scroll contentStyle={styles.screen} header={<TopBar title="使用指南" />}>
    {guide?.error ? (
      <View style={styles.errorCallout}>
        <AppText color={colors.destructive} variant="caption">{guide.error}</AppText>
        {guide.ready === false ? <Button size="sm" variant="tinted" onPress={guide.retry}>重试读取进度</Button> : null}
      </View>
    ) : null}
    <View style={styles.hero}>
      <AppText style={styles.badge}>新手上手</AppText>
      <AppText style={styles.title} accessibilityRole="header">熟悉 ICAO 备考工具</AppText>
      <AppText style={styles.hint}>在真实页面中逐步体验学习工具，可随时退出并重新开始。</AppText>
    </View>
    {(['核心学习路径', '交互引导'] as const).map((heading, group) =>
      <View style={styles.group} key={heading}>
        <AppText style={styles.label} accessibilityRole="header">{heading}</AppText>
        <View style={styles.list}>
          {GUIDE_ENTRIES.slice(group === 0 ? 0 : 3, group === 0 ? 3 : undefined).map(({ id, title, description }, index) =>
            <Pressable accessibilityRole="button" accessibilityLabel={title} disabled={guide?.ready === false}
              key={id} onPress={() => { void guide?.start(id, true); }}
              style={({ pressed }) => [styles.entry, pressed && styles.pressed]}>
              {group === 0 ? <View style={styles.step}><AppText color={colors.primary} style={styles.stepText} variant="button">{index + 1}</AppText></View>
                : <RecordIcon icon={GUIDE_ICONS[id]} color={colors.primary} />}
              <View style={[styles.content, index > 0 && styles.separator]}>
                <View style={styles.copy}>
                  <AppText style={styles.entryTitle}>{title}</AppText>
                  <AppText style={styles.detail}>{description}</AppText>
                </View>
                <AppText color={colors.primary} style={styles.cta} variant="caption">去体验</AppText>
                <ChevronRight color="#c7c7cc" size={16} />
              </View>
            </Pressable>)}
        </View>
      </View>)}
  </Screen>;
}
const styles = StyleSheet.create({
  screen: { width: '100%', alignSelf: 'center', maxWidth: 696, gap: 16, paddingTop: 12, paddingBottom: 56 },
  errorCallout: { alignItems: 'flex-start', backgroundColor: 'white', borderColor: 'rgba(215, 0, 21, 0.22)', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, gap: 10, padding: 14 },
  hero: { backgroundColor: 'white', borderRadius: 20, padding: 16, gap: 9 },
  badge: { alignSelf: 'flex-start', backgroundColor: colors.primary08, color: colors.primary, fontSize: 12, fontWeight: '600', lineHeight: 16, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 12 },
  title: { fontSize: 21, fontWeight: '700', lineHeight: 28, letterSpacing: -.42 },
  hint: { fontSize: 14, lineHeight: 21, color: '#6e6e73' },
  label: { fontSize: 13, fontWeight: '500', lineHeight: 18, color: '#6e6e73', marginLeft: 14 },
  group: { gap: 8 },
  list: { backgroundColor: 'white', borderRadius: 20, overflow: 'hidden' },
  entry: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  pressed: { opacity: 0.72 },
  step: { width: 28, height: 28, backgroundColor: 'rgba(0, 122, 255, 0.11)', borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 13, fontWeight: '700', lineHeight: 17, fontVariant: ['tabular-nums'] },
  content: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 12 },
  separator: { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
  entryTitle: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  detail: { fontSize: 12.5, lineHeight: 18, color: '#6e6e73' },
  copy: { flex: 1, gap: 3 },
  cta: { flexShrink: 0 },
});
