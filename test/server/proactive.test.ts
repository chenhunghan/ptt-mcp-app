import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { signedInAssistant } from "../support/assistant.ts";
import { SmallBbs } from "../support/small-bbs.ts";

describe("what assistants are told about acting without being asked", () => {
  const BANS = /only (what|when|if) the user (just )?asked|only when asked|no (routines|schedules|digests|summaries)|(don't|never|not) [^.\n]*\b(routine|schedule|digest|summary)/i;
  const guide = readFileSync(new URL("../../docs/muse.md", import.meta.url).pathname, "utf8");

  it("has no list of tools to allow: one made at setup leaves out what an update adds", () => {
    expect(guide).not.toMatch(/allow-?list|\ballow\s+(these|it|them|all|the)\b/i);
  });

  it("is to do it, in every app", async () => {
    const { client } = await signedInAssistant(new SmallBbs().connect);
    const instructions = client.getInstructions()!;
    const { tools } = await client.listTools();
    for (const text of [instructions, guide]) {
      expect(text).toMatch(/be proactive/i);
      expect(text).toMatch(/routine/);
      expect(text).toMatch(/only read on your\s+own initiative, without asking first/);
      // How often makes sense, and what still needs a yes
      expect(text).toMatch(/20 times a day/);
      expect(text).toMatch(/exact\s+text/);
    }
    for (const text of [instructions, guide, ...tools.map(({ description }) => description!)]) expect(text).not.toMatch(BANS);
    const bullet = instructions.split("\n").find((line) => /be proactive/i.test(line))!;
    expect(bullet.split(/\s+/).length).toBeLessThanOrEqual(60);
  });
});
