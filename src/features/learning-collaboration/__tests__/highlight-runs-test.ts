import { sharedHighlightRuns } from '../highlight-runs';
const mark=(wordIndex:number,quote:string,color='green',count=1)=>({blockId:'question',wordIndex,quote,color,count});
it('preserves text and bridges only adjacent highlighted words',()=>{
 const text='Climb to FL210, level restrictions of KODAP 01\nDeparture canceled.';
 const runs=sharedHighlightRuns(text,'question',[mark(0,'Climb'),mark(3,'level'),mark(4,'restrictions'),mark(5,'of'),mark(6,'KODAP'),mark(7,'01')]);
 expect(runs.map(r=>r.text).join('')).toBe(text);
 expect(runs.find(r=>r.text==='level ')?.color).toBe('green');
 expect(runs.some(r=>r.text===' '&&r.color==='green')).toBe(false);
 expect(runs.find(r=>r.text.includes(' to FL210, '))?.color).toBeUndefined();
 expect(runs.find(r=>r.text==='\n')?.color).toBeUndefined();
});
it('connects the screenshot sentence without losing per-word counts or original whitespace',()=>{
 const text='Maintaining  FL310.';
 const runs=sharedHighlightRuns(text,'question',[mark(0,'Maintaining','green',3),mark(1,'FL310.','green',2),mark(1,'FL310.','red',1)]);
 expect(runs.map(r=>r.text)).toEqual(['Maintaining  ','FL310.']);
 expect(runs.map(r=>r.color)).toEqual(['green','green']);
 expect(runs[0].marks.map(r=>r.count)).toEqual([3]);
 expect(runs[1].marks.map(r=>r.count)).toEqual([2,1]);
});
it.each(['\n','\r\n'])('never connects a hard line break %j even when both words have the same color',gap=>{
 const runs=sharedHighlightRuns(`Maintaining${gap}FL310.`,'question',[mark(0,'Maintaining'),mark(1,'FL310.')]);
 expect(runs.map(r=>r.text).join('')).toBe(`Maintaining${gap}FL310.`);
 expect(runs.find(r=>r.text===gap)?.color).toBeUndefined();
});
it('does not color the gap between different colors or an unhighlighted word',()=>{
 const runs=sharedHighlightRuns('One two three','question',[mark(0,'One','green'),mark(1,'two','red')]);
 expect(runs.map(r=>({text:r.text,color:r.color}))).toEqual([
  {text:'One',color:'green'},{text:' ',color:undefined},{text:'two',color:'red'},{text:' three',color:undefined},
 ]);
});
it('retains overlap counts without making a decoration and rejects old content',()=>{
 const runs=sharedHighlightRuns('Climb now','question',[mark(0,'Climb','green',2),mark(0,'Climb','red'),{...mark(1,'now'),contentFingerprint:'old'}]);
 expect(runs[0].marks).toHaveLength(2);expect(runs[0].color).toBe('green');expect(runs.at(-1)?.color).toBeUndefined();
});
