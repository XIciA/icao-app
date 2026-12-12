import {isTeachingWorkbench} from '../teaching-workbench';

const flags={EXPO_PUBLIC_ICAO_TEACHING_WORKBENCH:'1',EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT:'testing',EXPO_PUBLIC_ICAO_API_URL:'https://test-api.readyoufife.com',EXPO_PUBLIC_SUPABASE_URL:'https://test-cloud.readyoufife.com'};
const previous=Object.fromEntries(Object.keys(flags).map(k=>[k,process.env[k]]));
const originalWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
const location=(port:string,hostname='127.0.0.1')=>Object.defineProperty(globalThis,'window',{configurable:true,value:{location:{port,hostname}}});
beforeEach(()=>{Object.assign(process.env,flags);location('8368');});
afterEach(()=>{for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}if(originalWindow)Object.defineProperty(globalThis,'window',originalWindow);else Reflect.deleteProperty(globalThis,'window');});
it.each(['8310','8359','8368','8409'])('allows supported local identity port %s',port=>{location(port);expect(isTeachingWorkbench()).toBe(true);});
it.each(['','8300','8309','8410','48327'])('rejects non-identity port %s',port=>{location(port);expect(isTeachingWorkbench()).toBe(false);});
it('rejects non-loopback hosts',()=>{location('8368','example.com');expect(isTeachingWorkbench()).toBe(false);});
it.each(Object.keys(flags))('requires the testing flag/address %s',key=>{delete process.env[key];expect(isTeachingWorkbench()).toBe(false);});
