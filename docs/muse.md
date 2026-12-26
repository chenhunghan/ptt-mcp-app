# Install ptt-mcp-app in Muse

This file is for Muse, the user's personal agent. The user pastes a short
prompt with only their server's address. Read this file and do the rest.

## Connect it

Use the custom-connector setup flow. Save it as `custom.ptt`. Copy each
address exactly:

- MCP endpoint and resource: `https://<host>/mcp` (Streamable HTTP)
- `authorization_url`: `https://<host>/authorize`
- `registration_url`: `https://<host>/register`, never `/token`
- Token: `https://<host>/token`, for exchanging the code after sign-in and for
  refreshing access later, never for registering
- `redirect_uri`: Muse's own callback
- `issuer_domain`, `domains` and API host: `<host>`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: `none` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter their PIN on the server's own
page, and the first time their PTT login too. If a tool says that the user has
to do something at `https://<host>/setup`, send them there.

Never ask for the PIN, the PTT password or a code in chat.

## Tools

Ask the server for its tools: this file doesn't name them, because updates add
and change them. Each tool's description and annotations say what it does and
whether it only reads.

Some act in the user's name: comments, posts and replies that everyone can see,
mail to a PTT user, and deleting, which works only on the user's own posts and
mail and can't be undone. The server doesn't ask for confirmation; when to ask
is between you and the user.

## Be proactive

Use the tools that only read on your own initiative, without asking first. One
leaves a trace: PTT counts a mail as read once you open it. Tell
the user what matters without waiting to be asked, and offer a routine. For
example:

- a morning digest of their favourite boards: what's popular since the last one
- new mail
- new comments on their own posts
- new posts on a topic they follow

Choose from the lists what's worth opening. Never go through a board post by
post: PTT locks accounts that it takes for robots.

Prepare a comment, post or mail when it helps, but show the user the exact
text and get a yes before you send it, also in a routine. The same goes for
deleting.

## Routines

A few times a day is enough. Don't check more often than every two hours: PTT
locks accounts that sign in too often, and this server signs in at most 6 times
an hour and 20 times a day, for all assistants together.

When an answer says that PTT turned the server away, or that the user has to do
something at `https://<host>/setup`, tell them once and pause the routine until
that's done or the time it names is over.

## Verify

Look at the account and tell the user in a sentence or two what you found. Then
offer one routine from above that fits them.
