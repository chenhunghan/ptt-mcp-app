import type { Answer } from "./assistant.ts";

type Call = (name: string, args?: Record<string, unknown>) => Promise<Answer>;

/**
 * What an assistant does on an ordinary day, always the same: recorded once
 * as "server/everyday", then done again through the deployed bundle and the
 * command for a person's own computer. Their answers must be the same.
 */
export async function everyday(call: Call): Promise<string[]> {
  const answers: string[] = [];
  const next = async (name: string, args: Record<string, unknown> = {}) => {
    const { text } = await call(name, args);
    // The mark around other people's words is new each time
    answers.push(`${name}: ${text.replaceAll(/^(--- (?:end )?)\w{8}\b/gm, "$1MARK")}`);
    return text;
  };
  await next("ptt_account");
  await next("ptt_boards");
  await next("ptt_board", { board: "Test" });
  await next("ptt_posts", { board: "Test", popular: true, since: "2026-06-01", count: 5 });
  const [number] = /^\d+(?= .*很長的文章)/m.exec(await next("ptt_posts", { board: "Test", count: 10 }))!;
  await next("ptt_read", { post: `Test/${number}` });
  await next("ptt_read", { post: `Test/${number}`, comments_from: 101 });
  const [link] = /https:\S+html/.exec(await next("ptt_read", { post: "Test/249" }))!;
  await next("ptt_comment", { post: link, kind: "→", text: "平常的一天" });
  await next("ptt_mails", { count: 3 });
  await next("ptt_read_mail", { number: 27 });
  await next("ptt_user", { user: "friend" });
  return answers;
}
