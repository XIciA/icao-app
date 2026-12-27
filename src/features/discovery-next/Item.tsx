import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { Screen, AppText, Button } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { useDiscoveryCatalog, loadResource, type Detail } from './catalog';
import { Reader } from './Reader';
import { SceneVideo } from './SceneVideo';

export function Item({article=false}:{article?:boolean}) {
  const {id,radio}=useLocalSearchParams<{id:string;radio?:string}>();
  const router=useAppRouter();
  const {catalog}=useDiscoveryCatalog();
  const account=useAuth().account?.accountId;
  const [revision,setRevision]=useState(0);
  const [state,setState]=useState<{key:string;item?:Detail}>();
  const key=[id,account,revision].join(':');
  const section=catalog.sections.find(s=>s.items.some(item=>item.id===id));
  const items=section?.items??[];
  const index=items.findIndex(item=>item.id===id);
  const next=index>=0?items[index+1]:undefined;
  const inRadio=radio==='1'||radio==='next';
  const select=(value:string)=>router.setParams({id:value});
  const retry=()=>setRevision(v=>v+1);
  useEffect(()=>{
    let current=true;
    void loadResource(id).then(item=>{
      if(!current)return;
      const valid=article?item.kind==='article':!!item.media&&(item.kind==='video'||(['read','listen'].includes(item.kind)&&item.lines?.length));
      setState({key,item:valid?item:undefined});
    }).catch(()=>{if(current)setState({key});});
    return ()=>{current=false;};
  },[key,id,article]);
  const item=state?.key===key?state.item:undefined;
  if(!item) return <Screen header={<TopBar title={section?.title??'发现'}/>}>
    <View style={{flex:1,gap:14,justifyContent:'center',alignItems:'center'}}>
      {state?.key===key?<><AppText>内容暂时无法打开，可能已下架或网络不可用。</AppText><Button onPress={retry}>重新加载</Button></>:<AppText>正在加载…</AppText>}
    </View></Screen>;
  if(article) return <Screen scroll bottomInset header={<TopBar title={section?.title??'文章'}/>} contentStyle={{maxWidth:760,width:'100%',alignSelf:'center',gap:16,padding:20,paddingBottom:80}}>
    {!!item.cover&&<Image source={item.cover} style={{width:'100%',aspectRatio:16/9,borderRadius:16}}/>}
    <AppText variant="pageTitle">{item.title}</AppText>
    {!!item.subtitle&&<AppText variant="caption">{item.subtitle}</AppText>}
    {item.body?.split(/\n{2,}/).map((p,i)=><AppText key={i} selectable style={{fontSize:17,lineHeight:29}}>{p}</AppText>)}
    {!!item.source&&<AppText variant="caption">{item.source}</AppText>}
  </Screen>;
  if(item.kind==='video') return <SceneVideo key={key} item={item} items={items} onSelect={select}
    onBack={()=>router.canGoBack()?router.back():router.replace('/(tabs)/discover')}/>;
  return <Reader key={key} item={item} lines={item.lines!} refresh={retry} autoStart={inRadio} resumeOnStart={radio!=='next'}
    onFinish={inRadio&&next?()=>router.setParams({id:next.id,radio:'next'}):undefined}/>;
}
