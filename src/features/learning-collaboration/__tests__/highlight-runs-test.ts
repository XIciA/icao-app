import { sharedHighlightRuns } from '../highlight-runs';
const mark=(wordIndex:number,quote:string,color='green',count=1)=>({blockId:'question',wordIndex,quote,color,count});
it('preserves text and bridges only adjacent highlighted words',()=>{
 const text='Climb to FL210, level restrictions of KODAP 01\nDeparture canceled.';
 const runs=sharedHighlightRuns(text,'question',[mark(0,'Climb'),mark(3,'level'),mark(4,'restrictions'),mark(5,'of'),mark(6,'KODAP'),mark(7,'01')]);
 expect(runs.map(r=>r.text).join('')).toBe(text);
 expect(runs.some(r=>r.text===' '&&r.color==='green')).toBe(true);
 expect(runs.find(r=>r.text.includes(' to FL210, '))?.color).toBeUndefined();
 expect(runs.find(r=>r.text==='\n')?.color).toBeUndefined();
});
it('retains overlap counts without making a decoration and rejects old content',()=>{
 const runs=sharedHighlightRuns('Climb now','question',[mark(0,'Climb','green',2),mark(0,'Climb','red'),{...mark(1,'now'),contentFingerprint:'old'}]);
 expect(runs[0].marks).toHaveLength(2);expect(runs[0].color).toBe('green');expect(runs.at(-1)?.color).toBeUndefined();
});
