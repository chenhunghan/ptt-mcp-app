# Security

ptt-mcp-app keeps a PTT password and can write in its owner's name, so security reports come first.

## Reporting a vulnerability

Use **Report a vulnerability** on this repository's *Security* tab. Please don't open a public issue. Say what you found, how to reproduce it, and the version (under *Who made this?* on your server's start page, or in Settings). Never include a real login, PIN, code or anyone's mail.

Fixes ship as a release. Servers with automatic updates pick it up within a day, or at once from *Actions → Update ptt-mcp-app*. On your own computer, update as the README says.

## In scope

The Worker (`src/`), the library (`src/ptt/`), the command for your own computer (`src/local/`), the update workflow, and the Deploy to Cloudflare setup. Also text on PTT that gets out of the marks an answer puts around it, and words given to a tool that press a key on PTT.

PTT takes nothing but the password, so the server keeps it in a form it can read again: encrypted with `TOKEN_ENCRYPTION_KEY`, or with a key it made itself and keeps beside it. Without a key of your own, whoever can read all of the server's storage can read the password.

On your own computer, the server is meant to keep out websites and other people who use that computer. Its pages answer only there, refuse other sites' forms, and ask for the PIN; until you've chosen one, whoever opens the setup page first can. Its folder is readable only by you.

Browsers send the cookie that keeps settings open to every page on 127.0.0.1 that you open, also one of another program. Whoever runs that program could use your open settings, for up to 15 minutes after you chose or entered the PIN.

## Out of scope

PTT, Cloudflare and the assistants themselves. Report those to them.

Programs that run as you on your own computer, including an assistant you allow to run commands: they can read what you can.

An assistant that does what a post told it to, although the post was marked as other people's words. Tell its maker, and us if a better mark would have helped.
