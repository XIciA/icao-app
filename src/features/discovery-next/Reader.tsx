import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable } from 'react-native';
import type { AudioStatus } from 'expo-audio';
import { useAuth } from '@/features/auth/AuthProvider';
import { audioSessionOrchestrator, useSessionManagedAudioPlayer, type AudioLease } from '@/platform/audio';
import Storage from '@/platform/storage';
import { Screen, AppText } from '@/components/ui';
import { TopBar } from '@/components/navigation/TopBar';
import { colors } from '@/theme';
import type { Detail } from './catalog';
import { createClock, findLine, readerUnits } from './timeline';
import { DiscoveryReaderView, type DiscoveryReaderLine, type DiscoveryWordPressContext } from './ui';
import { WordLookup } from './WordLookup';

const rates=[1,1.25,1.5,0.65,0.8];
export function Reader({item,lines,refresh,onFinish,autoStart=false,resumeOnStart=true,initialPosition}:{initialPosition?:number;item:Detail;lines:DiscoveryReaderLine[];refresh:()=>void;onFinish?:()=>void;autoStart?:boolean;resumeOnStart?:boolean}){
  const reading=item.kind==='read';
  const duration=item.duration||lines[lines.length-1]!.end;
  const finishedAt=duration-Math.min(1.5,duration*0.1);
  const auth=useAuth();
  const account=auth.account?.accountId;
  const key=account?'icao.reader.1.'+account+'.'+item.id:undefined;
  const {units,byLine}=useMemo(()=>readerUnits(lines,reading),[lines,reading]);
  const clock=useMemo(createClock,[]);
  const [saved,setSaved]=useState<number>();
  const [active,setActive]=useState(0);
  const [started,setStarted]=useState(false);
  const [playing,setPlaying]=useState(false);
  const [looping,setLooping]=useState(false);
  const [error,setError]=useState(false);
  const [needsTap,setNeedsTap]=useState(false);
  const [rate,setRate]=useState(1);
  const [lookup,setLookup]=useState<DiscoveryWordPressContext>();
  const player=useSessionManagedAudioPlayer(item.media,{updateInterval:80});
  const lease=useRef<AudioLease|undefined>(undefined);
  const sequence=useRef(0);
  const scope=useRef<{start:number;end:number}|undefined>(undefined);
  const lastSave=useRef(0);
  const pending=useRef(false);
  const waiting=useRef<((ok:boolean)=>void)|undefined>(undefined);
  const watchdog=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const boundary=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const lastProgress=useRef(0);
  const seeking=useRef<number|undefined>(undefined);
  const speed=useRef(1);
  const currentLine=useRef(0);
  const focused=useRef(false);
  const touched=useRef(false);
  const lastWritten=useRef<number|undefined>(undefined);

  const autoPlayed=useRef(false);
  const callbacks=useRef({onFinish});
  callbacks.current.onFinish=onFinish;
  const save=useCallback((force=false)=>{
    if(!key||(!force&&Date.now()-lastSave.current<5000))return;
    const position=clock.read()>=finishedAt?0:clock.read();
    if(position===lastWritten.current||!touched.current)return;
    lastWritten.current=position;
    lastSave.current=Date.now();
    void Storage.setItem(key, String(position)).catch(()=>{if(lastWritten.current===position)lastWritten.current=undefined;});
  },[clock,key,finishedAt]);
  const pause=useCallback((release=true)=>{
    sequence.current++;
    pending.current=false;
    waiting.current?.(false);
    waiting.current=undefined;
    clearTimeout(watchdog.current);
    clearTimeout(boundary.current);
    boundary.current=undefined;
    seeking.current=undefined;
    const current=lease.current;
    lease.current=undefined;
    try {player.pause();}catch{/* Native player may have been unmounted. */}
    setPlaying(false);
    if(release&&current) void audioSessionOrchestrator.release(current).catch(()=>undefined);
    save(true);
  },[player,save]);
  useFocusEffect(useCallback(()=>{
    focused.current=true;
    const unregister=audioSessionOrchestrator.register('discovery',{deactivate:()=>pause(false)});
    return ()=>{focused.current=false;pause();setLookup(undefined);unregister();};
  },[pause]));
  const move=useCallback((time:number)=>{
    clock.update(time);
    const next=findLine(lines,time);
    if(currentLine.current!==next){currentLine.current=next;setActive(next);}
  },[clock,lines]);
  const play=useCallback(async(position:number,end?:number)=>{
    if(!focused.current||!Number.isFinite(position))return;
    const generation=++sequence.current;
    waiting.current?.(false);
    waiting.current=undefined;
    pending.current=true;
    setError(false);
    setNeedsTap(false);
    setStarted(true);
    setPlaying(true);
    scope.current=end!==undefined?{start:position,end}:undefined;
    seeking.current=position;
    move(position);
    clearTimeout(watchdog.current);
    clearTimeout(boundary.current);
    boundary.current=undefined;
    lastProgress.current=Date.now();
    // One timer per request, not per progress tick. A stalled seek or playback
    // must be cancellable and late responses must never resume a newer track.
    const check=()=>{
      if(sequence.current!==generation)return;
      const remaining=15000-(Date.now()-lastProgress.current);
      if(remaining>0){watchdog.current=setTimeout(check,remaining);return;}
      pause();setError(true);
    };
    watchdog.current=setTimeout(check,15000);
    try{
      const current=lease.current||await audioSessionOrchestrator.acquire('discovery','discovery-reader');
      if(sequence.current!==generation){
        if(lease.current!==current) void audioSessionOrchestrator.release(current).catch(()=>undefined);
        return;
      }
      lease.current=current;
      player.pause();
      // Native AVPlayer can discard a seek before the item is ready. On Web
      // setting currentTime before metadata sets the initial playback position.
      if(Platform.OS!=='web'&&!player.isLoaded){
        const ready=await new Promise<boolean>(resolve=>{waiting.current=resolve;});
        if(!ready||sequence.current!==generation)return;
      }
      await player.seekTo(position,0,0);
      if(sequence.current!==generation)return;
      player.setPlaybackRate(speed.current);
      pending.current=false;
      player.play();
      // A browser may decline a play request made after asynchronous navigation.
      // A buffering element is unpaused; a blocked one stays paused.
      if(Platform.OS==='web'&&player.paused&&generation===sequence.current){
        pause();
        setNeedsTap(true);
      }
    }catch{
      if(generation===sequence.current){pause();setError(true);}
    }
  },[player,move,pause]);
  const startAt=reading?0:Math.max(0,lines[0]!.start-0.3);
  const toggle=()=>{
    if(pending.current||lease.current){pause();return;}
    void play(!started||clock.read()>=duration-0.12?startAt:clock.read());
  };
  const onStatus=useRef<(status:AudioStatus)=>void>(()=>{});
  onStatus.current=status=>{
    if(!lease.current)return;
    if(status.playbackState==='error'||status.playbackState==='failed'){
      pause();setError(true);return;
    }
    if(!status.isLoaded){
      if(Platform.OS==='web'&&!pending.current){pause();setError(true);}
      return;
    }
    if(waiting.current){waiting.current(true);waiting.current=undefined;return;}
    if(pending.current)return;
    const t=status.currentTime;
    if(!Number.isFinite(t)||t<0)return;
    // Ignore a delayed pause, end or progress notification from the old seek.
    if(seeking.current!==undefined){
      if(!status.playing&&!status.didJustFinish)return;
      if(t<seeking.current-0.1||Math.abs(t-player.currentTime)>0.5)return;
      seeking.current=undefined;
    }
    const unit=units[byLine[currentLine.current]!]!;
    const limit=scope.current??(looping?unit:undefined);
    if(limit&&(t>=limit.end-0.025||status.didJustFinish)){
      if(looping)void play(limit.start,limit.end);
      else{
        touched.current=true;
        clock.update(limit.end);
        scope.current=undefined;
        pause();
      }
      return;
    }
    // Browsers can space timeupdate events hundreds of milliseconds apart.
    // Recheck media time once near the end so a short sentence cannot spill
    // into the next one. A stalled buffer must not finish on wall time alone.
    if(Platform.OS==='web'&&limit&&status.playing&&!boundary.current&&limit.end-t<=1){
      const generation=sequence.current;
      boundary.current=setTimeout(()=>{
        boundary.current=undefined;
        if(generation!==sequence.current||!lease.current||player.paused)return;
        const time=player.currentTime;
        if(time>=limit.end-0.025)onStatus.current({...status,currentTime:time});
      },Math.max(10,(limit.end-t)*1000/speed.current));
    }
    if(status.didJustFinish){touched.current=true;clock.update(duration);pause();callbacks.current.onFinish?.();return;}
    if(status.playing){
      touched.current=true;
      if(t!==clock.read())lastProgress.current=Date.now();
      if(Math.abs(clock.read()-t)>0.14||findLine(lines,t)!==currentLine.current)move(t);
      save();
    }else if(!status.isBuffering&&status.timeControlStatus==='paused'&&player.paused)pause();
  };
  useEffect(()=>{
    const sub=player.addListener('playbackStatusUpdate',status=>onStatus.current(status));
    return ()=>sub.remove();
  },[player]);
  useEffect(()=>{
    if(autoPlayed.current)return;
    let alive=true;
    const generation=sequence.current;
    // The radio book button hands over a paused position, not a new playback
    // intent. Opening and immediately leaving never changes reader progress.
    if(initialPosition!==undefined){
      autoPlayed.current=true;
      move(Math.min(duration,initialPosition));
      setStarted(true);
      return;
    }
    // Manual radio selection resumes this account's progress. Queue advances
    // intentionally skip the read. Never let a slow read override a user action.
    const open=async()=>{
      const raw=key&&resumeOnStart ? await Storage.getItem(key).catch(()=>null) : null;
      if(!alive||generation!==sequence.current||touched.current)return;
      const time=Number(raw);
      const resume=Number.isFinite(time)&&time>startAt&&time<finishedAt ? time : undefined;
      setSaved(resume);
      if(autoStart&&focused.current){
        autoPlayed.current=true;
        void play(resume??startAt);
      }
    };
    void open();
    return ()=>{alive=false;};
  },[autoStart,resumeOnStart,key,finishedAt,play,startAt,initialPosition,duration,move]);
  const unitIndex=byLine[active]??0;
  const goUnit=(index:number,single=false)=>{
    const target=units[Math.min(units.length-1,Math.max(0,index))]!;
    void play(target.start,single?target.end:undefined);
  };
  const seek=(time:number)=>{
    const target=Math.max(0,Math.min(time,duration));
    scope.current=undefined;
    if(target<=startAt)setSaved(undefined);
    if(target>=duration)pause();
    if(pending.current||lease.current)void play(target);
    else {setStarted(true);touched.current=true;move(target);save(true);}
  };
  const title=reading?'航空英语精读':'陆空通话精听';
  const restart=autoStart&&saved!==undefined ? (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={()=>{setSaved(undefined);void play(startAt);}}>
      <AppText variant="caption" color={colors.primary}>从头播放</AppText>
    </Pressable>
  ) : undefined;
  return <Screen header={<TopBar title={title} right={restart} actionWidth={restart?72:undefined}/>}>
    {needsTap&&<Pressable accessibilityRole="button" onPress={toggle} style={{padding:12}}>
      <AppText color={colors.primary}>点击播放，继续收听</AppText></Pressable>}
    {error&&<Pressable accessibilityRole="button" onPress={refresh} style={{padding:12}}>
      <AppText color={colors.primary}>音频未能播放，轻点重新加载</AppText></Pressable>}
    <DiscoveryReaderView initialMasked={initialPosition===undefined} mode={reading?'read':'listen'} lines={lines} title={item.title} subtitle={item.subtitle}
      source={reading?item.source:undefined} intro={item.intro} cover={item.cover} durationSec={duration}
      recordingTypeLabel={reading?undefined:'真实录音'} hasStartedAudio={started} activeLineIndex={active} isPlaying={playing}
      savedReview={saved?{lineIndex:findLine(lines,saved),timeSec:saved}:undefined}
      onReviewSavedPress={()=>{if(saved!==undefined)void play(saved);}} onPlayAll={toggle}
      onPlayLine={i=>{const line=lines[i];if(line)void play(line.start,line.end);}}
      onPlayParagraph={(_,i)=>goUnit(byLine[i]??0,true)}
      lookupWord={lookup} onWordPress={(_,context)=>{pause();setLookup(context);}}
      player={{isPlaying:playing,currentTimeSec:clock.read(),progress:clock,durationSec:duration,playbackRate:rate,isLooping:looping,
        currentUnitIndex:unitIndex,totalUnits:units.length,onTogglePlay:toggle,
        onPrevPress:()=>reading?seek(clock.read()-5):goUnit(unitIndex-1),
        onNextPress:()=>reading?seek(clock.read()+5):goUnit(unitIndex+1),
        onSpeedPress:()=>{const next=rates[(rates.indexOf(rate)+1)%rates.length]!;speed.current=next;setRate(next);if(lease.current&&!pending.current)player.setPlaybackRate(next);},
        onToggleLoop:()=>setLooping(v=>!v),
        onSeek:seek
      }}/>
    {lookup&&<WordLookup word={lookup.rawWord} sentence={lookup.sentenceText} source={reading?'read':'listen'}
      offset={lookup.offset} translation={lines[lookup.lineIndex]?.zh || (reading && lines[lookup.lineIndex]?.group != null
        ? lines.find(line=>line.group===lines[lookup.lineIndex]?.group && line.zh)?.zh : undefined)}
      onClose={()=>setLookup(undefined)}/>}
  </Screen>;
}
