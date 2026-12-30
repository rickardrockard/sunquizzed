#!/bin/sh
# Writes the nginx settings that depend on TRUSTED_PROXY: none are trusted if it is empty.
set -eu

proxy=${TRUSTED_PROXY-}
newline='
'
if [ -n "$proxy" ]; then
    case "$proxy" in
        *"$newline"*) valid=false ;;
        *)
            if printf '%s\n' "$proxy" |
                grep -Eq '^([0-9]{1,3}(\.[0-9]{1,3}){3}|[0-9A-Fa-f]*:[0-9A-Fa-f:.]*)(/[0-9]{1,3})?$'; then
                valid=true
            else
                valid=false
            fi
            ;;
    esac
    if [ "$valid" = false ]; then
        echo "ERROR: TRUSTED_PROXY is '$proxy'. It must be empty or one IP address or range," \
            "such as 172.18.0.1 or 10.0.0.0/24." >&2
        exit 1
    fi
fi

{
    # By the address that connected, which real_ip_header does not change.
    echo 'geo $realip_remote_addr $from_proxy {'
    echo '    default 0;'
    [ -z "$proxy" ] || echo "    $proxy 1;"
    echo '}'
    [ -z "$proxy" ] || echo "set_real_ip_from $proxy;"
} > /tmp/trusted-proxy.conf
