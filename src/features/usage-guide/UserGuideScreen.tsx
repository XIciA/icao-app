import { useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { Screen, Button, AppText } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { guideAddress, openWebpage } from '@/features/discovery-next/webpage';

export function UserGuideScreen() {
  const router = useAppRouter();
  const [error, setError] = useState(false);
  const started = useRef(false);
  const open = async () => {
    setError(false);
    try {
      if (Platform.OS === 'web') { window.location.replace('/app-guide/index.html'); return; }
      await openWebpage(guideAddress);
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/discover');
    } catch { setError(true); }
  };
  useEffect(() => {
    if (!started.current) { started.current=true; void open(); }
    // Open once for historical deep links. New banners go straight to the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Screen header={<TopBar title="使用指南" />}>
    <View style={{flex:1,alignItems:'center',justifyContent:'center',gap:14}}>
      <AppText>{error ? '暂时无法打开使用指南' : '正在打开使用指南…'}</AppText>
      {error && <Button onPress={open}>重试</Button>}
    </View>
  </Screen>;
}
