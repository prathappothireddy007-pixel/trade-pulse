import { getApiBase } from './api';

export type ConnectionMode = 'polling' | 'connected' | 'reconnecting';
export type WSMessageHandler = (msg: { type: string; data?: any; closed_ids?: number[] }) => void;

const WS_ENABLED = import.meta.env.VITE_ENABLE_WS === 'true';

export class TradePulseWebSocket {
  private ws: WebSocket | null = null;
  private retryCount = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private closedManually = false;
  private onMessage: WSMessageHandler;
  private onStatusChange: (mode: ConnectionMode) => void;

  constructor(onMessage: WSMessageHandler, onStatusChange: (mode: ConnectionMode) => void) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;
  }

  connect(): void {
    if (!WS_ENABLED) {
      this.onStatusChange('polling');
      return;
    }

    this.closedManually = false;
    const apiBase = getApiBase();
    let url: string;
    if (apiBase) {
      url = `${apiBase.replace(/^http/i, 'ws')}/ws/stream`;
    } else {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      url = `${proto}//${window.location.host}/ws/stream`;
    }
    try {
      this.ws = new WebSocket(url);
      this.ws.onopen = () => {
        this.retryCount = 0;
        this.onStatusChange('connected');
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
        this.stopHeartbeat();
        if (!this.closedManually) {
          this.onStatusChange('reconnecting');
          this.scheduleReconnect();
        }
      };
      this.ws.onerror = () => {
        this.onStatusChange('reconnecting');
      };
    } catch {
      this.onStatusChange('reconnecting');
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
    if (!WS_ENABLED || this.reconnectTimer !== null) return;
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
