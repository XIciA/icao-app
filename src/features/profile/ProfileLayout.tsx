import { isWideLayout } from '@/components/platform/adaptive-layout';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLayoutDimensions } from '@/components/platform/useLayoutDimensions';
import { AppText, Screen } from '@/components/ui';
import { ChevronRight, type LucideIcon } from '@/components/ui/icons';
import { ServiceIcon } from '@/components/visual/ServiceIcon';

export function ProfileLayout({ identity, children }: { identity: ReactNode; children: ReactNode }) {
  const {width} = useLayoutDimensions();
  const wide = isWideLayout(width);
  return <Screen canvas="#ffffff" scroll bottomInset contentStyle={wide ? styles.wideContent : styles.content}>
    <View style={[styles.inner, wide && {maxWidth: Math.min(920,width*.88)}]}>
      <AppText variant="pageTitle" style={styles.title}>我的</AppText>
      <View style={[styles.layout,wide && styles.wide]}>
        <View style={[styles.column,wide && styles.left]}>{identity}</View>
        <View style={wide && styles.right}><View style={styles.list}>{children}</View></View>
      </View>
    </View>
  </Screen>;
}

export const profileTones = {
  blue: '#1b8bff', gold: '#f6ad2d', indigo: '#836bff', cyan: '#3cc4df', orange: '#ff9500', slate: '#98989d',
};

type ServiceRowProps = {
  icon: LucideIcon;
  tone: keyof typeof profileTones;
  label: string;
  detail?: string;
  unread?: boolean;
  onPress: () => void;
  first?: boolean;
};
export function ServiceRow({ icon, tone, label, detail, unread, onPress, first }: ServiceRowProps) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({pressed}) => [styles.row, pressed && styles.pressed]}>
    {!first && <View style={styles.divider} />}
    <ServiceIcon icon={icon} color={profileTones[tone]} size={28} />
    <AppText numberOfLines={1} style={styles.service}>{label}</AppText>
    {detail ? <AppText numberOfLines={1} style={styles.detail}>{detail}</AppText> : <View style={styles.spacer} />}
    {unread && <View accessibilityLabel={label === '反馈中心' ? '反馈有新回复' : '有未读教学动态'} style={[styles.dot, label !== '反馈中心' && {backgroundColor:'#ff9500'}]} />}
    <ChevronRight color="#c7c7cc" size={16} />
  </Pressable>;
}

const styles = StyleSheet.create({
  content:{paddingTop:10,paddingHorizontal:18,paddingBottom:172},
  wideContent:{paddingTop:20,paddingHorizontal:18,paddingBottom:172},
  inner:{alignSelf:'center',width:'100%'},
  title:{fontSize:34,lineHeight:40,fontWeight:'700',letterSpacing:-.85,marginBottom:16},
  layout:{gap:16},wide:{flexDirection:'row',gap:22},column:{gap:16},left:{flex:1.06,minWidth:0},right:{flex:.94,minWidth:0},
  list:{borderRadius:20,backgroundColor:'#f5f5f7',overflow:'hidden'},
  row:{flexDirection:'row',alignItems:'center',paddingHorizontal:16,paddingVertical:12,gap:13,minHeight:52},
  pressed:{backgroundColor:'rgba(60,60,67,.06)'},
  divider:{position:'absolute',left:57,right:0,height:StyleSheet.hairlineWidth,top:0,backgroundColor:'rgba(60,60,67,.12)'},
  service:{flexShrink:0,fontSize:16,lineHeight:21,letterSpacing:-.19},
  spacer:{flex:1},
  detail:{flex:1,minWidth:0,textAlign:'right',fontSize:14.5,lineHeight:19,color:'#8e8e93',fontVariant:['tabular-nums']},
  dot:{width:7,height:7,borderRadius:4,backgroundColor:'#007aff'},
});
