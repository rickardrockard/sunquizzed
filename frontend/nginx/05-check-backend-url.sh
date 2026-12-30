#!/bin/sh
# nginx starts with any value and then fails, or rewrites, every request that it should pass on.
# Then writes the two servers that default.conf.template passes requests on to.
set -eu

newline='
'
check() {
    name=$1 value=$2 example=$3
    case "$value" in
        *"$newline"*) valid=false ;;
        *)
            if printf '%s\n' "$value" |
                grep -Eq '^https?://([A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?$'; then
                valid=true
            else
                valid=false
            fi
            ;;
    esac

    if [ "$valid" = false ]; then
        echo "ERROR: $name is '$value'. It must be http:// or https://, a host and" \
            "optionally a port, with no path or trailing slash, such as $example." >&2
        exit 1
    fi
}

check BACKEND_URL "${BACKEND_URL-}" http://backend:8080
check KEYCLOAK_URL "${KEYCLOAK_URL-}" http://keycloak:8080

# Connections to them are kept open and used again: a new one for each request would, in a flood, use
# up the ports, and everyone would get errors. "resolve" looks a name up while running, so that the
# server may start late or get a new address. nginx closes an unused connection before the server does
# (after 60 s), so that no request meets a closing one.
upstream() {
    name=$1 url=$2
    scheme=${url%%://*}
    server=${url#*://}
    case "$server" in
        *]:* | [!\[]*:*) ;;
        *) if [ "$scheme" = https ]; then server=$server:443; else server=$server:80; fi ;;
    esac
    cat <<CONF
map "" \$${name}_scheme { default $scheme; }
upstream $name {
    zone $name 64k;
    server $server resolve;
    keepalive 64;
    keepalive_timeout 30s;
}
CONF
}
{
    upstream app_backend "$BACKEND_URL"
    upstream app_keycloak "$KEYCLOAK_URL"
} > /tmp/upstreams.conf
