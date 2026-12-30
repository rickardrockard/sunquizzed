#!/bin/sh
# Added to the frontend container by compose.suite.yaml. All browser tests come from one address,
# and log in and register far more often than a room of people does, so nginx's limits on that
# (ADR 0020) are raised. It runs after the image's configuration is written.
set -eu
for zone in login_pages registrations; do
    grep -q "limit_req zone=$zone " /tmp/default.conf
    sed -i "s/limit_req zone=$zone burst=[0-9]*/limit_req zone=$zone burst=100000/" /tmp/default.conf
done
