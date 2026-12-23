// PTT speaks telnet, also inside the WebSocket.

const IAC = 0xff;
const SB = 0xfa;
const SE = 0xf0;
const WILL = 0xfb;
const DONT = 0xfe;
const NAWS = 0x1f;

type State = "data" | "command" | "option" | "sub" | "sub-command";

/** Takes telnet's own commands out of what PTT sends, also when one is split over two messages. */
export class TelnetFilter {
  private state: State = "data";

  text(bytes: Uint8Array): Uint8Array {
    const out = new Uint8Array(bytes.length);
    let n = 0;
    for (const byte of bytes) {
      switch (this.state) {
        case "data":
          if (byte === IAC) this.state = "command";
          else out[n++] = byte;
          break;
        case "command":
          if (byte === IAC) out[n++] = byte;
          this.state = byte === SB ? "sub" : byte >= WILL && byte <= DONT ? "option" : "data";
          break;
        case "option":
          this.state = "data";
          break;
        case "sub":
          if (byte === IAC) this.state = "sub-command";
          break;
        case "sub-command":
          this.state = byte === SE ? "data" : "sub";
      }
    }
    return out.subarray(0, n);
  }
}

/** Tells PTT the size of the window. It takes this without being asked, and nothing else has to be answered. */
export function windowSize(columns: number, rows: number): Uint8Array {
  const size = [columns >> 8, columns & 0xff, rows >> 8, rows & 0xff].flatMap((byte) => (byte === IAC ? [IAC, IAC] : [byte]));
  return Uint8Array.from([IAC, WILL, NAWS, IAC, SB, NAWS, ...size, IAC, SE]);
}
