#!/bin/sh
# Makes the files of the studio's map, backend/src/main/resources/map, from Natural Earth and
# corrections.json. The same sources and tool give the same files. Needs curl and Docker.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
out=$here/../../backend/src/main/resources/map
# natural-earth-vector v5.1.2
from=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/f1890d9f152c896d250a77557a5751a93d494776/geojson
cache=${MAP_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/sunquizzed-map}
mkdir -p "$cache" "$out"
cache=$(cd "$cache" && pwd)

while read -r sum name; do
    file=$cache/$name.geojson
    if ! echo "$sum  $file" | sha256sum -c --status 2>/dev/null; then
        curl -sfSL -o "$file" "$from/$name.geojson"
        echo "$sum  $file" | sha256sum -c --quiet
    fi
done <<'SOURCES'
239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255 ne_10m_admin_0_countries
22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5 ne_10m_admin_1_states_provinces
9b8e3de09048ef00dfc70357dbb9fa324493f214b5e0ae4daf1aa79a8d10116b ne_10m_populated_places
3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb ne_50m_admin_0_countries
d350b75978b26fe839b797c2c529b2fb8f47fb3983c03f4964e36d5df9378a52 ne_50m_lakes
f286e0ce978fde999ca2d7a78c764be08542e19b63cded52b05c12d5173ccc51 ne_50m_rivers_lake_centerlines
SOURCES

# mapshaper (MPL-2.0) is only a tool: package-lock.json pins it and what it uses.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$cache:/sources:ro" -v "$here:/map:ro" -v "$out:/out" \
    node:26.15.1-trixie-slim sh -euc '
        mkdir /tmp/tool
        cp /map/package.json /map/package-lock.json /tmp/tool
        cd /tmp/tool
        npm ci --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error >/dev/null
        node /map/build.mjs /sources /out /tmp/tool/node_modules/.bin/mapshaper'
