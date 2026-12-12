import type { VoiceSessionUsage } from './voice-billing.service';
import { VoiceMeter } from './voice-meter';
import { VoiceAuthorizationMonitor } from './voice-authorization';
import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { allowedClientEvent, checkVoiceUpgrade, safeProviderEvent, voiceSession } from './voice-protocol';

type Charge = (sequence: number, open: () => boolean) => Promise<void>;
type Observe = (usage: VoiceSessionUsage) => Promise<void>;
type Ticket = { observe?: Observe; charge?: Charge; intervalMs?: number; userId: string; expiresAt: number; mode: 'free' | 'opi' | 'practice'; context: string; reauthorize: () => Promise<void> };
const MAX_SESSION_MS = 20 * 60_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const CLOSE_GRACE_MS = 5_000;
@Injectable()
export class VoiceStudyService {
  private tickets = new Map<string, Ticket>();
  private active = new Map<string, { socket: WebSocket; end: (code: number, reason: string) => void }>();
  private server?: WebSocketServer;

  issue(userId: string, input: Pick<Ticket, 'mode' | 'context'>, reauthorize: () => Promise<void>, charge?: Charge, intervalMs?: number, observe?: Observe) {
    if (process.env.ICAO_VOICE_STUDY_ENABLED !== '1' || !process.env.DOUBAO_REALTIME_API_KEY) throw new ServiceUnavailableException('voice_service_not_configured');
    if (process.env.ICAO_DATA_ENVIRONMENT !== 'testing' && !charge) throw new ForbiddenException('voice_membership_required');
    const now = Date.now();
    for (const [key, value] of this.tickets) if (value.expiresAt <= now || value.userId === userId) this.tickets.delete(key);
    if (this.tickets.size >= 200) throw new ServiceUnavailableException('voice_service_busy');
    const ticket = randomBytes(32).toString('base64url');
    this.tickets.set(ticket, { ...input, userId, reauthorize, charge, intervalMs, observe, expiresAt: now + 30_000 });
    return { ticket, expiresInSeconds: 30, maxDurationSeconds: MAX_SESSION_MS / 1000, socketPath: '/v1/voice-study/socket' };
  }

  attach(server: Server, allowedOrigins: string[] = []) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 40_000 });
    this.server = wss;
    server.on('upgrade', (request, socket, head) => {
      const upgrade = checkVoiceUpgrade(request.url, request.headers.origin, allowedOrigins);
      if (upgrade.status) { socket.end(`HTTP/1.1 ${upgrade.status} Rejected\r\nConnection: close\r\n\r\n`); return; }
      if (upgrade.path !== '/v1/voice-study/socket') return;
      // Ticket goes in subprotocol, not URL/query/access logs. It is single use.
      const protocols = String(request.headers['sec-websocket-protocol'] ?? '').split(',').map(value => value.trim());
      const token = protocols.find(value => value.startsWith('icao-ticket.'))?.slice(12) ?? '';
      const ticket = this.tickets.get(token);
      this.tickets.delete(token);
      if (!ticket || ticket.expiresAt <= Date.now()) { socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return; }
      const authTimeout = setTimeout(() => socket.destroy(), 5_000);
      void ticket.reauthorize().then(() => {
        clearTimeout(authTimeout); if (socket.destroyed) return;
        wss.handleUpgrade(request, socket, head, client => this.connect(client, ticket));
      }, () => { clearTimeout(authTimeout); socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); });
    });
  }

  protected openProvider() {
    return new WebSocket('wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue', { headers: { 'X-Api-Key': process.env.DOUBAO_REALTIME_API_KEY! }, maxPayload: 2 * 1024 * 1024, handshakeTimeout: 15_000 });
  }

  private connect(client: WebSocket, ticket: Ticket) {
    const configured = Number(process.env.ICAO_VOICE_MAX_CONCURRENT_SESSIONS ?? 10);
    const limit = Number.isInteger(configured) && configured >= 1 && configured <= 200 ? configured : 10;
    if (!this.active.has(ticket.userId) && this.active.size >= limit) {
      client.send(JSON.stringify({ type: 'error', code: 'voice_service_busy' }));
      client.close(1013, 'voice_service_busy'); return;
    }
    this.active.get(ticket.userId)?.end(1000, 'replaced');
    const upstream = this.openProvider();
    const authority = new VoiceAuthorizationMonitor(ticket.reauthorize, () => { end(1008, 'authorization_expired'); }, 30_000, () => flush());
    const connectedAt = performance.now();
    let readyAt = 0;
    let failed = false;
    let closed = false;
    let bufferedBytes = 0;
    const buffered: Array<{bytes: number; run: () => void}> = [];
    const flush = () => { while (buffered.length && authority.canForward && (!meter || meter.canForward) && !closed) { const item = buffered.shift()!; bufferedBytes -= item.bytes; item.run(); } };
    const meter = ticket.charge ? new VoiceMeter(ticket.charge, code => {
      if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify({ type: 'error', code }));
      end(1008, code);
    }, flush, ticket.intervalMs) : undefined;
    const forwardAuthorized = (bytes: number, run: () => void) => {
      if (closed) return;
      if (authority.canForward && (!meter || meter.canForward)) { run(); return; }
      if (bufferedBytes + bytes > 512_000) { end(1013, 'slow_connection'); return; }
      bufferedBytes += bytes; buffered.push({bytes, run});
    };
    let ready = false;
    let starting = false;
    let bytesThisSecond = 0;
    let intervalStart = Date.now();
    // Protocol ping/pong works with existing browser and native WebSocket clients,
    // including a muted call. Do not infer connectivity from microphone activity.
    let expectedPong: Buffer | undefined;
    client.on('pong', data => { if (expectedPong?.equals(data)) expectedPong = undefined; });
    const timeout = setTimeout(() => end(1000, 'duration_limit'), MAX_SESSION_MS);
    const connectTimeout = setTimeout(() => { if (!ready) end(1011, 'provider_unavailable'); }, 20_000);
    const close = () => {
      if (closed) return;
      closed = true;
      const endedAt = performance.now();
      void ticket.observe?.({ failed: failed || !ready, connectMs: (readyAt || endedAt) - connectedAt,
        durationMs: readyAt ? endedAt - readyAt : 0, points: meter?.pointsCharged ?? 0 }).catch(() => {
          // Billing remains authoritative in the transactional wallet ledger.
          console.warn('voice_usage_observation_failed');
        });
      meter?.stop(); buffered.length = 0; bufferedBytes = 0;
      clearTimeout(timeout); clearTimeout(connectTimeout); clearInterval(heartbeat); authority.stop();
      if (this.active.get(ticket.userId)?.socket === client) this.active.delete(ticket.userId);
      // A half-open peer may never acknowledge a close handshake. Release the
      // provider connection within a bounded grace period after billing stops.
      if (upstream.readyState !== WebSocket.CLOSED) {
        const terminateUpstream = setTimeout(() => upstream.terminate(), CLOSE_GRACE_MS);
        terminateUpstream.unref();
        upstream.once('close', () => clearTimeout(terminateUpstream));
        upstream.close();
      }
    };
    const end = (code: number, reason: string) => { failed ||= code === 1011; close(); client.close(code, reason); };
    this.active.set(ticket.userId, { socket: client, end });
    client.on('close', close);
    client.on('error', close);
    const heartbeat = setInterval(() => {
      if (closed) return;
      if (expectedPong) {
        end(1001, 'connection_timeout');
        client.terminate();
        return;
      }
      expectedPong = randomBytes(8);
      client.ping(expectedPong, false, error => { if (error && !closed) { end(1001, 'connection_timeout'); client.terminate(); } });
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();
    upstream.on('open', () => upstream.send(JSON.stringify(voiceSession(ticket.mode, ticket.context, process.env.DOUBAO_REALTIME_VOICE ?? 'zh_female_vv_jupiter_bigtts'))));
    upstream.on('message', (data) => {
      if (closed || client.readyState !== WebSocket.OPEN) return;
      if (client.bufferedAmount > 1024 * 1024) { end(1013, 'slow_connection'); return; }
      let event: Record<string, unknown> | undefined;
      try { event = safeProviderEvent(JSON.parse(data.toString())); } catch { end(1011, 'provider_protocol_error'); return; }
      if (!event) return;
      if (event.type === 'session.created') {
        if (starting) return;
        starting = true;
        const begin = async () => {
          if (meter) await meter.start();
          if (closed || client.readyState !== WebSocket.OPEN || upstream.readyState !== WebSocket.OPEN || (meter && !meter.canForward)) return;
          ready = true; readyAt = performance.now(); clearTimeout(connectTimeout);
          let question = ''; try { question = String(JSON.parse(ticket.context).question ?? ''); } catch { /* Empty context uses the generic greeting. */ }
          const openingText = ticket.mode !== 'free' && question ? question : '你好，我们开始练习吧。';
          upstream.send(JSON.stringify({ type: 'speech_text_buffer.commit', text: openingText }));
          // Direct TTS does not emit the model output-text stream. Share the exact spoken text.
          client.send(JSON.stringify({ ...event, opening_text: openingText }));
          flush();
        };
        void begin().catch(() => end(1011, 'provider_unavailable')); return;
      }
      // Never forward vendor diagnostics, headers or credentials to clients.
      if (event.type === 'error') {
        client.send(JSON.stringify({ type: 'error', code: 'voice_provider_error' }));
        end(1011, 'voice_provider_error');
      }
      else forwardAuthorized(Buffer.byteLength(data.toString()), () => { if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(event)); });
    });
    upstream.on('error', () => end(1011, 'provider_unavailable'));
    upstream.on('close', () => end(1000, 'provider_closed'));
    client.on('message', (data) => {
      if (closed) return;
      if (Date.now() - intervalStart > 1000) { bytesThisSecond = 0; intervalStart = Date.now(); }
      bytesThisSecond += Buffer.byteLength(data.toString());
      if (bytesThisSecond > 160_000) { end(1008, 'rate_limit'); return; }
      let event: unknown;
      try { event = JSON.parse(data.toString()); } catch { end(1008, 'invalid_event'); return; }
      if (!allowedClientEvent(event)) { end(1008, 'invalid_event'); return; }
      if (!ready || upstream.readyState !== WebSocket.OPEN) return;
      if (upstream.bufferedAmount > 256_000) { end(1013, 'slow_connection'); return; }
      forwardAuthorized(Buffer.byteLength(data.toString()), () => {
        if (upstream.readyState !== WebSocket.OPEN) return;
        const incoming = event as Record<string, unknown>;
        if (incoming.type === 'study.context') {
          ticket.context = String(incoming.context);
          const updated = voiceSession(ticket.mode, ticket.context, process.env.DOUBAO_REALTIME_VOICE ?? 'zh_female_vv_jupiter_bigtts');
          upstream.send(JSON.stringify({ type: 'session.update', session: updated.session }));
        } else upstream.send(JSON.stringify(event));
      });
    });
  }

  onModuleDestroy() { for (const entry of this.active.values()) entry.end(1001, 'shutdown'); this.server?.close(); this.tickets.clear(); }
}
