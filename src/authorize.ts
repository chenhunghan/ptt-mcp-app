/**
 * Connecting an app (OAuth authorize): who gets access, the owner's PIN, and
 * the PTT login if none works. The OAuth request travels sealed in the form
 * (15 minutes), so nothing is stored until the PIN is right. For the steps
 * after it, a cookie says that it was (./pin.ts), for this one request only.
 */
import { authorizationErrorRedirect, type AuthRequest } from "@cloudflare/workers-oauth-provider";
import { assistantAt } from "./assistants.ts";
import { Sealer } from "./crypto.ts";
import { encryptionKey, vaultOf, type WorkerEnv } from "./env.ts";
import { ask, escapeHtml, page, TICK } from "./html.ts";
import { handleStep, hiddenField, nextStep, works } from "./login.ts";
import { askPin, checkPin, clientKey, endPass, givePass, hasPass, noPinPage, pinConfigured, pinHelp, sameOrigin } from "./pin.ts";
import { type Text, textFor } from "./text.ts";

const PATH = "/authorize";
const TTL_MS = 15 * 60_000;

interface App {
  /** "known" by its return address; "computer": an app on the person's own computer, named as it calls itself; else the return address's host */
  kind: "known" | "computer" | "unknown";
  name: string;
}

interface Pending {
  id: string;
  authRequest: AuthRequest;
  app: App;
  until: number;
}

const sealer = (env: WorkerEnv) => new Sealer(() => encryptionKey(env));
const stopped = (t: Text, title: string, text: string, status = 400): Response => page({ t, title, body: `<p>${escapeHtml(text)}</p>`, status });
const inApp = (t: Text, { kind, name }: App) => (kind === "known" ? name : t.yourAssistant);

function pinStep(t: Text, { app, authRequest }: Pending, sealed: string, env: WorkerEnv, error?: string): Response {
  // After a wrong PIN, what it says to do now takes the place of the usual advice
  const lines = [
    app.kind === "computer" && t.connect.callsItself(app.name),
    app.kind === "computer" && !error && t.connect.onlyIf,
    app.kind === "known" && !error && t.connect.onlyIfIn(app.name),
  ].filter(Boolean);
  // The assistant hears it at once, or it would go on waiting. Never sends anyone to an address we don't know.
  const no = app.kind === "unknown" ? `${PATH}?no` : authorizationErrorRedirect(authRequest, "access_denied");
  return page({
    t,
    title: t.connect.title(app.kind === "computer" ? t.connect.computer : app.name),
    referrerPolicy: "same-origin",
    ...(error && { status: 400, error }),
    body: `${lines.length ? `<p>${escapeHtml(lines.join(t.lang === "en" ? " " : ""))}</p>` : ""}
${app.kind === "unknown" ? `<p class="warn">${t.connect.unknown}</p>` : ""}
<p>${t.connect.writes}</p>
<form method="post" action="${PATH}">${hiddenField("tx", sealed)}${askPin(env, t, error !== undefined)}
<div class="end"><button class="go">${t.connect.allow}</button><a class="quiet" href="${escapeHtml(no)}">${t.connect.no}</a>${
      error ? pinHelp(env, t) : ask(t.connect.what, escapeHtml(t.connect.whatAnswer(app.kind === "known" ? app.name : t.connect.it)))
    }</div></form>`,
  });
}

export async function handleAuthorize(request: Request, env: WorkerEnv): Promise<Response> {
  const t = textFor(request);
  if (!pinConfigured(env)) return noPinPage(t);
  if (request.method === "POST") return next(t, request, env);
  if (new URL(request.url).search === "?no") return page({ t, title: t.connect.nothing, body: `<p>${t.connect.close}</p>` });
  // Before parsing: a client metadata document URL makes the provider fetch it
  const limited = await vaultOf(env).rateLimit(`authorize:${await clientKey(request)}`, 20, TTL_MS);
  if (!limited.ok) return stopped(t, t.connect.tooMany, t.connect.waitQuarter, 429);
  let authRequest: AuthRequest;
  try {
    authRequest = await env.OAUTH_PROVIDER.parseAuthRequest(request);
  } catch {
    // Never redirect from here: an unknown return address would make this an open redirect
    return stopped(t, t.connect.failed, t.connect.startAgain(t.yourAssistant));
  }
  const consent = await env.OAUTH_PROVIDER.describeConsent(authRequest);
  const known = assistantAt(consent.redirectUri);
  // An app's own name is whatever it said, so it never stands for who gets access
  const app: App = known ? { kind: "known", name: known } : consent.redirectIsLoopback ? { kind: "computer", name: consent.clientName.slice(0, 40) } : { kind: "unknown", name: consent.redirectHost };
  const pending: Pending = { id: crypto.randomUUID(), authRequest, app, until: Date.now() + TTL_MS };
  return pinStep(t, pending, await sealer(env).seal("connect", pending), env);
}

/** The PIN, then what's missing to sign in to PTT, then connected. */
async function next(t: Text, request: Request, env: WorkerEnv): Promise<Response> {
  if (!sameOrigin(request)) return stopped(t, t.connect.failed, t.connect.startAgain(t.yourAssistant), 403);
  const data = await request.formData().catch(() => null);
  const sealed = String(data?.get("tx") ?? "");
  const pending = await sealer(env)
    .open<Pending>("connect", sealed)
    .catch(() => null);
  if (!data || !pending) return stopped(t, t.connect.failed, t.connect.startAgain(t.yourAssistant));
  if (pending.until < Date.now()) return stopped(t, t.connect.tooLong, t.connect.startAgain(inApp(t, pending.app)));

  const hidden = hiddenField("tx", sealed);
  if (data.has("action")) {
    if (!(await hasPass(request, env, PATH, pending.id))) return pinStep(t, pending, sealed, env, t.pin.again);
    const saved = await handleStep(env, t, data);
    if (!saved?.ok) return nextStep({ env, t, sent: data, refused: saved ?? undefined, hidden, login: await vaultOf(env).loginInfo() });
  } else {
    const pin = await checkPin(env, request, t, String(data.get("pin") ?? ""));
    if (!pin.ok) return pinStep(t, pending, sealed, env, pin.message);
    const login = await vaultOf(env).loginInfo();
    if (!works(login)) return nextStep({ env, t, hidden, login, headers: { "Set-Cookie": await givePass(request, env, PATH, pending.id) } });
  }
  return connect(t, request, env, pending);
}

async function connect(t: Text, request: Request, env: WorkerEnv, { authRequest, app }: Pending): Promise<Response> {
  const metadata = { client: app.name, computer: app.kind === "computer" };
  const done = await env.OAUTH_PROVIDER.completeAuthorization({ request: authRequest, userId: "owner", metadata, scope: authRequest.scope, props: {} }).catch(() => null);
  // Its registration ended meanwhile, or its own site didn't answer
  if (!done) return stopped(t, t.connect.failed, t.connect.startAgain(inApp(t, app)));
  return page({
    t,
    title: t.connect.done,
    above: TICK,
    body: `<p>${t.connect.askNow}</p><p class="say">${t.connect.example}</p>
<div class="end"><a class="go" href="${escapeHtml(done.redirectTo)}">${escapeHtml(t.connect.goBack(inApp(t, app)))}</a></div>`,
    refresh: done.redirectTo,
    headers: { "Set-Cookie": endPass(request, PATH) },
  });
}
