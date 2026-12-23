/**
 * The owner's own computer: the built command with a data folder of its own,
 * and beside it the imitation of PTT. Nothing it does leaves this computer.
 */
import { execFileSync, spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { Browser, PIN } from "./browser.ts";
import { Imitation, READER, serve } from "./imitation.ts";

/** Short: a socket's path has a limit, though the server shouldn't depend on it */
const folder = () => mkdtempSync(join(tmpdir(), "ptt-"));

let built: string | undefined;
/** Builds the command, once for each test file. */
export function build(): string {
  if (!built) {
    const dir = folder();
    execFileSync(process.execPath, ["scripts/build-local.mjs", dir]);
    built = join(dir, "index.js");
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  }
  return built;
}

export const until = async (what: string, check: () => boolean | Promise<boolean>, ms = 10_000) => {
  for (const end = Date.now() + ms; !(await check()); await new Promise((r) => setTimeout(r, 25))) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
  }
};

export const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** As a crash or a power cut would, if it's still running. */
export function end(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // It ended by itself
  }
}

export async function startComputer(extra: Record<string, string> = {}) {
  const command = build();
  const root = folder();
  const dir = join(root, "data");
  const bin = join(root, "bin");
  mkdirSync(bin);
  // Instead of a browser window, a line in a file
  for (const name of ["open", "xdg-open"]) {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "$1" >> '${root}/opened'\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const ptt = new Imitation();
  const served = await serve(ptt);

  const env: Record<string, string> = {
    PATH: bin,
    HOME: root,
    PTT_DIR: dir,
    NODE_OPTIONS: `--import=${resolve("test/local/preload.mjs")}`,
    TEST_PTT_PORT: String(served.port),
    TEST_NOTES: root,
    ...extra,
  };
  const notes = (name: string) => (existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8").split("\n").filter(Boolean) : []);
  const servers = () => notes("servers").map(Number).filter(running);
  const clients: Client[] = [];
  const children: ChildProcessWithoutNullStreams[] = [];
  const sockets: Socket[] = [];

  return {
    command,
    dir,
    env,
    ptt,
    /** Addresses outside this computer it tried to reach: always a mistake */
    strays: () => notes("strays"),
    opened: () => notes("opened"),
    /** Every server process that's running: never more than one */
    servers,
    server: () => {
      const [pid, ...others] = servers();
      if (!pid || others.length) throw new Error(`Expected one server, got ${others.length + (pid ? 1 : 0)}`);
      return pid;
    },

    start(args: string[] = [], more: Record<string, string> = {}): ChildProcessWithoutNullStreams {
      const child = spawn(process.execPath, [command, ...args], { env: { ...env, ...more } });
      children.push(child);
      return child;
    },

    /** Runs the command as in a terminal. */
    run(args: string[], more: Record<string, string> = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
      return new Promise((done) => {
        const child = this.start(args, more);
        let [stdout, stderr] = ["", ""];
        child.stdout.on("data", (d) => (stdout += d));
        child.stderr.on("data", (d) => (stderr += d));
        child.once("close", (code) => done({ code, stdout, stderr }));
      });
    },

    /** A connection to the server, as the command makes it; null when there's no server. */
    async dial() {
      if (!existsSync(join(dir, "server.sock"))) return null;
      // Relative, as a socket's path can have only about 100 characters
      const here = process.cwd();
      process.chdir(dir);
      const socket = connect("server.sock");
      process.chdir(here);
      sockets.push(socket);
      const seen = { answer: "", ended: false };
      socket.on("data", (d) => (seen.answer += d)).on("error", () => undefined).on("close", () => (seen.ended = true));
      await until("the connection", () => !socket.connecting);
      return {
        seen,
        say: async (line: string) => {
          seen.answer = "";
          socket.write(`${line}\n`);
          await until("the server to say something", () => seen.answer !== "" || seen.ended);
        },
        end: () => void socket.destroy(),
      };
    },
    /** Whether the server stays when a command of this version comes. */
    async staysFor(version: string): Promise<boolean> {
      const c = await this.dial();
      await c?.say(`version ${version}`);
      c?.end();
      return !!c && c.seen.answer !== "";
    },

    /** An assistant that starts the command. */
    async assistant(more: Record<string, string> = {}): Promise<Client> {
      const client = new Client({ name: "e2e", version: "1" });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [command], env: { ...env, ...more } }));
      clients.push(client);
      return client;
    },

    /** The owner at the setup page: chooses the PIN, enters it, and logs in to PTT if asked to. */
    async owner({ logIn = false } = {}): Promise<Browser> {
      const { stdout, stderr } = await this.run(["setup"]);
      const url = /http:\S+/.exec(stdout)?.[0];
      if (!url) throw new Error(`No setup page: ${stdout}${stderr}`);
      const owner = new Browser(new URL(url).origin);
      if ((await owner.open("/setup")).html.includes("Choose a PIN")) await owner.submit("/setup", { "new-pin": PIN, again: PIN });
      await owner.submit("/setup", { action: "pin", pin: PIN });
      if (logIn) {
        const { html } = await owner.submit("/setup", { action: "login", ...READER });
        if (!html.includes("logged in to PTT")) throw new Error(`Not logged in: ${html}`);
      }
      return owner;
    },

    async stop(): Promise<void> {
      await Promise.all(clients.map((c) => c.close().catch(() => undefined)));
      for (const child of children) child.kill("SIGKILL");
      for (const socket of sockets) socket.destroy();
      for (const pid of servers()) end(pid);
      await served.stop();
      await until("the server to end", () => servers().length === 0);
      const strays = this.strays();
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      if (strays.length) throw new Error(`It tried to reach ${strays.join(", ")}`);
    },
  };
}

export type Computer = Awaited<ReturnType<typeof startComputer>>;
