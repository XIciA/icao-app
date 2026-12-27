import type { Href } from 'expo-router';
import { Alert, Platform } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { useLoginEntry } from '@/features/auth/use-login-entry';
import { trackProductClick } from '@/platform/product-clicks.native';
import { type Resource, entryPath } from './catalog';
import { openWebpage } from './webpage';

export function useOpenResource() {
  const router = useAppRouter();
  const login = useLoginEntry();
  return (item:Resource,radio=false) => {
    const context = { video:'scenes900',listen:'atc-listen',read:'close-reading',opi:'hotspot',article:'resources',promo:item.id==='guide'?'app-guide':item.id==='christmas'?'christmas':'courses' }[item.kind];
    trackProductClick('feature_open',context);
    if (item.kind === 'promo' || item.kind === 'article' || item.kind === 'opi') {
      if(item.kind==='promo'&&item.package) {
        const asset=new URL(item.package);
        const file=asset.pathname.split('/').pop();
        if(!file||!/^[a-f0-9]{64}\.zip$/.test(file))return;
        const base=Platform.OS==='web'?window.location.origin:'https://readyoufife.com';
        const address=base+'/app-guide/activity.html?file='+file+(asset.host==='test-api.readyoufife.com'?'&test=1':'');
        if(Platform.OS==='web') window.location.assign(address);
        else void openWebpage(address).catch(()=>Alert.alert('活动暂时无法打开'));
        return;
      }
      if (item.href === '/content/courses') return router.push(item.href);
      if (item.href) {
        void openWebpage(item.href).catch(()=>Alert.alert('网页暂时无法打开','请稍后重试。'));
        return;
      }
      return router.push(('/discovery-article?id='+encodeURIComponent(item.id)) as Href);
    }
    login(entryPath(item.id)+(radio?'&radio=1':''));
  };
}
