import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onSmallBbs } from "../support/assistant.ts";
import { fakeTime } from "../support/time.ts";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());

const boards = (count: number) => Array.from({ length: count }, (_, i) => `${`Board${i + 1}`.padEnd(12)} 測試 ◎第 ${i + 1} 個看板`);
const LINE = "------------      ------------------------------------------";
/** The boards in an answer, and whether it says that there are more */
const shown = (text: string) => [text.match(/^Board\d+ \[/gm)?.length ?? 0, /There are more/.test(text)];

describe("a list of boards that's longer than a page", () => {
  it.each([0, 1, 2, 15])("has all the favourites, also with %i dividers among them", async (dividers) => {
    const rows = boards(130);
    for (let i = 0; i < dividers; i++) rows.splice(5 * (i + 1), 0, LINE);
    const { call } = await onSmallBbs((bbs) => (bbs.boardRows = rows));
    expect(shown((await call("ptt_boards")).text)).toEqual([130, false]);
  });

  it.each([[300, 300, false], [301, 300, true]])("says so when favourites are left out (%i)", async (there, listed, more) => {
    const { call } = await onSmallBbs((bbs) => (bbs.boardRows = boards(there)));
    expect(shown((await call("ptt_boards")).text)).toEqual([listed, more]);
  });

  it("says so also when there are folders among them", async () => {
    const folders = Array.from({ length: 20 }, (_, i) => `MyFavFolder  目錄 □第 ${i + 1} 個目錄`);
    const { bbs, call } = await onSmallBbs((it) => (it.boardRows = [...boards(290), ...folders]));
    expect(shown((await call("ptt_boards")).text)).toEqual([290, false]);
    bbs.boardRows = [...folders, ...boards(301)];
    expect(shown((await call("ptt_boards")).text)).toEqual([300, true]);
    // All that there are, though it's more than 300 rows
    bbs.boardRows = [...folders, ...boards(295)];
    expect(shown((await call("ptt_boards")).text)).toEqual([295, false]);
  });

  it.each([[50, 50, false], [51, 50, true], [96, 50, true]])("says so when boards of a search are left out (%i)", async (there, listed, more) => {
    const { call } = await onSmallBbs((bbs) => (bbs.boardRows = boards(there)));
    const { text } = await call("ptt_boards", { search: "測試" });
    expect(shown(text)).toEqual([listed, more]);
    if (more) expect(text).toContain("Search for something narrower");
  });

  it.each([[50, false], [51, true]])("says so when names are left out (%i)", async (there, more) => {
    const { call } = await onSmallBbs((bbs) => (bbs.boardNames = Array.from({ length: there }, (_, i) => `Game${i}`)));
    const { text } = await call("ptt_boards", { search: "Game" });
    expect([text.match(/Game\d+/g)?.length, /There are more/.test(text)]).toEqual([50, more]);
  });
});
