import type { DiscoveryReaderLine } from './ui/types';

export function findLine(lines:readonly Pick<DiscoveryReaderLine,'start'>[],time:number) {
  let low=0, high=lines.length;
  while(low<high){
    const mid=(low+high)>>>1;
    if(lines[mid]!.start<=time)low=mid+1;
    else high=mid;
  }
  return Math.max(0,low-1);
}

export function readerUnits(lines:readonly DiscoveryReaderLine[],read:boolean) {
  const units: {first:number;start:number;end:number}[]=[];
  const byLine:number[]=[];
  lines.forEach((line,index)=>{
    const last=units[units.length-1];
    if(read && last && line.group!==undefined && lines[last.first]?.group===line.group)
      last.end=Math.max(last.end,line.end);
    else units.push({first:index,start:line.start,end:line.end});
    byLine.push(units.length-1);
  });
  return {units,byLine};
}

export function createClock(){
  let position=0;
  const listeners=new Set<()=>void>();
  return {
    read:()=>position,
    subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};},
    update:(time:number)=>{
      if(!Number.isFinite(time)||time<0)return;
      position=time;
      for(const notify of listeners) notify();
    }
  };
}
