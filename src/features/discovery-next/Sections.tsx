import type { Href } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { AppText } from '@/components/ui';
import { artworkSources } from '@/components/visual/artwork-sources';
import { useResourceEditorial } from '@/features/editorial/use-editorial.native';
import { useDiscoveryBriefs } from '@/features/search/use-discovery-content';
import { trackProductClick } from '@/platform/product-clicks.native';
import { colors } from '@/theme';
import { type Resource, type Section, listPath } from './catalog';
import { useOpenResource } from './navigation';
import { DiscoveryCompactListRow, DiscoveryMediaCard, DiscoveryMediaRail, DiscoveryOpiCard, formatReaderTime, formatReadMeta, formatOpiDate } from './ui';

export function OpiRail({section,attempt,list=false}:{section:Section;attempt:number;list?:boolean}) {
  const router=useAppRouter();
  const open=useOpenResource();
  const briefs=useDiscoveryBriefs(undefined,attempt);
  const extras=section.items;
  const count=briefs.length+extras.length;
  const cards=[
    ...(list?extras:extras.slice(0,6)).map(item=><DiscoveryOpiCard key={'link-'+item.id}
      date={item.subtitle||section.title} primaryTopic={item.title} centers={[]} cover={item.cover}
      layout={list?'list':'rail'} secondaryTopics={item.intro} onPress={()=>open(item)}/>),
    ...(list?briefs:briefs.slice(0,6)).map(brief=><DiscoveryOpiCard key={brief.id} layout={list?'list':'rail'} centers={brief.centers}
      date={formatOpiDate(brief.date)} primaryTopic={brief.topics[0]?.topicTitle||brief.title}
      secondaryTopics={brief.topics.slice(1,3).map(t=>t.topicTitle).join(' · ')}
      topicsCount={brief.topics.length} questionsCount={brief.topics.reduce((total,t)=>total+t.cardIds.length,0)}
      onPress={()=>router.push({pathname:'/content/hotspot/[briefId]',params:{briefId:brief.id}})}/>),
  ];
  if(list) return <View>{cards}</View>;
  return <DiscoveryMediaRail title={section.title} railKind="opi" countLabel={count?'共 '+count+' 期':undefined}
    onHeaderPress={()=>{trackProductClick('feature_open','hotspot');router.push(extras.length?listPath(section.id) as Href:'/content/hotspot');}}
    isEmpty={!count} emptyState={{title:'查看历期热点',icon:'radar'}}>{cards}</DiscoveryMediaRail>;
}

function itemProps(item:Resource) {
  const time=item.duration?formatReaderTime(item.duration):undefined;
  return { title:item.title, cover:item.cover,
    durationPill:item.kind==='video'?time:undefined,
    fallbackIcon: item.kind==='video'?'play' as const:item.kind==='read'?'book-open' as const:item.kind==='listen'?'headphones' as const:'file-text' as const,
    meta:item.kind==='read'?formatReadMeta({source:item.source,durationSec:item.duration}):
      item.kind==='listen'?[item.subtitle,'原声',time].filter(Boolean).join(' · '):item.subtitle };
}

export function ResourceSection({section,list=false,loading=false,failed=false,radio=false}:{section:Section;list?:boolean;loading?:boolean;failed?:boolean;radio?:boolean}) {
  const router=useAppRouter();
  const open=useOpenResource();
  if(section.kind==='opi'&&section.source==='hotspots')return <OpiRail section={section} attempt={0} list={list}/>;
  const content=(list?section.items:section.items.slice(0,6)).map((item,index)=>list?
    <DiscoveryCompactListRow key={item.id} {...itemProps(item)} showTopDivider={index>0} onPress={()=>open(item,radio)}/>:
    <DiscoveryMediaCard key={item.id} {...itemProps(item)} onPress={()=>open(item,radio)}/>);
  if(section.source==='resources') return <Editorial section={section} list={list}>{content}</Editorial>;
  const empty=failed?'网络暂不可用，下拉重试':loading?'正在加载…':'即将上线';
  if(list) return <View>{content.length?content:<AppText>{empty}</AppText>}</View>;
  return <DiscoveryMediaRail title={section.title} countLabel={section.items.length?'共 '+section.items.length:undefined}
    onHeaderPress={()=>router.push(listPath(section.id) as Href)} isEmpty={!content.length}
    emptyState={{title:empty,icon:section.kind==='video'?'play':section.kind==='read'?'book-open':'headphones'}}>{content}</DiscoveryMediaRail>;
}

function Editorial({section,list,children}:{section:Section;list:boolean;children:React.ReactNode}) {
  const state=useResourceEditorial(list?Infinity:6);
  const router=useAppRouter();
  const items=state.status==='ready'?state.value:[];
  const count=section.items.length+items.length;
  const cards=(list?items:items.slice(0,6)).map((item,index)=>{
    const props={title:item.title,meta:item.badge,cover:artworkSources['article-'+item.slug]??item.coverUrl,
      onPress:()=>{trackProductClick('feature_open','resources');router.push({pathname:'/content/resources/[articleSlug]',params:{articleSlug:item.slug}});}};
    return list?<DiscoveryCompactListRow key={item.slug} {...props} showTopDivider={!!index||!!section.items.length}/>:
      <DiscoveryMediaCard key={item.slug} {...props} variant="editorial" summary={item.summary}/>;
  });
  const retry=state.status==='error'?<Pressable onPress={state.retry}><AppText color={colors.primary}>重试加载文章</AppText></Pressable>:null;
  if(list) return <View>{children}{cards}{retry}</View>;
  return <View><DiscoveryMediaRail title={section.title} countLabel={'共 '+count+' 篇'} railKind="editorial"
    onHeaderPress={()=>router.push(listPath(section.id) as Href)} isEmpty={!count}
    emptyState={{title:state.status==='loading'?'正在加载…':state.status==='error'?'文章暂时无法加载':'暂无文章'}}>{children}{cards}</DiscoveryMediaRail>{retry}</View>;
}
