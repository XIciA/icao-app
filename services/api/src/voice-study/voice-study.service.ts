import { VoiceAuthorizationMonitor } from './voice-authorization';
import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { allowedClientEvent, checkVoiceUpgrade, safeProviderEvent, voiceSession } from './voice-protocol';

type Ticket = { userId: string; expiresAt: number; mode: 'free' | 'opi' | 'practice'; context: string; reauthorize: () => Promise<void> };
const MAX_SESSION_MS = 20 * 60_000;
/**
 * The account allowlist remains the production authority. The isolated testing
 * environment admits every authenticated account (user-authorized 2026-12-06);
 * AI consent and session re-authorization still apply to every account.
 */
export function voicePracticeAllowed(userId: string, environment: NodeJS.ProcessEnv = process.env) {
  if (environment.ICAO_DATA_ENVIRONMENT === 'testing') return true;
  return (environment.ICAO_VOICE_ALLOWED_USERS ?? '').split(',').map(value => value.trim()).filter(Boolean).includes(userId);
}
@Injectable()
export class VoiceStudyService {
  private tickets = new Map<string, Ticket>();
  private active = new Map<string, WebSocket>();
  private server?: WebSocketServer;

  issue(userId: string, input: Pick<Ticket, 'mode' | 'context'>, reauthorize: () => Promise<void>) {
    if (process.env.ICAO_VOICE_STUDY_ENABLED !== '1' || !process.env.DOUBAO_REALTIME_API_KEY) throw new ServiceUnavailableException('voice_service_not_configured');
    if (!voicePracticeAllowed(userId)) throw new ForbiddenException('voice_preview_not_enabled');
    const now = Date.now();
    for (const [key, value] of this.tickets) if (value.expiresAt <= now || value.userId === userId) this.tickets.delete(key);
    if (this.tickets.size >= 200) throw new ServiceUnavailableException('voice_service_busy');
    const ticket = randomBytes(32).toString('base64url');
    this.tickets.set(ticket, { ...input, userId, reauthorize, expiresAt: now + 30_000 });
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

  private connect(client: WebSocket, ticket: Ticket) {
    this.active.get(ticket.userId)?.close(1000, 'replaced');
    this.active.set(ticket.userId, client);
    const upstream = new WebSocket('wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue', { headers: { 'X-Api-Key': process.env.DOUBAO_REALTIME_API_KEY! }, maxPayload: 2 * 1024 * 1024, handshakeTimeout: 15_000 });
    const authority = new VoiceAuthorizationMonitor(ticket.reauthorize, () => { upstream.close(); client.close(1008, 'authorization_expired'); });
    let ready = false;
    let bytesThisSecond = 0;
    let intervalStart = Date.now();
    const timeout = setTimeout(() => client.close(1000, 'duration_limit'), MAX_SESSION_MS);
    const connectTimeout = setTimeout(() => { if (!ready) client.close(1011, 'provider_unavailable'); }, 20_000);
    const close = () => {
      clearTimeout(timeout); clearTimeout(connectTimeout); authority.stop();
      if (this.active.get(ticket.userId) === client) this.active.delete(ticket.userId);
      upstream.close();
    };
    client.on('close', close);
    client.on('error', close);
    upstream.on('open', () => upstream.send(JSON.stringify(voiceSession(ticket.mode, ticket.context, process.env.DOUBAO_REALTIME_VOICE ?? 'zh_female_vv_jupiter_bigtts'))));
    upstream.on('message', (data) => {
      if (!authority.canForward || client.readyState !== WebSocket.OPEN) return;
      if (client.bufferedAmount > 1024 * 1024) { client.close(1013, 'slow_connection'); return; }
      let event: Record<string, unknown> | undefined;
      try { event = safeProviderEvent(JSON.parse(data.toString())); } catch { client.close(1011, 'provider_protocol_error'); return; }
      if (!event) return;
      if (event.type === 'session.created') {
        ready = true; clearTimeout(connectTimeout);
        let question = ''; try { question = String(JSON.parse(ticket.context).question ?? ''); } catch { /* Empty context uses the generic greeting. */ }
        upstream.send(JSON.stringify({ type: 'speech_text_buffer.commit', text: ticket.mode !== 'free' && question ? question : '你好，我们开始练习吧。' }));
      }
      // Never forward vendor diagnostics, headers or credentials to clients.
      if (event.type === 'error') client.send(JSON.stringify({ type: 'error', code: 'voice_provider_error' }));
      else client.send(JSON.stringify(event));
    });
    upstream.on('error', () => client.close(1011, 'provider_unavailable'));
    upstream.on('close', () => client.close(1000, 'provider_closed'));
    client.on('message', (data) => {
      if (!authority.canForward) return;
      if (Date.now() - intervalStart > 1000) { bytesThisSecond = 0; intervalStart = Date.now(); }
      bytesThisSecond += Buffer.byteLength(data.toString());
      if (bytesThisSecond > 160_000) { client.close(1008, 'rate_limit'); return; }
      let event: unknown;
      try { event = JSON.parse(data.toString()); } catch { client.close(1008, 'invalid_event'); return; }
      if (!allowedClientEvent(event)) { client.close(1008, 'invalid_event'); return; }
      if (!ready || upstream.readyState !== WebSocket.OPEN) return;
      if (upstream.bufferedAmount > 256_000) { client.close(1013, 'slow_connection'); return; }
      const incoming = event as Record<string, unknown>;
      if (incoming.type === 'study.context') {
        ticket.context = String(incoming.context);
        const updated = voiceSession(ticket.mode, ticket.context, process.env.DOUBAO_REALTIME_VOICE ?? 'zh_female_vv_jupiter_bigtts');
        upstream.send(JSON.stringify({ type: 'session.update', session: updated.session }));
      } else upstream.send(JSON.stringify(event));
    });
  }

  onModuleDestroy() { for (const client of this.active.values()) client.close(1001, 'shutdown'); this.server?.close(); this.tickets.clear(); }
}
