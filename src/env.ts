import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { PttVault } from "./vault-do.ts";

export interface Env {
  /** The owner's PIN: asked before an app is connected and on the settings page */
  OWNER_PIN?: string;
  /**
   * Optional: seals the PTT password at rest (`openssl rand -hex 32`, Worker
   * secret). Without it the Worker generates a key once and keeps it.
   */
  TOKEN_ENCRYPTION_KEY?: string;
  VAULT: DurableObjectNamespace<PttVault>;
  /** Set only by src/local/: the server runs on the owner's own computer, started with this command */
  LOCAL?: { command: string };
  /** Set by the build while a deployed copy has no update workflow: "owner/repo#branch", or "unknown" */
  UPDATES_OFF?: string;
  /** Not on the owner's own computer, where nothing signs in */
  OAUTH_PROVIDER?: OAuthHelpers;
}

/** On Cloudflare */
export interface WorkerEnv extends Env {
  /** The OAuth provider's clients and grants */
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
}

/**
 * The connection to PTT is opened from here, so it's near Taiwan. Only the
 * call that creates an object heeds the hint, and the object never moves
 * afterwards; without it, it stays near whoever opened the server first.
 */
const NEAR_TAIWAN = { locationHint: "apac-ne" } as const;

/** Never change these names on a deployed server: another name is a new, empty Durable Object. */
const durable = (env: Env, name: string) => env.VAULT.get(env.VAULT.idFromName(name), NEAR_TAIWAN);

export const vaultOf = (env: Env) => durable(env, "owner");

let generatedKey: Promise<string> | undefined;

/** TOKEN_ENCRYPTION_KEY when it's set, else one generated on first use and kept in its own Durable Object. */
export function encryptionKey(env: Env): Promise<string> {
  const secret = env.TOKEN_ENCRYPTION_KEY?.trim();
  if (secret) return Promise.resolve(secret);
  generatedKey ??= durable(env, "keyring")
    .generatedKey()
    .catch((err: unknown) => {
      generatedKey = undefined;
      throw err;
    });
  return generatedKey;
}
