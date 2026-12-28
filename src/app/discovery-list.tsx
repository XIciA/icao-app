import { useLocalSearchParams } from 'expo-router';
import { RefreshControl } from 'react-native';
import { Screen, AppText } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { useDiscoveryCatalog } from '@/features/discovery-next/catalog';
import { ResourceSection } from '@/features/discovery-next/Sections';

export default function DiscoveryList() {
  const {id,radio}=useLocalSearchParams<{id:string;radio?:string}>();
  const {catalog,refresh,refreshing,loaded,failed}=useDiscoveryCatalog();
  const section=catalog.sections.find(s=>s.id===id);
  return <Screen scroll bottomInset header={<TopBar title={section?.title||'发现'}/>}
    contentStyle={{width:'100%',maxWidth:820,alignSelf:'center',padding:18,paddingBottom:110}}
    scrollProps={{refreshControl:<RefreshControl refreshing={refreshing} onRefresh={refresh}/>}}>
    {section?<ResourceSection section={section} list loading={!loaded} failed={failed} radio={radio==='1'}/>:<AppText>{failed?'网络暂不可用，下拉重试':loaded?'栏目已调整，请返回发现页。':'正在加载…'}</AppText>}
  </Screen>;
}
