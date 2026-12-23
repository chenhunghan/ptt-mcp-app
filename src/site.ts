/** The server's own pages that are the same on Cloudflare (./index.ts) and on the owner's computer (./local/app.ts). */
import type { Env } from "./env.ts";
import { handleSetup } from "./setup.ts";

export async function site(request: Request, env: Env, version: string): Promise<Response> {
  if (new URL(request.url).pathname === "/setup") return handleSetup(request, env, version);
  return new Response("Not found", { status: 404 });
}
