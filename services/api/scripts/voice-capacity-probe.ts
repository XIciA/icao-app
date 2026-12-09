/** Synthetic local transport benchmark. Never calls a paid provider or an external database.
 * Usage: pnpm exec tsx scripts/voice-capacity-probe.ts [clients<=100] [seconds<=120]
 * Results measure this host and transport, not vendor quotas, inference latency or mobile networks.
 */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { WebSocket, WebSocketServer } from 'ws';
import { VoiceStudyService } from '../src/voice-study/voice-study.service';
async function main() {
const watchdog = setTimeout(() => { console.error('local_probe_timeout'); process.exit(1); }, 150_000);
const clients = Number(process.argv[2] ?? 10), seconds = Number(process.argv[3] ?? 15);
if (!Number.isInteger(clients) || clients < 1 || clients > 100 || !Number.isInteger(seconds) || seconds < 1 || seconds > 120) throw new Error('bounded_local_probe_required');
process.env.ICAO_DATA_ENVIRONMENT = 'production'; process.env.ICAO_VOICE_STUDY_ENABLED = '1';
process.env.DOUBAO_REALTIME_API_KEY = 'synthetic-local-only'; process.env.ICAO_VOICE_MAX_CONCURRENT_SESSIONS = String(clients);
const vendor = new WebSocketServer({ host: '127.0.0.1', port: 0 }); await once(vendor, 'listening');
const address = vendor.address(); if (typeof address === 'string') throw new Error('bad_probe_address');
vendor.on('connection', socket => socket.on('message', raw => {
  const event = JSON.parse(String(raw));
  if (event.type === 'session.create') socket.send(JSON.stringify({ type: 'session.created' }));
  if (event.type === 'input_audio_buffer.append') {
    const output = Buffer.alloc(960); Buffer.from(event.audio, 'base64').copy(output);
    socket.send(JSON.stringify({ type: 'response.output_audio.delta', delta: output.toString('base64') }));
  }
}));
class LocalVoice extends VoiceStudyService { protected override openProvider() { return new WebSocket(`ws://127.0.0.1:${address.port}`); } }
const service = new LocalVoice(), http = createServer(); service.attach(http); http.listen(0, '127.0.0.1'); await once(http, 'listening');
const local = http.address(); if (!local || typeof local === 'string') throw new Error('bad_probe_address');
const latencies: number[] = [], connectTimes: number[] = []; const sockets: WebSocket[] = []; let sent = 0, charged = 0, closed = 0, peakRss = process.memoryUsage().rss;
const delay = monitorEventLoopDelay({ resolution: 10 }); delay.enable(); const cpuStart = process.cpuUsage(); const started = performance.now();
for (let i = 0; i < clients; i++) {
  const ticket = service.issue(`local-${i}`, { mode: 'free', context: '' }, async () => { await new Promise(r => setTimeout(r, 120)); }, async (_sequence, open) => {
    await new Promise(r => setTimeout(r, 1)); if (open()) charged++;
  });
  const began = performance.now(); const socket = new WebSocket(`ws://127.0.0.1:${local.port}/v1/voice-study/socket`, ['icao-ticket.' + ticket.ticket]);
  sockets.push(socket); socket.on('close', () => closed++);
  await new Promise<void>((resolve, reject) => { socket.once('error', reject); socket.once('message', raw => { const event = JSON.parse(String(raw)); if (event.type !== 'session.created') reject(new Error('unexpected_probe_event')); else { connectTimes.push(performance.now() - began); resolve(); } }); });
  socket.on('message', raw => { const event = JSON.parse(String(raw)); if (event.type === 'response.output_audio.delta') latencies.push(performance.now() - Buffer.from(event.delta, 'base64').readDoubleLE(0)); });
}
// One extra connection must be rejected without opening a vendor session or charging.
let overflowCharged = false; const overflowTicket = service.issue('overflow', {mode:'free',context:''}, async()=>{}, async()=>{overflowCharged=true;});
const overflow = new WebSocket(`ws://127.0.0.1:${local.port}/v1/voice-study/socket`, ['icao-ticket.'+overflowTicket.ticket]);
const overflowEvent = await new Promise<string>((resolve, reject)=>{overflow.once('error',reject);overflow.once('message',raw=>resolve(JSON.parse(String(raw)).code));});
if (overflowEvent !== 'voice_service_busy' || overflowCharged) throw new Error('capacity_guard_failed');
const timer = setInterval(() => { const frame = Buffer.alloc(640); frame.writeDoubleLE(performance.now()); const event = JSON.stringify({type:'input_audio_buffer.append',audio:frame.toString('base64')}); for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) {socket.send(event);sent++;} peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 20);
await new Promise(r => setTimeout(r, seconds * 1000)); clearInterval(timer); await new Promise(r => setTimeout(r, 150));
const prematurelyClosed = closed; sockets.forEach(s => s.close()); await new Promise(r => setTimeout(r,100)); service.onModuleDestroy();
await new Promise<void>(r => http.close(()=>r())); await new Promise<void>(r => vendor.close(()=>r())); delay.disable();
const quantile = (v:number[], q:number) => Number([...v].sort((a,b)=>a-b)[Math.min(v.length-1,Math.floor(v.length*q))]?.toFixed(2));
console.log(JSON.stringify({scope:'local-synthetic-transport',clients,seconds,sent,received:latencies.length,prematurelyClosed,capacityGuard:true,
  rttP50Ms:quantile(latencies,.5),rttP95Ms:quantile(latencies,.95),rttP99Ms:quantile(latencies,.99),connectP95Ms:quantile(connectTimes,.95),
  eventLoopP99Ms:Number((delay.percentile(99)/1e6).toFixed(2)),peakRssMiB:Math.round(peakRss/1024/1024),chargedIntervals:charged,cpuMs:Math.round((process.cpuUsage(cpuStart).user+process.cpuUsage(cpuStart).system)/1000),elapsedMs:Math.round(performance.now()-started)},null,2));
clearTimeout(watchdog);
if(prematurelyClosed || sent !== latencies.length) process.exitCode=1;

}
void main().catch(error => { console.error(error.message); process.exitCode = 1; });
