/** "Log in to PTT" and what can come after it: the last step of connecting an assistant while no login works, and a question of its own in settings. */
import type { LoginInfo, Refused, Saved } from "./account.ts";
import { vaultOf, type Env } from "./env.ts";
import { ask, escapeHtml, field, page, takesLong } from "./html.ts";
import { reason, type Text } from "./text.ts";

interface Step {
  env: Env;
  t: Text;
  /** What was sent, to keep the user name after a mistake. Never the password. */
  sent?: FormData | undefined;
  /** What PTT said to it, or what was wrong with it before */
  refused?: Refused | BadInput | undefined;
  /** Trusted HTML: the form's hidden fields, a link under it, and a note above the heading */
  hidden: string;
  under?: string | undefined;
  above?: string | undefined;
  headers?: HeadersInit | undefined;
}

type BadInput = { ok: false; code: "bad_input"; message: string; field: "id" | "password" | "code" };

const error = (t: Text, refused: Step["refused"]) => refused && { status: 400, error: refused.code === "bad_input" ? refused.message : reason(t, refused.code, (refused as Refused).waitMs) };

export const hiddenField = (name: string, value: string): string => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
/** For every button that signs in to PTT */
export const logsIn = (t: Text): string => takesLong(t.loggingIn, t.stillLoggingIn);
export const step = (name: "login" | "code" | "others"): string => hiddenField("action", name);

export function loginPage({ env, t, sent, refused, hidden, under = "", above, headers }: Step): Response {
  const wrong = refused?.code === "bad_input" ? (refused as BadInput).field : refused?.code === "wrong_password" ? "password" : undefined;
  return page({
    t,
    title: t.login.title,
    referrerPolicy: "same-origin",
    ...(headers && { headers }),
    ...(above && { above }),
    ...error(t, refused),
    body: `${refused ? "" : `<p>${t.login.why}</p>`}
<form method="post">${hidden}${step("login")}<div class="fields">${field({
      name: "id",
      label: t.login.id,
      value: String(sent?.get("id") ?? ""),
      autocomplete: "username",
      wrong: wrong === "id",
      attributes: `autocapitalize="none" spellcheck="false" maxlength="12"`,
    })}${field({ name: "password", label: t.login.password, type: "password", autocomplete: "current-password", wrong: wrong === "password" })}</div>
<div class="end"><button class="go"${logsIn(t)}>${t.login.button}</button>${ask(t.login.safe, env.LOCAL ? t.login.safeHere : t.login.safeThere)}${ask(t.login.risk, t.login.riskAnswer)}${under}</div></form>`,
  });
}

function codePage({ t, refused, hidden, under = "", above, headers }: Step): Response {
  // That a code is needed isn't an error
  const shown = refused?.code === "needs_two_factor" ? undefined : refused;
  return page({
    t,
    title: t.code.title,
    referrerPolicy: "same-origin",
    ...(headers && { headers }),
    ...(above && { above }),
    ...error(t, shown),
    body: `${shown ? "" : `<p>${t.code.why}</p>`}
<form method="post">${hidden}${step("code")}<div class="fields">${field({ name: "code", label: t.code.label, autocomplete: "one-time-code", wrong: shown !== undefined, attributes: `inputmode="numeric" maxlength="12"` })}</div>
<div class="end"><button class="go"${logsIn(t)}>${t.code.button}</button>${ask(t.code.question, t.code.answer)}${under}</div></form>`,
  });
}

function othersPage({ t, hidden, under = "", above, headers }: Step): Response {
  return page({
    t,
    title: t.others.title,
    referrerPolicy: "same-origin",
    ...(headers && { headers }),
    ...(above && { above }),
    body: `<p>${t.others.why}</p>
<form method="post">${hidden}${step("others")}${hiddenField("end", "no")}<div class="end"><button class="go"${logsIn(t)}>${t.others.again}</button></div></form>
<form method="post">${hidden}${step("others")}${hiddenField("end", "yes")}<button class="quiet"${logsIn(t)}>${t.others.end}</button></form>${under}`,
  });
}

/** What the person has to do next so that this server can sign in: the login itself, a code, or room for another connection. */
export function nextStep(o: Step & { login: LoginInfo | null }): Response {
  const code = o.refused?.code ?? o.login?.hold?.code;
  const refused = o.refused ?? (o.login?.hold ? ({ ok: false, message: "", ...o.login.hold } satisfies Refused) : undefined);
  const wrongCode = o.refused?.code === "bad_input" && (o.refused as BadInput).field === "code";
  if (o.login && (wrongCode || code === "needs_two_factor" || code === "wrong_two_factor")) return codePage({ ...o, refused });
  if (o.login && code === "too_many_connections") return othersPage(o);
  return loginPage({ ...o, refused });
}

/** What one of these forms sent, done. Null when it wasn't one of them. */
export async function handleStep(env: Env, t: Text, data: FormData): Promise<Saved | BadInput | null> {
  const vault = vaultOf(env);
  const bad = (field: BadInput["field"], message: string): BadInput => ({ ok: false, code: "bad_input", field, message });
  switch (data.get("action")) {
    case "login": {
      const id = String(data.get("id") ?? "").trim();
      const password = String(data.get("password") ?? "");
      if (!/^[A-Za-z][A-Za-z0-9]{1,11}$/.test(id)) return bad("id", t.login.badId);
      // A control character would be a key press on PTT
      if (!password || /[\0-\x1f\x7f-\x9f]/.test(password)) return bad("password", t.login.noPassword);
      return vault.saveLogin({ id, password });
    }
    case "code": {
      const code = String(data.get("code") ?? "").replace(/[\s-]/g, "");
      if (!/^(\d{6}|\d{8})$/.test(code)) return bad("code", t.code.bad);
      return vault.submitCode(code);
    }
    case "others":
      // The question about other sessions has "end", the one about a lock doesn't
      return vault.tryAgain(data.get("end") === "yes", !data.has("end"));
    default:
      return null;
  }
}

/** Nothing keeps this server from using PTT, as far as it knows. */
export const works = (login: LoginInfo | null): boolean => login !== null && login.hold === null;
