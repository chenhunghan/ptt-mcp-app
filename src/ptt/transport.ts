import { ConnectionLost } from "./errors.ts";

/** An open connection. Whoever opens it says where to put what arrives and what to do at its end. */
export type Transport = {
  send(bytes: Uint8Array): void;
  close(): void;
};

export type TransportEvents = {
  message(bytes: Uint8Array): void;
  closed(): void;
};

export type Connect = (events: TransportEvents) => Promise<Transport>;

// PTT answers 404 when a slash follows, and turns away any other Origin
export const PTT_URL = "wss://ws.ptt.cc/bbs";
export const PTT_ORIGIN = "https://term.ptt.cc";
/** The Origin can only be that of PTT's own web terminal, so this says who it really is. */
const USER_AGENT = "ptt-mcp-app";
const CONNECT_TIMEOUT = 15_000;

type Socket = Pick<WebSocket, "send" | "close"> & {
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  addEventListener(type: "close" | "error" | "open", listener: () => void): void;
};

function overSocket(socket: Socket, events: TransportEvents): Transport {
  let open = true;
  const end = () => {
    if (!open) return;
    open = false;
    events.closed();
  };
  socket.addEventListener("message", ({ data }) => {
    if (data instanceof ArrayBuffer) events.message(new Uint8Array(data));
    else if (typeof data === "string") events.message(new TextEncoder().encode(data));
  });
  socket.addEventListener("close", end);
  socket.addEventListener("error", end);
  return {
    send(bytes) {
      if (!open) throw new ConnectionLost();
      socket.send(bytes);
    },
    close() {
      open = false;
      socket.close();
    },
  };
}

/** For Node: its WebSocket takes headers, which browsers' doesn't. */
export function fromNode(url = PTT_URL, origin = PTT_ORIGIN): Connect {
  return (events) =>
    new Promise((resolve, reject) => {
      const socket = new (WebSocket as unknown as new (url: string, options: object) => WebSocket)(url, { headers: { Origin: origin, "User-Agent": USER_AGENT } });
      socket.binaryType = "arraybuffer";
      const refuse = () => {
        clearTimeout(timer);
        reject(new ConnectionLost("PTT couldn't be reached"));
      };
      const timer = setTimeout(() => {
        refuse();
        socket.close();
      }, CONNECT_TIMEOUT);
      socket.addEventListener("error", refuse);
      socket.addEventListener("close", refuse);
      const transport = overSocket(socket as unknown as Socket, events);
      socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(transport);
      });
    });
}

/** For Cloudflare Workers, where a WebSocket with headers is opened with fetch. */
export function fromWorker(url = PTT_URL, origin = PTT_ORIGIN): Connect {
  return async (events) => {
    const giveUp = new AbortController();
    const timer = setTimeout(() => giveUp.abort(), CONNECT_TIMEOUT);
    let response: Response;
    try {
      response = await fetch(url.replace(/^ws/, "http"), { headers: { Upgrade: "websocket", Origin: origin, "User-Agent": USER_AGENT }, signal: giveUp.signal });
    } catch {
      throw new ConnectionLost("PTT couldn't be reached");
    } finally {
      clearTimeout(timer);
    }
    const socket = (response as unknown as { webSocket?: WebSocket & { accept(options?: object): void } }).webSocket;
    if (!socket) {
      await response.body?.cancel();
      throw new ConnectionLost(`PTT didn't open a connection: it answered with ${response.status}`);
    }
    const transport = overSocket(socket as unknown as Socket, events);
    socket.binaryType = "arraybuffer";
    socket.accept();
    return transport;
  };
}
