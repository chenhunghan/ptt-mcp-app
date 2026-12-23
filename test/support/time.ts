import { vi } from "vitest";

/** Lets time pass until this is done, however long PTT or this server would take. For tests with fake timers. */
export async function soon<T>(task: Promise<T>): Promise<T> {
  let done = false;
  const end = () => void (done = true);
  task.then(end, end);
  while (!done) {
    await new Promise((resolve) => setImmediate(resolve));
    await vi.advanceTimersByTimeAsync(25);
  }
  return task;
}

/** Everything but setImmediate, which the imitation of PTT answers with. */
export const fakeTime = () => vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
