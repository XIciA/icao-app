import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import { VoiceStudyService } from '../../src/voice-study/voice-study.service';

// Real network turns let control frames arrive while application timers are fake.
const realTimeout = globalThis.setTimeout;
const networkTurn = () => new Promise(resolve => realTimeout(resolve, 15));

describe('realtime connection liveness with a local synthetic provider', () => {
  let provider: WebSocketServer;
  let http: Server;
  let service: VoiceStudyService;
  let providerClient: WebSocket | undefined;
  const sockets: WebSocket[] = [];
  const charge = vi.fn(async () => {});
  let url = '';

  beforeEach(async () => {
    vi.stubEnv('ICAO_DATA_ENVIRONMENT', 'production');
    vi.stubEnv('ICAO_VOICE_STUDY_ENABLED', '1');
    vi.stubEnv('DOUBAO_REALTIME_API_KEY', 'synthetic-local-only');
    vi.stubEnv('ICAO_VOICE_MAX_CONCURRENT_SESSIONS', '1');
    charge.mockClear();
    vi.useFakeTimers();
    provider = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await once(provider, 'listening');
    const address = provider.address();
    if (!address || typeof address === 'string') throw new Error('bad_test_address');
    const providerPort = address.port;
    provider.on('connection', socket => {
      socket.on('message', raw => {
        if (JSON.parse(String(raw)).type === 'session.create') {
          socket.send(JSON.stringify({ type: 'session.created' }));
        }
      });
    });
    class LocalVoice extends VoiceStudyService {
      protected override openProvider() {
        providerClient = new WebSocket(`ws://127.0.0.1:${providerPort}`);
        return providerClient;
      }
    }
    service = new LocalVoice();
    http = createServer();
    service.attach(http);
    http.listen(0, '127.0.0.1');
    await once(http, 'listening');
    const local = http.address();
    if (!local || typeof local === 'string') throw new Error('bad_test_address');
    url = `ws://127.0.0.1:${local.port}/v1/voice-study/socket`;
  });

  afterEach(async () => {
    service?.onModuleDestroy();
    for (const socket of sockets.splice(0)) socket.terminate();
    for (const socket of provider?.clients ?? []) socket.terminate();
    providerClient?.terminate();
    await networkTurn();
    await new Promise<void>(resolve => http?.close(() => resolve()));
    await new Promise<void>(resolve => provider?.close(() => resolve()));
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  async function connect(userId: string, autoPong = true) {
    const ticket = service.issue(userId, { mode: 'free', context: '' }, async () => {}, charge);
    const socket = new WebSocket(url, ['icao-ticket.' + ticket.ticket], { autoPong });
    sockets.push(socket);
    const [raw] = await once(socket, 'message');
    expect(JSON.parse(String(raw)).type).toBe('session.created');
    return socket;
  }

  it('keeps a muted legacy client alive through protocol pong without audio messages', async () => {
    const socket = await connect('muted');
    const ping = vi.fn();
    socket.on('ping', ping);
    for (let index = 0; index < 5; index++) {
      await vi.advanceTimersByTimeAsync(10_000);
      await networkTurn();
    }
    expect(ping).toHaveBeenCalledTimes(5);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    expect(charge.mock.calls.length).toBeGreaterThan(1);
  });

  it('stops billing and frees capacity when a peer never answers protocol ping', async () => {
    const socket = await connect('disconnected', false);
    const closed = once(socket, 'close');
    await vi.advanceTimersByTimeAsync(10_000);
    await networkTurn();
    await vi.advanceTimersByTimeAsync(10_000);
    await closed;
    await networkTurn();
    const chargedAtClose = charge.mock.calls.length;
    expect(providerClient?.readyState).toBe(WebSocket.CLOSED);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(charge).toHaveBeenCalledTimes(chargedAtClose);
    expect((await connect('next-account')).readyState).toBe(WebSocket.OPEN);
  });

  it('terminates a provider that never acknowledges closing within the grace period', async () => {
    const socket = await connect('closing');
    for (const peer of provider.clients) peer.pause();
    const closed = once(socket, 'close');
    socket.close();
    await closed;
    await networkTurn();
    expect(providerClient?.readyState).toBe(WebSocket.CLOSING);
    const chargedAtClose = charge.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    await networkTurn();
    expect(providerClient?.readyState).toBe(WebSocket.CLOSED);
    expect(charge).toHaveBeenCalledTimes(chargedAtClose);
  });
});
