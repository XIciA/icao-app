import { useCallback, useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { AppText, Screen } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { Artwork } from '@/components/visual/Artwork';
import { PhotoShade } from '@/components/visual/PhotoShade';
import { useProfile } from '@/features/account/profile-store.native';
import { ProfileAvatar } from '@/features/account/ProfileAvatar';
import { useAuth } from '@/features/auth/AuthProvider';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { useDiscoveryCatalog, type Resource } from '@/features/discovery-next/catalog';
import { useOpenResource } from '@/features/discovery-next/navigation';
import { OpiRail, ResourceSection } from '@/features/discovery-next/Sections';
import { useFocusEffect } from '@react-navigation/native';
import { Image } from 'expo-image';
import { trackProductClick } from '@/platform/product-clicks.native';
import { colors } from '@/theme';

const white = '#FFFFFF';
const pressed = ({ pressed }: {pressed: boolean}) => pressed && s.pressed;

function Posters({ items }: { items: Resource[] }) {
  const { width } = useWindowDimensions();
  const wide=width>=990 && items.length<=3;
  const cardWidth = Math.min(width * 0.88, 354);
  const [index, setIndex] = useState(0);
  const rail = useRef<ScrollView>(null);
  const open=useOpenResource();
  if(!items.length) return null;
  const cards=items.map(item=>{
    const {id,title,cover}=item;
    const kicker=item.subtitle||'活动';
    const cta=id==='guide'?'打开指南':id==='christmas'?'打开礼物':'了解更多';
    return <Pressable key={id} accessibilityRole="button" accessibilityLabel={kicker+'，'+title} onPress={()=>open(item)}
      style={state => [s.poster, wide ? s.widePoster : { width: cardWidth }, pressed(state)]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
         {cover||id==='christmas'? <Image source={cover||'https://readyoufife.com/app-guide/christmas-cover.svg'} contentFit="cover" style={s.fillImage}/>:
          <Artwork id={id==='guide'?'promo-guide':'promo-feizhu'} style={s.fillImage} />}
        <PhotoShade tone="poster" />
      </View>
      <AppText style={s.kicker}>{kicker}</AppText>
      <AppText style={s.headline} numberOfLines={2}>{title}</AppText>
      <View style={s.cta}><AppText variant="caption" color={white} style={s.semibold}>{cta}</AppText><ChevronRight size={14} color={white} /></View>
    </Pressable>;});
  if (wide) return <View style={s.columns}>{cards}</View>;
  return <View>
    <ScrollView horizontal ref={rail} showsHorizontalScrollIndicator={false} decelerationRate="fast"
      snapToInterval={cardWidth + 12} style={s.rail} contentContainerStyle={s.strip}
      onScroll={e => setIndex(Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.x / (cardWidth + 12)))))}
      scrollEventThrottle={64}>{cards}</ScrollView>
    <View style={s.dots}>{items.map((item, i) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={'切换到' + item.title}
      accessibilityState={{ selected: index === i }} hitSlop={6} style={[s.dot, index === i && s.active]}
      onPress={() => rail.current?.scrollTo({ x: i * (cardWidth + 12), animated: true })} />)}</View>
  </View>;
}

export function DiscoverHomeScreen() {
  const login = useLoginEntry();
  const profile = useProfile();
  const auth = useAuth();
  const { catalog, refresh, refreshing, failed, loaded }=useDiscoveryCatalog();
  const [attempt,setAttempt]=useState(0);
  const reload=()=>{setAttempt(v=>v+1);void refresh();};
  useFocusEffect(useCallback(()=>{trackProductClick('feature_open','discover');},[]));
  return <Screen bottomInset scroll contentStyle={s.page} scrollProps={{refreshControl:<RefreshControl refreshing={refreshing} onRefresh={reload}/>}}>
    <View style={[s.row, s.header]}>
      <AppText variant="pageTitle">发现</AppText>
      <Pressable accessibilityLabel="个人资料" accessibilityRole="button" onPress={() => login('/account/profile')}>
        <ProfileAvatar size={36} uri={auth.canAccessApp ? profile.avatarUri : null} name={auth.canAccessApp ? profile.displayName : undefined} />
      </Pressable>
    </View>
    <View style={s.flow}>
      {failed && <Pressable onPress={reload} accessibilityRole="button"><AppText variant="caption" color={colors.primary}>内容暂未更新，点此重试</AppText></Pressable>}
      {catalog.sections.map(section=>section.kind==='promo'?<Posters key={section.id} items={section.items}/>:
        section.kind==='opi'&&section.source==='hotspots'?<OpiRail key={section.id} section={section} attempt={attempt}/>:
          <ResourceSection key={section.id} section={section} loading={!loaded}/>)}
    </View>
  </Screen>;
}

const s = StyleSheet.create({
  page: { width: '100%', alignSelf: 'center', maxWidth: 1176, paddingTop: 10, paddingHorizontal: 18, paddingBottom: 180 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  header: { marginBottom: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  flex: { flex: 1 },
  flow: { gap: 28 }, block: { gap: 12 }, tight: { gap: 10 }, columns: { flexDirection: 'row', gap: 14 },
  image: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
  fillImage: { width: '100%', height: '100%' },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
  rail: { marginHorizontal: -18 }, strip: { paddingHorizontal: 18, gap: 12 },
  dots: { justifyContent: 'center', flexDirection: 'row', gap: 6, paddingTop: 10 },
  dot: { width: 6, height: 6, borderRadius: 4, backgroundColor: 'rgba(110,110,115,0.26)' },
  active: { width: 18, backgroundColor: colors.foreground },
  poster: { minHeight: 162, justifyContent: 'flex-end', alignItems: 'flex-start', paddingHorizontal: 20, paddingVertical: 18, gap: 5, borderRadius: 22, backgroundColor: '#203452', overflow: 'hidden' },
  widePoster: { flex: 1, minHeight: 188 },
  kicker: { fontSize: 11, lineHeight: 14, color: white, letterSpacing: 0.88, fontWeight: '700' },
  headline: { fontSize: 20, lineHeight: 25, letterSpacing: -0.4, fontWeight: '700', color: white },
  cta: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, height: 30, gap: 3, backgroundColor: '#FFFFFF33', borderRadius: 18, marginTop: 5 },
  semibold: { fontWeight: '600' },
});
