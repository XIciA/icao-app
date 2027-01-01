import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { DiscoveryCoverImage } from './ui/DiscoveryCoverImage';
import { TopBar } from '@/components/navigation/TopBar';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { Screen, AppText, Button } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { readDiscoveryDownload } from '@/features/question-bank/downloads/discovery-offline';
import { useDiscoveryCatalog, loadResource, type Detail, type Section } from './catalog';
import { Reader } from './Reader';
import { SceneVideo } from './SceneVideo';

export function Item({article=false}:{article?:boolean}) {
  const {id,radio,fromRadio}=useLocalSearchParams<{id:string;radio?:string;fromRadio?:string}>();
  const time=Number(fromRadio);
  const initialPosition=Number.isFinite(time)&&time>=0 ? time : undefined;
  const {catalog}=useDiscoveryCatalog();
  const auth=useAuth();
  const account=auth.canAccessApp ? auth.account?.accountId : undefined;
  const section=catalog.sections.find(s=>s.items.some(item=>item.id===id));
  // A new item or account gets a fresh retry state and immediately loses the
  // previous reader/player, even before the new offline check has settled.
  return <ItemContent key={JSON.stringify([id,article,account,initialPosition])} id={id} radio={radio} initialPosition={initialPosition}
    article={article} account={account} section={section}/>;
}

function usable(item:Detail|undefined,id:string,article:boolean):item is Detail {
  if (!item || item.id!==id) return false;
  if (article) return item.kind==='article' && typeof item.body==='string' && !!item.body.trim();
  return typeof item.media==='string' && !!item.media && (item.kind==='video' ||
    ((item.kind==='read'||item.kind==='listen') && Array.isArray(item.lines) && !!item.lines.length));
}

function ItemContent({id,radio,account,article,section,initialPosition}:{
  id:string; radio?:string; account?:string; article:boolean; section?:Section; initialPosition?:number;
}) {
  const router=useAppRouter();
  // Videos are stream-only. Use the known route kind once so an unrelated
  // catalog refresh cannot restart the reader's current load.
  const [checkLocal]=useState(!!account && section?.kind!=='video');
  const [revision,setRevision]=useState(0);
  const [state,setState]=useState<{revision:number;item?:Detail}>();
  const items=section?.items??[];
  const index=items.findIndex(item=>item.id===id);
  const next=index>=0?items[index+1]:undefined;
  const inRadio=radio==='1'||radio==='next';
  const select=(value:string)=>router.setParams({id:value});
  const retry=()=>setRevision(v=>v+1);
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const open=async()=>{
      if (checkLocal && revision===0) {
        // The native reader verifies the owner and resolves files for this
        // installation. Local URIs never pass through the remote URL parser.
        const local=await readDiscoveryDownload(id,account).catch(()=>undefined);
        if (signal.aborted) return;
        if (usable(local,id,article)) return local;
      }
      return loadResource(id,{forceRefresh:revision>0,signal});
    };
    void open().then(item=>{
      if(!signal.aborted)setState({revision,item:usable(item,id,article)?item:undefined});
    }).catch(()=>{if(!signal.aborted)setState({revision});});
    return ()=>controller.abort();
  },[revision,id,article,checkLocal,account]);
  const item=state?.revision===revision?state.item:undefined;
  if(!item) return <Screen header={<TopBar title={section?.title??'发现'}/>}>
    <View style={{flex:1,gap:14,justifyContent:'center',alignItems:'center'}}>
      {state?.revision===revision?<><AppText>内容暂时无法打开，可能已下架或网络不可用。</AppText><Button onPress={retry}>重新加载</Button></>:<AppText>正在加载…</AppText>}
    </View></Screen>;
  if(article) return <Screen scroll bottomInset header={<TopBar title={section?.title??'文章'}/>} contentStyle={{maxWidth:760,width:'100%',alignSelf:'center',gap:16,padding:20,paddingBottom:80}}>
    {!!item.cover&&<DiscoveryCoverImage source={item.cover} fallbackIcon="file-text" borderRadius={16} showHairlineBorder={false} style={{width:'100%',aspectRatio:16/9}}/>}
    <AppText variant="pageTitle">{item.title}</AppText>
    {!!item.subtitle&&<AppText variant="caption">{item.subtitle}</AppText>}
    {item.body?.split(/\n{2,}/).map((p,i)=><AppText key={i} selectable style={{fontSize:17,lineHeight:29}}>{p}</AppText>)}
    {!!item.source&&<AppText variant="caption">{item.source}</AppText>}
  </Screen>;
  if(item.kind==='video') return <SceneVideo key={revision} item={item} items={items} onSelect={select}
    refreshMedia={async signal=>{
      const fresh=await loadResource(id,{forceRefresh:true,signal});
      return fresh?.id===id&&fresh.kind==='video'?fresh.media:undefined;
    }}
    onBack={()=>router.canGoBack()?router.back():router.replace('/(tabs)/discover')}/>;
  return <Reader key={revision} item={item} lines={item.lines!} refresh={retry} initialPosition={initialPosition} autoStart={inRadio&&initialPosition===undefined} resumeOnStart={radio!=='next'}
    onFinish={inRadio&&next?()=>router.setParams({id:next.id,radio:'next'}):undefined}/>;
}
