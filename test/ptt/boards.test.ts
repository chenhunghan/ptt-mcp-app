import { expect, it } from "vitest";
import { boardInfo, boardNames, favouriteBoards, openBoard, searchBoards } from "../../src/ptt/board.ts";
import { firstPostSince, goToPost, listPosts, openList, pinnedPosts, postsInRange } from "../../src/ptt/list.ts";
import { getUser } from "../../src/ptt/user.ts";
import { postKinds } from "../../src/ptt/write.ts";
import { signedIn } from "../support/session.ts";

const refusal = (code: string) => expect.objectContaining({ code });

it("lists the favourites, with the ones in folders", async () => {
  const { session } = await signedIn("boards/favourites");
  expect((await favouriteBoards(session)).map(({ name, folder }) => ({ name, folder }))).toEqual([
    { name: "Test" },
    { name: "Python" },
    { name: "C_Chat", folder: "常看的板" },
    { name: "Empty", folder: "常看的板" },
  ]);
});

it("finds boards by name and by description", async () => {
  const { session } = await signedIn("boards/search");
  expect(await boardNames(session, "py")).toEqual(["Python"]);
  expect(await boardNames(session, "zz")).toEqual([]);
  expect((await searchBoards(session, "測試")).map((board) => board.name)).toEqual(["Empty", "Test", "Veterans"]);
  expect(await searchBoards(session, "沒有這種看板")).toEqual([]);
});

it("doesn't open another board for a wrong name", async () => {
  const { session } = await signedIn("boards/names");
  expect(await openBoard(session, "test")).toBe("Test");
  await expect(openBoard(session, "Tes")).rejects.toThrow(/Did you mean Test\?/);
  await expect(openBoard(session, "Nothing")).rejects.toEqual(refusal("no_such_board"));
  await expect(openBoard(session, "Te\rst")).rejects.toEqual(refusal("no_such_board"));
  expect(await openBoard(session, "Python")).toBe("Python");
});

it("reads a board's settings and pinned posts", async () => {
  const { session } = await signedIn("boards/info");
  await openBoard(session, "Test");
  const { settings } = await boardInfo(session);
  expect(Object.keys(settings).length).toBeGreaterThan(15);
  expect(settings["推薦文章 (推文)"]).toBe("開放");
  const { posts } = await pinnedPosts(session, "Test");
  expect(posts.map(({ title, aid }) => ({ title, aid }))).toEqual([
    { title: "[公告] 測試板板規", aid: expect.stringMatching(/^[\w-]{8}$/) },
    { title: "[閒聊] 三則推文", aid: expect.stringMatching(/^[\w-]{8}$/) },
  ]);
});

const indexes = (list: { posts: { index: number | undefined }[] }) => list.posts.map((post) => post.index);
const range = (first: number, last: number) => Array.from({ length: last - first + 1 }, (_, i) => first + i);

it("lists the newest posts, and older ones", async () => {
  const { session } = await signedIn("boards/lists");
  const newest = await listPosts(session, "Test", {}, 30);
  expect(indexes(newest)).toEqual(range(222, 251));
  expect(newest.pinned).toHaveLength(2);
  expect(newest.posts.at(-2)).toEqual({ index: 250, score: "1", date: "12/01", author: "reader", title: "[閒聊] 我自己的文章", kind: "post", marked: false });
  const older = await listPosts(session, "Test", {}, 45, 100);
  expect(indexes(older)).toEqual(range(56, 100));
  expect(older.pinned).toEqual([]);
  expect(await listPosts(session, "Empty")).toEqual({ board: "Empty", posts: [], pinned: [] });
});

it("finds posts by title, author, score and mark", async () => {
  const { session } = await signedIn("boards/search-posts");
  const both = await listPosts(session, "Test", { title: "陽明山", author: "stranger" }, 200);
  expect(both.posts).toHaveLength(20);
  expect(both.posts.every((post) => post.author === "stranger" && post.title.includes("陽明山"))).toBe(true);
  expect((await listPosts(session, "Test", { score: 12 }, 200)).posts.every((post) => post.score === "爆" || Number(post.score) >= 12)).toBe(true);
  expect((await listPosts(session, "Test", { marked: true }, 200)).posts.every((post) => post.marked)).toBe(true);
  expect((await listPosts(session, "Test", { title: "沒有這種標題" })).posts).toEqual([]);
  // The number in a search is a place in its results
  expect(await goToPost(session, { board: "Test", index: 2, search: { author: "reader" } })).toMatchObject({ index: 2, author: "reader" });
});

it("finds the first post of a day, in a board and in a search", async () => {
  const { session } = await signedIn("boards/dates");
  const day = (text: string) => Date.parse(`${text}T00:00:00+08:00`);
  const { last } = await openList(session, "Test");
  expect(last).toBe(251);
  expect(await firstPostSince(session, day("2026-01-01"), last)).toBe(42);
  expect(await firstPostSince(session, day("2026-12-01"), last)).toBe(241);
  expect(await firstPostSince(session, day("2020-01-01"), last)).toBe(1);
  expect(await firstPostSince(session, day("2030-01-01"), last)).toBeUndefined();
  const mine = await openList(session, "Test", { author: "reader" });
  const first = await firstPostSince(session, day("2026-06-01"), mine.last);
  const [before, after] = await postsInRange(session, first! - 1, first!);
  expect([before!.date, after!.date]).toEqual(["5/27", "6/02"]);
  expect(await openList(session, "Empty")).toMatchObject({ last: 0 });
});

it("knows the kinds of posts, or why this account can't post", async () => {
  const { session } = await signedIn("boards/kinds", { as: "friend" });
  await openBoard(session, "Test");
  expect((await postKinds(session)).kinds).toEqual(["問題", "建議", "討論", "心得", "閒聊", "請益", "情報", "公告"]);
  await openBoard(session, "Veterans");
  expect((await postKinds(session)).refusal).toMatch(/^PTT says: /);
  // Nothing was left open
  expect(await openBoard(session, "Python")).toBe("Python");
});

it("looks people up", async () => {
  const { session } = await signedIn("boards/users");
  expect(await getUser(session, "FRIEND")).toMatchObject({ id: "friend", nickname: "測試的frie", facts: { 登入次數: expect.stringMatching(/^40\d 次/) } });
  await expect(getUser(session, "nobodyhere")).rejects.toEqual(refusal("no_such_user"));
  await expect(getUser(session, "x\ry")).rejects.toEqual(refusal("no_such_user"));
  // And finds the way back from there
  expect(await openBoard(session, "Test")).toBe("Test");
});
