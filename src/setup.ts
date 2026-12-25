/**
 * `/setup`: the owner's settings, behind the PIN: a list, and one question at
 * a time (`?show=…`): the PTT login, whether PTT lets this server in and, on
 * Cloudflare, the connected assistants and automatic updates. After the PIN a
 * cookie stands in for it (./pin.ts).
 */
import updateWorkflow from "../docs/update-ptt-mcp-app.yml";
import { prefilledUrl, TEMPLATE_PATH, WORKFLOW_PATH } from "../scripts/update-link.mjs";
import { assistantAt } from "./assistants.ts";
import type { LoginInfo } from "./account.ts";
import { vaultOf, type Env } from "./env.ts";
import { ask, escapeHtml, page, pick, takesLong, TICK, type PageOptions } from "./html.ts";
import { whoMadeThis } from "./landing.ts";
import { handleStep, hiddenField, loginPage, logsIn, nextStep, works } from "./login.ts";
import { askPin, checkPin, endPass, givePass, hasPass, noPinPage, pinConfigured, pinHelp, sameOrigin } from "./pin.ts";
import { reason, type Text, textFor } from "./text.ts";

const PATH = "/setup";
const PASS = "settings";

interface At {
  env: Env;
  t: Text;
  url: URL;
  version: string;
}

const question = (o: PageOptions) => page({ referrerPolicy: "same-origin", ...(o.error && { status: 400 }), ...o });
const link = (show: string) => `${PATH}?show=${show}`;
const quiet = (href: string, text: string) => `<a class="quiet" href="${href}">${text}</a>`;
/** What was just done, above the list it's in. */
const above = (note?: string) => (note ? { above: `<p class="note" role="status">${escapeHtml(note)}</p>` } : {});
const action = (name: string) => hiddenField("action", name);

function pinPage({ env, t }: At, error?: string): Response {
  // Posts to the address it's at, so the question that was asked for comes next
  return question({
    t,
    title: t.pin.title,
    ...(error && { error }),
    body: `${error ? "" : `<p>${t.pin.why}</p>`}
<form method="post">${action("pin")}${askPin(env, t, error !== undefined)}<div class="end"><button class="go">${t.pin.next}</button>${error ? pinHelp(env, t) : ""}</div></form>`,
  });
}

interface Assistant {
  name: string;
  /** Epoch ms */
  since: number;
  grants: string[];
}

/** One for each name: connecting again, or a double click, can leave several grants for the same one. Null on the owner's computer, where nothing is connected this way. */
async function assistants({ env, t }: At): Promise<Assistant[] | null> {
  if (!env.OAUTH_PROVIDER) return null;
  const found = new Map<string, Assistant>();
  let cursor: string | undefined;
  do {
    const some = await env.OAUTH_PROVIDER.listUserGrants("owner", { ...(cursor && { cursor }) });
    for (const g of some.items) {
      const { client, computer } = (g.metadata ?? {}) as { client?: string; computer?: boolean };
      const name = assistantAt(g.redirectUri) ?? (client ? (computer ? t.assistants.onComputer(client) : client) : t.assistants.unknown);
      const same = found.get(name) ?? { name, since: Infinity, grants: [] };
      found.set(name, { name, since: Math.min(same.since, g.createdAt * 1000), grants: [...same.grants, g.id] });
    }
    ({ cursor } = some);
  } while (cursor);
  return [...found.values()];
}

function loginState(t: Text, login: LoginInfo | null): string {
  if (!login) return t.list.noLogin;
  if (!login.hold) return login.id;
  return login.hold.code === "needs_two_factor" ? t.list.needsCode : t.list.paused;
}

async function list(at: At, note?: string): Promise<Response> {
  const { env, t, version } = at;
  const [login, connected] = await Promise.all([vaultOf(env).loginInfo(), assistants(at)]);
  // On the owner's computer there's nothing else before the first login
  if (!login && !connected) return loginPage({ env, t, hidden: "", ...above(note) });
  return question({
    t,
    title: t.settings,
    ...above(note),
    body: `<div class="fields">${pick(t.list.login, loginState(t, login), link("login"))}${connected ? pick(t.list.assistants, connected.map((a) => a.name).join(", ") || t.list.none, link("assistants")) : ""}${pick(t.list.check, t.list.checkSmall, link("check"))}${
      env.UPDATES_OFF ? pick(t.list.updates, t.list.off, link("updates")) : ""
    }</div>
<div class="end"><form method="post" action="${PATH}">${action("done")}<button class="quiet">${t.list.close}</button></form>${whoMadeThis(t, version)}</div>`,
  });
}

async function loggedIn(at: At): Promise<Response> {
  const { t } = at;
  const connected = await assistants(at);
  const body = connected && !connected.length ? `<div class="end"><a class="go" href="/">${t.login.connect}</a>` : `<p>${t.login.askNow}</p><p class="say">${t.connect.example}</p><div class="end">`;
  return question({ t, title: t.login.done, above: TICK, body: `${body}${quiet(PATH, t.settings)}</div>` });
}

const back = (t: Text) => quiet(PATH, t.back);

async function aboutLogin({ env, t }: At): Promise<Response> {
  const login = await vaultOf(env).loginInfo();
  if (!login) return loginPage({ env, t, hidden: "", under: back(t) });
  const { hold } = login;
  const code = hold?.code === "needs_two_factor" || hold?.code === "wrong_two_factor";
  const picks = [
    code && pick(t.about.enterCode, undefined, link("next")),
    hold && !code && hold.code !== "wrong_password" && pick(t.about.tryNow, undefined, link("try")),
    pick(t.about.again, t.about.changed, link("again")),
    pick(t.about.remove, undefined, link("remove")),
  ];
  return question({
    t,
    title: t.about.title,
    body: `<p>${escapeHtml(login.id)}${hold ? `<br>${escapeHtml(reason(t, hold.code, hold.waitMs))}` : ""}</p>
<div class="fields">${picks.filter(Boolean).join("")}</div>
<div class="end">${back(t)}</div>`,
  });
}

function removeLogin({ t }: At): Response {
  return question({
    t,
    title: t.about.removeTitle,
    body: `<p>${t.about.removeWhy}</p>
<form method="post">${action("forget")}<div class="end"><button class="go"${takesLong(t.removing, t.stillWaiting)}>${t.about.removeButton}</button>${quiet(PATH, t.about.keep)}</div></form>`,
  });
}

/** Trying early is the person's decision. With a lock on the account, they hear what it can do. */
async function tryAgain(at: At): Promise<Response> {
  const { env, t } = at;
  const login = await vaultOf(env).loginInfo();
  if (!login?.hold) return list(at);
  if (login.hold.code === "too_many_connections") return nextStep({ env, t, hidden: "", under: back(t), login });
  const locked = login.hold.code === "account_locked" || login.hold.code === "too_many_logins";
  return question({
    t,
    title: t.about.sureTitle,
    body: `<p>${locked ? t.about.lockWarning : escapeHtml(reason(t, login.hold.code, login.hold.waitMs))}</p>
<form method="post">${action("others")}${locked ? hiddenField("locked", "yes") : ""}<div class="end"><button class="go"${logsIn(t)}>${t.about.sure}</button>${quiet(PATH, t.about.wait)}</div></form>`,
  });
}

function connectedList({ t }: At, connected: Assistant[], note?: string): Response {
  if (!connected.length) return question({ t, title: t.assistants.empty, ...above(note), body: `<div class="end"><a class="go" href="/">${t.assistants.connectOne}</a>${back(t)}</div>` });
  return question({
    t,
    title: t.assistants.title,
    ...above(note),
    body: `<div class="fields">${connected.map((a) => pick(a.name, t.assistants.since(a.since), `${link("disconnect")}&app=${encodeURIComponent(a.name)}`)).join("")}</div>
<div class="end">${back(t)}</div>`,
  });
}

/** `gone` was just disconnected: Cloudflare's list can still have it for a minute. */
async function aboutAssistants(at: At, gone?: string, note?: string): Promise<Response> {
  const connected = await assistants(at);
  return connected
    ? connectedList(
        at,
        connected.filter((a) => a.name !== gone),
        note,
      )
    : list(at);
}

async function aboutOne(at: At): Promise<Response> {
  const { t, url } = at;
  const name = url.searchParams.get("app") ?? "";
  if (!(await assistants(at))?.some((a) => a.name === name)) return aboutAssistants(at);
  return question({
    t,
    title: t.assistants.disconnect(name),
    body: `<p>${t.assistants.disconnectWhy}</p>
<form method="post" action="${link("assistants")}">${action("disconnect")}${hiddenField("app", name)}<div class="end"><button class="go">${t.assistants.button}</button>${quiet(link("assistants"), t.about.keep)}</div></form>`,
  });
}

async function disconnect(at: At, name: string): Promise<void> {
  const grants = (await assistants(at))?.find((a) => a.name === name)?.grants ?? [];
  await Promise.all(grants.map((id) => at.env.OAUTH_PROVIDER?.revokeGrant(id, "owner")));
}

const aboutCheck = ({ t }: At): Response =>
  question({ t, title: t.check.title, body: `<p>${t.check.why}</p><form method="post">${action("check")}<div class="end"><button class="go"${takesLong(t.checking, t.stillWaiting)}>${t.check.button}</button>${back(t)}</div></form>` });

async function checked(at: At): Promise<Response> {
  const { env, t } = at;
  const result = await vaultOf(env).check();
  if (result.answered === null) return question({ t, title: t.check.title, error: t.check.enough(t.span(result.waitMs)), body: `<div class="end">${back(t)}</div>` });
  if (!result.answered) return question({ t, title: t.check.no, body: `<p>${env.LOCAL ? t.check.noNextHere : t.check.noNext}</p><div class="end">${back(t)}</div>` });
  const login = works(await vaultOf(env).loginInfo());
  return question({ t, title: t.check.yes, above: TICK, body: login ? `<div class="end">${back(t)}</div>` : `<p>${t.check.yesNext}</p><div class="end"><a class="go" href="${link("login")}">${t.login.button}</a>${back(t)}</div>` });
}

/** Cloudflare's Deploy button leaves the update job out of the copy it makes; only the owner can add it. */
function aboutUpdates(at: At): Promise<Response> | Response {
  const { env, t } = at;
  if (!env.UPDATES_OFF) return list(at);
  const [, repo, branch] = /^([^#]*)#?(.*)$/.exec(env.UPDATES_OFF)!;
  const github = prefilledUrl(repo, branch, updateWorkflow);
  const steps = (lines: string[]) => `<ol>${lines.map((line) => `<li>${line}</li>`).join("")}</ol>`;
  const why = ask(t.updates.question, t.updates.answer);
  return question({
    t,
    title: t.updates.title,
    body: github
      ? `${steps(t.updates.steps)}<div class="end"><a class="go" href="${escapeHtml(github)}" target="_blank" rel="noreferrer">${t.updates.open}</a>${back(t)}${why}</div>`
      : `${steps(t.updates.byHand(WORKFLOW_PATH, TEMPLATE_PATH))}<div class="end">${back(t)}${why}</div>`,
  });
}

async function show(at: At): Promise<Response> {
  const { env, t, url } = at;
  switch (url.searchParams.get("show")) {
    case "login":
      return aboutLogin(at);
    case "next":
      return nextStep({ env, t, hidden: "", under: back(t), login: await vaultOf(env).loginInfo() });
    case "again":
      return loginPage({ env, t, hidden: "", under: back(t) });
    case "try":
      return tryAgain(at);
    case "remove":
      return removeLogin(at);
    case "assistants":
      return aboutAssistants(at);
    case "disconnect":
      return aboutOne(at);
    case "check":
      return aboutCheck(at);
    case "updates":
      return aboutUpdates(at);
    default:
      return list(at);
  }
}

/** The cookie for whoever just entered the PIN, or just chose it (./local/app.ts). */
export const openSettings = (request: Request, env: Env): Promise<string> => givePass(request, env, PATH, PASS);

export async function handleSetup(request: Request, env: Env, version: string): Promise<Response> {
  const t = textFor(request);
  if (!pinConfigured(env)) return noPinPage(t);
  const url = new URL(request.url);
  const at: At = { env, t, url, version };
  if (request.method === "GET") return (await hasPass(request, env, PATH, PASS)) ? show(at) : pinPage(at);
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const data = sameOrigin(request) ? await request.formData().catch(() => null) : null;
  if (!data) return pinPage(at, t.pin.failed);
  // From ./local/choose-pin.ts, a second click or another tab. Not whether it's the right one: only the limited form below says that.
  if (data.has("new-pin")) return pinPage(at, t.pin.already);
  if (data.get("action") === "pin") {
    const pin = await checkPin(env, request, t, String(data.get("pin") ?? ""));
    if (!pin.ok) return pinPage(at, pin.message);
    const res = await show(at);
    res.headers.append("Set-Cookie", await openSettings(request, env));
    return res;
  }
  if (!(await hasPass(request, env, PATH, PASS))) return pinPage(at, t.pin.took);
  const saved = await handleStep(env, t, data);
  if (saved) {
    if (saved.ok) return loggedIn(at);
    const login = await vaultOf(env).loginInfo();
    const isTheList = env.LOCAL && !login;
    return nextStep({ env, t, sent: data, refused: saved, hidden: "", ...(!isTheList && { under: back(t) }), login });
  }
  switch (data.get("action")) {
    case "forget":
      await vaultOf(env).forgetLogin();
      return list(at, t.list.removed);
    case "disconnect": {
      const name = String(data.get("app") ?? "");
      await disconnect(at, name);
      return aboutAssistants(at, name, t.list.disconnected);
    }
    case "check":
      return checked(at);
    case "done":
      return page({ t, title: t.list.closed, body: `<p>${t.connect.close}</p><div class="end">${quiet(PATH, t.list.openAgain)}</div>`, headers: { "Set-Cookie": endPass(request, PATH) } });
    default:
      return list(at);
  }
}
