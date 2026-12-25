import { vi } from "vitest";

/** Encryption that's still running, on another thread */
let working = 0;
const subtle = SubtleCrypto.prototype as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
for (const name of Object.getOwnPropertyNames(subtle).filter((name) => name !== "constructor")) {
  const work = subtle[name]!;
  subtle[name] = function (...args) {
    working++;
    return work.apply(this, args).finally(() => working--);
  };
}

/**
 * Lets time pass until this is done, however long PTT or this server would
 * take. For tests with fake timers. The clock stands still while something is
 * encrypted: else more time would pass on a slow computer than on a fast one.
 */
export async function soon<T>(task: Promise<T>): Promise<T> {
  let done = false;
  const end = () => void (done = true);
  task.then(end, end);
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    if (!working) await vi.advanceTimersByTimeAsync(25);
  }
  return task;
}

/** Everything but setImmediate, which the imitation of PTT answers with. */
export const fakeTime = () => vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
