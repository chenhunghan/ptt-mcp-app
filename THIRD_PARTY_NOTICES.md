# Third-party notices

ptt-mcp-app is licensed under the GNU Lesser General Public License v3.0 only: see [LICENSE](LICENSE), which adds to the GPL in [COPYING](COPYING). It contains work by others.

## PyPtt

`src/ptt` is a rewrite in TypeScript of [PyPtt](https://github.com/PyPtt/PyPtt) 2.4.2, Copyright (C) CodingMan and the PyPtt contributors, licensed under the GNU Lesser General Public License v3.0, the same as this project. It was rewritten in December 2026, with another structure and in places another behaviour: the README lists the differences. The screens in `test/fixtures/pyptt` are PyPtt's own test recordings, unchanged.

## pyUAO

The Big5-UAO tables in `src/ptt/big5uao-table.ts` are generated from [pyUAO](https://github.com/eight04/pyUAO) by eight, in the version that comes with PyPtt.

```text
The MIT License (MIT)

Copyright (c) 2018 eight


Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

## pttbbs

The recordings in `test/recordings` show the screens of [pttbbs](https://github.com/ptt/pttbbs), PTT's own software, licensed under the GNU General Public License v2. They were made by running it on a local computer with made-up accounts and posts. No code of pttbbs is here: `test/bbs/build.sh` builds it from its own source, only for making the recordings again. The recordings are not part of what's deployed or packaged.
