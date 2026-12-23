import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname } from "node:path";
import { expect, onTestFinished } from "vitest";
import type { Connect, Transport, TransportEvents } from "../../src/ptt/transport.ts";

/**
 * PTT for the tests: conversations with PTT's own software, recorded on a
 * local BBS (see test/bbs) and played back. Never the real PTT.
 *
 * A recording only answers the keys it was made with. After a change to what
 * the library types, make them again: test/bbs/record.sh.
 */
const BBS = process.env.PTT_BBS;
export const RECORDING = BBS !== undefined;

/** Keys as text, so that a change shows in a diff, and what PTT answered as base64. */
export type Turn = { keys: string } | { screen: string } | { closed: true };
type Recording = { notes: Record<string, string>; turns: Turn[] };

export type PlayOptions = {
  /** PTT's answers in pieces of this many bytes. */
  pieces?: number;
  /** The connection breaks right after these keys were sent. */
  dropAfter?: string;
  /** No more answers after these keys, on a connection that stays open. */
  silentAfter?: string;
};

export type Ptt = {
  connect: Connect;
  /** Something the recording depends on, such as a code made from the time: played back with it. */
  note(name: string, value: () => string): string;
  /** All keys that were sent. */
  sent(): string;
  connections: number;
};

const fileOf = (name: string) => new URL(`../recordings/${name}.json`, import.meta.url).pathname;
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

export function ptt(name: string, options: PlayOptions = {}): Ptt {
  const log: { sent: string; problem?: string } = { sent: "" };
  const result = BBS ? record(name, log) : play(name, options, log);
  onTestFinished(() => expect(log.problem, "the recording doesn't fit").toBeUndefined());
  return result;
}

/** A conversation written by hand, for what a local BBS never says. Every string is one answer; each waits for keys first. PTT hangs up right before a null. */
export function scripted(...answers: (string | Uint8Array | null)[]): Ptt {
  const log = { sent: "" };
  const bytes = answers.map((answer) => (typeof answer === "string" ? new TextEncoder().encode(answer) : answer));
  const ptt: Ptt = {
    connections: 0,
    note: (_, value) => value(),
    sent: () => log.sent,
    connect: async (events) => {
      ptt.connections++;
      const rest = [...bytes];
      const answer = () =>
        setImmediate(() => {
          if (rest[0]) events.message(rest.shift()!);
          if (rest[0] === null) setImmediate(() => events.closed());
        });
      answer();
      return {
        send(keys) {
          // The size of the window isn't an answer
          if (keys[0] === 0xff) return;
          log.sent += latin1(keys);
          if (/[\r\x0c ]$/.test(latin1(keys))) answer();
        },
        close() {},
      };
    },
  };
  return ptt;
}

function play(name: string, options: PlayOptions, log: { sent: string; problem?: string }): Ptt {
  const { notes, turns } = readRecording(name);
  const ptt: Ptt = {
    connections: 0,
    note: (key) => notes[key]!,
    sent: () => log.sent,
    connect: async (events) => {
      ptt.connections++;
      const line = follow(turns, events, options, (typed, expected) => {
        log.problem = `${name}: ${JSON.stringify(typed)} was typed, not ${JSON.stringify(expected)}`;
        return false;
      });
      return {
        send(bytes) {
          if (line.open()) log.sent += latin1(bytes);
          line.send(bytes);
        },
        close: line.close,
      };
    },
  };
  return ptt;
}

export const readRecording = (name: string): Recording => JSON.parse(readFileSync(fileOf(name), "utf8")) as Recording;

/** Answers keys as these turns say. `other` hears about keys that don't fit, and says whether the connection goes on. */
export function follow(turns: Turn[], events: TransportEvents, options: PlayOptions, other: (typed: string, expected: string) => boolean): Transport & { open(): boolean } {
  const rest = [...turns];
  let pending = "";
  let open = true;
  let silent = false;
  const end = () => {
    if (open) setImmediate(() => events.closed());
    open = false;
  };
  const answer = () => {
    while (open && !silent && rest.length && !("keys" in rest[0]!)) {
      const turn = rest.shift()!;
      if ("closed" in turn) return end();
      const bytes = new Uint8Array(Buffer.from((turn as { screen: string }).screen, "base64"));
      const size = options.pieces ?? bytes.length;
      for (let at = 0; at < bytes.length; at += size) setImmediate(() => events.message(bytes.slice(at, at + size)));
    }
  };
  answer();
  return {
    open: () => open && !silent,
    send(bytes) {
      if (!open || silent) return;
      pending += latin1(bytes);
      while (pending) {
        const turn = rest[0];
        const expected = turn && "keys" in turn ? turn.keys : "";
        if (!expected || !(pending.startsWith(expected) || expected.startsWith(pending))) {
          const typed = pending;
          pending = "";
          return other(typed, expected) ? undefined : end();
        }
        if (pending.length < expected.length) return;
        pending = pending.slice(expected.length);
        rest.shift();
        if (options.dropAfter && expected.includes(options.dropAfter)) return end();
        if (options.silentAfter && expected.includes(options.silentAfter)) silent = true;
        answer();
      }
    },
    close() {
      open = false;
    },
  };
}

function record(name: string, log: { sent: string }): Ptt {
  const notes: Record<string, string> = {};
  const turns: Turn[] = [];
  onTestFinished(() => {
    mkdirSync(dirname(fileOf(name)), { recursive: true });
    const lines = turns.map((turn) => `    ${JSON.stringify(turn)}`).join(",\n");
    writeFileSync(fileOf(name), `{\n  "notes": ${JSON.stringify(notes)},\n  "turns": [\n${lines}\n  ]\n}\n`);
  });
  const ptt: Ptt = {
    connections: 0,
    note: (key, value) => (notes[key] ??= value()),
    sent: () => log.sent,
    connect: async (events) => {
      ptt.connections++;
      const add = (kind: "keys" | "screen", bytes: Buffer) => {
        const last = turns.at(-1) as Record<string, string> | undefined;
        const before = last?.[kind];
        if (kind === "keys") {
          log.sent += bytes.toString("latin1");
          // Asking again because PTT took long: a recording never does
          if (bytes.toString("latin1") !== "\f" || before === undefined) turns.push({ keys: bytes.toString("latin1") });
        } else if (before === undefined) turns.push({ screen: bytes.toString("base64") });
        else last!.screen = Buffer.concat([Buffer.from(before, "base64"), bytes]).toString("base64");
      };
      const line = await bbs(events, (bytes) => add("screen", bytes), () => turns.push({ closed: true }));
      return {
        send(bytes) {
          add("keys", Buffer.from(bytes));
          line.send(bytes);
        },
        close: () => line.close(),
      };
    },
  };
  return ptt;
}

/** A connection to the local BBS that isn't recorded, for what has to be there before the recording. */
export function bbs(...[events, heard, ended]: [...Parameters<Connect>, heard?: (bytes: Buffer) => void, ended?: () => void]): ReturnType<Connect> {
  return new Promise((resolve, reject) => {
    const [host, port] = BBS!.split(":");
    let ours = false;
    const socket = net.connect(Number(port), host, () =>
      resolve({
        send: (bytes) => void socket.write(bytes),
        close: () => {
          ours = true;
          socket.destroy();
        },
      }),
    );
    socket.on("data", (data) => {
      const bytes = Buffer.from(data as Buffer);
      heard?.(bytes);
      events.message(new Uint8Array(bytes));
    });
    socket.on("close", () => {
      if (!ours) ended?.();
      events.closed();
    });
    socket.on("error", reject);
  });
}
