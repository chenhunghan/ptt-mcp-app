/**
 * Whether PTT lets this computer in: one connection, without a login.
 *
 *   npm run probe
 */
import { fromNode, showsWelcome } from "../src/ptt/index.ts";

// Another address is for the tests, which never go to PTT
const shown = await showsWelcome(fromNode(process.argv[2]));
console.log(shown ? "Yes: PTT showed its welcome screen to this computer." : "No: PTT didn't show its welcome screen to this computer.");
process.exitCode = shown ? 0 : 1;
