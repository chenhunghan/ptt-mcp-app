/** The page where the owner chooses the PIN; on Cloudflare it's the OWNER_PIN entered when deploying. */
import { field, page, whose } from "../html.ts";
import { PIN_MIN_LENGTH, sameOrigin } from "../pin.ts";
import type { Text } from "../text.ts";

/** The field that tells this form from the others on /setup */
const PIN = "new-pin";

export async function isPinForm(request: Request): Promise<boolean> {
  return request.method === "POST" && !!(await request.clone().formData().catch(() => null))?.has(PIN);
}

/**
 * `save` answers with the cookie that opens the settings, or null when there's
 * a PIN already: another tab or an earlier click chose it. Then this answers
 * null too, and the settings say so.
 */
export async function choosePinPage(request: Request, t: Text, save: (pin: string) => Promise<string | null>): Promise<Response | null> {
  if (request.method !== "POST") return form(t);
  if (!sameOrigin(request)) return form(t, t.choosePin.failed);
  const data = await request
    .clone()
    .formData()
    .catch(() => null);
  const pin = String(data?.get(PIN) ?? "");
  if (pin.length < PIN_MIN_LENGTH) return form(t, t.choosePin.short(PIN_MIN_LENGTH));
  if (pin !== data?.get("again")) return form(t, t.choosePin.differ);
  const cookie = await save(pin);
  return cookie === null ? null : new Response(null, { status: 303, headers: { Location: "/setup", "Set-Cookie": cookie } });
}

function form(t: Text, error?: string): Response {
  const newPin = (name: string, label: string) => field({ name, label, type: "password", autocomplete: "new-password", wrong: error !== undefined && name === PIN, attributes: `minlength="${PIN_MIN_LENGTH}"` });
  return page({
    t,
    title: t.choosePin.title,
    // The Origin check needs it: with the default, browsers send "null"
    referrerPolicy: "same-origin",
    ...(error && { status: 400, error }),
    body: `${error ? "" : `<p>${t.choosePin.why}</p>`}
<form method="post" action="/setup">${whose("PIN for PTT")}<div class="fields">${newPin(PIN, t.choosePin.label)}${newPin("again", t.choosePin.again)}</div>
<div class="end"><button class="go">${t.choosePin.save}</button></div></form>`,
  });
}
