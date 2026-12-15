import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { useAppRouter } from '@/components/navigation/useAppRouter';
import { TopBar } from '@/components/navigation/TopBar';
import { AppText, Button, Screen } from '@/components/ui';
import { ChevronRight } from '@/components/ui/icons';
import { useAuth } from '@/features/auth/AuthProvider';
import { nativeCommerceEnvironmentSnapshot, subscribeNativeCommerceEnvironment } from '@/features/native-commercial-testflight/commerce-environment';
import { useStudyCatalog } from '@/features/question-bank/hooks/useStudyCatalog.native';
import { getLearningRecords, subscribeLearningRecords } from '@/features/question-bank/platform/learning-record-storage.native';
import { studyStatistics, type StatsRange } from './study-statistics';

type Stats = ReturnType<typeof studyStatistics>;
const minutes = (sec: number) => Math.round(sec / 60);
const hours = (sec: number) => (sec / 3600).toFixed(1);
const fmt = (sec: number, annual: boolean) => annual ? hours(sec) : String(minutes(sec));
const blue = '#007aff', sub = '#6e6e73', muted = '#8e8e93', line = 'rgba(60,60,67,.11)';
const periods = [['week', '周'], ['month', '月'], ['year', '年']] as const;

export function useStudyStatistics() {
  const auth = useAuth();
  const environment = useSyncExternalStore(subscribeNativeCommerceEnvironment, nativeCommerceEnvironmentSnapshot, nativeCommerceEnvironmentSnapshot);
  const owner = auth.accountReady && auth.account?.accountId ? `${auth.account.accountId}:${environment}` : '';
  const [result, setResult] = useState<{owner: string; stats?: Stats; failed?: boolean}>();
  const refreshRef = useRef<(() => void) | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (!owner) return;
    let active = true, seq = 0;
    const refresh = () => {
      const id = ++seq;
      void getLearningRecords().then(records => {
        if (active && id === seq) setResult({owner, stats: studyStatistics(records)});
      }).catch(() => {
        if (active && id === seq) setResult(old => ({ owner, stats: old?.owner === owner ? old.stats : undefined, failed: true }));
      });
    };
    refreshRef.current = refresh;
    refresh();
    const unsubscribe = subscribeLearningRecords(refresh);
    const resume = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    let timer: ReturnType<typeof setTimeout>;
    function nextDay() {
      const midnight = new Date();
      midnight.setHours(24,0,0,0);
      timer = setTimeout(() => { refresh(); nextDay(); }, Math.max(100, midnight.getTime() - Date.now()));
    }
    nextDay();
    return () => { active = false; refreshRef.current = undefined; clearTimeout(timer); unsubscribe(); resume.remove(); };
  }, [owner]));
  return { ...(result?.owner === owner ? result : undefined), retry: () => refreshRef.current?.() };
}

function Chart({ data, selected, onSelect }: { data: ReturnType<Stats['range']>; selected?: number; onSelect?: (i: number) => void }) {
  const compact = !onSelect;
  const { items, average, annual } = data;
  const max = Math.max(annual ? 3600 : 1800, ...items.map(item => item.seconds));
  const month = items.length === 30;
  return <View style={compact ? styles.mini : styles.full}>
    <View style={styles.axis}>
      <View style={[styles.plot, { height: compact ? 56 : 168 }]}>
        {!compact && <View style={[styles.rule, { bottom: '50%' }]} />}
        {items.map(({ key, full, seconds }, i) => {
          const active = i === (selected ?? items.length - 1);
          const bar = <View style={[styles.bar, {
            maxWidth: compact ? 9 : month ? 6 : annual ? 13 : 18,
            backgroundColor: seconds === 0 ? line : active ? blue : 'rgba(0,122,255,.23)',
            height: `${seconds ? Math.max(8, seconds * 100 / max) : 3}%`,
          }]} />;
          return onSelect ? <Pressable key={key} style={styles.col} accessibilityRole="button" accessibilityState={{selected: i === selected}} accessibilityLabel={`${full}，${fmt(seconds, annual)} ${annual ? '小时' : '分钟'}`} onPress={() => onSelect(i)}>{bar}</Pressable> :
            <View key={key} style={styles.col}>{bar}</View>;
        })}
        <View pointerEvents="none" style={[styles.rule, { bottom: `${Math.min(95, average * 100 / max)}%` }]}>
          <AppText style={[styles.tick, styles.average, !compact && styles.avgTag]}>{compact ? '均' : `均 ${fmt(average, annual)}${annual ? 'h' : 'm'}`}</AppText>
        </View>
      </View>
      {!compact && <View style={styles.ticks}>{[max,max/2,0].map(value => <AppText key={value} style={styles.tick}>{value ? `${fmt(value,annual)}${annual ? 'h' : 'm'}` : 0}</AppText>)}</View>}
    </View>
    <View style={[styles.labels, !compact && styles.labelInset]}>
      {items.map(({key,label,date}, i) => {
        const active = i === (selected ?? items.length - 1);
        if (month && i !== 29 && (i % 7 || i === 28)) return null;
        return <AppText key={key} style={[styles.tick, !month && styles.even, active && styles.active]}>
          {month ? i === 29 ? '今日' : `${date.getMonth()+1}/${date.getDate()}` : label}
        </AppText>;
      })}
    </View>
  </View>;
}

function Metric({ value, unit }: { value: string|number; unit: string }) {
  return <View style={styles.metric}><AppText style={styles.number}>{value}</AppText><AppText style={styles.unit}>{unit}</AppText></View>;
}

export function TodayWidget({ stats, failed, retry }: ReturnType<typeof useStudyStatistics>) {
  const router = useAppRouter();
  const week = stats?.range('week');
  const today = week?.items[6];
  return <Pressable accessibilityRole="button" style={({pressed}) => [styles.card, styles.today, pressed && styles.pressed]} onPress={() => failed ? retry() : router.push('/account/study-stats')}>
    <View style={styles.row}><AppText style={styles.eyebrow}>今日学习</AppText><ChevronRight color="#c7c7cc" size={15} /></View>
    {stats && week && today ? <>
      <View style={styles.hero}>
        <View style={styles.streakBlock}><Metric value={minutes(today.seconds)} unit="分钟" /><AppText style={styles.streak}>连续学习 {stats.streak} 天</AppText></View>
        <Chart data={week} />
      </View>
      <View style={styles.numbers}>
        {[[today.questions, '题', '今日练习'],[minutes(week.average),'分钟','近 7 天日均'],[hours(stats.total.seconds),'小时','累计练习']].map(([value,unit,label], i) =>
          <View key={label} style={[styles.item, i > 0 && styles.divider]}>
            <AppText style={styles.smallNumber}>{value}<AppText style={styles.smallUnit}> {unit}</AppText></AppText>
            <AppText style={styles.smallLabel}>{label}</AppText>
          </View>)}
      </View>
    </> : null}
    {failed || !stats ? <AppText variant="caption" color={failed ? blue : sub}>{failed ? '学习统计读取失败，点击重试' : '正在读取学习记录…'}</AppText> : null}
  </Pressable>;
}

export function StudyStatisticsScreen() {
  const router = useAppRouter();
  const {stats, failed, retry} = useStudyStatistics();
  const catalog = useStudyCatalog();
  const [period, setPeriod] = useState<StatsRange>('week');
  const [selected, setSelected] = useState<number>();
  const data = stats?.range(period);
  const picked = selected !== undefined ? data?.items[selected] : undefined;
  const attendance = stats?.range('week').days ?? 0;
  const banks = catalog.map(bank => ({ id: bank.id, title: bank.title, seconds: data?.banks.get(bank.id) ?? 0 })).sort((a,b) => b.seconds - a.seconds);
  const visibleTotal = banks.reduce((sum, item) => sum + item.seconds, 0);
  return <Screen scroll contentStyle={styles.screen} background={<View style={styles.canvas} />} header={<TopBar title="学习统计" />}>
    <View style={styles.container}>
      <View style={styles.segments}>{periods.map(([id,label]) =>
        <Pressable key={id} accessibilityRole="button" accessibilityState={{selected: period === id}} onPress={() => { setPeriod(id); setSelected(undefined); }} style={[styles.segment, period === id && styles.current]}><AppText variant="button">{label}</AppText></Pressable>)}</View>
      {failed ? <Button variant="outline" onPress={retry}>读取失败，重试</Button> : null}
      {stats && data ? <>
        <View style={styles.card}>
          <View style={styles.row}>
            <AppText style={styles.eyebrow}>{picked?.full ?? (data.annual ? '月均学习' : '日均学习')}</AppText>
            {picked ? <Pressable onPress={() => setSelected(undefined)} accessibilityRole="button" hitSlop={10}><AppText color={blue} variant="caption">返回总览</AppText></Pressable>
              : <AppText style={styles.note}>{data.items[0].full} – {data.items[data.items.length-1].full}</AppText>}
          </View>
          <Metric value={fmt(picked?.seconds ?? data.average, data.annual)} unit={data.annual ? '小时' : '分钟'} />
          <AppText style={styles.note}>{picked
            ? data.annual ? `当月练习 ${picked.questions} 题 · 活跃 ${picked.days} 天` : `当日练习 ${picked.questions} 题`
            : `近 ${data.items.length} ${data.annual ? '个月' : '天'}共学习 ${hours(data.seconds)} 小时 · ${data.questions} 题`}</AppText>
          <Chart data={data} selected={selected} onSelect={i => setSelected(i === selected ? undefined : i)} />
        </View>
        <View style={styles.tiles}>
          {[
            ['连续学习', stats.streak, '天', `历史最长 ${stats.longest} 天`],
            ['累计练习', hours(stats.total.seconds), '小时', `活跃备考 ${stats.total.days} 天`],
            ['累计题量', stats.total.questions, '题', `活跃日均 ${Math.round(stats.total.questions / Math.max(stats.total.days,1))} 题`],
            ['近 7 天出勤', `${attendance} / 7`, '天', attendance === 7 ? '全勤达标' : `近 7 天学习 ${attendance} 天`],
          ].map(([title,value,unit,detail]) => <View key={title} style={[styles.card, styles.tile]}>
            <AppText style={styles.eyebrow}>{title}</AppText><AppText style={styles.tileValue}>{value} <AppText style={styles.unit}>{unit}</AppText></AppText><AppText style={styles.note}>{detail}</AppText>
          </View>)}
        </View>
        {banks.length > 0 ? <View style={styles.card}>
          <View style={styles.row}><AppText style={styles.eyebrow}>题库投入分布</AppText><AppText style={styles.note}>共 {hours(visibleTotal)} 小时</AppText></View>
          {banks.map(bank => <Pressable accessibilityRole="button" key={bank.id} onPress={() => router.push({pathname:'/question-bank/[bankId]', params:{bankId:bank.id}})} style={styles.bank}>
            <AppText numberOfLines={1} style={styles.bankTitle}>{bank.title}</AppText>
            <View style={styles.track}><View style={[styles.fill, {width:`${bank.seconds * 100 / Math.max(1,banks[0].seconds)}%`}]} /></View>
            <AppText style={styles.note}>{bank.seconds < 3600 ? `${minutes(bank.seconds)} 分钟` : `${hours(bank.seconds)} 小时`}</AppText>
          </Pressable>)}
        </View> : null}
        <Pressable accessibilityRole="button" onPress={() => router.push('/learning-records')} style={[styles.card,styles.row]}>
          <View style={styles.grow}><AppText variant="button">查看逐次学习记录</AppText><AppText style={styles.note}>按日期回看每次练习明细与错题复盘</AppText></View>
          <AppText style={styles.note}>{stats.count} 次</AppText><ChevronRight color="#c7c7cc" size={16} />
        </Pressable>
      </> : !failed && <AppText style={styles.note}>正在读取学习记录…</AppText>}
    </View>
  </Screen>;
}

const styles = StyleSheet.create({
  canvas:{flex:1,backgroundColor:'#f2f2f7'}, screen:{paddingTop:10,paddingHorizontal:18,paddingBottom:60},
  container:{width:'100%',alignSelf:'center',maxWidth:920,gap:14},
  card:{backgroundColor:'white',borderRadius:22,padding:18,gap:8},
  row:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:6},
  today:{backgroundColor:'#f5f5f7',borderRadius:20,paddingTop:16,paddingBottom:15,gap:11},
  pressed:{backgroundColor:'#ececef'},
  eyebrow:{fontSize:13,lineHeight:18,fontWeight:'600',color:sub,letterSpacing:-.1},
  hero:{flexDirection:'row',alignItems:'flex-end',justifyContent:'space-between',gap:12,flexWrap:'wrap'},
  streakBlock:{gap:8,paddingBottom:1},
  streak:{fontSize:12,fontWeight:'600',lineHeight:15,color:blue,backgroundColor:'rgba(0,122,255,.1)',paddingHorizontal:9,paddingVertical:3.5,borderRadius:12,overflow:'hidden',alignSelf:'flex-start'},
  metric:{flexDirection:'row',gap:5,alignItems:'baseline',flexWrap:'wrap'},
  number:{fontSize:42,lineHeight:46,fontWeight:'700',letterSpacing:-1.68,fontVariant:['tabular-nums']},
  unit:{fontSize:14,lineHeight:18,fontWeight:'500',color:sub},
  numbers:{flexDirection:'row',borderTopWidth:.5,borderTopColor:line,paddingTop:13,marginTop:3},
  item:{flex:1,minWidth:0,gap:2},
  divider:{paddingLeft:12,borderLeftWidth:.5,borderLeftColor:line},
  smallNumber:{fontSize:17,fontWeight:'700',lineHeight:20,letterSpacing:-.4,fontVariant:['tabular-nums']},
  smallUnit:{fontSize:12,lineHeight:15,color:sub,fontWeight:'500'},
  smallLabel:{fontSize:11.5,lineHeight:14.5,color:muted},
  mini:{width:158,maxWidth:'52%',flexShrink:1,gap:5,paddingRight:16},full:{gap:7,marginTop:12},
  axis:{flexDirection:'row',gap:8},
  plot:{flex:1,flexDirection:'row',alignItems:'flex-end',borderBottomColor:line,borderBottomWidth:.5},
  col:{flex:1,height:'100%',justifyContent:'flex-end',alignItems:'center',paddingHorizontal:1},
  bar:{width:'100%',borderTopLeftRadius:4.5,borderTopRightRadius:4.5,borderBottomLeftRadius:1.5,borderBottomRightRadius:1.5},
  rule:{position:'absolute',left:0,right:0,borderTopWidth:1,borderStyle:'dashed',borderColor:'rgba(60,60,67,.17)'},
  average:{position:'absolute',right:-14,top:-6},
  avgTag:{right:0,backgroundColor:'white',paddingHorizontal:2},
  labels:{flexDirection:'row',justifyContent:'space-between'},labelInset:{paddingRight:38},
  ticks:{justifyContent:'space-between',width:30},tick:{fontSize:10.5,fontWeight:'500',color:muted,lineHeight:13},even:{flex:1,textAlign:'center'},
  active:{color:blue,fontWeight:'600'},note:{fontSize:12.5,lineHeight:17,color:sub,flexShrink:1},
  segments:{flexDirection:'row',padding:3,borderRadius:12,backgroundColor:'rgba(118,118,128,.12)'},
  segment:{flex:1,minHeight:34,alignItems:'center',justifyContent:'center',borderRadius:9},current:{backgroundColor:'white'},
  tiles:{flexDirection:'row',gap:10,flexWrap:'wrap'},tile:{flexBasis:'46%',flexGrow:1,gap:4,padding:16},tileValue:{fontSize:25,lineHeight:32,fontWeight:'700',letterSpacing:-.6},
  bank:{flexDirection:'row',gap:12,alignItems:'center',paddingVertical:7},bankTitle:{fontSize:14,lineHeight:18,minWidth:60,maxWidth:'40%'},
  track:{flex:1,height:6,borderRadius:6,overflow:'hidden',backgroundColor:line},fill:{backgroundColor:blue,height:'100%',borderRadius:6},grow:{flex:1},
});
