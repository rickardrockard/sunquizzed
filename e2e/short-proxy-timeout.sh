#!/bin/sh
# Added to the frontend container by compose.proxy.yaml, so that a test need not wait for minutes.
# It runs after the image's configuration is written. Every location without a timeout of its own
# now gives up on a quiet connection after 4 s. The added location is /api/live without what is set
# for that path, to show that the short timeout is real.
set -eu
sed -i \
    -e '1i proxy_read_timeout 4s;' \
    -e '/listen 8080;/a location = /test/live-without-timeout { proxy_pass http://backend:8080/api/live; }' \
    /tmp/default.conf
