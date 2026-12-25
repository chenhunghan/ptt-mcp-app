/**
 * A small BBS that takes keys one at a time, whatever they are. The recordings
 * only answer the keys they were made with; this shows what others would do.
 * How it takes them follows PTT's published source: Enter ends a field, ^C
 * leaves it, and whatever comes after is a command of the page behind it.
 * Nothing that's typed ahead is thrown away.
 */
import { decode, encode } from "../../src/ptt/big5uao.ts";
import type { Connect } from "../../src/ptt/index.ts";

type Page = { text: () => string; key: (key: string) => void };
/** A page from its rows, and its last row, which says what it is */
const rows = (above: string, last: string) => `${above.replaceAll("\n", "\r\n")}\x1b[100;1H${last}`;

const LEFT = "\x1bOD";
const KEYS = /\x1bO[A-D]|\x1b\[\d~|[^]/g;
/** The post under the cursor of every list */
const POST = { number: 2, author: "reader", title: "[閒聊] 晚餐", aid: "1h3aQavy" };
const ANY_KEY = " ▄▄▄ 請按任意鍵繼續 ▄▄▄";
const GONE: Page = { text: () => rows("此次停留時間: 1 分", ANY_KEY), key: () => {} };

export class SmallBbs {
  /** What was typed, all of it */
  typed = "";
  comments: string[] = [];
  deleted: string[] = [];
  posts: { board: string; title: string; text: string }[] = [];
  mails: { to: string; title: string; text: string }[] = [];
  /** The person's own mails. A deletion moves those after it up. */
  inbox = [{ from: "friend", title: "第 1 封信", text: "只給你看" }];
  mailed = "12/01";
  /** Whether it says so when there are none */
  saysNoMail = true;
  /** How full it is, above the list */
  room = () => `(容量:${this.inbox.length}/200篇)`;

  /** What it says to a new post or mail that it doesn't take: a page of its own, as its check of the text does, or a line */
  refuses: { page: string } | { line: string } | undefined;
  /** How often it asks for the signature before it saves */
  signatures = 0;

  /** How often keys were typed */
  rounds = 0;
  /** It hangs up at this round: so many ms after its answer, or before it */
  hangsUp: { round: number; after: number | "no answer" } | undefined;
  /** Its answer at this round, or every answer, takes so many ms to arrive. Later ones don't overtake it, or there's only one for all that was asked meanwhile. */
  slow: { round?: number; ms: number; once?: boolean } | undefined;

  private page: Page = GONE;

  connect: Connect = async (events) => {
    this.go(this.field("請輸入代號: ", () => this.go(this.field("請輸入您的密碼: ", () => this.go(this.menu())))));
    let asked = 0;
    let open = true;
    let arrives = 0;
    const show = () => {
      const { slow } = this;
      if (slow?.once && Date.now() < arrives) return;
      const drawn = encode(`\x1b[H\x1b[2J${this.page.text()}\x1b[1;1H`);
      if (slow && this.rounds === (slow.round ?? this.rounds)) arrives = Date.now() + slow.ms;
      if (Date.now() <= arrives) setTimeout(() => events.message(drawn), arrives - Date.now());
      else setImmediate(() => events.message(drawn));
    };
    const end = () => {
      open = false;
      setImmediate(() => events.closed());
    };
    show();
    return {
      send: (bytes) => {
        // The size of the window
        if (bytes[0] === 0xff || !open) return;
        const last = ++this.rounds === this.hangsUp?.round ? this.hangsUp.after : undefined;
        this.typed += Buffer.from(bytes).toString("latin1");
        for (const [key] of decode(bytes).matchAll(KEYS)) {
          if (key !== "\f") this.page.key(key);
          else if (last !== "no answer") show();
        }
        // During the sign-in nobody asks for the page
        if (asked < 2 && bytes.at(-1) === 0x0d) {
          asked++;
          show();
        }
        if (this.page === GONE || last === "no answer") end();
        else if (last !== undefined) setTimeout(end, last);
      },
      close() {},
    };
  };

  private go(page: Page): void {
    this.page = page;
  }

  /** A line that's typed. ^C goes back without an answer. */
  private field(prompt: string, done: (line: string) => void, back?: () => Page, above = "", most = 78): Page {
    let line = "";
    return {
      text: () => rows(above, prompt + line),
      key: (key) => {
        if (key === "\r") done(line);
        else if (key === "\x03" && back) this.go(back());
        else if (key === "\x19") line = "";
        else if (key >= " " && key !== "\x7f" && !key.startsWith("\x1b") && line.length < most) line += key;
      },
    };
  }

  /** A page that any key closes */
  private notice(above: string, last: string, next: () => Page): Page {
    return { text: () => rows(above, last), key: () => this.go(next()) };
  }

  private menu(name = "主功能表", items: Record<string, () => Page> = this.items, up = () => this.menu()): Page {
    let item = "";
    return {
      text: () => rows(`【${name}】\n (G)oodbye 離開，再見…`, ` ${name}  (h)說明`),
      key: (key) => {
        if (key === LEFT) this.go(up());
        else if (key === "s" && name === "主功能表") this.go(this.field("請輸入看板名稱: ", (board) => this.go(this.list(board)), up, this.boardNames.length ? `\n\n相關資訊一覽表\n${this.boardNames.join("\n")}` : ""));
        else if (key === "\r") this.go((items[item] ?? up)());
        else item = key;
      },
    };
  }

  private items: Record<string, () => Page> = {
    F: () => this.boards(),
    G: () => this.field("您確定要離開嗎？ ", () => this.go(GONE)),
    M: () => this.menu("電子郵件", { R: () => (this.inbox.length ? this.mailbox() : this.saysNoMail ? this.notice("", " ◆ 您沒有來信  [按任意鍵繼續]", this.items["M"]!) : this.items["M"]!()), S: () => this.field("請輸入使用者代號: ", (to) => this.go(this.field("主題：", (title) => this.go(this.letter(to, title))))) }),
    T: () => this.menu("聊天說話", { Q: () => this.field("請輸入使用者代號: ", (id) => this.go(this.notice(`《ＩＤ暱稱》${id} (測試)《登入次數》1 次\n《個人名片》`, ANY_KEY, () => this.menu("聊天說話", {})))) }),
  };

  /** What stands in a post below its title, with PTT's lines and the comments */
  text = "文字";
  /** Whether that goes on for more pages than anyone reads */
  endless = false;
  /** The score and date in a list of posts */
  dated = "112/18";
  /** One more row in a list of posts, below the first */
  below = "";

  /** Rows of the favourites and of every search for boards */
  boardRows = ["Test         測試 ◎給測試用的看板"];
  /** Names it offers while a board's name is typed */
  boardNames: string[] = [];

  private boards(at = 0): Page {
    const { boardRows } = this;
    const listed = boardRows.slice(at, at + 96).map((row, i) => `${String(at + i + 1).padStart(7)}   ${row}`);
    return {
      text: () => rows(`【看板列表】\n[y]只列最愛\n編號\n${listed.join("\n")}`, " 選擇看板  (h)說明"),
      key: (key) => {
        if (key === "\x06" && at + 96 < boardRows.length) return this.go(this.boards(at + 96));
        if (key === "/") this.go(this.field("請輸入看板中文關鍵字: ", () => this.go(this.boards()), () => this.boards()));
        else if (key === LEFT) this.go(this.menu());
        // A folder, with nothing in it
        else if (key === "\x1bOC") this.go({ text: () => rows("【看板列表】\n[y]只列最愛\n編號", " 選擇看板  (h)說明"), key: (left) => left === LEFT && this.go(this.boards(at)) });
      },
    };
  }

  private list(board: string, search = ""): Page {
    const same = () => this.list(board, search);
    const field = (prompt: string, done: (line: string) => void) => this.go(this.field(prompt, done, same));
    const searching = (words: string) => this.go(this.list(board, search || words ? "系列文章" : ""));
    const { number, author, title, aid } = POST;
    return {
      text: () => rows(`【板主】  看板《${board}》\n[→]閱讀\n編號\n>${String(number).padStart(6)} + ${this.dated} ${author.padEnd(12)} □ ${title}${this.below && `\n${this.below}`}`, ` ${search || "文章列表"}  (←)離開 (h)說明`),
      key: (key) => {
        if (key === LEFT) this.go(search ? this.list(board) : this.menu());
        else if (key === "/") field("搜尋標題: ", searching);
        else if (key === "a") field("搜尋作者: ", searching);
        else if (key === "Z") field("搜尋推文數: ", searching);
        else if (key === "#") field("搜尋文章代碼(AID): #", () => this.go(same()));
        else if (/\d/.test(key)) field(`跳至第幾項: ${key}`, () => this.go(same()));
        else if (key === "\r") this.go(this.pager(` 作者  ${author}\n 標題  ${title}\n\n${this.text}`, same));
        else if (key === "Q") this.go(this.notice(`文章代碼(AID): #${aid} (${board})`, ANY_KEY, same));
        else if (key === "i") this.go(this.notice("看板設定與管理\n看板名稱: Test  板主: (無)", " 看板資訊  (←)離開", same));
        else if (key === "d") {
          field("請確定刪除 (Y/N)? ", (yes) => {
            if (yes !== "y") return this.go(same());
            this.deleted.push(title);
            this.go(this.notice("已刪除文章。", ANY_KEY, same));
          });
        }
        else if (key === "y") field("▲ 回應至 (F)看板 (M)作者信箱: ", () => field(`原標題: Re: ${title}  採用原標題[Y/n]? `, () => this.go(this.newPost(board, `Re: ${title}`, same))));
        else if (key === "X") this.go({ text: () => rows("", "您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加→註解 [1]? "), key: (kind) => this.go(this.comment({ "2": "噓", "3": "→" }[kind] ?? "推", same)) });
        else if (key === "\x10") {
          const named = (kind: string) => this.go(this.field(`標題：${kind === "2" ? "[閒聊] " : ""}`, (words) => this.go(this.newPost(board, words, same)), same));
          this.go(this.field("(1-2或不選) ", named, same, "發表文章\n種類：1.問題 2.閒聊 (1-2或不選)"));
        }
      },
    };
  }

  private pager(text: string, back: () => Page, first = 1): Page {
    const percent = this.endless ? 50 : 100;
    return {
      text: () => rows(first === 1 ? text : `推 friend: 第 ${first} 行                                     12/18 10:05`, `  瀏覽 第 1/1 頁 (${percent}%)  目前顯示: 第 ${String(first).padStart(2, "0")}~${String(first + 20).padStart(2, "0")} 行  (←)離開 (h)說明`),
      key: (key) => this.go(key === "\x1b[6~" ? this.pager(text, back, first + 20) : back()),
    };
  }

  private comment(kind: string, back: () => Page): Page {
    return this.field(`${kind} reader: `, (text) => {
      if (!text) return this.go(back());
      const sure = (yes: string) => {
        if (yes === "y") this.comments.push(`${kind} ${text}`);
        this.go(back());
      };
      this.go(this.field(`${kind} reader: ${text}  確定[y/N]:`, sure, back));
    }, back);
  }

  private newPost(board: string, title: string, next: () => Page): Page {
    return this.editor("", (text) => {
      this.posts.push({ board, title, text });
      this.go(this.notice("", ANY_KEY, next));
    }, next);
  }

  private mailbox(at = 1): Page {
    const { inbox } = this;
    const same = () => this.mailbox(Math.min(at, inbox.length));
    const mail = inbox[at - 1];
    const listed = inbox.map(({ from, title }, i) => `${i + 1 === at ? ">" : " "}${String(i + 1).padStart(6)} + ${this.mailed} ${from.padEnd(12)} ${title.replace(/^(Re: )?/, (re) => (re ? "R: " : "◇ "))}`);
    return {
      text: () => rows(`【郵件選單】\n[→]讀信\n編號 ${this.room()}\n${listed.join("\n")}`, " 信件列表  (←)離開 (h)說明"),
      key: (key) => {
        if (key === LEFT) this.go(this.items["M"]!());
        else if (!mail) return;
        else if (key === "$") this.go(this.mailbox(inbox.length));
        else if (/\d/.test(key)) this.go(this.field(`跳至第幾項: ${key}`, (rest) => this.go(this.mailbox(Math.min(Number(key + rest), inbox.length))), same));
        else if (key === "\r") this.go(this.notice(` 作者  ${mail.from}\n 標題  ${mail.title}\n\n${mail.text}`, "  瀏覽 第 1/1 頁 (100%)  目前顯示: 第 01~04 行  (←)離開 (h)說明", same));
        else if (key === "d") {
          const sure = (yes: string) => {
            if (yes === "y") {
              this.deleted.push(mail.title);
              inbox.splice(at - 1, 1);
            }
            this.go(same());
          };
          this.go(this.field("請確定刪除 (Y/N)? ", sure, same));
        }
        // Passes the mail on to someone else
        else if (key === "x") this.go(this.field("轉達給: ", (to) => this.go(this.letter(to, `${mail.title} (fwd)`, mail.text)), same));
      },
    };
  }

  private letter(to: string, title: string, before = ""): Page {
    const next = () => this.items["M"]!();
    return this.editor(before, (text) => {
      this.mails.push({ to, title, text });
      this.go(this.field("已順利寄出，是否自存底稿(Y/N)？ ", () => this.go(this.notice("", " ◆ 信件已寄出  [按任意鍵繼續]", next))));
    }, next);
  }

  private editor(text: string, save: (text: string) => void, back: () => Page): Page {
    const finish = (asked = 0): void => {
      const { refuses, signatures } = this;
      if (asked < signatures) this.go(this.field("請選擇簽名檔 (1-9, 0=不加 x=隨機)[0]: ", () => finish(asked + 1)));
      // Behind its page is the editor again, with the text still in it
      else if (refuses && "page" in refuses) this.go(this.notice(refuses.page, ANY_KEY, () => self));
      else if (refuses) this.go(this.notice("", ` ◆ ${refuses.line}  [按任意鍵繼續]`, back));
      else save(text);
    };
    const self: Page = {
      text: () => rows(text, " 編輯文章  (^X)存檔 (h)說明"),
      key: (key) => {
        if (key === "\r") text += "\n";
        else if (key === "\x18") this.go(this.field("確定要儲存檔案嗎？(S)儲存 (A)放棄 (E)繼續 ", (answer) => (answer === "s" ? finish() : this.go(answer === "a" ? back() : self))));
        else if (key >= " ") text += key;
      },
    };
    return self;
  }
}
