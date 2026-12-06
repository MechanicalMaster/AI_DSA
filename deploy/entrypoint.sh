#!/bin/sh
set -eu
# Railway mounts volumes as root. Only these private directories are changed;
# web, worker, Chromium and migration processes run as the unprivileged node user.
mkdir -p /data/private /data/replay/extraction /data/replay/cam /data/clamav
chown node:node /data /data/private /data/replay /data/replay/extraction /data/replay/cam /data/clamav
chmod 700 /data /data/private /data/replay /data/replay/extraction /data/replay/cam /data/clamav
exec gosu node node scripts/railway-start.mjs
