/** `/`: how to add this server to an assistant, one step at a time. Public, so it shows nothing about the account. */
import type { WorkerEnv } from "./env.ts";
import { ask, copyScript, escapeHtml, page, pick } from "./html.ts";
import { noPinPage, pinConfigured } from "./pin.ts";
import { type Text, textFor } from "./text.ts";

/** Seen in the services' own help pages on 2026-12-23. */
const ASSISTANTS = {
  chatgpt: { name: "ChatGPT", open: "https://chatgpt.com/plugins" },
  claude: { name: "Claude", open: "https://claude.ai/customize/connectors" },
  muse: { name: "Muse" },
  other: { name: "" },
} as const;
type Key = keyof typeof ASSISTANTS;

export const whoMadeThis = (t: Text, version: string): string => ask(t.first.whoMadeThis, t.first.who(escapeHtml(version)));

const quiet = (href: string, text: string) => `<a class="quiet" href="${escapeHtml(href)}">${escapeHtml(text)}</a>`;

function which(t: Text, version: string): Response {
  const keys = Object.keys(ASSISTANTS) as Key[];
  return page({
    t,
    title: t.first.title,
    body: `<div class="fields">${keys.map((key) => pick(ASSISTANTS[key].name || t.first.another, undefined, `/?for=${key}`)).join("")}</div>
<div class="end">${quiet("/setup", t.settings)}${whoMadeThis(t, version)}</div>`,
  });
}

async function copy(t: Text, key: Key, origin: string): Promise<Response> {
  const muse = key === "muse";
  const text = muse ? t.copy.museMessage(origin) : `${origin}/mcp`;
  return page({
    t,
    title: muse ? t.copy.muse : t.copy.title,
    body: `<p>${muse ? t.copy.museNext : t.copy.next(ASSISTANTS[key].name || t.copy.other)}</p>
<p class="say">${escapeHtml(text)}</p>
<div class="end"><a class="go" href="/?for=${key}&amp;copied" data-copy="${escapeHtml(text)}" data-copied="${t.copy.copied}" data-by-hand="${t.copy.byHand}">${t.copy.button}</a></div>`,
    script: await copyScript(),
  });
}

function add(t: Text, key: Key): Response {
  const again = quiet(`/?for=${key}`, t.add.again);
  if (key === "muse") return page({ t, title: t.add.muse, body: `<p>${t.add.museHow}</p><div class="end">${again}</div>` });
  if (key === "other") return page({ t, title: t.add.other, body: `<p>${t.add.otherHow}</p><div class="end">${again}${ask(t.add.where, t.add.whereAnswer)}</div>` });
  const { name, open } = ASSISTANTS[key];
  return page({
    t,
    title: t.add.title(name),
    body: `<ol>${t.add[key].map((step) => `<li>${step}</li>`).join("")}</ol>
<div class="end"><a class="go" href="${open}" target="_blank" rel="noopener">${t.add.open(name)}</a>${again}</div>`,
  });
}

export async function landing(request: Request, env: WorkerEnv, version: string): Promise<Response> {
  const t = textFor(request);
  if (!pinConfigured(env)) return noPinPage(t);
  const { origin, searchParams } = new URL(request.url);
  const key = searchParams.get("for") ?? "";
  if (!Object.hasOwn(ASSISTANTS, key)) return which(t, version);
  return searchParams.has("copied") ? add(t, key as Key) : copy(t, key as Key, origin);
}
