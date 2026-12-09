// Local-only multi-account harness. Business requests use the real isolated testing API.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
import {execFileSync,spawn} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {createServer,request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {createConnection} from 'node:net';
import {connect as connectTls} from 'node:tls';
import {fileURLToPath} from 'node:url';
import {assertTestingMaterial,allowedRequest} from './teaching-workbench-security.mjs';
import {createTemporaryPhoneAuthUser} from '../services/api/scripts/live-verifier-account-fixture.mjs';
const children=[];process.on('exit',()=>{for(const child of children)child.kill();});
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const {firstActorPort,maxActors}=JSON.parse(fs.readFileSync(path.join(root,'config/teaching-workbench.json'),'utf8'));
const require=createRequire(path.join(root,'services/api/package.json'));
require('reflect-metadata');
const {createClient}=require('@supabase/supabase-js'),postgres=require('postgres');
const {createOpsApp}=require(path.join(root,'services/api/dist-ops/create-ops-app.js'));
const {loadOpsConfig}=require(path.join(root,'services/api/dist-ops/config.js'));
const {AdminAuthService}=require(path.join(root,'services/api/dist-ops/admin/admin-auth.service.js'));
const {hashOpsPassword,encryptOpsTotpSecret}=require(path.join(root,'services/api/dist-ops/admin/admin-crypto.js'));
const api='https://test-api.readyoufife.com',cloud='https://test-cloud.readyoufife.com';
const webVersion=execFileSync('git',['rev-parse','--short=10','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const privateDir=path.join(os.homedir(),'.config/icao-private/teaching-workbench');fs.mkdirSync(privateDir,{recursive:true,mode:0o700});
const stateFile=path.join(privateDir,'state.json');
const state=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile,'utf8')):{enabled:true,actors:[],adminPassword:randomBytes(32).toString('base64url'),sessionSecret:randomBytes(32).toString('base64url'),encryptionKey:randomBytes(32).toString('base64'),proxySecret:randomBytes(32).toString('base64url')};
const save=()=>fs.writeFileSync(stateFile,JSON.stringify(state),{mode:0o600});save();
const ssh=['-i',path.join(os.homedir(),'.ssh/icao_app_codex'),'-o','BatchMode=yes','-o','ConnectTimeout=15'];
async function refreshTestingMonitor(){
 const result=spawn('ssh',[...ssh,'root@47.108.90.19','cat /var/lib/icao-testing-monitor/dashboard/dashboard.json'],{stdio:['ignore','pipe','ignore']});
 let output='',valid=true;const timeout=setTimeout(()=>result.kill(),15000);
 result.stdout.on('data',chunk=>{output+=chunk;if(output.length>8*1024*1024){valid=false;result.kill();}});
 result.on('error',()=>{valid=false;});
 result.on('close',code=>{clearTimeout(timeout);if(code!==0||!valid)return;try{const value=JSON.parse(output);if(value.dataEnvironment!=='testing'||value.version!==1)return;const file=path.join(privateDir,'monitor-dashboard.json');fs.writeFileSync(file+'.tmp',output,{mode:0o600});fs.renameSync(file+'.tmp',file);}catch{/* The dashboard exposes stale/unavailable state. */}});
}
void refreshTestingMonitor();setInterval(()=>void refreshTestingMonitor(),300000).unref();
const remote=`import json,subprocess\nc=json.load(open('/opt/icao/testing/compose.json'));e=c['services']['api']['environment']\nr=dict(x.split('=',1) for x in json.loads(subprocess.check_output(['docker','inspect','icao-testing-api']))[0]['Config']['Env'] if '=' in x)\nkeys=['DATABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','ICAO_DATA_ENVIRONMENT','SUPABASE_PUBLIC_URL','ACCOUNT_IDENTITY_HASH_SECRET','TESTING_CONTENT_CREDENTIAL_PUBLIC_KEY']\nassert all(e[k]==r[k] for k in keys)\nd=json.loads(subprocess.check_output(['docker','inspect','icao-testing-db']))[0]\nprint(json.dumps({'env':{k:e[k] for k in keys},'dbHost':d['NetworkSettings']['Networks']['icao-testing']['IPAddress']}))`;
let material;try{material=JSON.parse(execFileSync('ssh',[...ssh,'root@47.108.90.19','python3 -'],{input:remote,encoding:'utf8',stdio:['pipe','pipe','pipe']}));}catch{throw new Error('testing_configuration_unavailable');}assertTestingMaterial(material);
const healthy=await fetch(api+'/health/ready');if(!healthy.ok||healthy.headers.get('x-icao-data-environment')!=='testing')throw new Error('testing_api_unavailable');
const tunnel=spawn('ssh',[...ssh,'-o','ExitOnForwardFailure=yes','-o','ServerAliveInterval=15','-N','-L',`127.0.0.1:15439:${material.dbHost}:5432`,'root@47.108.90.19'],{stdio:'ignore'});
children.push(tunnel);
const pause=ms=>new Promise(r=>setTimeout(r,ms));
for(let n=0;n<100;n++){if(tunnel.exitCode!==null)throw new Error('testing_tunnel_failed');const open=await new Promise(r=>{const s=createConnection({host:'127.0.0.1',port:15439});s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));});if(open)break;await pause(100);}
const dbUrl=new URL(material.env.DATABASE_URL);dbUrl.hostname='127.0.0.1';dbUrl.port='15439';
const database=postgres(dbUrl.toString(),{max:2,prepare:false});const [db]=await database`select current_database() as name`;if(db.name!=='icao_testing')throw new Error('wrong_database');
const env={...material.env,DATABASE_URL:dbUrl.toString(),NODE_ENV:'development',API_RELEASE_ID:`testing-ops-${webVersion}`,OPS_ENABLED:'1',OPS_PORT:'3106',OPS_SESSION_HASH_SECRET:state.sessionSecret,OPS_TOTP_ENCRYPTION_KEY:state.encryptionKey,OPS_TRUSTED_PROXY_SHARED_SECRET:state.proxySecret,OPS_FEEDBACK_STORAGE_URL:cloud+'/storage/v1',OPS_FEEDBACK_STORAGE_READ_TOKEN:material.env.SUPABASE_SECRET_KEY,OPS_VOCABULARY_STORAGE_WRITE_TOKEN:material.env.SUPABASE_SECRET_KEY};
const adminEmail='teaching-workbench@testing.invalid';
if(!state.adminId){const encrypted=encryptOpsTotpSecret(randomBytes(20).toString('hex'),state.encryptionKey);const id=randomUUID(),hash=await hashOpsPassword(state.adminPassword);await database`insert into ops_staff_accounts (id,email,role,password_hash,totp_secret_ciphertext,totp_secret_iv,totp_secret_tag,totp_confirmed_at,password_changed_at) values (${id},${adminEmail},'admin',${hash},${encrypted.ciphertext},${encrypted.iv},${encrypted.tag},now(),now())`;state.adminId=id;save();}
process.env.NODE_ENV='test';const ops=await createOpsApp(loadOpsConfig(env));await ops.listen(3106,'127.0.0.1');
const auth=ops.get(AdminAuthService);let adminSession;
const admin=createClient(cloud,material.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const publicEnv={EXPO_PUBLIC_ICAO_DATA_ENVIRONMENT:'testing',EXPO_PUBLIC_ICAO_API_URL:api,EXPO_PUBLIC_SUPABASE_URL:cloud,EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:material.env.SUPABASE_PUBLISHABLE_KEY,EXPO_PUBLIC_ICAO_CONTENT_PUBLIC_KEY:material.env.TESTING_CONTENT_CREDENTIAL_PUBLIC_KEY,EXPO_PUBLIC_ICAO_TEACHING_WORKBENCH:'1',EXPO_PUBLIC_ICAO_UI_ACCEPTANCE:'0',EXPO_PUBLIC_ICAO_WEB_RUNTIME:'edgeone-production'};
const expoLog=fs.openSync(path.join(privateDir,'expo.log'),'a');
const expo=spawn(process.execPath,[path.join(root,'node_modules/expo/bin/cli'),'start','--web','--port','8085','--localhost'],{cwd:root,env:{...process.env,...publicEnv,NODE_ENV:'development',CI:'1'},stdio:['ignore',expoLog,expoLog]});
children.push(expo);
let starting=false;
const sessions=new Map();
async function initialiseFixture(session){
 // These are newly created disposable testing identities, never the user's personal account.
 // Complete the registration fixture through the same API; the App's consent gate stays intact.
 const request=async(body)=>{const response=await fetch(api+'/v1/legal-consent',{method:body?'POST':'GET',headers:{authorization:`Bearer ${session.access_token}`,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});if(!response.ok||response.headers.get('x-icao-data-environment')!=='testing')throw new Error('测试身份初始化失败');return (await response.json()).data;};
 const consent=await request();if(consent.required)await request({agreementVersion:consent.agreement.version,privacyVersion:consent.privacy.version});
}
async function actorSession(actor){
 let value=sessions.get(actor.id);if(value?.expires_at>Date.now()/1000+300)return value;
 const client=createClient(cloud,material.env.SUPABASE_PUBLISHABLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
 const result=await client.auth.signInWithPassword({phone:actor.phone,password:actor.password});if(result.error||!result.data.session)throw new Error('测试账号登录失败');
 value=result.data.session;await initialiseFixture(value);sessions.set(actor.id,value);return value;
}
function json(res,value,status=200){res.writeHead(status,{'content-type':'application/json;charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});res.end(JSON.stringify(value));}
async function body(req){let value='';for await(const part of req){value+=part;if(value.length>4096)throw new Error('请求过大');}return JSON.parse(value||'{}');}
function proxy(req,res,target){const u=new URL(target),headers={...req.headers,host:u.host};delete headers.origin;delete headers.referer;delete headers.cookie;delete headers['x-icao-workbench'];const out=(u.protocol==='https:'?httpsRequest:httpRequest)(u,{method:req.method,headers},r=>{const h={...r.headers};delete h['access-control-allow-origin'];res.writeHead(r.statusCode??502,h);r.pipe(res);});out.on('error',()=>{if(!res.headersSent)json(res,{error:'连接暂不可用，请稍后刷新'},502);else res.end();});req.pipe(out);}
const servers=[];
async function listen(port,actor){const server=createServer(async(req,res)=>{try{
 if(!allowedRequest(req,port)){json(res,{error:'forbidden'},403);return;}
 const url=new URL(req.url,'http://127.0.0.1:'+port),p=url.pathname;
 if(p.startsWith('/__test/')&&!p.startsWith('/__test/api/')&&!allowedRequest(req,port,{sensitive:true})){json(res,{error:'forbidden'},403);return;}
 if(port===8300){
  if(p==='/__test/status'){json(res,{enabled:state.enabled,actors:state.actors.map(({id,name,port})=>({id,name,port})),webVersion,apiVersion:healthy.headers.get('x-icao-api-version')});return;}
  if(req.method==='POST'&&p==='/__test/toggle'){const b=await body(req);if(typeof b.enabled!=='boolean')throw new Error('无效开关');state.enabled=b.enabled;save();json(res,{enabled:state.enabled});return;}
  if(req.method==='POST'&&p==='/__test/actors'){
   if(!state.enabled||starting)throw new Error('请先打开测试开关，或等待上一个账号创建完成');const b=await body(req);if(typeof b.name!=='string'||!b.name.trim()||b.name.length>40||state.actors.length>=maxActors)throw new Error(`填写名称，最多 ${maxActors} 个测试身份`);starting=true;
   try{const password=randomBytes(32).toString('base64url'),user=await createTemporaryPhoneAuthUser({admin,password});const a={id:randomUUID(),name:b.name.trim(),port:firstActorPort+state.actors.length,password,...user};state.actors.push(a);save();await actorSession(a);await listen(a.port,a);json(res,{id:a.id,port:a.port});}finally{starting=false;}return;
  }
  if(p==='/'){res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store','x-frame-options':'DENY'});res.end(fs.readFileSync(path.join(root,'tools/teaching-workbench.html')));return;}
  json(res,{error:'not_found'},404);return;
 }
 if(!state.enabled){json(res,{error:'测试模式已关闭，请从工作台打开'},403);return;}
 if(actor){
  if(p==='/__test/session'){json(res,await actorSession(actor));return;}
  if(p.startsWith('/__test/api/')){proxy(req,res,api+p.slice('/__test/api'.length)+url.search);return;}
  proxy(req,res,'http://127.0.0.1:8085'+req.url);return;
 }
 if(port===8301){
  if(p==='/__test/admin-session'){if(!adminSession||Date.parse(adminSession.expiresAt)<Date.now()+60000)adminSession=await auth.login({email:adminEmail,password:state.adminPassword,deviceName:'本地教学验收工作台'},randomUUID(),'127.0.0.1');json(res,adminSession);return;}
  if(p.startsWith('/v1/admin/')){proxy(req,res,'http://127.0.0.1:3106'+req.url);return;}
  const assets=path.join(root,'apps/ops/dist');const file=path.resolve(assets,'.'+decodeURIComponent(p));if(file!==assets&&!file.startsWith(assets+path.sep)){json(res,{error:'invalid_path'},400);return;}
  const target=fs.existsSync(file)&&fs.statSync(file).isFile()?file:path.join(assets,'index.html');res.writeHead(200,{'content-type':target.endsWith('.js')?'text/javascript':target.endsWith('.css')?'text/css':target.endsWith('.png')?'image/png':'text/html;charset=utf-8','cache-control':'no-store'});fs.createReadStream(target).pipe(res);return;
 }
 }catch(e){json(res,{error:e instanceof Error?e.message:'操作失败'},400);}});
 server.on('upgrade',(req,socket,head)=>{if(!actor||!state.enabled||!allowedRequest(req,port)){socket.destroy();return;}if(req.url==='/__test/api/v1/voice-study/socket'){
  const upstream=connectTls({host:'test-api.readyoufife.com',port:443,servername:'test-api.readyoufife.com'},()=>{
   const headers={...req.headers,host:'test-api.readyoufife.com'};delete headers.origin;delete headers.cookie;delete headers.referer;delete headers.authorization;
   upstream.write(`GET /v1/voice-study/socket HTTP/1.1\r\n${Object.entries(headers).map(([k,v])=>`${k}: ${v}`).join('\r\n')}\r\n\r\n`);
   if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);
  });upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());return;
 }
 const upstream=createConnection(8085,'127.0.0.1',()=>{upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries({...req.headers,host:'127.0.0.1:8085'}).map(([k,v])=>`${k}: ${v}`).join('\r\n')}\r\n\r\n`);if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});servers.push(server);
}
await listen(8300);await listen(8301);for(const actor of state.actors)await listen(actor.port,actor);
console.log('统一测试工作台：http://127.0.0.1:8300 （连接独立测试环境）');
let closing=false;async function close(){if(closing)return;closing=true;for(const s of servers)s.close();expo.kill();tunnel.kill();await database.end();await ops.close();process.exit(0);}process.on('SIGTERM',close);process.on('SIGINT',close);tunnel.on('exit',()=>void close());
