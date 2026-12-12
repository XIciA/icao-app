import {test} from 'node:test';import assert from 'node:assert/strict';import {allowedRequest,assertTestingMaterial} from './teaching-workbench-security.mjs';
test('rejects cross-origin privileged requests and DNS rebinding',()=>{
 const req={headers:{host:'127.0.0.1:8300',origin:'http://127.0.0.1:8300','x-icao-workbench':'1'}};
 assert(allowedRequest(req,8300,{sensitive:true}));
 for(const change of [{host:'attacker.test:8300'},{origin:'https://example.org'},{'x-icao-workbench':undefined},{'sec-fetch-site':'cross-site'}])assert(!allowedRequest({headers:{...req.headers,...change}},8300,{sensitive:true}));
});
test('never accepts production material or wrong test database',()=>{
 const m={dbHost:'172.30.244.3',env:{ICAO_DATA_ENVIRONMENT:'testing',DATABASE_URL:'postgresql://user:secret@db:5432/icao_testing',SUPABASE_PUBLIC_URL:'https://test-cloud.readyoufife.com'}};
 assert.doesNotThrow(()=>assertTestingMaterial(m));
 for(const change of [{ICAO_DATA_ENVIRONMENT:'production'},{DATABASE_URL:'postgresql://user:secret@db:5432/postgres'},{SUPABASE_PUBLIC_URL:'https://cloud.readyoufife.com'}])assert.throws(()=>assertTestingMaterial({...m,env:{...m.env,...change}}));
});
