import { Pressable, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import type { UserProfile } from '@/features/account/profile-model';
import { GuideAnchor } from '@/features/usage-guide/GuideBindings';
import { MembershipStatus } from './MembershipStatus.native';

export function ProfileIdentityCard({ profile, accountLabel, onOpenProfile, teachingRole, teacherSummary, onOpenTeaching }: {
  teacherSummary?: string;
  teachingRole?: 'student' | 'teacher';
  onOpenTeaching?: () => void;
  profile: UserProfile;
  accountLabel: string;
  onOpenProfile: () => void;
}) {
  const teacher = teachingRole === 'teacher';
  return <View style={styles.card}>
    <GuideAnchor id="setup-profile" />
    <Pressable accessibilityRole="button" accessibilityLabel={`查看个人资料，${profile.displayName}，${accountLabel}`}
      onPress={onOpenProfile} style={({pressed}) => [StyleSheet.absoluteFill, pressed && styles.pressed]} testID="profile-card-open" />
    <View pointerEvents="none"><ProfileAvatar size={54} uri={profile.avatarUri} name={profile.displayName} teacher={teacher} /></View>
    <View pointerEvents="box-none" style={styles.copy}>
      <AppText pointerEvents="none" numberOfLines={1} style={styles.name}>{profile.displayName}</AppText>
      <View pointerEvents="box-none" style={styles.badges}>
        {!teacher && <MembershipStatus pill inline />}
        {teachingRole && <>
          {!teacher && <AppText pointerEvents="none" color="rgba(60,60,67,.3)">·</AppText>}
          <Pressable accessibilityRole="button" hitSlop={5} accessibilityLabel={teacher ? '飞猪教师，进入课程' : '飞猪学员，进入课程'}
            onPress={(event) => { event.stopPropagation(); onOpenTeaching?.(); }}>
            <AppText style={styles.role} color={teacher ? '#1d7a36' : '#007aff'}>{teacher ? '飞猪教师' : '飞猪学员'}</AppText>
          </Pressable>
          {teacherSummary && <AppText pointerEvents="none" style={styles.role} color="#6e6e73">· {teacherSummary}</AppText>}
        </>}
      </View>
    </View>
    <View pointerEvents="none"><ChevronRight color="#c7c7cc" size={16} /></View>
  </View>;
}
const styles = StyleSheet.create({
  card:{flexDirection:'row',alignItems:'center',gap:14,borderRadius:20,backgroundColor:'#f5f5f7',paddingVertical:15,paddingLeft:18,paddingRight:16,overflow:'hidden'},
  name:{fontSize:20,fontWeight:'600',letterSpacing:-.44,lineHeight:25},
  copy:{flex:1,minWidth:0,gap:4},badges:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},
  role:{fontSize:13,fontWeight:'500',lineHeight:17,fontVariant:['tabular-nums']},pressed:{backgroundColor:'#ececef'},
});
