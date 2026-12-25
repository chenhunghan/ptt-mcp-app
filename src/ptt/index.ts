/**
 * PTT in TypeScript: a rewrite of PyPtt (https://github.com/PyPtt/PyPtt) that
 * runs on Node and on Cloudflare Workers. Rewritten in December 2026, under
 * PyPtt's licence, LGPL-3.0: see LICENSE and THIRD_PARTY_NOTICES.md.
 *
 *   const session = new Session(fromNode());
 *   await session.start();
 *   await login(session, { id, password });
 *   const { posts } = await listPosts(session, "Gossiping", { score: 50 });
 *   await logout(session);
 *
 * One call at a time per session: each one moves the same screen.
 */
export * from "./aid.ts";
export * from "./board.ts";
export { comment } from "./comment.ts";
export { ConnectionLost, PttError, type PttErrorCode } from "./errors.ts";
export * from "./list.ts";
export { type LoginOptions, type LoginResult, lockedOut, login, logout, showsWelcome, submitTwoFactor, toMainMenu } from "./login.ts";
export { type Mail, type Mailbox, type MailEntry, deleteMail, listMails, readMail, sendMail } from "./mail.ts";
export { type Comment, type Post, readPost } from "./read.ts";
export { KEY, type Keys, Session, type SessionOptions, press } from "./session.ts";
export { type Connect, type Transport, type TransportEvents, fromNode, fromWorker, PTT_ORIGIN, PTT_URL } from "./transport.ts";
export { type User, getUser } from "./user.ts";
export { type NewPost, type Written, TemplateNotFilled, deletePost, post, postKinds, reply } from "./write.ts";
