/** The server's pages with an account on the imitation of PTT, and a browser that keeps cookies, history aside. For tests with fake timers. */
import type { AuthRequest, ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { PttAccount } from "../../src/account.ts";
import { handleAuthorize } from "../../src/authorize.ts";
import { Sealer } from "../../src/crypto.ts";
import type { Env, WorkerEnv } from "../../src/env.ts";
import { landing } from "../../src/landing.ts";
import { app } from "../../src/local/app.ts";
import { site as pages } from "../../src/site.ts";
import { createTasks } from "../../src/tasks.ts";
import { Vault } from "../../src/vault.ts";
import { Imitation } from "./imitation.ts";
import { MemoryStorage } from "./memory-storage.ts";
import { soon } from "./time.ts";

export const ORIGIN = "https://ptt.example.workers.dev";
export const PIN = "246810";
/** For `site`: on the owner's computer, before the first visit */
export const LOCAL: Partial<Env> = { LOCAL: { command: "npx -y ptt-mcp-app" }, OWNER_PIN: undefined as never, OAUTH_PROVIDER: undefined as never };
export const CLAUDE = "https://claude.ai/api/mcp/auth_callback";

interface Grant {
  id: string;
  metadata: { client: string };
  createdAt: number;
  redirectUri: string;
}

/** What the OAuth library does with the pages' answers, in memory. */
function provider() {
  const grants: Grant[] = [];
  return {
    grants,
    parseAuthRequest: async (request: Request) => {
      const { searchParams } = new URL(request.url);
      const redirectUri = searchParams.get("redirect_uri");
      if (!redirectUri) throw new Error("invalid");
      return { clientId: searchParams.get("client_id"), redirectUri, scope: [], state: "s" } as unknown as AuthRequest;
    },
    describeConsent: async ({ clientId, redirectUri }: AuthRequest) => {
      const { hostname } = new URL(redirectUri);
      return { clientId, clientName: clientId, redirectUri, redirectHost: hostname, redirectIsLoopback: hostname === "localhost", scope: [] } satisfies ConsentDescription;
    },
    completeAuthorization: async ({ request, metadata }: { request: AuthRequest; metadata: Grant["metadata"] }) => {
      const id = `grant-${grants.length + 1}`;
      grants.push({ id, metadata, createdAt: Math.floor(Date.now() / 1000), redirectUri: request.redirectUri });
      return { redirectTo: `${request.redirectUri}?code=${id}&state=s` };
    },
    listUserGrants: async (_: string, { cursor = "0", limit = 1000 }: { cursor?: string; limit?: number } = {}) => {
      const end = Number(cursor) + limit;
      return { items: grants.slice(Number(cursor), end), ...(end < grants.length && { cursor: String(end) }) };
    },
    revokeGrant: async (id: string) => void grants.splice(0, grants.length, ...grants.filter((g) => g.id !== id)),
  };
}

export function site(extra: Partial<Env> = {}, language = "en") {
  const ptt = new Imitation();
  const storage = new MemoryStorage();
  const vault = new Vault(storage);
  const account = new PttAccount({ storage, vault, sealer: new Sealer(async () => "a".repeat(64)), connect: ptt.connect, tasks: createTasks() });
  /** What the Durable Object offers, from the two that do it */
  const owner = new Proxy({}, { get: (_, name) => (name === "then" ? undefined : (...args: unknown[]) => { const from = name in account ? account : vault; return (from as unknown as Record<string | symbol, (...a: unknown[]) => unknown>)[name]!(...args); }) });
  const VAULT = { idFromName: (name: string) => name, get: () => owner };
  const oauth = provider();
  const env = { OWNER_PIN: PIN, TOKEN_ENCRYPTION_KEY: "a".repeat(64), VAULT, OAUTH_PROVIDER: oauth, ...extra } as unknown as WorkerEnv;
  const origin = env.LOCAL ? "http://127.0.0.1:8443" : ORIGIN;
  const choosePin = async (pin: string) => (env.OWNER_PIN ? false : Boolean((env.OWNER_PIN = pin)));

  const answer = (request: Request) => {
    const { pathname } = new URL(request.url);
    if (env.LOCAL) return app.pages({ env, origin }, choosePin)(request);
    if (pathname === "/authorize") return handleAuthorize(request, env);
    return pathname === "/" ? landing(request, env, "1.2.3") : pages(request, env, "1.2.3");
  };
  /** One person's browser. */
  const browser = (ip = "203.0.113.7") => {
    const cookies = new Map<string, { path: string; value: string }>();
    const send = async (path: string, init: RequestInit = {}) => {
      const url = new URL(path, origin);
      const sent = [...cookies].filter(([, c]) => url.pathname === c.path).map(([name, c]) => `${name}=${c.value}`);
      const request = new Request(url, { ...init, headers: { "CF-Connecting-IP": ip, "Accept-Language": language, Origin: origin, ...(sent.length && { Cookie: sent.join("; ") }), ...(init.headers as Record<string, string>) } });
      const res = await soon(answer(request));
      for (const set of res.headers.getSetCookie()) {
        const [, name, value, cookiePath, age] = /^([^=]+)=([^;]*);.*Path=([^;]+); Max-Age=(\d+)/.exec(set)!;
        if (age === "0") cookies.delete(name!);
        else cookies.set(name!, { path: cookiePath!, value: value! });
      }
      return res;
    };
    return {
      cookies,
      open: (path: string) => send(path),
      submit: (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) => send(path, { method: "POST", body: new URLSearchParams(fields), headers }),
    };
  };
  return { ptt, storage, account, env, oauth, browser };
}

export const unescape = (s: string) => s.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&amp;", "&");
const escaped = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const pattern = (s: string) => escaped(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The value of a hidden field, or where the link with this text goes. */
export const hidden = (html: string, name: string): string => unescape(new RegExp(`name="${name}" value="([^"]+)"`).exec(html)?.[1] ?? "");
export const linkTo = (html: string, text: string): string => unescape(new RegExp(`<a [^>]*href="([^"]+)"[^>]*>(?:<span>)?${pattern(text)}`).exec(html)?.[1] ?? "");
