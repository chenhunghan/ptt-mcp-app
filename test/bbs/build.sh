#!/bin/bash
# Builds PTT's own software (https://github.com/ptt/pttbbs, GPL-2.0) in a
# Debian 13 container, as root. Only for development: see AGENTS.md.
#   build.sh <pttbbs source folder>
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq make gcc clang ccache git pkg-config perl python3 libevent-dev golang-go locales procps >/dev/null
id bbs 2>/dev/null || useradd -m -u 9999 -s /bin/bash bbs
su bbs -c "mkdir -p ~/pttbbs && cp -r '$1'/. ~/pttbbs"
su - bbs <<'BBS'
set -e
cd ~/pttbbs
[ -f pttbbs.conf ] || cp sample/pttbbs.conf pttbbs.conf
# The names and addresses of the real site, so that the screens are the same
sed -i 's/"\xb7s\xa7\xe5\xbd\xf0\xbd\xf0"/"\xa7\xe5\xbd\xf0\xbd\xf0\xb9\xea\xb7~\xa7{"/; s/"PTT2"/"PTT"/; s/"ptt2.cc"/"ptt.cc"/; s#"http://www.ptt.cc/bbs"#"https://www.ptt.cc/bbs"#' pttbbs.conf
sed -i 's#^//\#define USE_PMORE#\#define USE_PMORE#' pttbbs.conf
grep -rl --include=Makefile --include='*.mk' -e -Werror . | xargs -r sed -i 's/-Werror\b/-Wno-error/g'
[ -d service/stash/cmd ] || sed -i 's/ stash$//' service/Makefile
sed -i 's/ stash / /' service/Makefile
make all install
make -C daemon/logind install
make -C sample install
BBS
