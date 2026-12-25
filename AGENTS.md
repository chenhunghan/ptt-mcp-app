# ptt-mcp-app

A TypeScript rewrite of [PyPtt](https://github.com/PyPtt/PyPtt), and on top of it a self-hosted MCP server for PTT (批踢踢): on the owner's own computer, or on a Cloudflare Worker (free plan) with a Durable Object, running the same code. It must work with any MCP client. Unofficial. LGPL-3.0-only, as PyPtt.

## Architecture

- `src/ptt/`: the library. No Cloudflare or Node.js imports, nothing from the rest of the project (`test/apart.test.ts`).
  - `transport.ts`: the WebSocket, for Node.js and for Workers. `telnet.ts`, `screen.ts`, `big5uao.ts`: bytes to a screen of 80×100. `big5uao-table.ts` is made by `scripts/build-big5uao.py`.
  - `session.ts`: type keys, wait for one of the expected screens. After the keys comes `^L`: PTT draws everything again once it has handled what came before, so a screen is only read when it's the answer.
  - `login.ts`, `board.ts`, `list.ts`, `read.ts`, `comment.ts`, `write.ts`, `mail.ts`, `user.ts`: what a person does on PTT. `notice.ts`: PTT's one-line messages, and `sendOnce` for everything that writes.
- `src/tasks.ts`: one function for each thing a tool needs, on an open session.
- `src/account.ts`: the one PTT account and its one connection: sign-ins, limits, locks, the queue. Runs in the Durable Object `PttVault` (`src/vault-do.ts`), instance "owner". Instance "keyring" holds the generated encryption key.
- `src/vault.ts`: rate limits, PIN lockout.
- `src/server.ts`: the tools. Built per request, no state. `src/post-ref.ts`: the ways to name a post. `src/format.ts`, `src/tool-result.ts`: how answers look, and the marks around what others wrote.
- `src/index.ts`: the Worker. OAuth (workers-oauth-provider, one provider per origin) around `/mcp`; routes `/`, `/authorize` and `/muse.md` (from `docs/muse.md`). `src/site.ts`: the pages both versions have.
- The pages, one question each: `src/landing.ts` (`/`), `src/authorize.ts` (connecting: PIN, then the PTT login if none works), `src/setup.ts` (`/setup`: PIN, a list, `?show=` for each question), `src/login.ts` (the PTT login, for both). `src/text.ts` has all their words, in English and Chinese. `src/html.ts` is the design. `src/assistants.ts`: the assistants known by their return address. `src/pin.ts`: the PIN, and the cookie that stands in for it afterwards.

## On the owner's own computer

The same Durable Object class, tools and pages as on Cloudflare; `src/local/` only stands in for what Cloudflare provides.

- `index.ts` is the command: it connects an assistant's stdio to the server, starting that first if needed, and has `setup` and `reset`. `daemon.ts` is the server: one background process for all assistants, because PTT should see one connection. They meet at a socket in `~/.ptt-mcp-app`, and a newer command replaces an older server that no assistant uses.
- `objects.ts` runs the class, `storage.ts` keeps its data in one SQLite file, with a lock file beside it, `web.ts` serves the pages on 127.0.0.1, `choose-pin.ts` stands in for entering `OWNER_PIN` when deploying. Only it and `app.ts` are about PTT.
- No OAuth: only this computer's user can reach the socket. A command goes on only when the answer is the id in the server's folder, because on Windows another account's program could take the socket's name while the server is off. `env.LOCAL` is set for the few texts that differ, and the settings leave out the assistants.
- `src/local/` never imports `src/index.ts` or the OAuth library, and the Worker never imports `src/local/` (`test/apart.test.ts`).
- Nothing but MCP goes to stdout, and nothing is logged. Everything the server needs is bundled, so its libraries are in `devDependencies`.

## Rules that must hold

- **Never connect to ptt.cc or ptt2.cc** from tests, development or an agent, not even without a login: PTT can lock the owner's address. Only the owner runs `npm run probe` or signs in.
- **PTT locks accounts that sign in too often**, for days, and trying during a lock makes it longer. One connection per account, one thing at a time. A sign-in is counted before it's made (6 an hour, 20 a day) and never made again by itself. A lock, a wrong password and "too many connections" are kept, also over a restart; a lock also when the login is removed. Nobody tries again until the time is over or the person says so on the settings page.
- **Assistants may use this in routines, and are told to be proactive**: the tools that only read need no question first (`INSTRUCTIONS` in `src/server.ts`, `docs/muse.md`). The server itself has no background work, keep-alive or schedule. How often is told as a fact, from the limits above.
- **PTT also watches how fast pages are turned** (reported by makers of PTT apps; no numbers known). Keep `PACE` in `session.ts`, and keep the number of pages for one tool small. After PTT hangs up in the middle of something there's a pause before the next sign-in.
- **The person's other sessions stay**: "delete other logins?" gets *n* unless they press the button for it.
- **No text is ever a key.** An Enter in somebody's words would end the field, and the rest would be commands, also for a tool that only reads. `Session.step` refuses a string with a control character; what is a key stands in `press` (`session.ts`), written out by the code. That's the last look: `src/ptt/text.ts` has checks for each kind of text, with a message that says what's wrong. `test/server/keys.test.ts` has a line for every text a tool takes.
- **A write is sent once.** Use `sendOnce`. When its result isn't seen, the answer is `result_unknown` and says how to check. Nothing repeats it, at any level.
- What changes something names its post by link or code, never by a number: numbers move. A mail has only a number, so it's deleted only by one that was shown and that no deletion has moved since (`mailsOf` in `tasks.ts`), and only under its title.
- What others wrote stands between marks they can't guess (`quoted`). Never put it outside them, except titles and names in an answer about what was just done.
- Never log requests, tool arguments, answers, passwords or codes. Observability is off in `wrangler.jsonc`.
- The password, a code and the PIN are entered only on the server's own pages, never in a chat: no tool takes one, also not a future one for changing the password. No PIN has to be longer than 6 characters.
- Every connected app can use every tool: no switch and no approval page. Descriptions say what others will see; the assistant asks the person.
- Answers stay small: page or cut, and say what's left out.
- Pages are for people who aren't technical: one question, about 15 words and never more than 40, what to do next in every error, details behind `ask()`. English and Taiwan's Chinese, with the right `lang`. They meet WCAG 2.2 AA and work with password managers: never `autocomplete="off"` on a PIN or password, and one button in a form that has one. `test/support/pages.ts` checks each page a test meets.
- A pressed button says that its answer is on its way (`BUSY_SCRIPT` in `src/html.ts`, on every page with a form, allowed by its hash). One that waits for PTT has words of its own: `takesLong`. It's only for the eyes: every form works without scripts, and what keeps a double click from being two sign-ins is in `src/account.ts`.
- That the PIN was right is never in a page, not even sealed: only in an HttpOnly cookie, for one path and, when connecting, for that one request.
- On a deployed server, never rename the Durable Object class, its instances or its bindings: that loses the login.

`node scripts/check-rules.mjs [part of a name]` takes the code for each of the important rules out of a copy, and the rule's own test has to fail there. Add a line when you add such a rule.

## Tests

- `test/ptt/`: the library, against recordings of PTT's own software (`test/recordings/`), and PyPtt's recordings of the real site (`test/fixtures/pyptt/`). A recording answers only the exact keys it was made with.
- `test/server/`, `test/local/`: the account, tools, pages, Worker bundle (in Miniflare) and command, against `test/support/imitation.ts`. It shows the recordings' pages, chosen by what's typed. PTT's words for locks come from reports, not from a recording. `test/support/small-bbs.ts` takes any keys one at a time, to see what they'd do; it follows PTT's source and is no proof of what PTT does.
- `test/browser/`: the pressed button in Chromium. `npm run test:browser`, not part of `npm test`; the first time after `npx playwright install chromium`.
- `test/deploy/`: the update workflow, the merge of `wrangler.jsonc`, the release files.
- Wait for a result, never for a fixed time.
- `PAGES_OUT=<file> npx vitest run test/server/pages.test.ts` saves every page in both languages, to look at them all.

After a change to what the library types, make the recordings again. That needs a local BBS, here with Apple's `container` (6 GB of memory, about 5 minutes to build):

```sh
git clone https://github.com/ptt/pttbbs <folder>
container run -d --name ptt-bbs -c 4 -m 6G -p 127.0.0.1:48888:8888 -v <folder>:/pttbbs -v "$PWD/test:/src" docker.io/library/debian:trixie sleep infinity
container exec ptt-bbs bash /src/bbs/build.sh /pttbbs
test/bbs/record.sh [test file ...]
container delete --force ptt-bbs
```

`test/bbs/provision.py` makes its accounts, boards, posts and mails. Publish its port on 127.0.0.1 only.

## Known and unknown

- Seen on PTT's own software, at commit `fd66b210` of pttbbs: everything the tools do.
- From PTT's source, PyPtt and what users of PTT apps reported, not seen: the lock pages, maintenance, a suspended account. PTT's published source doesn't have the detection of robots.
- Seen by the owner, December 2026: a deployment made with the button, which PTT lets in.
- Not known: how the real site words its locks, how long Cloudflare keeps a Durable Object with an open outgoing WebSocket, Windows. Move something up only when it was observed.
- From PyPtt and other PTT apps, not seen: PTT answers 404 to its WebSocket address with a slash at the end, and takes only `https://term.ptt.cc` as the `Origin`. The `User-Agent` says who we are: keep it.

Left out for now: sending P coins, changing the password, moderating, instant messages. Each would be a function in `src/ptt/`, a task and a tool.

## Releases and deployments

- This repository is public and deploys nothing. The Deploy to Cloudflare button makes each person a private copy, which Cloudflare builds from.
- Conventional commits (`feat:`, `fix:`, …). release-please opens a release pull request from them; merging it tags `ptt-mcp-app-vX.Y.Z`. Copies check for a release daily.
- The command isn't on npm yet: people build it from this repository. Don't write `npx -y ptt-mcp-app` anywhere people read it before that name is ours. `npm pack` already makes the package.
- `server.json` is the entry in the official MCP registry, which other lists copy. The job `registry` sends it at each release (GitHub's sign-in, no token). It leads only to the README: the command isn't on npm, and an address in it would look like a hosted server. Keep the risk of a locked account in its description.
- To be found: `glama.json` lets the owner claim the Glama listing, and both READMEs' first lines and questions use the words people search for. Claim nothing there that isn't true.
- The build script is called `build:local`, not `build`: Cloudflare would run that one before each deploy.
- The button drops `.github/`, so the update workflow is also in `docs/`: change both together. `/setup` links to GitHub's editor with it filled in while `UPDATES_OFF` is set.
- A copy's `wrangler.jsonc` holds its resource ids and is merged by the new release's `scripts/merge-wrangler.mjs`.
- What's published has to carry its licences: `scripts/build-local.mjs` collects them in `dist/local/LICENSES.txt`.
- Everything here is public: no real names, passwords, mails or addresses in code, tests, docs or commits.

## Working here

- `npm run check`, `npm run lint`, `npm test`, `npm run test:browser`. The Worker: `.dev.vars` with `OWNER_PIN=…`, `npm run dev`, http://localhost:8787. The command: `npm run build:local`, then `PTT_DIR=<a new folder> node dist/local/index.js setup`. Don't log in to PTT there.
- The command has to work on the oldest Node.js in `engines`, so CI runs `test/local` there too.
- Dependencies are pinned exactly, at the latest versions, with a clean `npm audit`.
- Comments: only a non-obvious why.
- Commit and push only when asked.
