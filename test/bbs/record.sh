#!/bin/bash
# Makes the recordings in test/recordings again, with the local BBS that
# build.sh set up. Every test file starts with a fresh BBS.
#   test/bbs/record.sh [test file ...]
cd "$(dirname "$0")/../.." || exit 1
name=${PTT_CONTAINER:-ptt-bbs}
port=${PTT_PORT:-48888}
for file in "${@:-test/ptt test/server}"; do
  # Not those that only play back, through the Worker or the command
  for test in $(grep -rl 'support/session\|support/ptt' $file --include='*.test.ts' | xargs grep -L 'support/worker\|support/computer'); do
    container exec "$name" su - bbs -c 'bash /src/bbs/start.sh' 2>&1 | grep 'BBS is up' || exit 1
    PTT_BBS=127.0.0.1:$port npx vitest run "$test" || exit 1
  done
done
