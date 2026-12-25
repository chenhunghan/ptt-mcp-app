/**
 * An imitation of PTT for the tests of everything above the library. Its
 * pages are those of the recordings; which one comes depends on what's typed
 * and on how the test sets it up. Where PTT's own software never showed a page on
 * the local BBS, such as a locked account, the test gives the words.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import { encode } from "../../src/ptt/big5uao.ts";
import { ConnectionLost } from "../../src/ptt/errors.ts";
import type { Connect, Transport, TransportEvents } from "../../src/ptt/transport.ts";
import { follow, readRecording, type Turn } from "./ptt.ts";

export const READER = { id: "reader", password: "test1234" };

/** The answer to the nth keys of a recording */
const page = (name: string, nth: number): Turn => readRecording(name).turns.filter((turn) => "screen" in turn)[nth]!;
const words = (text: string): Turn => ({ screen: Buffer.from(`\x1b[H\x1b[2J${text}`).toString("base64") });
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

type End = (last?: string) => void;

export class Imitation {
  passwords: Record<string, string> = { reader: "test1234", stranger: "test1234", friend: "test5678" };
  /** What it takes in the second step of the sign-in; without it, there's no second step. */
  code: string | undefined;
  others: "none" | "some" | "too many" = "none";
  /** Shown after the password, whatever it is, before the connection ends */
  refusal: string | undefined;
  /** Shown at the next keys after the sign-in, before the connection ends */
  hangsUpWith: string | undefined;
  /** Nobody gets a connection. */
  down = false;
  /** Recordings to go on with after a sign-in, each for one. Without one, it answers what's in `knows`, in any order, and shows the main menu for the rest. */
  conversations: string[] = [];
  knows = "server/person";
  /** Whatever didn't fit the recordings */
  problems: string[] = [];

  connections = 0;
  /** Each password that was typed: PTT counts these as sign-ins. */
  signIns: string[] = [];
  /** Answers to the question about the other sessions */
  answers: string[] = [];
  goodbyes = 0;
  private live = new Set<End>();
  private dead = new Set<End>();

  get open(): number {
    return this.live.size;
  }

  /** Every connection breaks off, with this as its last page. */
  drop(last?: string): void {
    for (const end of this.live) end(last);
  }

  /** The connections there are now stay open, and get no answer any more. A new one does. */
  silence(): void {
    for (const line of this.live) this.dead.add(line);
  }

  connect: Connect = async (events) => {
    if (this.down) throw new ConnectionLost();
    this.connections++;
    return new Line(this, events, this.live, this.dead).transport;
  };
}

class Line {
  readonly transport: Transport;
  private readonly ptt: Imitation;
  private readonly events: TransportEvents;
  private readonly live: Set<End>;
  private readonly dead: Set<End>;
  private stage: "id" | "password" | "code" | "others" | "menu" = "id";
  private playing: Transport | undefined;
  private typed = "";
  private leaving = false;
  private id = "";
  private readonly end: End = (last) => {
    if (!this.live.delete(this.end)) return;
    setImmediate(() => {
      if (last !== undefined) this.events.message(encode(`\x1b[H\x1b[2J${last}`));
      this.events.closed();
    });
  };

  constructor(ptt: Imitation, events: TransportEvents, live: Set<End>, dead: Set<End>) {
    this.ptt = ptt;
    this.events = events;
    this.live = live;
    this.dead = dead;
    live.add(this.end);
    this.show(page("login/rows-100", 0));
    this.transport = {
      send: (bytes) => {
        // The size of the window
        if (bytes[0] === 0xff || dead.has(this.end) || !live.has(this.end)) return;
        if (this.playing) return this.playing.send(bytes);
        this.typed += latin1(bytes);
        this.answer();
      },
      close: () => void live.delete(this.end),
    };
  }

  private show(turn: Turn): void {
    if ("screen" in turn) setImmediate(() => this.live.has(this.end) && !this.dead.has(this.end) && this.events.message(new Uint8Array(Buffer.from(turn.screen, "base64"))));
  }

  private line(): string | undefined {
    const at = this.typed.indexOf("\r");
    if (at < 0) return undefined;
    const line = this.typed.slice(0, at);
    this.typed = this.typed.slice(at + 1).replace(/^\f/, "");
    return line;
  }

  private answer(): void {
    const { ptt } = this;
    if (this.stage === "menu") return this.menu();
    const line = this.line();
    if (line === undefined) return;
    if (this.stage === "id") {
      this.id = line;
      this.stage = "password";
      this.show(page("login/rows-100", 1));
    } else if (this.stage === "password") {
      ptt.signIns.push(line);
      if (ptt.refusal) return this.refuse(words(ptt.refusal));
      if (ptt.passwords[this.id] !== line) return this.refuse(page("login/wrong-password", 2));
      if (ptt.code) {
        this.stage = "code";
        this.show(page("login/two-factor", 2));
      } else this.letIn();
    } else if (this.stage === "code") {
      if (line === ptt.code) this.letIn();
      else this.show(page("login/two-factor-wrong", 3));
    } else {
      ptt.answers.push(line);
      if (line === "y") ptt.others = "none";
      else if (ptt.others === "too many") return this.end();
      this.stage = "menu";
      this.show(page("login/other-session", 3));
    }
  }

  private refuse(turn: Turn): void {
    this.show(turn);
    setImmediate(() => this.end());
  }

  private letIn(): void {
    if (this.ptt.others !== "none") {
      this.stage = "others";
      return this.show(page("login/other-session", 2));
    }
    this.stage = "menu";
    const name = this.ptt.conversations.shift();
    if (!name) return this.show(page("login/rows-100", 2));
    const { turns } = readRecording(name);
    // Up to the password it's always the same
    this.playing = follow(turns.slice(turns.findIndex((turn) => "keys" in turn && turn.keys === `${READER.password}\r`) + 1), this.events, {}, (typed, expected) => {
      if (expected) this.ptt.problems.push(`${name}: ${JSON.stringify(typed)} was typed, not ${JSON.stringify(expected)}`);
      this.playing = undefined;
      this.typed = typed;
      this.menu();
      return true;
    });
  }

  private menu(): void {
    if (this.typed.endsWith("G\rY\r")) {
      this.typed = "";
      this.leaving = true;
      return this.show(page("login/plain", 5));
    }
    if (this.leaving) {
      this.ptt.goodbyes++;
      return this.end();
    }
    if (!this.typed.endsWith("\f")) return;
    if (this.ptt.hangsUpWith !== undefined) return this.refuse({ screen: Buffer.from(encode(`\x1b[H\x1b[2J${this.ptt.hangsUpWith}`)).toString("base64") });
    const { turns } = readRecording(this.ptt.knows);
    const known = turns[turns.findIndex((turn) => "keys" in turn && turn.keys === this.typed) + 1];
    this.typed = "";
    this.show(known && "screen" in known ? known : page("login/rows-100", 3));
  }
}

/** The imitation at the address given as `url`, as PTT has it: another path or Origin isn't let in. Only on this computer. */
export async function serve(ptt: Pick<Imitation, "connect">): Promise<{ url: string; port: number; /** Who each connection said it was */ agents: (string | undefined)[]; stop(): Promise<void> }> {
  const agents: (string | undefined)[] = [];
  const http = createServer((_, res) => res.writeHead(404).end());
  const sockets = new WebSocketServer({ noServer: true });
  http.on("upgrade", (request, socket, head) => {
    const status = request.url !== "/bbs" ? "404 Not Found" : request.headers.origin !== "https://term.ptt.cc" ? "403 Forbidden" : undefined;
    if (status) return void socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    agents.push(request.headers["user-agent"]);
    sockets.handleUpgrade(request, socket, head, (ws) => {
      const line = ptt.connect({ message: (bytes) => ws.send(bytes), closed: () => ws.close() });
      line.catch(() => ws.terminate());
      ws.on("message", (bytes) => void line.then((open) => open.send(new Uint8Array(bytes as Buffer))));
      ws.on("close", () => void line.then((open) => open.close()));
    });
  });
  await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", resolve));
  const { port } = http.address() as AddressInfo;
  return {
    url: `ws://127.0.0.1:${port}/bbs`,
    port,
    agents,
    stop: () => {
      for (const ws of sockets.clients) ws.terminate();
      http.closeAllConnections();
      return new Promise((resolve) => http.close(() => resolve()));
    },
  };
}
