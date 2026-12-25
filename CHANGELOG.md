# Changelog

## [0.2.1](https://github.com/chenhunghan/ptt-mcp-app/compare/ptt-mcp-app-v0.2.0...ptt-mcp-app-v0.2.1) (2026-12-25)


### Bug Fixes

* refuse a post's name with a score that isn't a number ([4b32520](https://github.com/chenhunghan/ptt-mcp-app/commit/4b32520958dd8eaeda341c7b1bc649945630c7b0))
* words an assistant passes on can't press keys on PTT any more ([#8](https://github.com/chenhunghan/ptt-mcp-app/issues/8)) ([4b32520](https://github.com/chenhunghan/ptt-mcp-app/commit/4b32520958dd8eaeda341c7b1bc649945630c7b0))

## [0.2.0](https://github.com/chenhunghan/ptt-mcp-app/compare/ptt-mcp-app-v0.1.1...ptt-mcp-app-v0.2.0) (2026-12-23)


### Features

* say on a pressed button that its answer is on its way ([#6](https://github.com/chenhunghan/ptt-mcp-app/issues/6)) ([792b90c](https://github.com/chenhunghan/ptt-mcp-app/commit/792b90c12d2d90f9be98368bb9c6fbd18eb119e1))


### Bug Fixes

* tell Muse that /token also refreshes access ([792b90c](https://github.com/chenhunghan/ptt-mcp-app/commit/792b90c12d2d90f9be98368bb9c6fbd18eb119e1))

## [0.1.1](https://github.com/chenhunghan/ptt-mcp-app/compare/ptt-mcp-app-v0.1.0...ptt-mcp-app-v0.1.1) (2026-12-23)


### Documentation

* make the project easier to find, and list releases in the MCP registry ([#4](https://github.com/chenhunghan/ptt-mcp-app/issues/4)) ([46fc271](https://github.com/chenhunghan/ptt-mcp-app/commit/46fc271915a9e078505c19aa5c37ecb5cc437725))

## 0.1.0 (2026-12-23)


### Features

* add a PTT library, a rewrite of PyPtt in TypeScript ([b98abb0](https://github.com/chenhunghan/ptt-mcp-app/commit/b98abb0c6633e3cf955fd5e64990b78079eb3559))
* ask assistants to open only what the user asked about ([e54e0d6](https://github.com/chenhunghan/ptt-mcp-app/commit/e54e0d62714eadc0c99ce6ce24ca8f5531a707b9))
* check from this computer whether PTT answers, with npm run probe ([a18c295](https://github.com/chenhunghan/ptt-mcp-app/commit/a18c295ceb06c0b1b29917d36206d6abfafac461))
* list posts by date and say which kinds of posts a board takes ([debcd67](https://github.com/chenhunghan/ptt-mcp-app/commit/debcd6705021fc1d7dd33fca88dc192379efce40))
* run the same server on your own computer with npx ([87667c6](https://github.com/chenhunghan/ptt-mcp-app/commit/87667c6b02992f80779fb4bdc4489b23eb6726aa))
* say before the login that PTT can lock the account, and name the command as it was started ([d6c2f4b](https://github.com/chenhunghan/ptt-mcp-app/commit/d6c2f4bb62c2694d442ef41d28edd513f9bb002d))
* serve PTT over MCP from a Cloudflare Worker ([4d0dfcb](https://github.com/chenhunghan/ptt-mcp-app/commit/4d0dfcbeb71a383b76f2aa440a7b4cb8f5bf9b4e))
* tell PTT who connects, and say how in the README ([fc5114b](https://github.com/chenhunghan/ptt-mcp-app/commit/fc5114bf26438d3c9d151f8fa7f9c4abee073c06))


### Bug Fixes

* turn pages no faster than a person, and leave PTT alone after every kind of lock it shows ([3306a12](https://github.com/chenhunghan/ptt-mcp-app/commit/3306a12d70c4da3caae5e94a497f984254c4bcb0))
