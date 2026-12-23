/**
 * Loaded into the built command before it runs: what it asks PTT goes to the
 * imitation. Any other address outside this computer is refused and written down.
 */
import { appendFileSync } from "node:fs";
import net from "node:net";

const { TEST_PTT_PORT, TEST_NOTES } = process.env;
const HERE = new Set(["127.0.0.1", "localhost", "::1"]);

const Real = globalThis.WebSocket;
globalThis.WebSocket = class extends Real {
  constructor(url, options) {
    super(url === "wss://ws.ptt.cc/bbs" ? `ws://127.0.0.1:${TEST_PTT_PORT}/bbs` : url, options);
  }
};

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const [options] = Array.isArray(args[0]) ? args[0] : args;
  const host = options.host ?? "localhost";
  if (options.path || HERE.has(host)) return connect.apply(this, args);
  appendFileSync(`${TEST_NOTES}/strays`, `${host}\n`);
  process.nextTick(() => this.destroy(new Error("Blocked by the test")));
  return this;
};

if (process.argv[2] === "serve") appendFileSync(`${TEST_NOTES}/servers`, `${process.pid}\n`);

if (process.env.TEST_REJECTION) {
  setTimeout(() => {
    console.error("something a library says");
    void Promise.reject(new Error("nobody waits for this"));
  }, 300);
}
