// One WebSocket per place. Reconnects with backoff and re-sends hello; moving between
// places closes the old socket (after telling the server it is a move, not a leave).
import type { ClientMsg, RoomId, ServerMsg } from "../../shared/protocol";
import { WS_BASE } from "../config";

export type NetStatus = "connecting" | "open" | "closed" | "full";

export class Net {
  private ws: WebSocket | null = null;
  private room: RoomId | null = null;
  private retry = 0;
  private retryTimer = 0;
  private pingTimer = 0;
  private hello: () => ClientMsg;
  onMessage: (m: ServerMsg) => void = () => {};
  onStatus: (s: NetStatus) => void = () => {};

  constructor(hello: () => ClientMsg) {
    this.hello = hello;
  }

  get open(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  connect(room: RoomId): void {
    this.drop(true);
    this.room = room;
    this.retry = 0;
    this.dial();
  }

  private dial(): void {
    if (!this.room) return;
    this.onStatus("connecting");
    const ws = new WebSocket(`${WS_BASE}/room/${encodeURIComponent(this.room)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus("open");
      this.send(this.hello());
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.open && ws.send("ping"), 25_000);
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== "string" || e.data === "pong") return;
      let m: ServerMsg;
      try {
        m = JSON.parse(e.data) as ServerMsg;
      } catch {
        return;
      }
      if (m.t === "full") this.onStatus("full");
      this.onMessage(m);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      clearInterval(this.pingTimer);
      this.ws = null;
      if (e.code === 4000) return this.onStatus("full");
      this.onStatus("closed");
      const wait = Math.min(15_000, 800 * 2 ** this.retry++);
      this.retryTimer = window.setTimeout(() => this.dial(), wait);
    };
  }

  send(m: ClientMsg): void {
    if (this.open) this.ws!.send(JSON.stringify(m));
  }

  /** Close the current socket. `moving` tells peers this is a move between places. */
  drop(moving = false): void {
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    if (moving && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "moving" } satisfies ClientMsg));
    ws.onclose = null;
    ws.close(1000, moving ? "move" : "bye");
  }
}
