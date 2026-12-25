/** How a post is named in this server's tools: its ptt.cc link, its article code, or its number in a list. */
import { fromUrl, isAid, type PostRef, type Search } from "./ptt/index.ts";
import { ToolError } from "./tool-result.ts";

/** "?author=friend&title=…": what a number in a search belongs to. Chinese stays readable. */
export function searchQuery(by: Search): string {
  const values = { title: by.title, author: by.author, score: by.score, marked: by.marked && 1 };
  const parts = Object.entries(values).flatMap(([name, value]) => (value === undefined || value === false ? [] : [`${name}=${encodeURIComponent(value).replace(/(?:%[89A-F][0-9A-F])+/g, decodeURIComponent)}`]));
  return parts.length ? `?${parts.join("&")}` : "";
}

function searchFrom(query: string): Search | undefined {
  const values = new URLSearchParams(query);
  const by: Search = {};
  const title = values.get("title");
  const author = values.get("author");
  const score = values.get("score");
  if (title) by.title = title;
  if (author) by.author = author;
  if (score !== null) {
    // Left out, the number would belong to another list, and lead to another post
    if (!/^-?\d{1,3}$/.test(score)) throw new ToolError(`"score=${score}" isn't a score. Use the post as ptt_posts gives it.`);
    by.score = Number(score);
  }
  if (values.has("marked")) by.marked = true;
  return Object.keys(by).length ? by : undefined;
}

export function parsePostRef(text: string): PostRef {
  const ref = text.trim();
  const linked = fromUrl(ref);
  if (linked) return linked;
  // "#1hAxTi1C (Python)", as PTT itself writes it, or "Python#1hAxTi1C"
  const coded = /^#(?<aid>[\w-]{8})\s*\((?<board>[\w.-]+)\)$/.exec(ref) ?? /^(?<board>[\w.-]+)\/?#(?<aid>[\w-]{8})$/.exec(ref);
  if (coded) return { board: coded.groups!["board"]!, aid: coded.groups!["aid"]! };
  const [, name, number, query] = /^([\w.-]+)\/(\d{1,15})(\?.*)?$/.exec(ref) ?? [];
  if (name && number) return { board: name, index: Number(number), search: query ? searchFrom(query) : undefined };
  const [, where, code] = /^([\w.-]+)\/([\w-]{8})$/.exec(ref) ?? [];
  if (where && code && isAid(code)) return { board: where, aid: code };
  throw new ToolError(`"${ref}" isn't a post. Use its ptt.cc link, "#code (Board)", or "Board/number" from ptt_posts.`);
}

/** For what changes something: a number can mean another post by the time it's used. */
export function parseFixedRef(text: string): { board: string; aid: string } {
  const ref = parsePostRef(text);
  if ("aid" in ref) return ref;
  throw new ToolError("Numbers move when posts are deleted, so this needs the post's link. ptt_read shows it.");
}
