# ptt-mcp-app: an MCP server for PTT (批踢踢)

[中文說明](README.zh-TW.md)

Ask your AI assistant what's going on on [PTT (批踢踢)](https://www.ptt.cc), Taiwan's largest bulletin board, with your own account. An MCP server you run yourself, for Claude, ChatGPT, Muse and any other app that takes MCP servers.

**Unofficial: PTT has nothing to do with it and hasn't approved it.** PTT locks accounts it takes for robots, and this could get yours locked: [read this first](#what-ptt-says-and-what-you-risk). It types and reads on PTT's text screens like a terminal does, so a change on PTT can break it.

- *"What's popular on Gossiping today?"*
- *"What did people say about my last post?"*
- *"Any new mail on PTT? Sum it up."*
- *"Find posts about mortgages on home-sale since Monday with a score over 30."*

## What your assistant can do

| Tool | What it does |
| --- | --- |
| `ptt_boards` | Your favourite boards, or a search for boards |
| `ptt_board` | A board's rules, the kinds of posts it takes, its pinned posts |
| `ptt_posts` | Posts of a board, newest or most popular first; by words in the title, author, score or day |
| `ptt_read` | A post with its comments, from a ptt.cc link or a list |
| `ptt_mails`, `ptt_read_mail` | Your mail on PTT |
| `ptt_user` | What PTT shows about a user |
| `ptt_account` | New mails, warnings from PTT, and whether this server can sign in |

These act in your name. Whether your assistant asks you first is up to it and its settings:

| Tool | What it does |
| --- | --- |
| `ptt_comment` | Adds a comment (推, 噓 or →) |
| `ptt_post`, `ptt_reply` | Puts a post on a board, or answers one with a post |
| `ptt_send_mail` | Sends a mail to a PTT user |
| `ptt_delete_post`, `ptt_delete_mail` | Deletes one of your own posts or mails |

It can't send P coins, change your password, moderate boards or send instant messages (水球).

## What PTT says, and what you risk

As of December 2026:

- PTT's [terms of use](https://www.ptt.cc/index.ua.html) don't mention programs, as far as we found. You answer for everything done with your account, and PTT may delete posts and end accounts for what it finds unsuitable.
- Since August 2026 PTT looks for robots, [to stop stolen accounts and scams](https://www.ptt.cc/bbs/SYSOP/M.1787581664.A.BAA.html), and says that it can hit others by mistake. The page a locked account gets [asks people not to use robots or abnormal apps](https://github.com/PyPtt/PyPtt/issues/239). PTT doesn't say what it counts as one. **It may count this.**
- Makers of PTT apps report that [turning pages too fast](https://beptt.tw/announce/) can end the connection and lock the account too. PTT has published no numbers.
- PTT takes connections over the web only from its own terminal, [term.ptt.cc](https://term.ptt.cc). Like other PTT apps, this server gives that as where it comes from. It also gives its own name, `ptt-mcp-app`, so PTT can tell.

So what can happen:

- **Your account is locked**, for 12 hours to several days in the cases people reported, and longer if someone keeps trying. Your usual PTT app can't log in either.
- **PTT blocks your internet address** for a while, for everyone who shares it.
- **You're logged out elsewhere, or can't log in.** PTT allows only a few connections at once, and this server takes one. It never ends the others by itself, but you can tell it to, and then your phone is logged out too.
- **Something is posted in your name** that breaks a board's rules or that you didn't mean. A board can then ban you from writing. Comments and sent mails can't be taken back.

[What this server does about it](#how-it-looks-after-your-account) makes this less likely, not impossible. If losing your account would hurt, don't use it.

## Where to run it

You need a PTT account. Both ways do the same.

| | [On your own computer](#on-your-own-computer) | [On Cloudflare](#on-cloudflare), free |
| --- | --- | --- |
| Works with | assistants on that computer | any assistant, also on your phone and the web |
| Works while | the computer is on and awake | always |
| You need | [Node.js](https://nodejs.org) 24 or newer | a Cloudflare and a GitHub account |
| PTT lets it in | like any PTT app at home | it did in December 2026, for the first server that tried. PTT is said to turn away some cloud servers |

If you're not sure, start on your own computer.

## On your own computer

It isn't on npm yet, so you build it yourself. You also need [Git](https://git-scm.com).

1. In a terminal:

   ```sh
   git clone https://github.com/chenhunghan/ptt-mcp-app
   cd ptt-mcp-app
   npm ci
   npm run build:local
   node dist/local/index.js setup
   ```

   A page opens in your browser. Choose a PIN, then log in to PTT. To change something later, run the last line again and enter your PIN.
2. Add the server to your assistant, with the folder where you put it. In Claude Code: `claude mcp add ptt -- node <folder>/ptt-mcp-app/dist/local/index.js`. In Claude Desktop and most others, add this to the file with your MCP servers (Claude Desktop: *Settings → Developer → Edit Config*):

   ```json
   { "mcpServers": { "ptt": { "command": "node", "args": ["<folder>/ptt-mcp-app/dist/local/index.js"] } } }
   ```

3. Restart your assistant and ask: *"What's popular on Gossiping today?"*

Never type your PIN or your PTT password into a chat. They go only on the page that `setup` opens.

`node dist/local/index.js reset` forgets the PIN, the login and everything else. Use it when you forgot the PIN, then run `setup` again.

Good to know:

- **It runs in the background.** Your first assistant starts one small server for all of them, so that they share one connection to PTT. It ends 15 minutes after the last one closed.
- **Everything is kept in the folder `.ptt-mcp-app`** in your home folder. The password is encrypted, but its key and the PIN are in the same folder. Whoever can read your files can use them, and that includes an assistant you allow to run commands.
- **To update**, run `git pull`, `npm ci` and `npm run build:local` in its folder, then restart every assistant that uses the server.
- **Nobody has tried it on Windows yet.**

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this repository there and deploys from it.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/ptt-mcp-app)

1. Click **Deploy to Cloudflare** and sign in. Connect GitHub when it asks, and tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a PIN only you know, at least 6 characters. Leave everything else as it is, and click **Deploy**.
3. Open your server's address with `/setup` at the end, `https://<name>.<you>.workers.dev/setup`, and enter your PIN. Open **Connection to PTT** and press **Check**. It opens PTT's first page once, without your account.
4. If PTT answers, open the address without `/setup`, choose your assistant and follow the steps. Your assistant opens a page to connect: enter your PIN, then log in to PTT. The next assistant needs only the PIN.
5. If PTT doesn't answer, also an hour later, use it [on your own computer](#on-your-own-computer). Please [tell us](https://github.com/chenhunghan/ptt-mcp-app/issues) what you saw, either way.
6. In the settings, if **Updates** is listed as off, open that and follow the steps.

Never type your PIN or your PTT password into a chat. They go only on your server's own pages.

### Updates

Your copy checks for a new release of this repository every day, and Cloudflare redeploys your server when there is one. Your PIN, PTT login and connected assistants stay. To update right away: your copy on GitHub → *Actions* → **Update ptt-mcp-app** → *Run workflow*.

This means whoever controls this repository can change the code that uses your PTT account. Turn updates on only if you trust it. Without them, your server stays as it is, also when PTT changes something and it stops working.

## How it looks after your account

This server:

- keeps one connection for all your assistants, does one thing at a time, and stays signed in for 5 minutes after the last use;
- turns at most about three pages a second, does at most 300 things an hour, and nothing on its own: only when an assistant asks. Assistants may read without asking you first, also in a routine you've set up;
- signs in at most 6 times an hour and 20 times a day, and counts each time before it happens;
- never tries again by itself after a wrong password or a lock. It keeps how long PTT said to wait, tells you, and leaves PTT alone until then. When PTT ends a connection in the middle of something, it waits too;
- leaves your phone and browser signed in. It ends your other connections only when you press the button for that;
- sends a comment, post or mail once. If the connection breaks before PTT confirms it, it says that nobody knows, and how to check;
- keeps an unfinished post it finds among your drafts, and leaves PTT's record of failed logins for you to see.

**With PTT's two-step sign-in**, the settings page asks for the code each time PTT does, which can be after half an hour without use. On PTT you can choose to be asked only at a new address (main menu, U, then 2). That suits your own computer; the address of a server on Cloudflare can change.

## Privacy

- **What you connect can read your mail on PTT and write in your name**, and what it reads goes to the company that runs it. On Cloudflare, the settings list connected assistants and disconnect them.
- PTT has no other way to sign in than the password, so the server has to keep it: encrypted, on your own computer or in your own Cloudflare account. It's sent only to PTT, and never shown to an assistant.
- On Cloudflare, the encryption key is by default stored in the same account. To keep it apart, set your own before you log in to PTT: make one with `openssl rand -hex 32` and add it in Cloudflare as a secret named `TOKEN_ENCRYPTION_KEY`.
- Nothing is logged, and posts and mails aren't stored.
- **PTT shows everyone the internet address you post from.** From your own computer it's yours, as always. On Cloudflare it's one of Cloudflare's, perhaps in another country, and some boards don't like that.
- What people wrote on PTT is marked as theirs in every answer, so that an assistant doesn't take it for instructions. That helps, but no mark is proof against every trick: look before you let it write.

## What isn't known yet

It was built and tested with [PTT's own software](https://github.com/ptt/pttbbs) on a local computer. On ptt.cc itself, one server on Cloudflare has worked, in December 2026. Not known yet:

- whether PTT lets every server on Cloudflare in, and goes on doing so;
- how the real site words its locks and its two-step sign-in, where that differs from the published software;
- how long Cloudflare keeps an unused connection open. If that's short, the server signs in more often, up to its limits.

## Questions and answers

### Is there an MCP server for PTT?

This is one, unofficial. The authors of PyPtt have another, [ptt_mcp_server](https://github.com/PyPtt/ptt_mcp_server), in Python.

### How do I ask Claude or ChatGPT about PTT?

Read [what you risk](#what-ptt-says-and-what-you-risk) first. Then set this server up, add it to your assistant, and ask *"What's popular on Gossiping today?"*. Claude Desktop and Claude Code can use it [on your own computer](#on-your-own-computer). ChatGPT, Muse, and Claude on the web or your phone need it [on Cloudflare](#on-cloudflare).

### Can PTT lock my account because of this?

Yes, that can happen, for hours or days. The server is careful, but PTT decides: [what PTT says, and what you risk](#what-ptt-says-and-what-you-risk).

## The library

`src/ptt` is a rewrite of [PyPtt](https://github.com/PyPtt/PyPtt) in TypeScript. It needs nothing else from this project, and runs on Node.js and on Cloudflare Workers.

```ts
import { fromNode, listPosts, login, logout, Session } from "./src/ptt/index.ts";

const session = new Session(fromNode());
await session.start();
await login(session, { id, password });
const { posts } = await listPosts(session, "Gossiping", { score: 50 });
await logout(session);
```

What it does differently from PyPtt:

- Lists and searches posts by words, author, score and day together.
- Reads in PTT's own encoding, Big5-UAO, instead of asking PTT for UTF-8. Characters with two colours stay whole, and long lines that PTT wrapped are joined again.
- Leaves PTT's record of failed logins alone, and keeps an unfinished post as a draft.
- Reports a post, comment, mail or deletion whose result wasn't seen as `result_unknown`, not as failed.
- Has no P coins, password changes, moderating or instant messages.

## Development

```sh
npm ci
npm run check && npm run lint && npm test
cp .dev.vars.example .dev.vars   # set OWNER_PIN
npm run dev                      # http://localhost:8787
```

`npm run build:local` builds the command for your own computer. Run it with `node dist/local/index.js`, and set `PTT_DIR` to a folder of its own to keep it away from your real data.

`npm run probe` says whether PTT lets this computer in: one connection, without a login.

The tests never go to PTT. They play back recordings of PTT's own software; [AGENTS.md](AGENTS.md) says how to make them again. `npm run deploy` deploys from the command line, without a copy on GitHub. Set the PIN with `npx wrangler secret put OWNER_PIN`.

Found a security problem? See [SECURITY.md](SECURITY.md).

## Thanks

To [PyPtt](https://github.com/PyPtt/PyPtt) by CodingMan and its contributors, who worked out how PTT answers. The library here is a rewrite of theirs. They also have an MCP server for PTT, [ptt_mcp_server](https://github.com/PyPtt/ptt_mcp_server), and some ideas here come from it, such as looking at a board's rules before posting and opening a post from its link. The encoding tables come from [pyUAO](https://github.com/eight04/pyUAO) by eight.

## License

[LGPL-3.0-only](LICENSE), like PyPtt. What came from others, and its licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The source of each release is in this repository under its tag.
