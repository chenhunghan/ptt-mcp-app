import { build } from "esbuild";
import { describe, expect, it } from "vitest";

/** The project's own files, and packages, that end up in a bundle */
async function parts(entry: string, platform: "neutral" | "node" = "node"): Promise<string[]> {
  const { metafile } = await build({ entryPoints: [entry], bundle: true, write: false, metafile: true, platform, format: "esm", external: ["cloudflare:*"], loader: { ".md": "text", ".yml": "text" }, logLevel: "silent" });
  return Object.keys(metafile.inputs);
}

describe("what belongs apart", () => {
  it("is the library: it needs nothing else, neither Node.js nor Cloudflare", async () => {
    const files = await parts("src/ptt/index.ts", "neutral");
    expect(files).toContain("src/ptt/session.ts");
    expect(files.filter((file) => !file.startsWith("src/ptt/"))).toEqual([]);
  });

  it("is the Worker, without the host for people's own computers", async () => {
    const files = await parts("src/index.ts");
    expect(files).toContain("src/site.ts");
    expect(files.filter((file) => file.startsWith("src/local/"))).toEqual([]);
  });

  it("is the command, without the Worker and its OAuth", async () => {
    const files = await parts("src/local/index.ts");
    expect(files).toContain("src/site.ts");
    expect(files.filter((file) => file === "src/index.ts" || file.includes("workers-oauth-provider"))).toEqual([]);
  });
});
