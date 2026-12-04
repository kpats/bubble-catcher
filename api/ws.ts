import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { IncomingMessage } from 'node:http';

type Role = 'tv' | 'camera';
interface RemoteHand { x: number; y: number }
interface ClientSession {
  code: string;
  role: Role;
  id: string;
  abort: AbortController;
  lastUsageCheck: number;
}

const redisUrl = process.env.UPSTASH_REDIS_REST_KV_REST_API_URL?.replace(/\/$/, '');
const redisToken = process.env.UPSTASH_REDIS_REST_KV_REST_API_TOKEN;
const roomTtlSeconds = 30 * 60;
const presenceTtlSeconds = 60;
const freeMonthlyCommandLimit = 500_000;
const usageBatchSize = 50;
const server = createServer();
const socketServer = new WebSocketServer({ server, path: '/api/ws', maxPayload: 1024 });
const sessions = new Map<WebSocket, ClientSession>();
let commandsSinceUsageWrite = 0;

function usageKey(): string {
  return `bubble-usage:${new Date().toISOString().slice(0, 7)}`;
}

function send(socket: WebSocket, value: unknown): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(value));
}

function allowedOrigin(request: IncomingMessage): boolean {
  const value = request.headers.origin;
  if (!value) return false;
  try {
    const origin = new URL(value);
    return origin.hostname === 'bubble-catcher.vercel.app'
      || (origin.hostname.endsWith('.vercel.app') && origin.hostname.startsWith('bubble-catcher-'))
      || origin.hostname === 'localhost'
      || origin.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function validHands(value: unknown): value is RemoteHand[] {
  return Array.isArray(value) && value.length <= 2 && value.every(hand =>
    hand && typeof hand.x === 'number' && Number.isFinite(hand.x) && hand.x >= 0 && hand.x <= 1
    && typeof hand.y === 'number' && Number.isFinite(hand.y) && hand.y >= 0 && hand.y <= 1);
}

async function redisCommand<T = unknown>(command: Array<string | number>): Promise<T> {
  if (!redisUrl || !redisToken) throw new Error('TV connection service is not configured yet.');
  commandsSinceUsageWrite += 1;
  const shouldWriteUsage = commandsSinceUsageWrite >= usageBatchSize;
  if (shouldWriteUsage) commandsSinceUsageWrite = 0;
  const commands = shouldWriteUsage
    ? [['INCRBY', usageKey(), usageBatchSize + 1], command]
    : [command];
  const response = await fetch(`${redisUrl}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${redisToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  });
  if (!response.ok) throw new Error(`TV connection service returned ${response.status}.`);
  const results = await response.json() as Array<{ result?: unknown; error?: string }>;
  const failed = results.find(result => result.error);
  if (failed?.error) throw new Error(failed.error);
  const result = results[results.length - 1];
  return result?.result as T;
}

async function sendUsage(socket: WebSocket): Promise<void> {
  const used = Number(await redisCommand<string | null>(['GET', usageKey()]) ?? 0);
  if (!Number.isFinite(used)) return;
  const remainingPercent = Math.max(0, Math.floor(100 * (1 - used / freeMonthlyCommandLimit)));
  send(socket, { type: 'usage', remainingPercent });
}

async function publish(code: string, payload: unknown): Promise<void> {
  await redisCommand(['PUBLISH', `bubble-room:${code}`, JSON.stringify(payload)]);
}

async function subscribe(code: string, socket: WebSocket, session: ClientSession): Promise<void> {
  if (!redisUrl || !redisToken) throw new Error('TV connection service is not configured yet.');
  const response = await fetch(`${redisUrl}/subscribe/${encodeURIComponent(`bubble-room:${code}`)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${redisToken}`, Accept: 'text/event-stream' },
    signal: session.abort.signal,
  });
  if (!response.ok || !response.body) throw new Error('Could not open the temporary TV connection.');
  const reader = response.body.getReader();
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    while (!session.abort.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const event = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const line = event.split('\n').find(item => item.startsWith('data:'));
        if (line) {
          const data = line.slice(5).trim();
          if (data.startsWith('message,')) {
            const firstComma = data.indexOf(',');
            const secondComma = data.indexOf(',', firstComma + 1);
            const payloadText = data.slice(secondComma + 1);
            try {
              const payload = JSON.parse(payloadText) as { sender?: Role; type?: string };
              if (payload.sender !== session.role) send(socket, payload);
            } catch {
              // Ignore malformed messages in the transient relay.
            }
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
    await reader.cancel().catch(() => undefined);
  })().catch(error => {
    if (!session.abort.signal.aborted) {
      console.error('TV relay subscription failed:', error);
      send(socket, { type: 'error', message: 'The TV connection was interrupted. Reconnect and try again.' });
      socket.close(1011, 'Relay interrupted');
    }
  });
}

socketServer.on('connection', (socket, request) => {
  if (!allowedOrigin(request)) {
    socket.close(1008, 'Open Bubble Catcher to connect');
    return;
  }

  let session: ClientSession | null = null;
  socket.on('message', async raw => {
    let message: { type?: string; code?: string; role?: string; hands?: unknown };
    try {
      message = JSON.parse(raw.toString());
    } catch {
      send(socket, { type: 'error', message: 'The connection message was not valid.' });
      return;
    }

    if (!session && message.type === 'join') {
      const role = message.role;
      const code = String(message.code ?? '').toUpperCase();
      if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code) || (role !== 'tv' && role !== 'camera')) {
        send(socket, { type: 'error', message: 'Check the 10-character TV code and try again.' });
        return;
      }
      try {
        const roomKey = `bubble-room:${code}`;
        if (role === 'tv') {
          await redisCommand(['SET', roomKey, 'active', 'EX', roomTtlSeconds]);
        } else {
          const exists = await redisCommand<number>(['EXISTS', roomKey]);
          if (!exists) {
            send(socket, { type: 'error', message: 'TV not found. Check the code shown on the TV.' });
            return;
          }
        }
        const typedRole = role as Role;
        session = {
          code,
          role: typedRole,
          id: randomUUID(),
          abort: new AbortController(),
          lastUsageCheck: Date.now(),
        };
        sessions.set(socket, session);
        await redisCommand(['SET', `${roomKey}:${typedRole}`, session.id, 'EX', presenceTtlSeconds]);
        await subscribe(code, socket, session);
        const [tvPresent, cameraPresent] = await redisCommand<Array<string | null>>([
          'MGET', `${roomKey}:tv`, `${roomKey}:camera`,
        ]);
        await publish(code, { type: 'peer', sender: typedRole, role: typedRole, connected: true });
        send(socket, { type: 'ready' });
        send(socket, { type: 'peer', connected: typedRole === 'tv' ? Boolean(cameraPresent) : Boolean(tvPresent) });
        if (typedRole === 'tv') {
          void sendUsage(socket).catch(error => console.warn('Could not read Redis usage estimate:', error));
        }
      } catch (error) {
        send(socket, {
          type: 'error',
          message: error instanceof Error ? error.message : 'Could not connect to the TV.',
        });
        socket.close(1011, 'Pairing unavailable');
      }
      return;
    }

    if (!session) return;
    try {
      if (message.type === 'hands' && session.role === 'camera' && validHands(message.hands)) {
        await publish(session.code, { type: 'hands', sender: 'camera', hands: message.hands });
      }
    } catch (error) {
      console.error('TV relay message failed:', error);
      send(socket, { type: 'error', message: 'The TV connection was interrupted. Reconnect and try again.' });
      socket.close(1011, 'Relay interrupted');
    }
  });

  socket.on('close', () => {
    if (!session) return;
    session.abort.abort();
    sessions.delete(socket);
    const roomKey = `bubble-room:${session.code}`;
    void (async () => {
      const current = await redisCommand<string | null>(['GET', `${roomKey}:${session!.role}`]);
      if (current === session!.id) {
        await redisCommand(['DEL', `${roomKey}:${session!.role}`]);
        await publish(session!.code, {
          type: 'peer',
          sender: session!.role,
          role: session!.role,
          connected: false,
        });
      }
    })().catch(error => console.error('Could not close TV room cleanly:', error));
  });
});

setInterval(() => {
  for (const [socket, session] of sessions) {
    if (socket.readyState !== WebSocket.OPEN) continue;
    socket.ping();
    if (session.role === 'tv' && Date.now() - session.lastUsageCheck >= 60_000) {
      session.lastUsageCheck = Date.now();
      void sendUsage(socket).catch(error => console.warn('Could not refresh Redis usage estimate:', error));
    }
    void Promise.all([
      redisCommand(['EXPIRE', `bubble-room:${session.code}`, roomTtlSeconds]),
      redisCommand(['EXPIRE', `bubble-room:${session.code}:${session.role}`, presenceTtlSeconds]),
    ]).catch(error => {
      console.error('TV relay heartbeat failed:', error);
      send(socket, { type: 'error', message: 'The TV connection was interrupted. Reconnect and try again.' });
      socket.close(1011, 'Relay interrupted');
    });
  }
}, 20_000).unref();

export default server;
