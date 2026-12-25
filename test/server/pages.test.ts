import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../../src/env.ts";
import worker from "../../src/index.ts";
import { type Text, textFor, TEXTS } from "../../src/text.ts";
import { READER } from "../support/imitation.ts";
import { type Expected, seePage as see } from "../support/pages.ts";
import { CLAUDE, hidden, linkTo, LOCAL, ORIGIN, PIN, site, unescape } from "../support/site.ts";
import { fakeTime } from "../support/time.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const connectAt = (redirect: string, name = "Some app") => `/authorize?client_id=${encodeURIComponent(name)}&redirect_uri=${encodeURIComponent(redirect)}`;
const LOGIN = { action: "login", ...READER };

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());
/** Whether a page shows this, however its HTML is written */
const says = (text: string) => ({ asymmetricMatch: (html: string) => unescape(html).includes(text), toString: () => `a page with "${text}"` });
/** Without anything happening meanwhile, such as the end of an unused connection */
const later = (ms: number) => void vi.setSystemTime(Date.now() + ms);

describe.each(Object.entries(TEXTS) as [keyof typeof TEXTS, Text][])("the pages in %s", (language, t) => {
  const visit = (extra: Partial<Env> = {}) => {
    const s = site(extra, language === "zh" ? "zh-TW,zh;q=0.9,en;q=0.8" : "en-GB,en;q=0.9,zh-TW;q=0.5");
    return { ...s, me: s.browser() };
  };
  /** What a button says while it waits for PTT, by what its form asks for */
  const waits: Record<string, string> = { login: t.loggingIn, code: t.loggingIn, others: t.loggingIn, forget: t.removing, check: t.checking };
  const seePage = async (res: Response, flow: string, step: string, o: Expected = {}) => {
    const html = await see(res, `${flow}, ${language}`, step, { names: ["Some", "app", "reader"], ...o });
    expect(html).toContain(`<html lang="${t.lang}">`);
    for (const [form] of html.matchAll(/<form[^]*?<\/form>/g)) expect(/data-busy="([^"]+)"/.exec(form)?.[1], form).toBe(waits[hidden(form, "action")]);
    return html;
  };

  describe("the first visit", () => {
    it("asks which assistant, copies the address, then says where it goes", async () => {
      const { me } = visit();
      const first = await seePage(await me.open("/"), "First visit", "1 Assistant");
      expect(first).toContain("1.2.3");
      expect(first).toContain("PyPtt");
      expect(linkTo(first, t.settings)).toBe("/setup");
      for (const [name, copied, open] of [
        ["Claude", `${ORIGIN}/mcp`, "https://claude.ai/customize/connectors"],
        ["ChatGPT", `${ORIGIN}/mcp`, "https://chatgpt.com/plugins"],
        ["Muse", `Install ptt-mcp-app. My server is ${ORIGIN}. Follow ${ORIGIN}/muse.md for the setup.`, ""],
        [t.first.another, `${ORIGIN}/mcp`, ""],
      ] as const) {
        const res = await me.open(linkTo(first, name));
        const second = await seePage(res, "First visit", `2 ${name}: copy`);
        expect([second.includes(`data-copy="${copied}"`), second.includes(`<p class="say">${copied}</p>`)]).toEqual([true, true]);
        expect(res.headers.get("Content-Security-Policy")).toMatch(/script-src 'sha256-/);
        const third = await seePage(await me.open(linkTo(second, t.copy.button)), "First visit", `3 ${name}: add`);
        expect(linkTo(third, t.add.open(name))).toBe(open);
        expect(linkTo(third, t.add.again)).toBe(linkTo(first, name));
      }
    });

    it("says how to add a PIN while there's none, or one that's too short", async () => {
      for (const pin of ["", "1234"]) {
        const { me } = visit({ OWNER_PIN: pin });
        for (const path of ["/", "/setup", connectAt(CLAUDE)]) {
          const res = await me.open(path);
          expect(res.status).toBe(503);
          expect(await seePage(res, "First visit", `No PIN yet, ${path.split("?")[0]} "${pin}"`, { technical: true })).toContain("OWNER_PIN");
        }
      }
    });
  });

  describe("connecting an assistant", () => {
    it("asks for the PIN and the PTT login in one visit, and goes back", async () => {
      const { me, ptt, account, oauth } = visit();
      const asked = await seePage(await me.open(connectAt(CLAUDE)), "Connect", "1 PIN");
      expect(asked).toEqual(says(t.connect.title("Claude")));
      expect(asked).toEqual(says(t.connect.writes));
      const tx = hidden(asked, "tx");
      const wrong = await me.submit("/authorize", { tx, pin: "000000" });
      expect([wrong.status, me.cookies.size]).toEqual([400, 0]);
      expect(await seePage(wrong, "Connect", "1 wrong PIN")).toEqual(says(t.pin.wrong));

      const second = await seePage(await me.submit("/authorize", { tx, pin: PIN }), "Connect", "2 Log in");
      expect([second.includes(t.login.title), hidden(second, "tx")]).toEqual([true, tx]);
      const send = (fields: object) => me.submit("/authorize", { tx, ...LOGIN, ...fields });
      expect(await seePage(await send({ id: "my name" }), "Connect", "2 not a user name")).toMatch(/id="id"[^>]* value="my name"[^>]*aria-invalid/);
      expect(await seePage(await send({ password: "" }), "Connect", "2 no password")).toMatch(/id="password"[^>]*aria-invalid/);
      expect(ptt.connections).toBe(0);
      const refused = await seePage(await send({ password: "not this one" }), "Connect", "2 wrong password");
      expect(refused).toMatch(/id="id"[^>]* value="reader"/);
      expect(refused).toMatch(/id="password"[^>]*aria-invalid/);
      expect(refused).not.toContain("not this one");
      ptt.down = true;
      expect(await seePage(await send({}), "Connect", "2 no answer")).toEqual(says(t.reasons.connection_lost!(undefined)));
      ptt.down = false;
      expect(oauth.grants).toEqual([]);
      later(MINUTE);

      const done = await seePage(await send({}), "Connect", "3 Done");
      expect(done).toContain(`http-equiv="refresh" content="0;url=${CLAUDE}?code=grant-1&amp;state=s"`);
      expect(linkTo(done, t.connect.goBack("Claude"))).toBe(`${CLAUDE}?code=grant-1&state=s`);
      expect(oauth.grants).toMatchObject([{ metadata: { client: "Claude" } }]);
      expect(await account.loginInfo()).toMatchObject({ id: "reader", hold: null });
      expect(me.cookies.size).toBe(0);
    });

    it("asks for the code of the two-step sign-in", async () => {
      const { me, ptt, oauth } = visit();
      ptt.code = "123456";
      const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
      await me.submit("/authorize", { tx, pin: PIN });
      const asked = await seePage(await me.submit("/authorize", { tx, ...LOGIN }), "Connect", "3 Code");
      expect(asked).toMatch(/id="code"[^>]* autocomplete="one-time-code"/);
      expect(asked).not.toContain('role="alert"');
      const code = (value: string) => me.submit("/authorize", { tx, action: "code", code: value });
      expect(await seePage(await code("12"), "Connect", "3 not a code")).toEqual(says(t.code.bad));
      expect(ptt.connections).toBe(1);
      expect(await seePage(await code("000000"), "Connect", "3 wrong code")).toEqual(says(t.reasons.wrong_two_factor!(undefined)));
      expect(await (await code("123 456")).text()).toEqual(says(t.connect.done));
      expect(oauth.grants).toHaveLength(1);
    });

    it("lets the person decide about their other sessions", async () => {
      const { me, ptt } = visit();
      ptt.others = "too many";
      const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
      await me.submit("/authorize", { tx, pin: PIN });
      const asked = await seePage(await me.submit("/authorize", { tx, ...LOGIN }), "Connect", "3 Too many places");
      expect([...asked.matchAll(/name="end" value="(\w+)"/g)].map(([, value]) => value)).toEqual(["no", "yes"]);
      const others = (end: string) => me.submit("/authorize", { tx, action: "others", end });
      expect(await (await others("no")).text()).toEqual(says(t.others.title));
      expect(await (await others("yes")).text()).toEqual(says(t.connect.done));
      expect(ptt.answers).toEqual(["n", "n", "y"]);
    });

    it("needs only the PIN once there's a login that works", async () => {
      const { me, ptt, account } = visit();
      const connect = async () => me.submit("/authorize", { tx: hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx"), pin: PIN });
      await me.submit("/authorize", { tx: hidden(await (await connect()).text(), "tx"), ...LOGIN });
      expect(await (await connect()).text()).toEqual(says(t.connect.done));
      ptt.passwords.reader = "changed1";
      ptt.drop();
      later(MINUTE);
      const { soon } = await import("../support/time.ts");
      await soon(account.run("mails", { count: 1 }));
      expect(await seePage(await connect(), "Connect", "2 Log in, when the saved password stopped working")).toEqual(says(t.reasons.wrong_password!(undefined)));
    });

    it("names who gets access by its address, never by what it calls itself", async () => {
      const { me } = visit();
      const names = { "https://claude.com/api/mcp/auth_callback": "Claude", "https://chatgpt.com/connector_platform_oauth_redirect": "ChatGPT", "https://agent.meta.ai/api/hatch/oauth/callback": "Muse" };
      for (const [address, name] of Object.entries(names)) expect(await seePage(await me.open(connectAt(address, "Evil")), "Connect", `1 PIN, for ${name}`)).toEqual(says(t.connect.title(name)));
      const computer = await seePage(await me.open(connectAt("http://localhost:9/callback", "Claude <b>")), "Connect", "1 PIN, for an app on a computer");
      expect(computer).toEqual(says(t.connect.title(t.connect.computer)));
      expect(computer).toContain("Claude &lt;b&gt;");
      for (const address of ["https://app.example/api/mcp/auth_callback", "https://claude.ai/api/mcp/auth_callback/x"]) {
        const html = await seePage(await me.open(connectAt(address, "Claude")), "Connect", `1 PIN, for an unknown app at ${new URL(address).hostname}`);
        expect(html).toEqual(says(t.connect.title(new URL(address).hostname)));
        expect(html).toEqual(says(t.connect.unknown));
      }
    });

    it("changes nothing after No, and tells the assistant, but sends nobody to an address it doesn't know", async () => {
      const { me, oauth } = visit();
      for (const address of [CLAUDE, "http://localhost:9/callback"]) {
        const asked = await (await me.open(connectAt(address))).text();
        const again = await seePage(await me.submit("/authorize", { tx: hidden(asked, "tx"), pin: "0" }), "Connect", `1 wrong PIN, for ${new URL(address).hostname}`);
        for (const html of [asked, again]) expect(linkTo(html, t.connect.no)).toBe(`${address}?error=access_denied&state=s`);
      }
      const no = await me.open(linkTo(await (await me.open(connectAt("https://app.example/back"))).text(), t.connect.no));
      expect(await seePage(no, "Connect", "No")).toEqual(says(t.connect.nothing));
      expect(oauth.grants).toEqual([]);
    });

    it("says how to start again when the request is wrong, old, or comes too often", async () => {
      const { me, oauth } = visit();
      const wrong = await me.open("/authorize");
      expect(wrong.status).toBe(400);
      await seePage(wrong, "Connect", "Not a request");
      expect((await me.submit("/authorize", { pin: PIN, tx: "made up" })).status).toBe(400);
      const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
      for (let i = 0; i < 18; i++) await me.open(connectAt(CLAUDE));
      const many = await me.open(connectAt(CLAUDE));
      expect(many.status).toBe(429);
      await seePage(many, "Connect", "Too often");
      later(15 * MINUTE + 1);
      expect(await seePage(await me.submit("/authorize", { pin: PIN, tx }), "Connect", "Open too long")).toEqual(says(t.connect.startAgain("Claude")));
      oauth.completeAuthorization = () => Promise.reject(new Error("gone"));
      const fresh = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
      await me.submit("/authorize", { tx: fresh, pin: PIN });
      expect(await seePage(await me.submit("/authorize", { tx: fresh, ...LOGIN }), "Connect", "Can't finish")).toEqual(says(t.connect.startAgain("Claude")));
    });
  });

  describe("settings", () => {
    const opened = async (extra: Partial<Env> = {}) => {
      const s = visit(extra);
      const html = await (await s.me.submit("/setup", { action: "pin", pin: PIN })).text();
      const go = async (from: string, text: string, step: string, o: Expected = {}) => {
        expect(linkTo(from, text), `a link "${text}"`).not.toBe("");
        return seePage(await s.me.open(linkTo(from, text)), "Settings", step, o);
      };
      const send = (show: string, fields: Record<string, string>) => s.me.submit(`/setup?show=${show}`, fields);
      return { ...s, html, go, send };
    };

    it("are a list behind the PIN", async () => {
      const { me } = visit();
      await seePage(await me.open("/setup"), "Settings", "1 PIN");
      await seePage(await me.submit("/setup", { action: "pin", pin: "000000" }), "Settings", "1 wrong PIN");
      const list = await seePage(await me.submit("/setup", { action: "pin", pin: PIN }), "Settings", "2 List, nothing yet");
      expect([t.list.login, t.list.assistants, t.list.check, t.list.updates].map((text) => linkTo(list, text))).toEqual(["/setup?show=login", "/setup?show=assistants", "/setup?show=check", ""]);
      await seePage(await me.submit("/setup", { action: "done" }), "Settings", "Closed");
      expect(await (await me.open("/setup")).text()).toEqual(says(t.pin.label));
    });

    it("go on to the question that was open when the PIN ran out", async () => {
      const { send } = await opened();
      later(15 * MINUTE + 1);
      expect(await seePage(await send("login", LOGIN), "Settings", "1 PIN again")).toEqual(says(t.pin.took));
      expect(await (await send("login", { action: "pin", pin: PIN })).text()).toEqual(says(t.login.title));
    });

    it("log in to PTT, again, and remove the login", async () => {
      const { me, html, go, send, account, ptt } = await opened();
      await go(html, t.list.login, "Login: none yet");
      expect(await seePage(await send("again", { ...LOGIN, password: "wrong" }), "Settings", "Login: wrong password")).toContain(`value="reader"`);
      const done = await seePage(await send("again", LOGIN), "Settings", "Login: done, no assistant yet");
      expect([unescape(done).includes(t.login.done), linkTo(done, t.login.connect)]).toEqual([true, "/"]);
      const list = await go(done, t.settings, "2 List, after logging in");
      expect(list).toContain("<small>reader</small>");
      const which = await go(list, t.list.login, "Login: which");
      await go(which, t.about.again, "Login: again");
      const remove = await go(which, t.about.remove, "Login: remove");
      expect(linkTo(remove, t.about.keep)).toBe("/setup");
      await seePage(await send("remove", { action: "forget" }), "Settings", "2 List, after removing the login");
      expect([await account.loginInfo(), ptt.open]).toEqual([null, 0]);
      expect((await me.open("/setup?show=login")).status).toBe(200);
    });

    it("tell about a lock, and leave trying earlier to the person", async () => {
      const { me, send, ptt, go } = await opened();
      await send("again", LOGIN);
      later(MINUTE);
      ptt.refusal = "因 DDoS/BOT 偵測，暫停登入 159 小時";
      const locked = await seePage(await send("again", LOGIN), "Settings", "Login: locked");
      expect(locked).toEqual(says(t.reasons.account_locked!(t.span(159 * HOUR))));
      const list = await seePage(await me.open("/setup"), "Settings", "2 List, locked");
      expect(list).toEqual(says(t.list.paused));
      const which = await go(list, t.list.login, "Login: which, locked");
      const question = await go(which, t.about.tryNow, "Login: try now?");
      expect(question).toEqual(says(t.about.lockWarning));
      expect(linkTo(question, t.about.wait)).toBe("/setup");
      const { connections } = ptt;
      ptt.refusal = undefined;
      // Another question that was still open doesn't stand in for this one
      expect(await (await send("early", { action: "others" })).text()).toEqual(says(t.reasons.account_locked!(t.span(159 * HOUR))));
      expect(ptt.connections).toBe(connections);
      expect(question).toContain('name="locked" value="yes"');
      expect(await (await send("try", { action: "others", locked: "yes" })).text()).toEqual(says(t.login.done));
      expect(ptt.connections).toBe(connections + 1);
    });

    it("ask for a code, or for room, where the login says so", async () => {
      const { me, send, ptt, go } = await opened();
      ptt.code = "123456";
      await seePage(await send("again", LOGIN), "Settings", "Login: code");
      const list = await seePage(await me.open("/setup"), "Settings", "2 List, needs a code");
      const which = await go(list, t.list.login, "Login: which, needs a code");
      await go(which, t.about.enterCode, "Login: code, later");
      expect(await (await send("next", { action: "code", code: "123456" })).text()).toEqual(says(t.login.done));
      ptt.code = undefined;
      ptt.others = "too many";
      later(MINUTE);
      expect(await seePage(await send("again", LOGIN), "Settings", "Login: too many places")).toEqual(says(t.others.title));
      await go(await (await me.open("/setup?show=login")).text(), t.about.tryNow, "Login: too many places, later");
      expect(await (await send("try", { action: "others", end: "yes" })).text()).toEqual(says(t.login.done));
    });

    it("say it when this server signed in often enough", async () => {
      const { send } = await opened();
      for (let i = 0; i < 6; i++) {
        if (i) later(2 * MINUTE);
        await send("again", { ...LOGIN, password: `wrong${i}` });
      }
      expect(await seePage(await send("again", LOGIN), "Settings", "Login: often enough")).toEqual(says(t.reasons.limited!(t.span(50 * MINUTE))));
    });

    it("check whether PTT lets this server in, without a login", async () => {
      const { html, go, send, ptt } = await opened();
      await go(html, t.list.check, "Check");
      const yes = await seePage(await send("check", { action: "check" }), "Settings", "Check: yes");
      expect(linkTo(yes, t.login.button)).toBe("/setup?show=login");
      ptt.down = true;
      expect(await seePage(await send("check", { action: "check" }), "Settings", "Check: no")).toContain("https://github.com/chenhunghan/ptt-mcp-app");
      await send("check", { action: "check" });
      await seePage(await send("check", { action: "check" }), "Settings", "Check: often enough");
      expect([ptt.connections, ptt.signIns]).toEqual([1, []]);
    });

    it("disconnect one assistant, however often it was connected", async () => {
      const { me, html, go, send, oauth } = await opened();
      expect(linkTo(await go(html, t.list.assistants, "Assistants: none"), t.assistants.connectOne)).toBe("/");
      await send("again", LOGIN);
      const muse = "https://agent.meta.ai/api/hatch/oauth/callback";
      for (const address of [muse, CLAUDE, muse, "http://localhost:9/callback"]) await me.submit("/authorize", { tx: hidden(await (await me.open(connectAt(address))).text(), "tx"), pin: PIN });
      expect(await seePage(await send("again", LOGIN), "Settings", "Login: done")).toEqual(says(t.connect.example));
      const list = await seePage(await me.open("/setup"), "Settings", "2 List");
      expect(list).toContain(`<small>Muse, Claude, ${t.assistants.onComputer("Some app")}</small>`);
      const connected = await go(list, t.list.assistants, "Assistants");
      const question = await go(connected, "Muse", "Assistants: disconnect?");
      expect([unescape(question).includes(t.assistants.disconnect("Muse")), linkTo(question, t.about.keep)]).toEqual([true, "/setup?show=assistants"]);
      // Cloudflare's list can still have it, and the button can be pressed twice
      oauth.listUserGrants = ((before) => async () => ({ items: before }))([...oauth.grants]);
      for (const click of ["", ", pressed twice"]) {
        const after = await seePage(await send("assistants", { action: "disconnect", app: hidden(question, "app") }), "Settings", `Assistants: disconnected${click}`);
        expect([after.includes("Claude"), after.includes("Muse")]).toEqual([true, false]);
      }
      expect(oauth.grants.map((g) => g.metadata.client)).toEqual(["Claude", "Some app"]);
      expect(await (await me.open("/setup?show=disconnect&app=unknown")).text()).toEqual(says(t.assistants.title));
    });

    it("offer updates only while the copy lacks the update job", async () => {
      expect(linkTo((await opened({ UPDATES_OFF: "" })).html, t.list.updates)).toBe("");
      const some = await opened({ UPDATES_OFF: "someone/my-copy#main" });
      const github = new URL(linkTo(await some.go(some.html, t.list.updates, "Updates"), t.updates.open));
      expect(github.pathname).toBe("/someone/my-copy/new/main");
      expect(github.searchParams.get("value")).toContain("scripts/merge-wrangler.mjs");
      const unknown = await opened({ UPDATES_OFF: "unknown" });
      expect(await unknown.go(unknown.html, t.list.updates, "Updates, by hand", { technical: true })).toContain("docs/update-ptt-mcp-app.yml");
    });
  });

  describe("on the owner's computer", () => {
    const FLOW = "On your computer";
    const setUp = async () => {
      const s = visit(LOCAL);
      const chosen = await s.me.submit("/setup", { "new-pin": PIN, again: PIN });
      return { ...s, chosen };
    };

    it("has the owner choose a PIN first, twice the same", async () => {
      const { me, env } = visit(LOCAL);
      const asked = await seePage(await me.open("/setup"), FLOW, "1 Choose a PIN");
      expect(asked.match(/<input [^>]*autocomplete="new-password"[^>]*>/g)).toHaveLength(2);
      for (const [step, pin, again, said] of [
        ["1 too short", "1234", "1234", t.choosePin.short(6)],
        ["1 not the same", PIN, "135791", t.choosePin.differ],
      ] as const) {
        const res = await me.submit("/setup", { "new-pin": pin, again });
        expect([res.status, res.headers.get("Set-Cookie")]).toEqual([400, null]);
        const html = await seePage(res, FLOW, step);
        expect(html).toEqual(says(said));
        expect(html).toMatch(/id="new-pin"[^>]*aria-invalid/);
        expect(html).not.toContain(PIN);
      }
      const evil = await me.submit("/setup", { "new-pin": PIN, again: PIN }, { Origin: "https://evil.example" });
      expect([evil.status, evil.headers.get("Set-Cookie"), env.OWNER_PIN]).toEqual([400, null, undefined]);
    });

    it("asks for the PTT login next, and nothing else", async () => {
      const { me, chosen } = await setUp();
      expect(chosen.status).toBe(303);
      // Without HTTPS here, Safari would drop a Secure cookie
      expect(chosen.headers.get("Set-Cookie")).toMatch(/^ptt_setup=\S+; HttpOnly; SameSite=Strict; Path=\/setup; Max-Age=900$/);
      const asked = await seePage(await me.open(chosen.headers.get("Location")!), FLOW, "2 Log in");
      expect(asked).toEqual(says(t.login.safeHere));
      expect(linkTo(asked, t.back)).toBe("");
      const wrong = await seePage(await me.submit("/setup", { ...LOGIN, password: "wrong" }), FLOW, "2 wrong password");
      expect(linkTo(wrong, t.back)).toBe("");
      const done = await seePage(await me.submit("/setup", LOGIN), FLOW, "3 Done");
      expect(done).toEqual(says(t.connect.example));
      const list = await seePage(await me.open(linkTo(done, t.settings)), FLOW, "4 Settings");
      expect([t.list.login, t.list.check, t.list.assistants, t.list.updates].map((text) => linkTo(list, text))).toEqual(["/setup?show=login", "/setup?show=check", "", ""]);
      for (const path of ["/setup?show=assistants", "/setup?show=disconnect&app=Claude", "/setup?show=updates"]) expect(await (await me.open(path)).text()).toBe(list);
      expect(await seePage(await me.submit("/setup?show=remove", { action: "forget" }), FLOW, "2 Log in, after removing the login")).toEqual(says(t.list.removed));
    });

    it("asks for that PIN from then on, and says how to start over without it", async () => {
      const { browser } = await setUp();
      const me = browser();
      expect(await seePage(await me.open("/setup"), FLOW, "1 PIN")).toEqual(says(t.pin.label));
      // It can't be chosen again, nor tried out this way
      for (const pin of ["135791", PIN]) expect(await seePage(await me.submit("/setup", { "new-pin": pin, again: pin }), FLOW, "1 there's a PIN already")).toEqual(says(t.pin.already));
      const wrong = await seePage(await me.submit("/setup", { action: "pin", pin: "135791" }), FLOW, "1 wrong PIN");
      expect(wrong).toContain("npx -y ptt-mcp-app reset");
      expect(wrong).not.toContain("Cloudflare");
    });

    it("says what to look at when PTT doesn't answer", async () => {
      const { me, ptt } = await setUp();
      ptt.down = true;
      expect(await seePage(await me.submit("/setup?show=check", { action: "check" }), FLOW, "Check: no")).toEqual(says(t.check.noNextHere));
    });
  });

  it("lock out after wrong PINs, and say for how long", async () => {
    const { browser } = visit();
    const pin = (value: string, ip?: string) => browser(ip).submit("/setup", { action: "pin", pin: value });
    for (let i = 0; i < 5; i++) expect(await (await pin("000000")).text()).toEqual(says(t.pin.wrong));
    expect(await seePage(await pin(PIN), "Settings", "1 locked out")).toEqual(says(t.pin.tooMany(t.span(15 * MINUTE))));
    expect(await (await pin(PIN, "198.51.100.1")).text()).toEqual(says(t.list.noLogin));
    later(15 * MINUTE + 1);
    expect(await (await pin(PIN)).text()).toEqual(says(t.list.noLogin));
  });
});

describe("the PIN", () => {
  const { pin, connect, login, list } = TEXTS.en;
  /** Up to the question for the PTT login */
  const started = async () => {
    const s = site();
    const me = s.browser();
    const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
    const html = await (await me.submit("/authorize", { tx, pin: PIN })).text();
    return { ...s, me, tx, html };
  };
  const asksForPin = expect.stringContaining(pin.again);

  it("isn't in the page: whoever has a copy of the form still needs it", async () => {
    const { browser, ptt, oauth, me, tx, html } = await started();
    for (const { value } of me.cookies.values()) expect(html).not.toContain(value);
    expect(await (await browser("198.51.100.1").submit("/authorize", { tx, ...LOGIN })).text()).toEqual(asksForPin);
    expect([ptt.connections, oauth.grants]).toEqual([0, []]);
  });

  it("counts for that one app and page only", async () => {
    const { me, tx, ptt, oauth } = await started();
    const other = hidden(await (await me.open(connectAt("https://app.example/back"))).text(), "tx");
    expect(await (await me.submit("/authorize", { tx: other, ...LOGIN })).text()).toEqual(asksForPin);
    const connecting = me.cookies.get("ptt_authorize")!.value;
    await me.submit("/setup", { action: "pin", pin: PIN });
    const settings = me.cookies.get("ptt_setup")!.value;
    me.cookies.set("ptt_authorize", { path: "/authorize", value: settings });
    me.cookies.set("ptt_setup", { path: "/setup", value: connecting });
    expect(await (await me.submit("/authorize", { tx, ...LOGIN })).text()).toEqual(asksForPin);
    expect(await (await me.open("/setup")).text()).toContain(pin.label);
    expect([ptt.connections, oauth.grants]).toEqual([0, []]);
  });

  it("is in cookies that scripts and other sites never get, over HTTPS", async () => {
    const { browser } = site();
    const tx = hidden(await (await browser().open(connectAt(CLAUDE))).text(), "tx");
    for (const [path, fields] of [["/setup", { action: "pin" }], ["/authorize", { tx }]] as const) {
      const res = await browser().submit(path, { ...fields, pin: PIN } as Record<string, string>);
      expect(res.headers.get("Set-Cookie")).toMatch(new RegExp(`^ptt_${path.slice(1)}=\\S+; HttpOnly; Secure; SameSite=Strict; Path=${path}; Max-Age=900$`));
    }
  });

  it("isn't taken from another site's form", async () => {
    const { browser, oauth } = site();
    const me = browser();
    const evil = { Origin: "https://evil.example" };
    const settings = await me.submit("/setup", { action: "pin", pin: PIN }, evil);
    const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
    expect((await me.submit("/authorize", { tx, pin: PIN }, evil)).status).toBe(403);
    expect([settings.status, me.cookies.size, oauth.grants]).toEqual([400, 0, []]);
  });

  it("makes a double click one sign-in to PTT, and the back button none", async () => {
    const { me, tx, ptt } = await started();
    const twice = async (password: string) => Promise.all((await Promise.all([1, 2].map(() => me.submit("/authorize", { tx, ...LOGIN, password })))).map((r) => r.text()));
    await twice("wrong");
    expect(ptt.signIns).toHaveLength(1);
    for (const html of await twice(READER.password)) expect(html).toContain(connect.done);
    expect(ptt.signIns).toHaveLength(2);
    expect(await (await me.submit("/authorize", { tx, ...LOGIN })).text()).toEqual(asksForPin);
    expect(ptt.signIns).toHaveLength(2);
  });

  it("locks everyone out after twenty wrong ones in a day, until a new one is set", async () => {
    const { browser, env } = site();
    for (let i = 0; i < 20; i++) await browser(`203.0.113.${i}`).submit("/setup", { action: "pin", pin: "000000" });
    const me = browser("198.51.100.1");
    const tx = hidden(await (await me.open(connectAt(CLAUDE))).text(), "tx");
    expect(await (await me.submit("/authorize", { tx, pin: PIN })).text()).toContain(pin.tooMany("24 hours"));
    env.OWNER_PIN = "135791";
    expect(await (await me.submit("/setup", { action: "pin", pin: "135791" })).text()).toContain(list.noLogin);
  });

  it("opens settings only for the first of two chosen at once on the owner's computer", async () => {
    const { browser, env } = site(LOCAL);
    const [first, second] = [browser(), browser()];
    const choose = (me: typeof first, chosen: string) => me.submit("/setup", { "new-pin": chosen, again: chosen });
    const all = await Promise.all([choose(first, PIN), choose(second, "135791")]);
    expect(all.map((r) => [r.status, r.headers.has("Set-Cookie")])).toEqual([[303, true], [400, false]]);
    expect(env.OWNER_PIN).toBe(PIN);
    expect(await (await first.open("/setup")).text()).toContain(login.title);
    expect(await (await second.open("/setup")).text()).toContain(pin.title);
  });
});

describe("the language", () => {
  const lang = (header?: string) => textFor(new Request(ORIGIN, header === undefined ? {} : { headers: { "Accept-Language": header } })).lang;
  it("is the one of the two that the browser prefers", () => {
    expect(["zh-TW,zh;q=0.9,en-US;q=0.8", "zh-Hant-HK", "fi-FI,zh;q=0.4", "zh-CN", "en;q=0.1,zh;q=0.2"].map(lang)).toEqual(Array(5).fill("zh-TW"));
    expect(["en-US,en;q=0.9,zh-TW;q=0.8", "fi-FI,fi;q=0.9", "", undefined, "zh;q=0,en;q=0.5"].map(lang)).toEqual(Array(5).fill("en"));
  });
});

it("moves plain HTTP to HTTPS before anything is answered", async () => {
  const res = await worker.fetch(new Request(`${ORIGIN.replace("https", "http")}/setup?a=1`) as never, site().env as never, {} as ExecutionContext);
  expect([res.status, res.headers.get("Location")]).toEqual([308, `${ORIGIN}/setup?a=1`]);
});
