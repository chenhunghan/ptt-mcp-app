/** The tools' answers as short text: every line an assistant reads costs. */
import type { Comment, PostEntry } from "./ptt/index.ts";
import type { ReadAnswer } from "./tasks.ts";

export function minutes(ms: number): string {
  const n = Math.ceil(ms / 60_000);
  if (n <= 1) return "a minute";
  if (n <= 90) return `${n} minutes`;
  const hours = Math.ceil(n / 60);
  return hours <= 48 ? `${hours} hours` : `${Math.ceil(hours / 24)} days`;
}

export function postLine({ index, score, date, author, title, marked }: PostEntry & { aid?: string }, end = ""): string {
  return [index, date, score && (/^\d/.test(score) ? `+${score}` : score), marked && "marked", author === "-" ? "" : author, title].filter(Boolean).join(" ") + end;
}

/** Longer comments come in several, one below the other: put together, without repeating who it is. */
function together(comments: Comment[]): Comment[] {
  const out: Comment[] = [];
  for (const comment of comments) {
    const last = out.at(-1);
    if (last && comment.kind === "→" && last.author === comment.author) last.text = `${last.text} ${comment.text}`.trim();
    else out.push({ ...comment });
  }
  return out;
}

/** What the author wrote below a post, without the lines that say that it was edited. */
export const additions = (later: ReadAnswer["later"]): ReadAnswer["later"] =>
  later.flatMap(({ after, text }) => {
    const own = text.replace(/^※ 編輯: .*$/gm, "").trim();
    return own ? [{ after, text: `(the author added:) ${own}` }] : [];
  });

/** The comments of one page, with the days between them, and what the author wrote in between. */
export function commentLines({ comments, commentsFrom, commentsFound, counts, later }: ReadAnswer): string[] {
  const all = counts.推 + counts.噓 + counts["→"];
  // One person's comments: what's in between belongs to the others
  const added = all && commentsFound === all ? additions(later) : [];
  const lines: string[] = [];
  let day = "";
  let start = 0;
  const flush = (end: number) => {
    for (const { kind, author, text, time } of together(comments.slice(start, end))) {
      const today = time.slice(0, 5);
      lines.push(`${kind} ${author}: ${text}${today === day ? "" : ` (${today})`}`);
      day = today;
    }
    start = end;
  };
  for (const { after, text } of added) {
    const at = after - commentsFrom;
    if (at < 0 || at > comments.length || (at === 0 && commentsFrom > 0)) continue;
    flush(at);
    lines.push(text);
  }
  flush(comments.length);
  return lines;
}

/** Settings of a board that matter to people who read or write there. */
const USEFUL = /中文敘述|公開狀態|回應文章|推薦文章|噓文|快速連推|自刪|冷靜模式|未滿十八歲|發文條件|發文推文權限/;

export const boardSettings = (settings: Record<string, string>): string[] => Object.entries(settings).flatMap(([name, value]) => (USEFUL.test(name) ? [`${name}: ${value}`] : []));
