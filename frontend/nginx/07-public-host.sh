#!/bin/sh
# Adds the host name of PUBLIC_URL to the names that nginx accepts. With https, the app is online, and
# the description of its API is not served.
set -eu

# Spaces around it are ignored, as the backend does.
url=$(printf '%s' "${PUBLIC_URL-}" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
newline='
'
: > /tmp/public-host.conf
: > /tmp/openapi.conf
[ -n "$url" ] || exit 0

# A host starts with a letter or digit: nginx would read ".com" as every name below it.
pattern='^[Hh][Tt][Tt][Pp][Ss]?://([A-Za-z0-9][A-Za-z0-9._-]*|\[[0-9A-Fa-f:.]+\])(:[0-9]{1,5})?/?$'
case "$url" in
    *"$newline"*) valid=false ;;
    *) if printf '%s\n' "$url" | grep -Eq "$pattern"; then valid=true; else valid=false; fi ;;
esac
if [ "$valid" = false ]; then
    echo "ERROR: PUBLIC_URL is '$url'. It must be http:// or https://, a host and optionally a" \
        "port, such as https://quiz.example.com." >&2
    exit 1
fi

# $host, which nginx compares with, is in lower case and without a trailing dot.
host=$(printf '%s' "$url" | sed -E 's#^[^:]+://##; s#/$##; s#:[0-9]+$##; s#\.$##' | tr '[:upper:]' '[:lower:]')
echo "server_name \"$host\";" > /tmp/public-host.conf
case $(printf '%s' "$url" | tr '[:upper:]' '[:lower:]') in
    https:*) echo 'location ~ ^/api/openapi { return 404; }' > /tmp/openapi.conf ;;
esac
