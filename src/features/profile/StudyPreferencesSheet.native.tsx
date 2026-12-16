import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { normalizeStudyScope } from '@icao/contracts';
import { AppText, BottomSheet, Button } from '@/components/ui';
import { X } from '@/components/ui/icons';
import { examGoal, type UserProfile } from '@/features/account/profile-model';
import { updateProfile } from '@/features/account/profile-store.native';
import { STUDY_SCOPE_OPTIONS } from '@/features/question-bank/lib/study-scope-options';
import { colors, spacing } from '@/theme';

type Props = { visible: boolean; accountId?: string; profile: UserProfile; onClose: () => void; initialSetup?: boolean };
export function StudyPreferencesSheet({ visible, accountId, profile, onClose, initialSetup = false }: Props) {
  const [draft, setDraft] = useState(profile);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const request = useRef(0);
  const pending = useRef(false);
  const latest = useRef({ visible, accountId, onClose }); latest.current = { visible, accountId, onClose };
  const openingProfile = useRef(profile); openingProfile.current = profile;
  useEffect(() => {
    request.current += 1; pending.current = false;
    if (visible) { setDraft(openingProfile.current); setSaving(false); setError(false); }
    return () => { request.current += 1; };
  }, [visible, accountId]);
  const level = draft.target.startsWith('icao5') ? 'icao5' : 'icao4';
  const type = draft.target.endsWith('recert') ? 'recert' : 'first';
  const scope = normalizeStudyScope(draft.studyScope) === 'all' ? 'all' : 'selected';
  const option = STUDY_SCOPE_OPTIONS.find(item => item.value === scope)!;
  function chooseGoal(nextLevel: string, nextType: string) {
    const target = examGoal(`${nextLevel}-${nextType}`).id;
    setDraft(current => ({ ...current, target })); setError(false);
  }
  async function save(discardDraft = false) {
    if (pending.current || !accountId) return;
    if (!initialSetup && (discardDraft || (draft.target === profile.target && scope === normalizeStudyScope(profile.studyScope)))) { onClose(); return; }
    const id = ++request.current, owner = accountId;
    pending.current = true; setSaving(true); setError(false);
    const current = () => id === request.current && latest.current.visible && latest.current.accountId === owner;
    try {
      await updateProfile({
        ...(!discardDraft ? { target: draft.target, studyScope: scope } : {}),
        ...(initialSetup ? { studySetup: 'completed' as const } : {}),
      });
      if (current()) latest.current.onClose();
    } catch { if (current()) setError(true); }
    finally { if (current()) { pending.current = false; setSaving(false); } }
  }
  const close = () => { if (!pending.current) void save(true); };
  function choice(value: string, title: string, checked: boolean, onPress: () => void) {
    return <Pressable key={value} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ checked, disabled: saving }} disabled={saving} onPress={onPress} style={({ pressed }) => [styles.option, checked && styles.selected, pressed && styles.pressed]}>
      <AppText variant="button" style={[styles.optionLabel, checked && styles.optionSelectedLabel]}>{title}</AppText>
    </Pressable>;
  }
  return <BottomSheet visible={visible} onClose={close} accessibilityLabel="备考设置" footer={<View style={styles.footer}>
    {error ? <AppText accessibilityRole="alert" variant="caption" color={colors.destructive}>备考设置未保存，请重试。</AppText> : null}
    <Button disabled={saving || !accountId} loading={saving} onPress={() => void save()} size="lg">完成</Button>
  </View>}>
    <View style={styles.heading}><AppText variant="sectionTitle">备考设置</AppText><Pressable accessibilityRole="button" accessibilityLabel="取消备考设置" disabled={saving} hitSlop={6} onPress={close} style={({ pressed }) => [styles.close, pressed && styles.pressed]}><View style={styles.closeCircle}><X size={16} color={colors.mutedForeground} /></View></Pressable></View>
    <View style={styles.group}><AppText style={styles.groupLabel}>目标等级</AppText><View accessibilityRole="radiogroup" accessibilityLabel="目标等级" style={styles.options}>
      {(['icao4', 'icao5'] as const).map(value => choice(value, value === 'icao4' ? 'ICAO 4' : 'ICAO 5', level === value, () => chooseGoal(value, type)))}
    </View></View>
    <View style={styles.group}><AppText style={styles.groupLabel}>考试类型</AppText><View accessibilityRole="radiogroup" accessibilityLabel="考试类型" style={styles.options}>
      {(['first', 'recert'] as const).map(value => choice(value, value === 'first' ? '初考' : '复考', type === value, () => chooseGoal(level, value)))}
    </View></View>
    <View style={styles.group}><AppText style={styles.groupLabel}>题库范围</AppText><View accessibilityRole="radiogroup" accessibilityLabel="题库范围" style={styles.options}>
      {STUDY_SCOPE_OPTIONS.map(item => choice(item.value, item.title, scope === item.value, () => { setDraft(current => ({ ...current, studyScope: item.value })); setError(false); }))}
    </View><View accessibilityLiveRegion="polite" style={styles.description}>{option.paragraphs.map(text => <AppText key={text} style={styles.descText}>{text}</AppText>)}</View></View>
    <AppText variant="caption" color={colors.mutedForeground} style={styles.preview}>题库将展示：{examGoal(draft.target).banks.map(id => ({listening:'听力',sentences900: draft.target === 'icao4-first' ? '900 句(3/4级)' : '900 句',radiotelephony:'陆空通话',storytelling:'故事复诵',opi:'OPI'})[id]).join(' · ')}</AppText>
  </BottomSheet>;
}
const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3], marginBottom: spacing[4] },
  close: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  closeCircle: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(118,118,128,0.12)', alignItems: 'center', justifyContent: 'center' },
  group: { gap: spacing[2], marginBottom: spacing[4] },
  groupLabel: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: '#6e6e73' },
  options: { flexDirection: 'row', padding: 3, gap: 3, borderRadius: 12, backgroundColor: 'rgba(118,118,128,0.12)' },
  option: { flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', padding: 5, borderRadius: 9 },
  optionLabel: { fontSize: 14.5, lineHeight: 19, fontWeight: '500', color: '#3a3a3c', fontVariant: ['tabular-nums'] },
  optionSelectedLabel: { fontWeight: '600', color: '#1d1d1f' },
  selected: { backgroundColor: 'white', shadowColor: '#111827', shadowOpacity: .08, shadowRadius: 3, shadowOffset: {width:0,height:1}, elevation: 1 },
  description: { gap: 6, marginTop: 4, padding: 13, backgroundColor: '#f5f5f7', borderRadius: 16 },
  descText: { fontSize: 13.5, lineHeight: 20, color: '#3a3a3c' },
  preview: { fontVariant: ['tabular-nums'] },
  footer: { gap: spacing[3] }, pressed: { opacity: 0.72 },
});
