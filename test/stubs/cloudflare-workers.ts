// `cloudflare:workers` exists only in workerd; the OAuth provider imports it at load.
export class DurableObject {
  ctx: unknown;
  env: unknown;
  constructor(ctx: unknown, env: unknown) {
    this.ctx = ctx;
    this.env = env;
  }
}
export class WorkerEntrypoint {}
export class RpcTarget {}
export const env = {};
