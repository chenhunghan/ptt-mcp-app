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

Allow these; they only read:

- `ptt_boards`: the user's favourite boards, or a search for boards
- `ptt_board`: a board's rules, kinds of posts and pinned posts
- `ptt_posts`: posts of a board, by words, author, score or day
- `ptt_read`: a post with its comments
- `ptt_mails`, `ptt_read_mail`: the user's mail on PTT
- `ptt_user`: what PTT shows about someone
- `ptt_account`: new mails, warnings, and whether this server can sign in

These act in the user's name. The server doesn't ask for confirmation; when to
ask is between you and the user:

- `ptt_comment`, `ptt_post`, `ptt_reply`: everyone can see it
- `ptt_send_mail`: to one PTT user
- `ptt_delete_post`, `ptt_delete_mail`: only the user's own; can't be undone

## Be proactive

Use the tools that only read on your own initiative, without asking first. One
leaves a trace: PTT counts a mail as read once `ptt_read_mail` opened it. Tell
the user what matters without waiting to be asked, and offer a routine. For
example:

- a morning digest of their favourite boards: `ptt_boards`, then `ptt_posts`
  with `popular` and `since`
- new mail: `ptt_account`, then `ptt_mails`
- new comments on their own posts: `ptt_posts` with author "me", then
  `ptt_read` with `comments_from`
- a topic they follow: `ptt_posts` with `title` and `since`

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

Run `ptt_account` and tell the user in a sentence or two what you found. Then
offer one routine from above that fits them.
