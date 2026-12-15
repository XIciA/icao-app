import { useLocalBack } from '@/components/navigation/useLocalBack';
import { GUIDE_FLOWS } from '@/features/usage-guide/guide-flows';
import { GuideAnchor, useGuide, useGuideAvailability, useGuideConfirmation } from '@/features/usage-guide/GuideBindings';
import { generateSentencesPdf } from './pdf-generator';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Switch } from '@/components/ui/Switch';
import { Check, ChevronRight, ListChecks, Tags } from '@/components/ui/icons';
import { AppText, BottomSheet, Button, Screen } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { RecordIcon } from '@/components/visual/ServiceIcon';
import { GuideScrollView } from '@/features/usage-guide/GuideScrollView';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '@/theme';
import { captureLearningWriteContext, assertLearningWriteContext } from '@/features/sync/learning-sync.native';
import { questionBankRepository } from '../data/repository.native';
import { contentReleaseOf } from '../data/content-version.native';
import { readAnnotationStore } from '../annotations/annotation-store.native';
import { questionBankCardTargetKey } from '../annotations/card-index.native';
import type { QuestionBankAnnotationStore } from '../annotations/types';
import { sqliteLearningStore } from '../platform/learning-store.native';
import type { QuestionBankDataset } from '../types';
import { exportGroupTitle, exportSceneChoices, scopedExportCards, selectedSentences, type ExportBrowseMode, type ExportOptions, type ExportSentence } from './export-model';
import { exportFontBytes, storePdf, previewPdf, sharePdf, releasePdf } from './pdf-platform';
import { annotationToneColors } from '../annotations/colors';
import { SENTENCE_SCENARIOS } from '../lib/sentence-scenarios';
const defaults:ExportOptions={levels:[],filter:'all',tagIds:[],translation:true,highlights:true,tags:true,notes:true};
export function SentenceExportScreen({dataset,onBack,initialBrowseMode='level'}:{dataset:QuestionBankDataset;onBack:()=>void;initialBrowseMode?:ExportBrowseMode}) {
  const insets = useSafeAreaInsets();
  const [picker,setPicker]=useState<'levels'|'filter'>();
  const [separateAnnotations, setSeparateAnnotations] = useState(false);
  const beforeTags = useRef<ExportOptions['filter']>('all');
  const guide = useGuide();
  const offer = guide?.offer;
  useEffect(() => { offer?.('export', (GUIDE_FLOWS.export ?? []).filter(step => step.id !== 'export-open').map(step => step.id)); }, [offer]);
  const [data,setData]=useState<{rows:ExportSentence[];annotations:QuestionBankAnnotationStore}>();const [attempt,setAttempt]=useState(0);
  const [options,setOptions]=useState<ExportOptions>({...defaults,browseMode:initialBrowseMode,scenes:SENTENCE_SCENARIOS.map(s=>s.id),levels:dataset.categories.map(c=>c.name)});
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);const [output,setOutput]=useState<{uri:string;pages:number;count:number;size:number;samples:ExportSentence[]}>();
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    setLongWait(false);
    if (!busy || output) return;
    const timer = setTimeout(() => setLongWait(true), 10_000);
    return () => clearTimeout(timer);
  }, [busy, output]);
  const outputUri=useRef<string | undefined>(undefined);const active=useRef(true);const context=useRef(captureLearningWriteContext()).current;
  useEffect(()=>{active.current=true;return()=>{active.current=false;if(outputUri.current)releasePdf(outputUri.current);};},[]);
  useEffect(()=>{let current=true;setError('');setData(undefined);
    void (async()=>{const annotations=await readAnnotationStore();const rows:ExportSentence[]=[];
      for(const category of dataset.categories) for(const summary of category.topics){
        // Export has no membership gate. Source content retains the existing access policy.
        const topic=summary.access?.availableCardCount===0?summary:await questionBankRepository.getTopic('sentences900',category.id,summary.id,contentReleaseOf(dataset))??summary;
        const states=await sqliteLearningStore.getTopicStates(topic);
        for(const card of scopedExportCards(summary,topic))rows.push({level:category.name,card,learned:Boolean(states[card.id]?.visited),annotation:annotations.entries[questionBankCardTargetKey({bankId:'sentences900',categoryId:category.id,topicId:topic.id,cardId:card.id})]});
      }
      assertLearningWriteContext(context);if(current)setData({rows,annotations});
    })().catch(()=>{if(current)setError('资料读取失败，已有记录未被修改，请重试。');});return()=>{current=false;};
  },[attempt,context,dataset]);
  const generating = useRef(false);
  const generationAbort = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => generationAbort.current?.abort(), []);
  const count=data?selectedSentences(data.rows,options).length:0;
  const sceneMode = options.browseMode === 'scene';
  const choices = sceneMode ? exportSceneChoices(data?.rows ?? []).map(s=>({id:s.id,label:s.name})) : dataset.categories.filter(c=>data?.rows.some(row=>row.level===c.name)).map(c=>({id:c.name,label:c.name}));
  const selectedIds = sceneMode ? options.scenes ?? [] : options.levels;
  const rangeLabel = choices.length > 0 && choices.every(c=>selectedIds.includes(c.id)) ? (sceneMode ? '全部场景' : '全部等级') : choices.filter(c=>selectedIds.includes(c.id)).map(c=>c.label).join('、') || '未选择';
  const hasRange = choices.some(c=>selectedIds.includes(c.id));
  useGuideConfirmation('export-levels', !!data && hasRange);
  useGuideConfirmation('export-scope', !!data && count > 0);
  useGuideAvailability('export', error ? '导出暂未成功，请在页面重试，也可以跳过教学。已有学习记录会保留。' : data && !count ? '当前条件没有可导出的句子，请调整范围或筛选，也可以跳过教学。' : undefined);
  function setRange(ids:string[]){setOptions(current=>({...current,[sceneMode?'scenes':'levels']:ids}));}
  function toggleLevel(id:string){setRange(selectedIds.includes(id)?selectedIds.filter(value=>value!==id):[...selectedIds,id]);}
  function cancelGeneration() {
    const controller = generationAbort.current;
    if (!controller || !generating.current) return;
    controller.abort();
    generationAbort.current = undefined;
    generating.current = false;
    setBusy(false);
    setError('');
  }
  async function generate() {
    if (!data || !count || busy || generating.current) return;
    const controller = new AbortController();
    generationAbort.current = controller;
    generating.current = true;
    setBusy(true); setError('');
    const current = () => active.current && !controller.signal.aborted && generationAbort.current === controller;
    try {
      assertLearningWriteContext(context);
      const font = await exportFontBytes();
      if (!current()) return;
      const result = await generateSentencesPdf(data.rows, options, data.annotations, font, new Date(), { signal: controller.signal });
      if (!current()) return;
      assertLearningWriteContext(context);
      const uri = await storePdf(result.bytes);
      if (!current()) { releasePdf(uri); return; }
      try { assertLearningWriteContext(context); } catch (cause) { releasePdf(uri); throw cause; }
      outputUri.current = uri;
      const groups = new Set<string>();
      const samples = selectedSentences(data.rows, options).filter(row => {
        const group = exportGroupTitle(row, options);
        if (groups.has(group)) return false;
        groups.add(group);
        return true;
      });
      setOutput({ uri, pages:result.pageCount, count:result.sentenceCount, size:result.bytes.byteLength, samples });
      guide?.event('export-generate');
    } catch {
      if (current()) setError('PDF 生成失败，请重试。学习笔记和进度不会受到影响。');
    } finally {
      if (generationAbort.current === controller) {
        generating.current = false;
        if (active.current) setBusy(false);
      }
    }
  }
  async function open(action:()=>Promise<void>,message:string){if(busy)return;setBusy(true);setError('');try{assertLearningWriteContext(context);await action();}catch{if(active.current)setError(message);}finally{if(active.current)setBusy(false);}}
  const back = useLocalBack(true, ()=>{if(generating.current)cancelGeneration();else if(busy)return;if(output){setError('');releasePdf(output.uri);outputUri.current=undefined;setOutput(undefined);}else onBack();});
  const filters = {all:'全部句子',learned:'已学习句子',annotated:'有标注句子'};
  const tagLabels = data?.annotations.tagDefinitions.filter(tag => options.tagIds.includes(tag.id)).map(tag => tag.label).join('、') || '不限标签';
  function chooseTags(id?: string) {
    if (!options.tagIds.length) beforeTags.current = options.filter;
    const tagIds = !id ? [] : options.tagIds.includes(id)
      ? options.tagIds.filter(tag => tag !== id) : [...options.tagIds, id];
    setOptions(current => ({ ...current, tagIds, filter: tagIds.length ? 'annotated' : beforeTags.current }));
  }
  const pickerTitle = picker === 'levels' ? '选择句子范围' : '选择句子';
  const languages = ['中英对照', '仅中文', '仅英文'];
  const mode = options.chineseOnly ? 1 : options.translation ? 0 : 2;
  const splitAnnotations = separateAnnotations || options.chineseOnly || options.highlights !== options.tags;
  const rangeSubtitle = sceneMode ? '可按通话场景自由勾选' : choices.length > 0 && choices.length <= 3
    ? '可按 ' + choices.map(choice => choice.label.replace(/^(\d+)级$/, '$1 级')).join(' / ') + '自由勾选' : '可按等级自由勾选';
  return <Screen canvas="#f2f2f7" contentStyle={styles.screen} header={<TopBar style={styles.nav} title={output?'900 句 · PDF 预览':'导出 PDF 设置'} onBack={back}/>}>
    <GuideScrollView contentContainerStyle={[styles.content,{paddingBottom: Math.max(insets.bottom,36)}]}>
      {error?<View style={styles.section}><AppText color={colors.destructive}>{error}</AppText>{!data?<Button onPress={()=>setAttempt(v=>v+1)}>重新读取</Button>:null}</View>:null}
      {output ? <>
        <View style={styles.section}>
          <GuideAnchor id="export-result" />
          <AppText variant="sectionTitle">PDF 已生成</AppText>
          <AppText style={styles.caption}>{output.count} 句 · {output.pages} 页 · A4 · {output.size < 1024*1024 ? Math.ceil(output.size/1024)+' KB' : (output.size/1024/1024).toFixed(1)+' MB'}</AppText>
          <Button disabled={busy} style={styles.generate} onPress={()=>void open(()=>previewPdf(output.uri),'PDF 预览未能打开，请重试或选择保存。')}>预览 PDF</Button>
          <Button disabled={busy} variant="secondary" onPress={()=>void open(()=>sharePdf(output.uri),'未能打开保存或分享，请重试。')}>保存或分享 PDF</Button>
        </View>
        <AppText style={styles.heading}>文档预览</AppText>
        <View style={styles.section}>
          <AppText variant="cardTitle">听你五个 · 航空英语 900 句</AppText>
          <AppText style={styles.caption}>{languages[mode]} · 每组首句</AppText>
          {output.samples.map(row => <View style={styles.sample} key={row.card.id}>
            <AppText style={styles.level}>{exportGroupTitle(row,options)}</AppText>
            {!options.chineseOnly && <AppText style={styles.english}>{row.card.audioText}</AppText>}
            {options.translation && (row.card.audioTextZh || options.chineseOnly) && <AppText style={options.chineseOnly ? styles.english : styles.translated}>{row.card.audioTextZh?.trim() || '暂无中文翻译'}</AppText>}
          </View>)}
        </View>
      </> : <>
        <View style={styles.scopeHeading}>
          <AppText style={styles.caption}>导出范围与标签</AppText>
          <Pressable accessibilityRole="button" accessibilityLabel="选择句子" accessibilityValue={{text:filters[options.filter]}}
            disabled={busy} hitSlop={10} onPress={()=>setPicker('filter')} style={styles.filterAction}>
            <GuideAnchor id="export-scope" />
            <AppText style={styles.meta}>{filters[options.filter]}</AppText><ChevronRight size={14} color="#8e8e93" />
          </Pressable>
        </View>
        <View style={styles.list}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={()=>setPicker('levels')} style={styles.listRow}>
            <GuideAnchor id="export-levels" />
            <RecordIcon icon={ListChecks} color="#007aff" />
            <View style={styles.copy}><AppText style={styles.label}>选择句子范围</AppText>
              <AppText style={styles.meta}>{rangeSubtitle}</AppText></View>
            <AppText numberOfLines={1} style={styles.tail}>{rangeLabel}</AppText>
            <ChevronRight size={16} color="#c7c7cc" />
          </Pressable>
        </View>
        {!!data?.annotations.tagDefinitions.length && <View style={styles.card}>
          <View style={styles.tagHeading}>
            <RecordIcon icon={Tags} color="#b77610" />
            <AppText style={[styles.label,styles.copy]}>按标签筛选</AppText>
            <AppText numberOfLines={1} style={styles.tail}>{options.tagIds.length ? tagLabels : '不限'}</AppText>
          </View>
          <View style={styles.chips}>
            <TagChoice label="不限" selected={!options.tagIds.length} disabled={busy} onPress={() => chooseTags()} />
            {data.annotations.tagDefinitions.map(tag =>
              <TagChoice key={tag.id} label={tag.label} selected={options.tagIds.includes(tag.id)} disabled={busy}
                color={annotationToneColors[tag.color]} onPress={() => chooseTags(tag.id)} />)}
          </View>
        </View>}
        <AppText style={styles.heading}>分组与排版</AppText>
        <View style={styles.card}>
          <View style={styles.group}>
            <AppText style={styles.caption}>分组方式</AppText>
            <Choice labels={['按等级','按场景']} selected={sceneMode ? 1 : 0} disabled={busy}
              choose={index => setOptions(current => ({ ...current, browseMode: index ? 'scene' : 'level' }))} />
          </View>
          <View style={styles.groupDivider} />
          <View style={styles.group}>
            <GuideAnchor id="export-translation" />
            <AppText style={styles.caption}>排版语言</AppText>
            <Choice labels={languages} selected={mode} disabled={busy} choose={index => {
              setOptions(current => ({ ...current, chineseOnly: index === 1, translation: index !== 2 }));
              guide?.event('export-translation');
            }} />
          </View>
        </View>
        <AppText style={styles.heading}>附带个人标注</AppText>
        <View style={styles.list}>
          <GuideAnchor id="export-personal" />
          <View style={styles.listRow}>
            <AppText style={[styles.copy,styles.label]}>包含我的笔记</AppText>
            <Switch accessibilityLabel="包含我的笔记" disabled={busy} value={options.notes}
              onValueChange={notes => setOptions(current => ({...current, notes}))} />
          </View>
          <View style={styles.divider} />
          {splitAnnotations ? <>
            <View style={styles.listRow}>
              <AppText style={[styles.copy, styles.label, options.chineseOnly && styles.muted]}>包含高亮</AppText>
              <Switch accessibilityLabel="包含高亮" disabled={busy || options.chineseOnly} value={!options.chineseOnly && options.highlights}
                onValueChange={highlights => setOptions(current => ({...current, highlights}))} />
            </View>
            <View style={styles.divider} />
            <View style={styles.listRow}>
              <AppText style={[styles.copy, styles.label]}>包含标签</AppText>
              <Switch accessibilityLabel="包含标签" disabled={busy} value={options.tags}
                onValueChange={tags => setOptions(current => ({...current, tags}))} />
            </View>
          </> : <View style={styles.listRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="分别设置高亮与标签" hitSlop={8} disabled={busy}
              style={[styles.filterAction,styles.copy]} onPress={()=>setSeparateAnnotations(true)}>
              <AppText style={styles.label}>包含高亮与标签</AppText><ChevronRight size={14} color="#c7c7cc" />
            </Pressable>
            <Switch accessibilityLabel="包含高亮与标签" disabled={busy} value={options.tags}
              onValueChange={value => setOptions(current => ({...current, highlights:value, tags:value}))} />
          </View>}
        </View>
        {data && count === 0 && <AppText style={styles.caption}>没有符合条件的句子，请调整范围或筛选。</AppText>}
      </>}
      {!output && <View>
        <GuideAnchor id="export-generate" />
        {busy ? <View style={styles.exportProgress}>
          <View style={styles.exportStatus}>
            <ActivityIndicator accessible accessibilityRole="progressbar" accessibilityLabel="导出进度" size="small" color={colors.primary} />
            <AppText accessibilityLiveRegion="polite" style={styles.exportCopy} variant="caption">{longWait ? '导出时间可能稍长，请稍等' : '正在导出，请稍等'}</AppText>
          </View>
          <Button variant="ghost" onPress={cancelGeneration}>取消导出</Button>
        </View> : <Button disabled={!data||!count} onPress={()=>void generate()} style={styles.generate}>生成 PDF 文档</Button>}
      </View>}
    </GuideScrollView>
    <BottomSheet visible={!!picker} onClose={()=>setPicker(undefined)} accessibilityLabel={pickerTitle}>
      <View style={styles.section}><GuideAnchor id={picker==='levels'?'export-levels':'export-scope'} /><AppText variant="sectionTitle">{pickerTitle}</AppText>
        {picker==='levels'?<><Button variant="ghost" onPress={()=>setRange(choices.map(c=>c.id))}>全选</Button>{choices.map(c=><Option key={c.id} label={c.label} selected={selectedIds.includes(c.id)} onPress={()=>toggleLevel(c.id)}/>)}</>:null}
        {picker==='filter'?(['all','learned','annotated'] as const).map(filter=><Option key={filter} label={filters[filter]} selected={options.filter===filter} onPress={()=>{beforeTags.current=filter;setOptions(current=>({...current,filter,tagIds:[]}));setPicker(undefined);guide?.event('export-scope');}}/>):null}
        <Button variant="secondary" onPress={()=>{setPicker(undefined);if(picker==='levels' && hasRange)guide?.event('export-levels');if(picker==='filter' && count)guide?.event('export-scope');}}>完成</Button>
      </View>
    </BottomSheet>
  </Screen>;
}

function Choice({labels, selected, choose, disabled}: {labels:string[]; selected:number; choose:(index:number)=>void; disabled:boolean}) {
  return <View accessibilityRole="radiogroup" style={styles.choices}>{labels.map((label,index) =>
    <Pressable key={label} accessibilityRole="radio" disabled={disabled} accessibilityState={{checked:selected === index}}
      style={[styles.choice,selected===index && styles.checked]} onPress={()=>choose(index)}>
      <AppText style={styles.choiceText}>{label}</AppText>
    </Pressable>)}</View>;
}

function TagChoice({label, selected, disabled, color, onPress}: {
  label: string; selected: boolean; disabled: boolean; color?: string; onPress: () => void;
}) {
  return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:selected}} disabled={disabled}
    accessibilityLabel={color ? '按「' + label + '」标签筛选' : '不限标签'}
    style={[styles.chip, selected && styles.chipSelected]} onPress={onPress}>
    {color && <View style={[styles.dot, {backgroundColor:color}]} />}
    <AppText style={styles.chipLabel}>{label}</AppText>
    {selected && <Check color="#007aff" size={12} />}
  </Pressable>;
}

function Option({label,selected,onPress,guideId}:{label:string;selected:boolean;onPress:()=>void;guideId?:string}){return <Pressable accessibilityRole="checkbox" accessibilityState={{checked:selected}} onPress={onPress} style={styles.row}>{guideId ? <GuideAnchor id={guideId} /> : null}<AppText>{label}</AppText>{selected?<Check size={20} color={colors.primary}/>:<View style={{width:20}}/>}</Pressable>;}
const styles=StyleSheet.create({
  nav:{backgroundColor:'#f2f2f7'},
  scopeHeading:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginTop:4,marginBottom:-8,paddingHorizontal:14},
  filterAction:{flexDirection:'row',alignItems:'center',gap:3},
  muted:{color:'#8e8e93'},
  screen:{paddingHorizontal:0},content:{paddingHorizontal:18,paddingTop:8,gap:16,width:'100%',maxWidth:696,alignSelf:'center'},section:{gap:14,padding:18,borderRadius:22,backgroundColor:'#fff'},
  sample:{paddingTop:14,gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'rgba(60,60,67,.1)'},
  level:{alignSelf:'flex-start',fontWeight:'600',fontSize:12.5,lineHeight:18,backgroundColor:'rgba(0,122,255,.10)',color:'#0066d6',paddingHorizontal:9,paddingVertical:3,borderRadius:12},
  english:{fontSize:15.5,lineHeight:24.5},
  translated:{fontSize:13.5,lineHeight:20.5,color:'#6e6e73'},
  list:{boxShadow:'0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.022)',backgroundColor:'#fff',borderRadius:20,overflow:'hidden'},
  card:{boxShadow:'0 1px 2px rgba(15,23,42,.03), 0 6px 20px rgba(15,23,42,.024)',backgroundColor:'#fff',borderRadius:22,padding:18,gap:14},
  tagHeading:{flexDirection:'row',alignItems:'center',gap:10},
  chips:{flexDirection:'row',flexWrap:'wrap',gap:8},
  chip:{maxWidth:'100%',minHeight:32,paddingHorizontal:11,borderRadius:16,flexDirection:'row',alignItems:'center',gap:6,backgroundColor:'#f5f5f7',borderWidth:1,borderColor:'transparent'},
  chipSelected:{backgroundColor:'rgba(0,122,255,.10)',borderColor:'rgba(0,122,255,.36)'},
  chipLabel:{fontSize:13,lineHeight:18,fontWeight:'600',flexShrink:1},
  dot:{width:8,height:8,borderRadius:4},
  listRow:{flexDirection:'row',alignItems:'center',gap:12,minHeight:52,paddingHorizontal:15,paddingVertical:12},
  heading:{marginTop:4,marginBottom:-8,paddingHorizontal:14,color:'#6e6e73',fontSize:13,lineHeight:18,fontWeight:'500'},
  caption:{color:'#6e6e73',fontSize:13,lineHeight:18,fontWeight:'500'},
  copy:{flex:1,gap:2},
  divider:{height:StyleSheet.hairlineWidth,backgroundColor:'rgba(60,60,67,.12)',marginHorizontal:15},
  label:{fontSize:15.5,lineHeight:21,fontWeight:'500',letterSpacing:-0.18},
  meta:{fontSize:12.5,lineHeight:17,color:'#8e8e93'},
  tail:{fontSize:14,color:'#8e8e93',maxWidth:'40%'},
  group:{gap:8},
  groupDivider:{height:0.5,backgroundColor:'rgba(60,60,67,.12)'},
  choices:{gap:2,flexDirection:'row',backgroundColor:'rgba(118,118,128,.12)',borderRadius:12,padding:3},
  choice:{flex:1,minHeight:33,borderRadius:9,justifyContent:'center',alignItems:'center'},
  choiceText:{fontSize:13.5,fontWeight:'600',lineHeight:19},
  checked:{backgroundColor:'#fff',shadowColor:'#000',shadowOpacity:.08,shadowOffset:{width:0,height:1},shadowRadius:4},
  generate:{backgroundColor:'#007aff',borderColor:'#007aff',minHeight:48,borderRadius:14},
  exportStatus:{flex:1,flexDirection:'row',alignItems:'center',gap:spacing[2]},
  exportCopy:{flexShrink:1},
  exportProgress:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:44,gap:spacing[2]},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:spacing[3],paddingVertical:spacing[2],minHeight:44},
});
