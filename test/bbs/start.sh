#!/bin/bash
# Starts the local BBS from nothing, as the user bbs: everything written to
# it before is gone. Telnet on port 8888.
cd ~
pkill -x mbbsd; pkill -x logind; pkill -f 'bin/.*svc'; sleep 1
bin/shmctl destroy >/dev/null 2>&1; rm -f /dev/shm/*
rm -rf db boards home .PASSWDS .BRD log/* run/* cache
make -C pttbbs/sample install >/dev/null
bin/initbbs -DoIt >/dev/null 2>&1
pkill -f 'bin/.*svc'; sleep 1
rm -rf db/person.db
python3 "$(dirname "$0")/provision.py" || exit 1
cat > etc/bindports.conf <<'CONF'
bbsctl mode logind
logind 8888
logind client bin/mbbsd -n run/logind.tunnel
logind tunnel run/logind.tunnel
mbbsd tunnel run/logind.tunnel
CONF
bin/shmctl init
bin/logind
sleep 1
# Of all the services, this one doesn't outlive the script that starts it.
# The new one can't start before the old one has let go of its files.
pkill -f 'bin/readmark.svc'
while pgrep -f 'bin/readmark.svc' >/dev/null; do sleep 0.1; done
rm -rf tmp/svc/readmark
setsid nohup bin/readmark.svc -D </dev/null >/dev/null 2>&1 &
for _ in $(seq 50); do bin/readmark.ctl ping >/dev/null 2>&1 && break; sleep 0.2; done
sleep 1
bin/readmark.ctl ping >/dev/null || exit 1
pgrep -x logind >/dev/null && pgrep -x mbbsd >/dev/null && echo "BBS is up"
