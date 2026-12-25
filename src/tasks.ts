/** What this server does on PTT, one function for each thing a tool needs. Runs where the connection is. */
import { boardInfo, boardNames, favouriteBoards, openBoard, searchBoards, type BoardEntry, type BoardInfo, type Search } from "./ptt/board.ts";
import { comment } from "./ptt/comment.ts";
import { PttError } from "./ptt/errors.ts";
import { additions } from "./format.ts";
import { firstPostSince, openList, pinnedPosts, postsInRange, type PostEntry, type PostRef } from "./ptt/list.ts";
import { deleteMail, listMails, type Mail, type Mailbox, type MailEntry, readMail, sendMail } from "./ptt/mail.ts";
import { type Comment, type Post, readPost } from "./ptt/read.ts";
import type { Session } from "./ptt/session.ts";
import { getUser, type User } from "./ptt/user.ts";
import { deletePost, type NewPost, post, postKinds, reply, type Written } from "./ptt/write.ts";

export interface PostsInput {
  board: string;
  by: Search;
  count: number;
  /** Only posts before this number */
  before?: number;
  /** Epoch ms: from this time on, and before that one */
  since?: number;
  until?: number;
  popular: boolean;
}

export interface PostsAnswer {
  board: string;
  posts: PostEntry[];
  /** The conditions PTT applied: the posts' numbers count only in this search */
  by: Search;
  /** How many posts there are in this range, and how many of them were looked at for the most popular */
  total: number;
  looked: number;
  /** There are posts, in a form that isn't known */
  unreadable?: true;
  /** So many of those looked at couldn't be read */
  missed: number;
}

export interface BoardAnswer extends BoardInfo {
  name: string;
  kinds: string[];
  /** PTT's words when this account can't post here */
  refusal?: string;
  pinned: (PostEntry & { aid?: string })[];
}

export interface ReadInput {
  ref: PostRef;
  /** Characters of the text, and comments, each counted from 0. A negative number of a comment counts from the end. */
  text: { from: number; count: number };
  comments: { from: number; count: number; by?: string };
}

export interface ReadAnswer extends Omit<Post, "comments"> {
  textLength: number;
  comments: Comment[];
  /** Of the comments that were asked for (all, or one person's) */
  commentsFrom: number;
  commentsFound: number;
  counts: Record<Comment["kind"], number>;
}

export interface TaskInputs {
  boards: { search?: string };
  board: { board: string };
  posts: PostsInput;
  read: ReadInput;
  comment: { board: string; aid: string; kind: Comment["kind"]; text: string };
  post: NewPost;
  reply: { board: string; aid: string; text: string };
  deletePost: { board: string; aid: string };
  /** `shown`: the person's assistant sees their numbers, and can use them */
  mails: { count: number; before?: number; shown?: boolean };
  mail: { index: number };
  sendMail: { to: string; title: string; text: string };
  deleteMail: { index: number; title: string };
  user: { id: string };
}

export interface TaskAnswers {
  /** `more`: some were left out */
  boards: { boards: (BoardEntry & { folder?: string })[]; names: string[]; more: boolean };
  board: BoardAnswer;
  posts: PostsAnswer;
  read: ReadAnswer;
  comment: PostEntry;
  post: Written;
  reply: Written & { to: PostEntry };
  deletePost: PostEntry;
  mails: Mailbox;
  mail: Mail;
  sendMail: null;
  deleteMail: MailEntry;
  user: User;
}

export type TaskName = keyof TaskInputs;
export type Tasks = { [Name in TaskName]: (on: { session: Session; me: string }, input: TaskInputs[Name]) => Promise<TaskAnswers[Name]> };

/** Those that others see, or that can't be undone. */
export const WRITES = new Set<TaskName>(["comment", "post", "reply", "deletePost", "sendMail", "deleteMail"]);

/** For the most popular: only posts with this many more 推 than 噓, which PTT itself picks out */
const POPULAR = 10;
/** A page of PTT's list has about 96 posts: at most this many are looked at to sort them */
const LOOK_AT = 480;
const MOST_FOUND = 50;
const MOST_FAVOURITES = 300;
const KEEP_POST_MS = 10 * 60_000;

/** A score as PTT shows it, as a number: 爆 is 100 or more, X3 is -30 or less. */
export function scoreOf({ score }: Pick<PostEntry, "score">): number {
  if (score === "爆") return 100;
  if (score === "XX") return -100;
  return /^X\d$/.test(score) ? -10 * Number(score[1]) : Number(score) || 0;
}

/** `now` only for tests. */
export function createTasks(now: () => number = Date.now): Tasks {
  /** Posts read just before, for their further pages */
  const read = new Map<string, { at: number; post: Post }>();
  const forget = <T>(task: Promise<T>) => task.finally(() => read.clear());
  /** Numbers of one person's mails that were shown and are still right. PTT gives a mail nothing else that names it. */
  let shownTo = { me: "", numbers: new Set<number>() };
  const mailsOf = (me: string) => (shownTo.me === me ? shownTo : (shownTo = { me, numbers: new Set<number>() })).numbers;

  async function posts(session: Session, { board: name, by, count, before, since, until, popular }: PostsInput): Promise<PostsAnswer> {
    const { board, last } = await openList(session, name, by);
    let to = Math.min(last, (before ?? Infinity) - 1);
    if (until !== undefined && to > 0) to = Math.min(to, ((await firstPostSince(session, until, last)) ?? last + 1) - 1);
    const first = since === undefined || to < 1 ? 1 : ((await firstPostSince(session, since, last)) ?? last + 1);
    const total = Math.max(0, to - first + 1);
    const looked = Math.min(total, popular ? LOOK_AT : count);
    const found = total ? await postsInRange(session, to - looked + 1, to) : [];
    if (popular) found.sort((a, b) => scoreOf(b) - scoreOf(a) || b.index! - a.index!);
    else found.reverse();
    // Not an error: that would end the connection, and the next use would sign in again
    return { board, posts: found.slice(0, count), by, total, looked, missed: looked - found.length, ...(total > 0 && !found.length && { unreadable: true }) };
  }

  return {
    async boards({ session }, { search }) {
      const most = search ? MOST_FOUND : MOST_FAVOURITES;
      const names = search ? await boardNames(session, search) : [];
      // One more than shown tells whether there are more
      const boards = search ? await searchBoards(session, search, most + 1) : await favouriteBoards(session, most + 1);
      return { boards: boards.slice(0, most), names: names.slice(0, most), more: boards.length > most || names.length > most };
    },

    async board({ session }, { board }) {
      const name = await openBoard(session, board);
      const info = await boardInfo(session);
      const { kinds, refusal } = await postKinds(session);
      const { posts: pinned } = await pinnedPosts(session, name);
      return { ...info, name, kinds, ...(refusal && { refusal }), pinned };
    },

    async posts({ session }, input) {
      if (!input.popular || input.by.score !== undefined) return posts(session, input);
      const popular = await posts(session, { ...input, by: { ...input.by, score: POPULAR } });
      // On a small board few posts get that many
      return popular.posts.length >= Math.min(5, input.count) ? popular : posts(session, input);
    },

    async read({ session }, { ref, text, comments: wanted }) {
      const key = JSON.stringify(ref).toLowerCase();
      for (const [k, { at }] of read) if (now() - at > KEEP_POST_MS) read.delete(k);
      let kept = read.get(key)?.post;
      // The first page is always new: people read a post again to see the newest comments
      if (!kept || (!text.from && wanted.from <= 0)) {
        kept = await readPost(session, ref);
        read.set(key, { at: now(), post: kept });
      }
      const chosen = wanted.by ? kept.comments.filter(({ author }) => author.toLowerCase() === wanted.by!.toLowerCase()) : kept.comments;
      const counts = { 推: 0, 噓: 0, "→": 0 };
      for (const { kind } of kept.comments) counts[kind]++;
      const from = wanted.from < 0 ? Math.max(0, chosen.length + wanted.from) : Math.min(wanted.from, chosen.length);
      // Without comments to stand between, what the author added goes on where the text ends
      const body = kept.comments.length ? kept.body : [kept.body, ...additions(kept.later).map(({ text }) => text)].join("\n");
      return {
        ...kept,
        body: body.slice(text.from, text.from + text.count),
        textLength: body.length,
        comments: chosen.slice(from, from + wanted.count),
        commentsFrom: from,
        commentsFound: chosen.length,
        counts,
      };
    },

    comment: ({ session }, { board, aid, kind, text }) => forget(comment(session, board, aid, kind, text)),
    post: ({ session, me }, input) => forget(post(session, me, input)),
    reply: ({ session, me }, { board, aid, text }) => forget(reply(session, me, board, aid, text)),
    deletePost: ({ session, me }, { board, aid }) => forget(deletePost(session, me, board, aid)),
    async mails({ session, me }, { count, before, shown }) {
      const mailbox = await listMails(session, count, before);
      if (shown) for (const { index } of mailbox.mails) mailsOf(me).add(index);
      return mailbox;
    },
    async mail({ session, me }, { index }) {
      const mail = await readMail(session, index);
      mailsOf(me).add(index);
      return mail;
    },
    sendMail: async ({ session }, { to, title, text }) => {
      await sendMail(session, to, title, text);
      return null;
    },
    async deleteMail({ session, me }, { index, title }) {
      const numbers = mailsOf(me);
      if (!numbers.has(index)) throw new PttError("changed_meanwhile", `Mail ${index} can be another one by now. Nothing was deleted. List the mails again.`);
      // From here on those after it may have moved down
      for (const number of numbers) if (number >= index) numbers.delete(number);
      return deleteMail(session, index, title);
    },
    user: ({ session }, { id }) => getUser(session, id),
  };
}
