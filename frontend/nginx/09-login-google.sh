#!/bin/sh
# With GOOGLE_CLIENT_ID, lets through the paths that a login with Google takes in Keycloak (ADR 0035):
# no other below "broker/", such as the one that gives out Google's token. After 09-keycloak-realm.envsh,
# which has checked KEYCLOAK_REALM.
set -eu

: > /tmp/google.conf
[ -n "${GOOGLE_CLIENT_ID-}" ] || exit 0
cat > /tmp/google.conf <<CONF
location ~ "^/auth/realms/${KEYCLOAK_REALM:-sunquizzed}/broker/(google/(login|endpoint)|after-first-broker-login)\\z" {
    rewrite ^ \$uri break;
    proxy_pass \$app_keycloak_scheme://app_keycloak;
    proxy_buffer_size 16k;
    proxy_buffers 8 16k;
    proxy_read_timeout 15s;
    error_page 502 504 = @login_down;
    limit_req zone=login_pages burst=199 nodelay;
    limit_req zone=registrations burst=59 nodelay;
    error_page 429 = @login_busy;
}
CONF
