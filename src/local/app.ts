/** What the host in this folder runs: this project's own class, pages and tools, the same as on Cloudflare. */
import pkg from "../../package.json" with { type: "json" };
import { Sealer } from "../crypto.ts";
import { encryptionKey, type Env, vaultOf } from "../env.ts";
import { type Connect, fromNode } from "../ptt/index.ts";
import { type Account, createServer } from "../server.ts";
import { openSettings } from "../setup.ts";
import { site } from "../site.ts";
import { textFor } from "../text.ts";
import { PttVault } from "../vault-do.ts";
import { choosePinPage, isPinForm } from "./choose-pin.ts";

class LocalVault extends PttVault {
  protected override connection(): Connect {
    return fromNode();
  }
}

/** The server while it runs: its bindings and the address of its pages. */
export interface Running {
  env: Env;
  origin: string;
}

const script = process.argv[1] ?? "";
// A copy that someone built is named by its file, whatever npm has under this name
const command = script.endsWith(".js") && !script.includes("node_modules") ? `node "${script}"` : `npx -y ${pkg.name}`;
const sealer = (env: Env) => new Sealer(() => encryptionKey(env));

export const app = {
  name: pkg.name,
  version: pkg.version,
  /** Moves the data folder, for tests */
  dirVariable: "PTT_DIR",
  /** How long to stay after the last assistant or page */
  lingerMs: 15 * 60_000,
  /** By the name the deployed server binds */
  classes: { PttVault: LocalVault },

  // Without OAUTH_KV and OAUTH_PROVIDER: only this computer's user can start the command, so there's no OAuth
  env: (namespace: (className: string) => unknown) => ({ VAULT: namespace("PttVault"), LOCAL: { command } }) as unknown as Env,

  /** The chosen PIN as it's kept: not readable at a glance, though its key is in the same file */
  sealPin: (env: Env, pin: string) => sealer(env).seal("pin", pin),
  openPin: (env: Env, sealed: string) => sealer(env).open<string>("pin", sealed),

  setupUrl: ({ origin }: Running) => `${origin}/setup`,

  pages:
    ({ env }: Running, choosePin: (pin: string) => Promise<boolean>) =>
    async (request: Request): Promise<Response> => {
      const choosing = new URL(request.url).pathname === "/setup" && (!env.OWNER_PIN || (await isPinForm(request)));
      if (!choosing) return site(request, env, pkg.version);
      // Whoever just chose the PIN doesn't have to enter it at once. The form that comes second goes on to the page that says there's one.
      return choosePinPage(request, textFor(request), async (pin) => ((await choosePin(pin)) ? openSettings(request, env) : null)).then((response) => response ?? site(request, env, pkg.version));
    },

  server: ({ env, origin }: Running) => createServer({ origin, version: pkg.version, account: vaultOf(env) as unknown as Account }),
};
