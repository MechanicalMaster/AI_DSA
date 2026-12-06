#!/bin/sh
set -eu
exec /usr/bin/clamscan --database=/data/clamav "$@"
