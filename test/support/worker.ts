/** The bundle wrangler would deploy, in Cloudflare's local runtime. PTT is the imitation; any other outside request is refused and written down. */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare, Response, type Request, WebSocketPair } from "miniflare";
import { unstable_getMiniflareWorkerOptions } from "wrangler";
import { PIN } from "./browser.ts";
import { Imitation } from "./imitation.ts";

export function bundle(): { path: string; contents: string }[] {
  const dir = mkdtempSync(join(tmpdir(), "ptt-e2e-"));
  try {
    const run = spawnSync(process.execPath, [join("node_modules", "wrangler", "bin", "wrangler.js"), "deploy", "--dry-run", "--outdir", dir], { encoding: "utf8", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
    if (run.status !== 0) throw new Error(`wrangler couldn't build the Worker:\n${run.stdout}${run.stderr}`);
    return readdirSync(dir)
      .filter((f) => f !== "README.md" && !f.endsWith(".map"))
      .map((path) => ({ path, contents: readFileSync(join(dir, path), "utf8") }))
      .sort((a, b) => Number(b.path === "index.js") - Number(a.path === "index.js"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}

export async function startWorker(ptt = new Imitation()) {
  /** Requests to anywhere but PTT, or to PTT in another way than it takes: always a mistake */
  const strays: string[] = [];
  const outboundService = async (request: Request): Promise<Response> => {
    const asked = `${request.method} ${request.url} ${request.headers.get("Upgrade")} from ${request.headers.get("Origin")} by ${request.headers.get("User-Agent")}`;
    if (asked !== "GET https://ws.ptt.cc/bbs websocket from https://term.ptt.cc by ptt-mcp-app") {
      strays.push(asked);
      return new Response(null, { status: 404 });
    }
    if (ptt.down) return new Response(null, { status: 403 });
    const { 0: theirs, 1: ours } = new WebSocketPair();
    ours.accept();
    const line = await ptt.connect({ message: (bytes) => ours.send(bytes as Uint8Array<ArrayBuffer>), closed: () => ours.close(1000) });
    ours.addEventListener("message", ({ data }) => line.send(new Uint8Array(data as ArrayBuffer)));
    ours.addEventListener("close", () => line.close());
    return new Response(null, { status: 101, webSocket: theirs });
  };
  const { workerOptions } = unstable_getMiniflareWorkerOptions("wrangler.jsonc");
  const options = convertV4MiniflareOptions({
    ...workerOptions,
    modules: bundle().map((m) => ({ type: m.path.endsWith(".js") ? ("ESModule" as const) : ("Text" as const), ...m })),
    // Over a developer's own .dev.vars, which wrangler reads too
    bindings: { ...(workerOptions.bindings as Record<string, string>), OWNER_PIN: PIN, TOKEN_ENCRYPTION_KEY: "" },
    outboundService,
    host: "127.0.0.1",
    port: await freePort(),
  });
  const mf = new Miniflare(options);
  const { origin } = await mf.ready;
  return {
    origin,
    ptt,
    strays,
    /** Everything starts over with only what it stored, as after a deploy. */
    restart: async () => {
      await mf.setOptions(options);
      await mf.ready;
    },
    stop: () => mf.dispose(),
  };
}
