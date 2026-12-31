#!/bin/sh
# Added to the frontend container by compose.noupgrade.yaml. It runs after the image's configuration
# is written, and makes nginx hold back the upgrade to WebSocket, as a proxy in front of the app
# does when it is not set to pass it on.
set -eu
sed -i '/proxy_set_header Upgrade /d' /tmp/default.conf
