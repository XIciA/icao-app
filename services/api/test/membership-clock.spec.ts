import { expect, it } from 'vitest';
import { membershipClock } from '../src/commerce/membership-clock';

const pause = (at:number) => ({sequence:at,at,reason:'用户申请',action:'ops.entitlement.pause'});
const resume = (at:number) => ({...pause(at),action:'ops.entitlement.resume'});

it('does not extend past expiries or double-count pauses across consecutive purchases',()=>{
  const clock=membershipClock([pause(20),resume(30),pause(45),resume(55)]);
  expect(+clock.window(new Date(0),20).endsAt).toBe(20);
  const first=clock.window(new Date(10),20);
  expect(+first.endsAt).toBe(40);
  expect(+clock.window(new Date(25),10,first.endsAt).endsAt).toBe(60);
  expect(+clock.window(new Date(25),10).startsAt).toBe(30);
  expect(+clock.window(new Date(30),10).endsAt).toBe(40);
});

it('replays the historical manual pause from its original grant down to the millisecond',()=>{
  const at=Date.parse('2026-12-14T08:14:29.699Z');
  const start=new Date('2026-11-29T03:40:01.366Z');
  const duration=93*86400000;
  const clock=membershipClock([pause(at)]);
  expect(+clock.window(start,duration).endsAt-at).toBe(6722731667);
  const restored=membershipClock([pause(at),resume(at+23456)]);
  expect(+restored.window(start,duration).endsAt).toBe(at+23456+6722731667);
});
