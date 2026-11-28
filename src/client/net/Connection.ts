import type { ClientMsg, ServerMsg, ServerMsgOf, ServerMsgType } from '@shared/protocol';

type Handler<T extends ServerMsgType> = (m: ServerMsgOf<T>) => void;

/** Typed WebSocket wrapper: `net.on('kill', m => ...)`, `net.send({...})`. */
export class Connection {
  private ws: WebSocket | null = null;
  private handlers = new Map<string, Set<(m: never) => void>>();
  private closeHandlers = new Set<(wasOpen: boolean) => void>();
  private opened = false;

  get connected(): boolean { return this.ws?.readyState === WebSocket.OPEN && this.opened; }
  get active(): boolean { return this.ws !== null && this.ws.readyState <= WebSocket.OPEN; }

  on<T extends ServerMsgType>(type: T, fn: Handler<T>): void {
    let set = this.handlers.get(type);
    if (!set) { set = new Set(); this.handlers.set(type, set); }
    set.add(fn as (m: never) => void);
  }

  onClose(fn: (wasOpen: boolean) => void): void { this.closeHandlers.add(fn); }

  open(join: Extract<ClientMsg, { t: 'join' }>): void {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.opened = false;
    ws.onopen = () => { if (this.ws === ws) ws.send(JSON.stringify(join)); };
    ws.onmessage = (e: MessageEvent<string>) => {
      if (this.ws !== ws) return;
      let msg: ServerMsg;
      try { msg = JSON.parse(e.data) as ServerMsg; } catch { return; }
      if (msg.t === 'welcome') this.opened = true;
      this.handlers.get(msg.t)?.forEach((h) => h(msg as never));
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // a newer socket replaced this one, or we closed on purpose
      const was = this.opened;
      this.opened = false;
      this.ws = null;
      this.closeHandlers.forEach((h) => h(was));
    };
  }

  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Intentional close: no close handlers fire (so no bogus 'could not connect' error). */
  close(): void { const ws = this.ws; this.opened = false; this.ws = null; ws?.close(); }
}
