import { createClock, findLine, readerUnits } from '../timeline';

const lines=[
  {start:8,end:9,en:'One',group:1},
  {start:9,end:11,en:'Two',group:1},
  {start:12,end:13,en:'Three',group:2}
];
test('speech boundaries are inclusive and gaps stay on the preceding line',()=>{
  expect([0,8,8.999,9,11.4,12,16].map(t=>findLine(lines,t))).toEqual([0,0,0,1,1,2,2]);
});
test('paragraph navigation and single utterance navigation are distinct',()=>{
  expect(readerUnits(lines,true)).toEqual({byLine:[0,0,1],units:[{first:0,start:8,end:11},{first:2,start:12,end:13}]});
  expect(readerUnits(lines,false).byLine).toEqual([0,1,2]);
});
test('progress notifies only its own mounted subscribers',()=>{
  const progress=createClock(), tick=jest.fn();
  const cancel=progress.subscribe(tick);
  progress.update(NaN);progress.update(0.25);cancel();progress.update(0.5);
  expect(tick).toHaveBeenCalledTimes(1);
  expect(progress.read()).toBe(0.5);
});
