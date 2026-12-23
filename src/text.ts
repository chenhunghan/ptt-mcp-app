/** Everything people read on this server's pages, in English and in Taiwan's Chinese. Values marked "HTML" are trusted, so nothing of theirs may come from a request. */
import type { Refusal } from "./account.ts";

type Span = (ms: number) => string;

const enSpan: Span = (ms) => {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 90) return minutes <= 1 ? "a minute" : `${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours <= 48 ? `${hours} hours` : `${Math.ceil(hours / 24)} days`;
};
const zhSpan: Span = (ms) => {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes <= 90) return `${Math.max(1, minutes)} 分鐘`;
  const hours = Math.ceil(minutes / 60);
  return hours <= 48 ? `${hours} 小時` : `${Math.ceil(hours / 24)} 天`;
};

/** What PTT, or this server's own limit, said: for the person who can do something about it. */
type Reasons = Record<Refusal, (wait: string | undefined) => string>;

const README = "https://github.com/chenhunghan/ptt-mcp-app";

const en = {
  lang: "en",
  error: "Error: ",
  back: "Back",
  settings: "Settings",
  yourAssistant: "your assistant",
  span: enSpan,
  /** On a pressed button, until the next page comes */
  oneMoment: "One moment…",
  loggingIn: "Logging in…",
  checking: "Checking…",
  removing: "Removing…",
  /** Beside it, when that takes more than 8 seconds */
  stillLoggingIn: "Still logging in. Keep this page open.",
  stillWaiting: "Still waiting for PTT. Keep this page open.",

  first: {
    title: "Which assistant do you use?",
    another: "Another one",
    whoMadeThis: "Who made this?",
    /** HTML */
    who: (version: string) => `An independent project, not PTT. It's free software under the LGPL, built on PyPtt: <a href="${README}">see its source</a>. This is ptt-mcp-app ${version}.`,
  },
  copy: {
    title: "Copy your address",
    next: (name: string) => `${name} asks for it next.`,
    other: "Your assistant",
    muse: "Copy this message",
    museNext: "You send it to Muse next.",
    museMessage: (origin: string) => `Install ptt-mcp-app. My server is ${origin}. Follow ${origin}/muse.md for the setup.`,
    button: "Copy",
    copied: "Copied",
    byHand: "I copied it",
  },
  add: {
    title: (name: string) => `Add it in ${name}`,
    /** HTML */
    chatgpt: ["Press <b>+</b>, then <b>Add custom MCP server</b>.", "Name it PTT, and paste the address.", "Press <b>I understand and want to continue</b>, then <b>Create as a plugin</b>."],
    /** HTML */
    claude: ["Press <b>+ Add</b>, then <b>Add custom connector</b>.", "Paste, and press <b>Continue</b>.", "Press <b>Add</b>, then <b>Connect</b>."],
    open: (name: string) => `Open ${name}`,
    again: "Copy it again",
    muse: "Paste it in Muse",
    museHow: "Send it like any message. Muse gives you a page to open, where you enter your PIN.",
    other: "Add it in your assistant",
    otherHow: "Paste it where your assistant asks for a connector's address.",
    where: "Where is that?",
    whereAnswer: "Look in its settings for connectors, plugins, apps or MCP servers. If it asks how to sign in, choose OAuth.",
  },

  pin: {
    label: "Your PIN",
    title: "Enter your PIN",
    why: "Then you can change your settings.",
    next: "Next",
    wrong: "That PIN isn't right. Try again.",
    tooMany: (wait: string) => `Too many wrong PINs. Try again in ${wait}.`,
    again: "Enter your PIN again.",
    took: "That took a while. Enter your PIN again.",
    failed: "That didn't work. Enter your PIN and try again.",
    already: "You already have a PIN. Enter the first one you chose.",
    help: "Need help?",
    /** HTML */
    forgotHere: (command: string) => `Forgot your PIN? To start over, run <b>${command} reset</b> in a terminal, then <b>${command} setup</b>. You choose a new PIN and log in to PTT again.`,
    /** HTML */
    forgot: "Forgot your PIN? Choose a new one in Cloudflare: open this server there, then <b>Settings</b>, <b>Variables and Secrets</b>, and change <b>OWNER_PIN</b>. Your assistants stay connected.",
    cookies: "If you're asked again and again, allow cookies for this page or use another browser.",
  },
  noPin: {
    title: "Choose a PIN first",
    /** HTML */
    steps: (length: number) => ["Open this server in Cloudflare.", "Open <b>Settings</b>, then <b>Variables and Secrets</b>.", `Add a secret named <b>OWNER_PIN</b>, with at least ${length} characters.`, "Press <b>Deploy</b>, then come back to this page."],
  },
  choosePin: {
    title: "Choose a PIN",
    why: "This page asks for it, so that nobody else changes your settings.",
    label: "New PIN",
    again: "The same PIN again",
    save: "Save",
    short: (length: number) => `Choose at least ${length} characters.`,
    differ: "The two PINs aren't the same. Try again.",
    failed: "That didn't work. Try again.",
  },

  connect: {
    title: (name: string) => `Let ${name} use your PTT account?`,
    computer: "an app on this computer",
    callsItself: (name: string) => `It calls itself ${name}.`,
    onlyIf: "Only if you just asked for this.",
    onlyIfIn: (name: string) => `Only if you just asked for this in ${name}.`,
    unknown: "We don't know this app. Go on only if you're setting it up yourself.",
    writes: "It can also post and send mail in your name.",
    allow: "Allow",
    no: "No",
    what: "What can it do?",
    whatAnswer: (name: string) => `Read boards, posts and your mail on PTT. Comment, post, reply, send mail, and delete your own posts and mails. ${name} decides whether to ask you first. What it reads also goes to the company that runs it.`,
    it: "It",
    nothing: "OK, nothing was connected.",
    close: "You can close this page.",
    done: "Done.",
    askNow: "You can ask:",
    example: "What's popular on Gossiping today?",
    goBack: (name: string) => `Go back to ${name}`,
    failed: "That didn't work",
    startAgain: (name: string) => `Go back to ${name} and connect again.`,
    tooMany: "That was too many times",
    waitQuarter: "Wait a quarter of an hour, then connect again in your assistant.",
    tooLong: "This page was open too long",
  },

  login: {
    title: "Log in to PTT",
    why: "The same user name and password as always on PTT.",
    id: "User name",
    password: "Password",
    button: "Log in",
    safe: "Is my password safe?",
    safeHere: "It's kept encrypted on this computer and goes only to PTT. Your assistants never see it.",
    safeThere: "It's kept encrypted on your own server and goes only to PTT. Your assistants never see it.",
    risk: "Can PTT lock my account?",
    riskAnswer: "Yes. PTT locks accounts that a program uses too fast or too often, for hours or days, and then your usual app can't log in either. This server goes slowly and stops when that happens, but can't rule it out.",
    badId: "That isn't a PTT user name. It has 2 to 12 letters and digits.",
    noPassword: "Enter your PTT password.",
    done: "You're logged in to PTT",
    connect: "Connect an assistant",
    askNow: "Now you can ask your assistant:",
  },
  code: {
    title: "Enter your PTT code",
    why: "From the app you use for PTT's two-step sign-in.",
    label: "Code",
    button: "Next",
    bad: "The code has 6 digits, or 8 for a rescue code.",
    question: "Will it ask often?",
    answer: "After half an hour without use, PTT may ask again. On PTT you can choose to be asked only at a new address: main menu, U, then 2.",
  },
  others: {
    title: "PTT is open in too many places",
    why: "Close PTT in an app or browser, then try again. Or end all the others from here.",
    again: "Try again",
    end: "End all the others",
  },

  list: {
    close: "Close settings",
    closed: "Settings are closed",
    openAgain: "Open them again",
    login: "PTT login",
    noLogin: "Not logged in yet",
    needsCode: "PTT asks for your code",
    paused: "Not working right now",
    assistants: "Assistants",
    none: "None yet",
    check: "Connection to PTT",
    checkSmall: "See if PTT lets this server in",
    updates: "Updates",
    off: "Off",
    removed: "Login removed",
    disconnected: "Disconnected. It can take a minute.",
  },
  about: {
    title: "Your PTT login",
    again: "Log in again",
    changed: "If your password changed",
    enterCode: "Enter your code",
    tryNow: "Try again now",
    remove: "Remove it",
    removeTitle: "Remove your PTT login?",
    removeWhy: "Your assistants can't use PTT until you log in again.",
    removeButton: "Remove",
    keep: "Keep it",
    sureTitle: "Try again now?",
    lockWarning: "PTT asked us to wait. Trying too early can make the lock longer.",
    sure: "Try now",
    wait: "Wait",
  },
  assistants: {
    title: "Who can use your PTT account?",
    since: (when: number) => `Since ${new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Taipei", day: "numeric", month: "long", year: "numeric" }).format(when)}`,
    empty: "No assistant is connected",
    connectOne: "Connect one",
    disconnect: (name: string) => `Disconnect ${name}?`,
    disconnectWhy: "It can't use PTT any more. You can connect it again.",
    button: "Disconnect",
    unknown: "Unknown app",
    onComputer: (name: string) => `${name} (on a computer)`,
  },
  check: {
    title: "Does PTT let this server in?",
    why: "This opens PTT's first page once, without logging in.",
    button: "Check",
    yes: "Yes, PTT answers",
    yesNext: "You can log in now.",
    no: "No, PTT didn't answer",
    /** HTML */
    noNext: `Try again in an hour. If it stays like this, PTT may not let servers like this one in. <a href="${README}#on-your-own-computer">Use it on your own computer instead.</a>`,
    noNextHere: "Check this computer's internet connection, and try again in an hour.",
    enough: (wait: string) => `That's enough for now. Try again in ${wait}.`,
  },
  updates: {
    title: "Turn on updates",
    /** HTML */
    steps: ["Open GitHub. It's all filled in.", "Press <b>Commit changes…</b>", "Press <b>Commit changes</b> again.", "Wait a few minutes."],
    /** HTML */
    byHand: (path: string, template: string) => ["Open your copy on GitHub.", `Add a file named <b>${path}</b>.`, `Put in it what's in <b>${template}</b>.`, "Wait a few minutes."],
    open: "Open GitHub",
    question: "What does it do?",
    answer: "Your server looks for a new version every day and installs it. Whoever makes it could then change what your server does, so turn it on only if you trust them. Without it, nothing changes, also when PTT does and this stops working.",
  },

  reasons: {
    wrong_password: () => "PTT didn't accept that user name and password. Check them and try again.",
    needs_two_factor: () => "PTT asks for your code.",
    wrong_two_factor: () => "PTT didn't accept that code. Enter a new one.",
    too_many_connections: () => "You're logged in on PTT in too many places.",
    account_locked: (wait) => `PTT locked this account for ${wait ?? "a while"}. Wait until then: trying earlier can make it longer.`,
    too_many_logins: (wait) => `PTT says you log in too often. Try again in ${wait ?? "a while"}.`,
    limited: (wait) => `That's enough logins for now, or PTT may lock your account. Try again in ${wait ?? "a while"}.`,
    overloaded: () => "PTT is too busy right now. Try again in a few minutes.",
    maintenance: () => "PTT is under maintenance. Try again later.",
    account_suspended: () => "PTT suspended this account. Ask PTT about it.",
    account_incomplete: () => "PTT wants something from you first. Log in to PTT itself once, then come back.",
    mailbox_full: () => "Your mailbox on PTT is full. Delete some mails there, then come back.",
    connection_lost: (wait) => `PTT didn't answer this server. Try again in ${wait ?? "a few minutes"}.`,
    no_answer: () => "PTT didn't answer this server. Try again in a few minutes.",
    unexpected_screen: () => "PTT showed a page we don't know. Log in to PTT itself once, then try again.",
  } as Partial<Reasons>,
  otherReason: "That didn't work. Try again in a few minutes.",
};

export type Text = typeof en;

/** Chinese has a space only next to Latin letters. */
const apart = (name: string) => name.replace(/^(?=[!-~])/, " ").replace(/(?<=[!-~])$/, " ");

const zh: Text = {
  lang: "zh-TW",
  error: "錯誤：",
  back: "返回",
  settings: "設定",
  yourAssistant: "你的 AI 助理",
  span: zhSpan,
  oneMoment: "請稍候…",
  loggingIn: "正在登入…",
  checking: "正在檢查…",
  removing: "正在移除…",
  stillLoggingIn: "還在登入，請不要關閉這一頁。",
  stillWaiting: "還在等批踢踢回應，請不要關閉這一頁。",

  first: {
    title: "你用哪個 AI 助理？",
    another: "其他",
    whoMadeThis: "這是誰做的？",
    who: (version) => `這是獨立的專案，和批踢踢官方無關。它是採用 LGPL 授權的自由軟體，以 PyPtt 為基礎：<a href="${README}">看原始碼</a>。目前版本是 ptt-mcp-app ${version}。`,
  },
  copy: {
    title: "複製你的網址",
    next: (name) => `等一下要貼到${apart(name).trimEnd()}。`,
    other: "你的 AI 助理",
    muse: "複製這段訊息",
    museNext: "等一下傳給 Muse。",
    museMessage: en.copy.museMessage,
    button: "複製",
    copied: "已複製",
    byHand: "我複製好了",
  },
  add: {
    title: (name) => `加到 ${name}`,
    chatgpt: ["按 <b>+</b>，再按 <b>Add custom MCP server（新增自訂 MCP 伺服器）</b>。", "名稱填 PTT，貼上網址。", "按 <b>I understand and want to continue（我了解並想繼續）</b>，再按 <b>Create as a plugin（建立為外掛程式）</b>。"],
    claude: ["按 <b>+ Add（新增）</b>，再按 <b>Add custom connector（新增自訂連接器）</b>。", "貼上網址，按 <b>Continue（繼續）</b>。", "按 <b>Add（新增）</b>，再按 <b>Connect（連接）</b>。"],
    open: (name) => `打開 ${name}`,
    again: "再複製一次",
    muse: "貼到 Muse",
    museHow: "像平常一樣傳出去。Muse 會給你一個網頁，在那裡輸入你的 PIN 碼。",
    other: "加到你的 AI 助理",
    otherHow: "在 AI 助理要你填連接器網址的地方貼上。",
    where: "在哪裡？",
    whereAnswer: "在它的設定裡找「連接器」、「外掛」、「應用程式」或「MCP 伺服器」。如果問你登入方式，選 OAuth。",
  },

  pin: {
    label: "你的 PIN 碼",
    title: "輸入你的 PIN 碼",
    why: "接著就能修改設定。",
    next: "下一步",
    wrong: "PIN 碼不對，請再試一次。",
    tooMany: (wait) => `PIN 碼錯太多次了，請 ${wait}後再試。`,
    again: "請再輸入一次 PIN 碼。",
    took: "隔太久了，請再輸入一次 PIN 碼。",
    failed: "沒有成功。請輸入 PIN 碼再試一次。",
    already: "你已經有 PIN 碼了，請輸入最先設定的那個。",
    help: "需要幫忙嗎？",
    forgotHere: (command) => `忘記 PIN 碼了嗎？要重新開始的話，在終端機執行 <b>${command} reset</b>，再執行 <b>${command} setup</b>。你要重新設定 PIN 碼並登入批踢踢。`,
    forgot: "忘記 PIN 碼了嗎？到 Cloudflare 換一個新的：打開這個伺服器，進入 <b>Settings（設定）</b>的 <b>Variables and Secrets（變數和祕密）</b>，修改 <b>OWNER_PIN</b>。已連接的 AI 助理不受影響。",
    cookies: "如果一直要你重新輸入，請允許這個網頁使用 Cookie，或換一個瀏覽器。",
  },
  noPin: {
    title: "先設定 PIN 碼",
    steps: (length) => ["在 Cloudflare 打開這個伺服器。", "進入 <b>Settings（設定）</b>的 <b>Variables and Secrets（變數和祕密）</b>。", `新增一個名為 <b>OWNER_PIN</b> 的祕密，至少 ${length} 個字元。`, "按 <b>Deploy（部署）</b>，再回到這一頁。"],
  },
  choosePin: {
    title: "設定 PIN 碼",
    why: "之後打開這一頁要輸入它，別人就不能改你的設定。",
    label: "新的 PIN 碼",
    again: "再輸入一次",
    save: "儲存",
    short: (length) => `至少要 ${length} 個字元。`,
    differ: "兩次輸入的 PIN 碼不一樣，請再試一次。",
    failed: "沒有成功，請再試一次。",
  },

  connect: {
    title: (name) => `讓${apart(name)}使用你的批踢踢帳號？`,
    computer: "這台電腦上的程式",
    callsItself: (name) => `它自稱是 ${name}。`,
    onlyIf: "如果不是你剛剛要求的，請按「不要」。",
    onlyIfIn: (name) => `如果不是你剛剛在 ${name} 要求的，請按「不要」。`,
    unknown: "我們不認識這個程式。確定是你自己在設定才繼續。",
    writes: "它也能用你的名義推文、發文和寄信。",
    allow: "允許",
    no: "不要",
    what: "它能做什麼？",
    whatAnswer: (name) => `看批踢踢的看板、文章和你的信件；推文、發文、回文、寄信，還有刪除你自己的文章和信件。要不要先問過你，由${apart(name)}決定。它讀到的內容也會傳給經營它的公司。`,
    it: "它",
    nothing: "好，沒有連接任何東西。",
    close: "你可以關閉這一頁了。",
    done: "完成了。",
    askNow: "你可以問：",
    example: "今天八卦板有什麼熱門文章？",
    goBack: (name) => `回到${apart(name).trimEnd()}`,
    failed: "沒有成功",
    startAgain: (name) => `請回到${apart(name).trimEnd()}，再連接一次。`,
    tooMany: "次數太多了",
    waitQuarter: "請等 15 分鐘，再從你的 AI 助理連接一次。",
    tooLong: "這一頁開太久了",
  },

  login: {
    title: "登入批踢踢",
    why: "和你平常上批踢踢一樣的代號和密碼。",
    id: "代號",
    password: "密碼",
    button: "登入",
    safe: "我的密碼安全嗎？",
    safeHere: "密碼加密後存在這台電腦，只會傳給批踢踢。AI 助理看不到它。",
    safeThere: "密碼加密後存在你自己的伺服器，只會傳給批踢踢。AI 助理看不到它。",
    risk: "批踢踢會鎖我的帳號嗎？",
    riskAnswer: "有可能。程式用得太快或太頻繁時，批踢踢會把帳號鎖上幾小時到幾天，你平常用的 App 也會登不進去。這個伺服器會放慢速度，遇到這種情況就停下來，但不能保證不會發生。",
    badId: "這不是批踢踢的代號。代號是 2 到 12 個英文字母和數字。",
    noPassword: "請輸入你的批踢踢密碼。",
    done: "已登入批踢踢",
    connect: "連接 AI 助理",
    askNow: "現在可以問你的 AI 助理：",
  },
  code: {
    title: "輸入批踢踢的驗證碼",
    why: "在你用來登入批踢踢的驗證器 App 裡。",
    label: "驗證碼",
    button: "下一步",
    bad: "驗證碼是 6 位數字，救援碼是 8 位數字。",
    question: "會常常問我嗎？",
    answer: "半小時沒有使用後，批踢踢可能會再問一次。你可以在批踢踢改成換了 IP 才問：主功能表按 U，再按 2。",
  },
  others: {
    title: "你在太多地方登入了",
    why: "請先關掉其他 App 或瀏覽器裡的批踢踢再試一次，或從這裡結束其他所有連線。",
    again: "再試一次",
    end: "結束其他所有連線",
  },

  list: {
    close: "關閉設定",
    closed: "設定已關閉",
    openAgain: "再打開",
    login: "批踢踢帳號",
    noLogin: "還沒登入",
    needsCode: "批踢踢要你的驗證碼",
    paused: "目前無法使用",
    assistants: "AI 助理",
    none: "還沒有",
    check: "和批踢踢的連線",
    checkSmall: "看看批踢踢讓不讓這個伺服器進去",
    updates: "更新",
    off: "關閉",
    removed: "已移除帳號",
    disconnected: "已中斷連接，可能要一分鐘才會生效。",
  },
  about: {
    title: "你的批踢踢帳號",
    again: "重新登入",
    changed: "如果你換了密碼",
    enterCode: "輸入驗證碼",
    tryNow: "現在再試一次",
    remove: "移除",
    removeTitle: "移除你的批踢踢帳號？",
    removeWhy: "重新登入之前，AI 助理都不能使用批踢踢。",
    removeButton: "移除",
    keep: "保留",
    sureTitle: "現在就再試一次？",
    lockWarning: "批踢踢要我們先等一等。太早再試，可能會被鎖更久。",
    sure: "現在就試",
    wait: "再等等",
  },
  assistants: {
    title: "誰能使用你的批踢踢帳號？",
    since: (when) => `${new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", day: "numeric", month: "long", year: "numeric" }).format(when)}起`,
    empty: "還沒有連接 AI 助理",
    connectOne: "連接一個",
    disconnect: (name) => `中斷和${apart(name)}的連接？`,
    disconnectWhy: "它就不能再使用批踢踢。之後可以重新連接。",
    button: "中斷連接",
    unknown: "不明的程式",
    onComputer: (name) => `${name}（在電腦上）`,
  },
  check: {
    title: "批踢踢讓這個伺服器進去嗎？",
    why: "這會打開一次批踢踢的第一頁，不會登入。",
    button: "檢查",
    yes: "可以，批踢踢有回應",
    yesNext: "你可以登入了。",
    no: "不行，批踢踢沒有回應",
    noNext: `請一小時後再試。如果一直這樣，可能是批踢踢不讓這類伺服器進去。<a href="${README}/blob/main/README.zh-TW.md#在自己的電腦上使用">改在自己的電腦上使用。</a>`,
    noNextHere: "請檢查這台電腦的網路連線，一小時後再試。",
    enough: (wait) => `目前試夠多次了，請 ${wait}後再試。`,
  },
  updates: {
    title: "開啟自動更新",
    steps: ["打開 GitHub，內容都填好了。", "按 <b>Commit changes…</b>", "再按一次 <b>Commit changes</b>。", "等幾分鐘。"],
    byHand: (path, template) => ["在 GitHub 打開你的副本。", `新增一個檔案，名稱是 <b>${path}</b>。`, `把 <b>${template}</b> 的內容貼進去。`, "等幾分鐘。"],
    open: "打開 GitHub",
    question: "這會做什麼？",
    answer: "你的伺服器會每天檢查有沒有新版本並安裝。製作的人因此能改變你的伺服器做的事，所以信得過再開啟。不開啟就什麼都不會變，就算批踢踢改版而不能用了也一樣。",
  },

  reasons: {
    wrong_password: () => "批踢踢不接受這個代號和密碼。請檢查後再試一次。",
    needs_two_factor: () => "批踢踢要你的驗證碼。",
    wrong_two_factor: () => "批踢踢不接受這個驗證碼，請輸入新的。",
    too_many_connections: () => "你在太多地方登入批踢踢了。",
    account_locked: (wait) => `批踢踢把這個帳號鎖住了${wait ? `，還要 ${wait}` : ""}。請等到解除：太早再試可能會被鎖更久。`,
    too_many_logins: (wait) => `批踢踢說你登入太頻繁。請 ${wait ?? "一段時間"}後再試。`,
    limited: (wait) => `目前登入夠多次了，再試的話帳號可能會被批踢踢鎖住。請 ${wait ?? "一段時間"}後再試。`,
    overloaded: () => "批踢踢現在太多人了，請過幾分鐘再試。",
    maintenance: () => "批踢踢正在維護，請晚點再試。",
    account_suspended: () => "這個帳號被批踢踢停權了，請洽批踢踢。",
    account_incomplete: () => "批踢踢要你先處理一件事。請自己登入批踢踢一次，再回到這裡。",
    mailbox_full: () => "你的批踢踢信箱滿了。請先到批踢踢刪掉一些信，再回到這裡。",
    connection_lost: (wait) => `批踢踢沒有回應這個伺服器，請過${wait ? ` ${wait}` : "幾分鐘"}再試。`,
    no_answer: () => "批踢踢沒有回應這個伺服器，請過幾分鐘再試。",
    unexpected_screen: () => "批踢踢出現了我們不認識的畫面。請自己登入批踢踢一次，再回來試試。",
  },
  otherReason: "沒有成功，請過幾分鐘再試。",
};

/** The browser's first choice of the two. Every kind of Chinese gets Taiwan's. */
export function textFor(request: Request): Text {
  const wanted = (request.headers.get("Accept-Language") ?? "")
    .split(",")
    .map((part, i) => {
      const [tag = "", ...rest] = part.trim().toLowerCase().split(";");
      const q = Number(/q=([\d.]+)/.exec(rest.join(";"))?.[1] ?? 1);
      return { zh: /^zh\b/.test(tag), en: /^en\b/.test(tag), q, i };
    })
    .filter(({ zh, en, q }) => (zh || en) && q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)[0];
  return wanted?.zh ? zh : en;
}

export const reason = (t: Text, code: Refusal, waitMs?: number): string => (t.reasons[code] ?? (() => t.otherReason))(waitMs === undefined ? undefined : t.span(waitMs));

/** For the tests. */
export const TEXTS = { en, zh };
