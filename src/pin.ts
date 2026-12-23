/**
 * The owner's PIN (OWNER_PIN), checked on every page that needs the owner:
 * connecting an app and settings. Wrong guesses lock one
 * address out after 5 in 15 minutes and everyone after 20 a day; setting a
 * new OWNER_PIN lifts the lockout.
 */
import { constantTimeEqual, ipNetwork, Sealer } from "./crypto.ts";
import { encryptionKey, vaultOf, type Env } from "./env.ts";
import { ask, escapeHtml, page, pinField } from "./html.ts";
import type { Text } from "./text.ts";

export const PIN_MIN_LENGTH = 6;

async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The caller's network, hashed: rate-limit buckets never hold an address. */
export async function clientKey(request: Request): Promise<string> {
  return (await sha256Hex(ipNetwork(request.headers.get("CF-Connecting-IP") ?? ""))).slice(0, 32);
}

export function pinConfigured(env: Env): boolean {
  return (env.OWNER_PIN ?? "").length >= PIN_MIN_LENGTH;
}

export type PinCheck = { ok: true } | { ok: false; message: string };

export async function checkPin(env: Env, request: Request, t: Text, input: string): Promise<PinCheck> {
  if (!pinConfigured(env)) return { ok: false, message: t.noPin.title };
  const pin = env.OWNER_PIN!;
  const vault = vaultOf(env);
  const client = await clientKey(request);
  // Names the current PIN without revealing it, so a new PIN clears old lockouts
  const tag = (await sha256Hex(`ptt-mcp-app:pin-tag:${await encryptionKey(env)}:${pin}`)).slice(0, 32);
  const attempt = await vault.pinAttempt(client, tag);
  if (!attempt.ok) return { ok: false, message: t.pin.tooMany(t.span(attempt.retryAfterMs)) };
  if (!(await constantTimeEqual(input, pin))) return { ok: false, message: t.pin.wrong };
  await vault.pinCorrect(client, attempt.at);
  return { ok: true };
}

/** What's inside a form that asks for the PIN, up to its button. */
export function askPin(env: Env, t: Text, wrong: boolean): string {
  return `<div class="fields">${pinField({ label: t.pin.label, whose: "PIN for PTT", digits: /^\d+$/.test(env.OWNER_PIN ?? ""), wrong })}</div>`;
}

/** Under the PIN once it wasn't accepted. */
export const pinHelp = (env: Env, t: Text): string => ask(t.pin.help, `${env.LOCAL ? t.pin.forgotHere(escapeHtml(env.LOCAL.command)) : t.pin.forgot} ${t.pin.cookies}`);

/** Only whoever just made this server sees this. */
export const noPinPage = (t: Text): Response => page({ t, title: t.noPin.title, status: 503, body: `<ol>${t.noPin.steps(PIN_MIN_LENGTH).map((step) => `<li>${step}</li>`).join("")}</ol>` });

const PASS_MS = 15 * 60_000;
const passName = (path: string) => `ptt_${path.slice(1)}`;

/** Not Secure without HTTPS, which only a server on this computer goes without: Safari would drop it. */
const passCookie = (request: Request, path: string, value: string, maxAge: number) =>
  `${passName(path)}=${value}; HttpOnly;${request.url.startsWith("https:") ? " Secure;" : ""} SameSite=Strict; Path=${path}; Max-Age=${maxAge}`;

/**
 * After the right PIN a sealed cookie stands in for it for 15 minutes, on one
 * page and only for `what` the PIN was entered for. A cookie and not a field in
 * the form: a page's source, or a copy of it, then never holds something that
 * works without the PIN.
 */
export async function givePass(request: Request, env: Env, path: string, what: string): Promise<string> {
  return passCookie(request, path, await new Sealer(() => encryptionKey(env)).seal(`pin:${path}`, { what, until: Date.now() + PASS_MS }), PASS_MS / 1000);
}

export async function hasPass(request: Request, env: Env, path: string, what: string): Promise<boolean> {
  const value = new RegExp(`(?:^|;\\s*)${passName(path)}=([^;]+)`).exec(request.headers.get("Cookie") ?? "")?.[1];
  if (!value) return false;
  try {
    const pass = await new Sealer(() => encryptionKey(env)).open<{ what: string; until: number }>(`pin:${path}`, value);
    return pass.what === what && pass.until > Date.now();
  } catch {
    return false;
  }
}

export const endPass = (request: Request, path: string): string => passCookie(request, path, "", 0);

/** A form post from one of this server's own pages, not another site. */
export function sameOrigin(request: Request): boolean {
  return request.headers.get("Origin") === new URL(request.url).origin;
}
