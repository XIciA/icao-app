import { useAppRouter as useRouter } from '@/components/navigation/useAppRouter';
import { GuideAnchor, useGuide } from '@/features/usage-guide/GuideBindings';
import { requestPhotoSelectionPermission } from '@/platform/photo-permission.native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { ChevronRight, X } from '@/components/ui/icons';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, BottomSheet, Button, Screen } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { colors, fonts, radii, spacing } from '@/theme';
import { prepareProfileAvatar } from '../../../modules/icao-profile-avatar/src';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GuideScrollView } from '@/features/usage-guide/GuideScrollView';
import { StudyPreferencesSheet } from '@/features/profile/StudyPreferencesSheet.native';
import { MembershipStatus } from '@/features/profile/MembershipStatus.native';
import { examGoal } from './profile-model';
import { ProfileAvatar } from './ProfileAvatar';
import { updateProfile, useProfile } from './profile-store.native';

export function AccountProfilePage() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [goalOwner, setGoalOwner] = useState<string>();
  const previousName = useRef('');
  const [editingName, setEditingName] = useState(false);
  const [nameFocused, setNameFocused] = useState(false);
  const guide = useGuide();
  const auth = useAuth();
  const profile = useProfile();
  const [draft, setDraft] = useState(profile);
  const [saving, setSaving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const edited = useRef(new Set<'displayName' | 'avatarUri'>());
  const accountId = auth.account?.accountId;
  const currentAccount = useRef(accountId);
  currentAccount.current = accountId;
  const draftAccount = useRef(accountId);
  const focused = useRef(false);
  const pendingAction = useRef<{ accountId: string } | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    focused.current = !!accountId;
    setEditingName(false);
    setGoalOwner(undefined);
    pendingAction.current = undefined;
    setPicking(false);
    setSaving(false);
    setError('');
    return () => {
      focused.current = false;
      pendingAction.current = undefined;
    };
  }, [accountId]));
  useEffect(() => {
    if (draftAccount.current !== accountId) {
      draftAccount.current = accountId;
      edited.current.clear();
      setDraft(profile);
    }
  }, [accountId, profile]);
  useEffect(() => {
    // A late cloud snapshot may refresh untouched fields while preserving the
    // fields the user actually changed in this draft.
    setDraft(current => ({
      ...profile,
      displayName: edited.current.has('displayName') ? current.displayName : profile.displayName,
      avatarUri: edited.current.has('avatarUri') ? current.avatarUri : profile.avatarUri,
    }));
  }, [profile]);
  const dirty = draft.displayName !== profile.displayName || draft.avatarUri !== profile.avatarUri;

  function beginAction() {
    if (!focused.current || !accountId || pendingAction.current) return undefined;
    const action = { accountId };
    pendingAction.current = action;
    return action;
  }

  function actionIsCurrent(action: { accountId: string }) {
    return focused.current && pendingAction.current === action && currentAccount.current === action.accountId;
  }

  async function chooseAvatar() {
    const action = beginAction();
    if (!action) return;
    setPicking(true);
    setError('');
    try {
      const permission = await requestPhotoSelectionPermission(() => void chooseAvatar(), () => focused.current && currentAccount.current === action.accountId);
      if (!actionIsCurrent(action)) return;
      if (!permission) return;
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, base64: false });
      if (!actionIsCurrent(action) || result.canceled) return;
      const sourceUri = result.assets[0]?.uri;
      if (!sourceUri) throw new Error('No selected image');
      const uri = await prepareProfileAvatar(sourceUri);
      if (!actionIsCurrent(action)) return;
      edited.current.add('avatarUri');
      setDraft((current) => ({ ...current, avatarUri: uri }));
    } catch { if (actionIsCurrent(action)) setError('图片读取失败，请重试。'); }
    finally {
      if (actionIsCurrent(action)) { pendingAction.current = undefined; setPicking(false); }
    }
  }

  async function save() {
    if ((!dirty || !edited.current.size) && guide?.step !== 'setup-save') return;
    const displayName = draft.displayName.trim();
    if (!displayName || Array.from(displayName).length > 24) { setError('昵称需要为 1–24 个字符。'); return; }
    const action = beginAction();
    if (!action) return;
    setSaving(true);
    setError('');
    try {
      await updateProfile({
        ...(edited.current.has('displayName') ? { displayName } : {}),
        ...(edited.current.has('avatarUri') ? { avatarUri: draft.avatarUri } : {}),
      });
      if (!actionIsCurrent(action)) return;
      setEditingName(false);
      guide?.event('setup-save');
      if (router.canGoBack()) router.back(); else router.replace('/(tabs)/profile');
    } catch { if (actionIsCurrent(action)) setError('资料保存未完成，请重试。'); }
    finally {
      if (actionIsCurrent(action)) { pendingAction.current = undefined; setSaving(false); }
    }
  }

  function closeNameEditor() {
    if (saving) return;
    setDraft(current => ({ ...current, displayName: previousName.current }));
    if (previousName.current === profile.displayName) edited.current.delete('displayName');
    setError('');
    setEditingName(false);
  }
  const disabled = saving || picking;
  const canSave = dirty || guide?.step === 'setup-save';
  return (
    <Screen canvas="#f2f2f7" contentStyle={styles.screen} keyboard header={<TopBar title="个人资料" />}>
      <GuideScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <View style={styles.hero}>
          <Pressable accessibilityRole="button" accessibilityLabel="头像" accessibilityHint="选择新头像" disabled={disabled} onPress={() => void chooseAvatar()}>
            <ProfileAvatar size={72} uri={draft.avatarUri} name={draft.displayName} />
          </Pressable>
          <AppText style={styles.name} numberOfLines={2}>{draft.displayName}</AppText>
          <AppText selectable style={styles.accountId}>账号 ID：{accountId ?? '正在读取…'}</AppText>
        </View>
        <View style={styles.group}>
          <AppText style={styles.groupTitle}>基本信息</AppText>
          <View style={styles.surface}>
            <Pressable accessibilityRole="button" accessibilityLabel="修改昵称" disabled={disabled} onPress={() => {
              previousName.current = draft.displayName;
              setEditingName(true);
            }} style={({ pressed }) => [styles.row, pressed && !disabled && styles.rowPressed]}>
              <AppText style={styles.label}>昵称</AppText>
              <AppText numberOfLines={1} style={styles.value}>{draft.displayName}</AppText>
              <ChevronRight color="#c7c7cc" size={16}/>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="备考目标" disabled={disabled} onPress={() => setGoalOwner(accountId)} style={({ pressed }) => [styles.row, pressed && !disabled && styles.rowPressed]}>
              <View style={styles.divider} />
              <AppText style={styles.label}>备考目标</AppText>
              <AppText numberOfLines={1} style={styles.value}>{examGoal(profile.target).label}</AppText>
              <ChevronRight color="#c7c7cc" size={16}/>
            </Pressable>
          </View>
        </View>
        <View style={styles.group}>
          <AppText style={styles.groupTitle}>权益与安全</AppText>
          <View style={styles.surface}>
            <View style={styles.row}><AppText style={styles.label}>会员状态</AppText><MembershipStatus align="end" /></View>
            <Pressable accessibilityRole="button" accessibilityLabel="账号与安全" disabled={disabled} onPress={() => router.push('/account/security')} style={({ pressed }) => [styles.row, pressed && !disabled && styles.rowPressed]}>
              <View style={styles.divider} />
              <View style={{flex: 1, minWidth: 0}}><AppText style={styles.label}>账号与安全</AppText>
                <AppText style={styles.hint}>登录方式、手机号与密码</AppText></View>
              <ChevronRight color="#c7c7cc" size={16}/>
            </Pressable>
          </View>
        </View>
        {error && !editingName ? <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{error}</AppText> : null}
      </GuideScrollView>
      {canSave && !editingName && <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, spacing[4]) }]}>
        <GuideAnchor id="setup-save" /><Button disabled={disabled} loading={saving} onPress={() => void save()} size="lg">保存修改</Button>
      </View>}
      <StudyPreferencesSheet visible={!!goalOwner && goalOwner === accountId} profile={profile} accountId={accountId} onClose={() => setGoalOwner(undefined)} />
      <BottomSheet accessibilityLabel="修改昵称" keyboard visible={editingName} onClose={closeNameEditor}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <AppText variant="sectionTitle">修改昵称</AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="取消修改昵称" disabled={saving} hitSlop={6} onPress={closeNameEditor} style={styles.closeBtn}>
              <X color={colors.mutedForeground} size={16} />
            </Pressable>
          </View>
          <View style={[styles.sheetField, nameFocused && styles.sheetFieldFocused]}>
            <AppText style={styles.sheetFieldLabel}>新昵称</AppText>
            <TextInput accessibilityLabel="编辑昵称" autoFocus editable={!disabled} maxLength={48} placeholderTextColor={colors.tertiary} returnKeyType="done"
              onBlur={() => setNameFocused(false)} onFocus={() => setNameFocused(true)}
              onSubmitEditing={() => setEditingName(false)} style={styles.nickname} value={draft.displayName} placeholder="请输入昵称"
              onChangeText={displayName => { edited.current.add('displayName'); setDraft(current => ({ ...current, displayName })); setError(''); }} />
          </View>
          <AppText style={styles.hint}>昵称将用于个人资料展示与飞猪教学空间。</AppText>
          {!!error && <AppText accessibilityRole="alert" color={colors.destructive} variant="caption">{error}</AppText>}
          <Button disabled={disabled || !canSave} loading={saving} onPress={() => void save()} size="lg">保存昵称</Button>
        </View>
      </BottomSheet>
    </Screen>
  );
}
const styles = StyleSheet.create({
  screen: { paddingHorizontal: 0 },
  form: { gap: 16, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 48, width: '100%', maxWidth: 696, alignSelf: 'center' },
  hero: { alignItems: 'center', gap: 6, paddingTop: 8, paddingBottom: 4 },
  name: { marginTop: 4, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.44, textAlign: 'center' },
  accountId: { fontSize: 12.5, lineHeight: 17, textAlign: 'center', color: '#6e6e73', borderRadius: 99, overflow: 'hidden', backgroundColor: 'rgba(118,118,128,0.10)', paddingVertical: 3, paddingHorizontal: 10, fontVariant: ['tabular-nums'] },
  group: { gap: 8 },
  groupTitle: { fontSize: 13, lineHeight: 18, color: '#6e6e73', marginLeft: 14, fontWeight: '500' },
  surface: { backgroundColor: '#fff', borderRadius: 20, overflow: 'hidden' },
  row: { minHeight: 52, alignItems: 'center', flexDirection: 'row', gap: 8, paddingVertical: 12, paddingLeft: 16, paddingRight: 14 },
  rowPressed: { backgroundColor: 'rgba(60,60,67,0.05)' },
  divider: { position: 'absolute', top: 0, left: 16, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(60,60,67,0.12)' },
  label: { flexGrow: 1, fontSize: 16, lineHeight: 21, fontWeight: '500' },
  value: { flexShrink: 1, fontSize: 14, color: '#6e6e73', fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12.5, lineHeight: 17, color: '#6e6e73' },
  dock: { width:'100%', alignSelf:'center', maxWidth:696, paddingHorizontal: 18, paddingTop: 12 },
  sheet: { gap: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(118,118,128,0.12)', alignItems: 'center', justifyContent: 'center' },
  sheetField: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderColor: 'rgba(60, 60, 67, 0.16)', borderRadius: radii.md, borderWidth: 1, gap: 12, paddingHorizontal: 14 },
  sheetFieldFocused: { borderColor: colors.primary },
  sheetFieldLabel: { fontSize: 13.5, lineHeight: 18, color: colors.mutedForeground, fontWeight: '500' },
  nickname: { ...Platform.select({ web: { outlineWidth: 0, outlineStyle: 'solid' as const } }), flex: 1, minHeight: 48, textAlign: 'right', color: colors.foreground, fontFamily: fonts.sansRegular, fontSize: 15.5 },
});
