export type RemoteRole = 'tv' | 'camera';
export interface RemoteHand { x: number; y: number }
export type RemoteMessage =
  | { type: 'ready' }
  | { type: 'peer'; connected: boolean }
  | { type: 'hands'; hands: RemoteHand[] }
  | { type: 'usage'; remainingPercent: number }
  | { type: 'error'; message: string };

export function createRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, byte => alphabet[byte & 31]).join('');
}

export class RemoteLink {
  private socket: WebSocket | null = null;
  private closed = false;
  private reconnectTimer: number | null = null;
  private reconnectDelay = 1000;
  private lastSend = 0;

  constructor(
    private readonly code: string,
    private readonly role: RemoteRole,
    private readonly onMessage: (message: RemoteMessage) => void,
  ) {}

  connect(): void {
    if (this.closed || (this.socket && this.socket.readyState < WebSocket.CLOSING)) return;
    const url = new URL('/api/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.socket = new WebSocket(url);

    this.socket.addEventListener('open', () => {
      this.reconnectDelay = 1000;
      this.socket?.send(JSON.stringify({ type: 'join', code: this.code, role: this.role }));
    });
    this.socket.addEventListener('message', event => {
      try {
        const value = JSON.parse(String(event.data)) as RemoteMessage;
        this.onMessage(value);
      } catch {
        this.onMessage({ type: 'error', message: 'A message from the TV connection could not be read.' });
      }
    });
    this.socket.addEventListener('close', () => this.scheduleReconnect());
    this.socket.addEventListener('error', () => this.socket?.close());
  }

  sendHands(hands: RemoteHand[], now: number): void {
    if (now - this.lastSend < 100 || this.socket?.readyState !== WebSocket.OPEN) return;
    this.lastSend = now;
    this.socket.send(JSON.stringify({ type: 'hands', hands: hands.slice(0, 2) }));
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.socket?.close(1000, 'Session ended');
    this.socket = null;
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 10000);
    }, this.reconnectDelay);
  }
}
