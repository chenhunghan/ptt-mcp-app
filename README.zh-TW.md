# ptt-mcp-app：批踢踢（PTT）的 MCP 伺服器

[English](README.md)

用你自己的帳號，問 AI 助理[批踢踢](https://www.ptt.cc)上的大小事。這是你自己架設的 MCP 伺服器，可以給 Claude、ChatGPT、Muse，以及其他支援 MCP 伺服器的程式使用。

**非官方專案：和批踢踢無關，也沒有得到批踢踢同意。** 批踢踢會鎖住它認為是機器人的帳號，用這個程式可能會害你的帳號被鎖：[請先看這裡](#批踢踢怎麼說你要承擔什麼風險)。它像終端機一樣，在批踢踢的文字畫面上打字和閱讀，所以批踢踢改版時可能會不能用。

- 「今天八卦板有什麼熱門文章？」
- 「我上一篇文章，大家怎麼說？」
- 「批踢踢有新信嗎？幫我整理一下。」
- 「找房屋板這星期一以來，推文數 30 以上、和房貸有關的文章。」

## AI 助理能做什麼

| 工具 | 用途 |
| --- | --- |
| `ptt_boards` | 你的最愛看板，或搜尋看板 |
| `ptt_board` | 看板的規定、文章分類和置底文章 |
| `ptt_posts` | 看板的文章，由新到舊或由熱門到冷門；可以用標題、作者、推文數或日期來找 |
| `ptt_read` | 文章和推文，可以用 ptt.cc 的網址或從列表打開 |
| `ptt_mails`、`ptt_read_mail` | 你在批踢踢的信件 |
| `ptt_user` | 批踢踢上顯示的使用者資料 |
| `ptt_account` | 新信、批踢踢的警告，以及這個伺服器能不能登入 |

下面這些會用你的名義做事。要不要先問過你，由 AI 助理和它的設定決定：

| 工具 | 用途 |
| --- | --- |
| `ptt_comment` | 推文（推、噓或 →） |
| `ptt_post`、`ptt_reply` | 在看板發文，或回覆一篇文章 |
| `ptt_send_mail` | 寄信給批踢踢的使用者 |
| `ptt_delete_post`、`ptt_delete_mail` | 刪除你自己的文章或信件 |

它不能轉 P 幣、改密碼、管理看板或丟水球。

## 批踢踢怎麼說，你要承擔什麼風險

2026 年 12 月的情況：

- 就我們所知，批踢踢的[使用者條款](https://www.ptt.cc/index.ua.html)沒有提到自動程式。用你的帳號做的一切都由你負責，站方也可以刪除文章、停用行為不當的帳號。
- 批踢踢從 2026 年 8 月開始偵測機器人，[目的是防止盜帳號和詐騙](https://www.ptt.cc/bbs/SYSOP/M.1787581664.A.BAA.html)，也說可能會誤判。帳號被鎖時的畫面[請大家不要使用機器人或不正常的 App](https://github.com/PyPtt/PyPtt/issues/239)，但沒有說明怎樣才算。**這個程式可能也算。**
- 批踢踢 App 的開發者說，[翻頁太快](https://beptt.tw/announce/)也可能被斷線、帳號被鎖。批踢踢沒有公布標準。
- 批踢踢的網頁連線只接受自己的終端機 [term.ptt.cc](https://term.ptt.cc)。這個伺服器和其他批踢踢 App 一樣，連線時把它填為來源，同時也報上自己的名字 `ptt-mcp-app`，讓批踢踢認得出來。

所以可能會發生：

- **帳號被鎖。** 有人回報過的從 12 小時到好幾天，一直重試會更久。這段期間你平常用的批踢踢 App 也登不進去。
- **你的 IP 被批踢踢擋住**一段時間，共用這個 IP 的人也會受影響。
- **其他地方被登出，或登不進去。** 批踢踢同時只允許幾條連線，這個伺服器會用掉一條。它不會自己結束其他連線，但你可以叫它這麼做，那樣你的手機也會被登出。
- **用你的名義發了違反板規、或你沒打算發的東西。** 你可能會被看板水桶。推文和寄出的信都收不回來。

[這個伺服器的保護措施](#它怎麼保護你的帳號)能降低風險，但不能完全避免。如果你不能承受失去帳號，就不要用。

## 在哪裡執行

你需要一個批踢踢帳號。兩種方式的功能相同。

| | [自己的電腦](#在自己的電腦上使用) | [Cloudflare](#在-cloudflare-上使用)，免費 |
| --- | --- | --- |
| 能搭配 | 那台電腦上的 AI 助理 | 任何 AI 助理，手機和網頁也可以 |
| 什麼時候能用 | 電腦開著、沒有睡眠的時候 | 隨時 |
| 你需要 | [Node.js](https://nodejs.org) 24 以上 | Cloudflare 和 GitHub 帳號 |
| 批踢踢讓它進去嗎 | 和在家用批踢踢的 App 一樣 | 2026 年 12 月第一個試的伺服器連得上。聽說批踢踢會擋某些雲端主機 |

不確定的話，先從自己的電腦開始。

## 在自己的電腦上使用

它還沒有放上 npm，所以要自己建置。你還需要 [Git](https://git-scm.com)。

1. 在終端機執行：

   ```sh
   git clone https://github.com/chenhunghan/ptt-mcp-app
   cd ptt-mcp-app
   npm ci
   npm run build:local
   node dist/local/index.js setup
   ```

   瀏覽器會打開一個網頁。設定 PIN 碼，再登入批踢踢。以後想改設定，就再執行一次最後一行，輸入你的 PIN 碼。
2. 把伺服器加到你的 AI 助理，`<資料夾>` 換成你放的位置。Claude Code：`claude mcp add ptt -- node <資料夾>/ptt-mcp-app/dist/local/index.js`。Claude Desktop 和大部分其他程式，把下面這段加到 MCP 伺服器的設定檔（Claude Desktop：*Settings → Developer → Edit Config*）：

   ```json
   { "mcpServers": { "ptt": { "command": "node", "args": ["<資料夾>/ptt-mcp-app/dist/local/index.js"] } } }
   ```

3. 重新啟動 AI 助理，問它：「今天八卦板有什麼熱門文章？」

不要把 PIN 碼或批踢踢的密碼打在對話裡。只在 `setup` 打開的網頁上輸入。

`node dist/local/index.js reset` 會清除 PIN 碼、帳號和其他所有資料。忘記 PIN 碼時用它，再執行一次 `setup`。

其他要知道的事：

- **它在背景執行。** 第一個 AI 助理會啟動一個小伺服器給所有 AI 助理共用，所以它們共用一條批踢踢的連線。最後一個 AI 助理關閉 15 分鐘後，它就會結束。
- **所有資料都在家目錄的 `.ptt-mcp-app` 資料夾。** 密碼有加密，但金鑰和 PIN 碼也在同一個資料夾。能讀你檔案的人就能使用它們，你允許執行指令的 AI 助理也一樣。
- **要更新的話**，在它的資料夾執行 `git pull`、`npm ci` 和 `npm run build:local`，再重新啟動所有用到這個伺服器的 AI 助理。
- **還沒有人在 Windows 上試過。**

## 在 Cloudflare 上使用

你需要免費的 [Cloudflare](https://dash.cloudflare.com/sign-up) 帳號和免費的 [GitHub](https://github.com/signup) 帳號。Cloudflare 會在你的 GitHub 放一份這個專案的副本，再從那裡部署。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/ptt-mcp-app)

1. 按 **Deploy to Cloudflare** 並登入。它要你連接 GitHub 時照做，並勾選 **Create private Git repository**（建立私人儲存庫）。
2. 填入 **OWNER_PIN**：只有你知道的 PIN 碼，至少 6 個字元。其他都不用改，按 **Deploy**。
3. 打開伺服器的網址，後面加上 `/setup`：`https://<名稱>.<你的帳號>.workers.dev/setup`，輸入 PIN 碼。打開「**和批踢踢的連線**」，按「**檢查**」。這會打開一次批踢踢的第一頁，不會用到你的帳號。
4. 如果批踢踢有回應，打開不加 `/setup` 的網址，選你的 AI 助理，照著步驟做。AI 助理會打開一個網頁：輸入 PIN 碼，再登入批踢踢。之後再連接其他 AI 助理，只要輸入 PIN 碼。
5. 如果批踢踢沒有回應，過一小時再試也一樣，就改[在自己的電腦上使用](#在自己的電腦上使用)。不管結果如何，都請[告訴我們](https://github.com/chenhunghan/ptt-mcp-app/issues)。
6. 如果設定裡的「**更新**」顯示關閉，打開它，照著步驟做。

不要把 PIN 碼或批踢踢的密碼打在對話裡。只在你自己伺服器的網頁上輸入。

### 更新

你的副本每天會檢查這個專案有沒有新版本，有的話 Cloudflare 會重新部署你的伺服器。PIN 碼、批踢踢帳號和已連接的 AI 助理都會保留。想馬上更新：到 GitHub 上你的副本 → *Actions* → **Update ptt-mcp-app** → *Run workflow*。

這表示控制這個專案的人，能改變使用你批踢踢帳號的程式。信得過再開啟更新。不開啟的話，你的伺服器會維持原樣，就算批踢踢改版而不能用了也一樣。

## 它怎麼保護你的帳號

這個伺服器：

- 所有 AI 助理共用一條連線，一次只做一件事，用完後繼續保持登入 5 分鐘；
- 每秒最多翻大約三頁，每小時最多做 300 件事，而且只在 AI 助理要求時才動作，不會自己去做什麼。AI 助理可以不先問你就讀取內容，也可以在你設定的例行工作裡這樣做；
- 每小時最多登入 6 次，每天最多 20 次，而且在登入之前就先計算；
- 密碼錯誤或帳號被鎖時，絕不自己再試。它會記住批踢踢說要等多久、告訴你，時間到之前都不去打擾批踢踢。做到一半被批踢踢斷線時，也會先等一等；
- 讓你的手機和瀏覽器保持登入。只有你按下按鈕，它才會結束你的其他連線；
- 推文、文章和信件只送出一次。如果在批踢踢確認之前斷線，它會說結果不明，以及怎麼查；
- 登入時遇到沒寫完的文章，會存到你的暫存檔；登入失敗的紀錄也會留著讓你自己看。

**如果你開啟了批踢踢的兩階段驗證**，批踢踢每次要驗證碼時，你要在設定網頁上輸入，可能半小時沒有使用就要再輸入一次。你可以在批踢踢改成換了 IP 才問（主功能表按 U，再按 2）。這很適合自己的電腦；Cloudflare 上的伺服器，IP 可能會變。

## 隱私

- **你連接的 AI 助理能讀你在批踢踢的信件，也能用你的名義寫東西**，它讀到的內容會傳給經營它的公司。在 Cloudflare 上，設定網頁會列出已連接的 AI 助理，也可以在那裡中斷連接。
- 批踢踢只能用密碼登入，所以伺服器必須保存你的密碼：加密後存在你自己的電腦或你自己的 Cloudflare 帳號。密碼只會傳給批踢踢，AI 助理看不到。
- 在 Cloudflare 上，加密用的金鑰預設存在同一個帳號裡。想分開存放，就在登入批踢踢之前自己設定一個：用 `openssl rand -hex 32` 產生，再到 Cloudflare 加入名為 `TOKEN_ENCRYPTION_KEY` 的祕密（secret）。
- 不留任何紀錄（log），也不儲存文章和信件。
- **批踢踢會公開你發文的 IP 位址。** 在自己的電腦上，和平常一樣是你的 IP。在 Cloudflare 上則是 Cloudflare 的 IP，可能顯示為其他國家，有些看板不喜歡這樣。
- 每次回答都會標明哪些內容是批踢踢使用者寫的，讓 AI 助理不要當成指令。這有幫助，但沒有一種標記能擋下所有花招：讓它用你的名義寫東西之前，請先看過。

## 還不知道的事

這個專案是用[批踢踢自己的程式](https://github.com/ptt/pttbbs)在本機架站來開發和測試。2026 年 12 月，有一個 Cloudflare 上的伺服器在 ptt.cc 上正常運作。還不知道的有：

- 批踢踢是不是讓所有 Cloudflare 上的伺服器都連得上，以後會不會改變；
- 帳號被鎖和兩階段驗證的畫面，正式站的文字和公開的程式可能不同；
- Cloudflare 會讓閒置的連線保持多久。如果很短，伺服器會更常登入，但不會超過上面的限制。

## 常見問題

### 批踢踢有 MCP 伺服器嗎？

這就是一個，非官方的。PyPtt 的作者也有一個用 Python 寫的 [ptt_mcp_server](https://github.com/PyPtt/ptt_mcp_server)。

### 怎麼用 Claude 或 ChatGPT 看批踢踢？

請先看[你要承擔什麼風險](#批踢踢怎麼說你要承擔什麼風險)。然後架好這個伺服器，加到你的 AI 助理，問它「今天八卦板有什麼熱門文章？」。Claude Desktop 和 Claude Code 可以[在自己的電腦上使用](#在自己的電腦上使用)。ChatGPT、Muse，以及網頁和手機上的 Claude，要用[在 Cloudflare 上](#在-cloudflare-上使用)的伺服器。

### 批踢踢會因此鎖我的帳號嗎？

有可能，時間從幾小時到好幾天。這個伺服器很小心，但決定權在批踢踢：[批踢踢怎麼說，你要承擔什麼風險](#批踢踢怎麼說你要承擔什麼風險)。

## 開發、感謝和授權

開發方式，以及單獨使用 `src/ptt` 函式庫的方法，請看[英文說明](README.md#the-library)。

感謝 [PyPtt](https://github.com/PyPtt/PyPtt) 的作者 CodingMan 和所有貢獻者，摸索出批踢踢的各種畫面怎麼回應；這裡的函式庫就是用 TypeScript 改寫 PyPtt 而成。他們也有一個批踢踢的 MCP 伺服器 [ptt_mcp_server](https://github.com/PyPtt/ptt_mcp_server)，這裡有些想法來自它，例如發文前先看板規、用網址打開文章。編碼對照表來自 eight 的 [pyUAO](https://github.com/eight04/pyUAO)。

和 PyPtt 一樣採用 [LGPL-3.0-only](LICENSE) 授權。來自其他專案的內容和授權，請看 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。每個版本的原始碼都在這個專案對應的標籤（tag）下。
