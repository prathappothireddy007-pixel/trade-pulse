export type WSMessageHandler = (msg: { type: string; data?: any; closed_ids?: number[] }) => void;

export class TradePulseWebSocket {
  private ws: WebSocket | null = null;
  private retryCount = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private onMessage: WSMessageHandler;
  private onStatusChange: (connected: boolean) => void;

  constructor(onMessage: WSMessageHandler, onStatusChange: (connected: boolean) => void) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  connect(): void {
    this.closedManually = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/stream`;
    try {
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        this.retryCount = 0;
        this.onStatusChange(true);
        this.startHeartbeat();
      };
      this.ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data);
          this.onMessage(parsed);
        } catch {
          // ignore malformed payload
        }
      };
      this.ws.onclose = () => {
        this.onStatusChange(false);
        this.stopHeartbeat();
        if (!this.closedManually) {
          this.scheduleReconnect();
        }
      };
      this.ws.onerror = () => {
        this.onStatusChange(false);
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send('ping');
      }
    }, 15000);
  }

  private stopHeartbeat(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null || this.retryCount >= 3) return;
    const delay = Math.min(15000, 1000 * Math.pow(2, this.retryCount));
    this.retryCount += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedManually) {
        this.connect();
      }
    }, delay);
  }

  disconnect(): void {
    this.closedManually = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}
