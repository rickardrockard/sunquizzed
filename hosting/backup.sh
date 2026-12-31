#!/usr/bin/env bash
# Saves the app's and Keycloak's databases, the media files and the containers' settings in a new
# folder below <folder>, readable by its owner only. For containers without Compose. The app keeps
# running. Needs no terminal; exit status 0 means that the backup is complete.
#   backup.sh [--app sunquizzed] [--keycloak keycloak] [--postgres postgres] <folder>
set -euo pipefail
umask 077

media=/var/lib/sunquizzed/media
# The names that the backend gives its files. A media folder may hold other things, which stay.
media_files="find . -maxdepth 1 -type f -regextype posix-extended -regex '\./[0-9a-f-]{36}\.(jpg|mp3|m4a|mp4)'"

die() {
    echo "ERROR: $*" >&2
    exit 1
}

usage='usage: backup.sh [--app <container>] [--keycloak <container>] [--postgres <container>] <folder>'
app=sunquizzed keycloak=keycloak postgres=postgres
while [[ ${1:-} == -* ]]; do
    case $1 in
        --app) app=${2:?$usage} ;;
        --keycloak) keycloak=${2:?$usage} ;;
        --postgres) postgres=${2:?$usage} ;;
        *) die "$usage" ;;
    esac
    shift 2
done
[ $# -eq 1 ] || die "$usage"

# The value of a variable of a container; nothing if it has none.
setting() {
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n "s/^$2=//p"
}

for container in "$app" "$keycloak" "$postgres"; do
    docker container inspect "$container" > /dev/null 2>&1 ||
        die "there is no container '$container'. Name yours with --app, --keycloak and --postgres."
done
[ "$(docker inspect --format '{{.State.Running}}' "$postgres")" = true ] ||
    die "the container '$postgres' is not running"

# The two databases and their roles, as the containers themselves are set.
app_database=$(setting "$app" DB_NAME) app_role=$(setting "$app" DB_USER)
app_database=${app_database:-sunquizzed} app_role=${app_role:-sunquizzed}
url=$(setting "$keycloak" KC_DB_URL)
if [ -n "$url" ]; then
    [[ $url =~ ^jdbc:postgresql://[^/]+/([^?]+) ]] ||
        die "cannot read the database from KC_DB_URL of '$keycloak'"
    keycloak_database=${BASH_REMATCH[1]}
else
    keycloak_database=$(setting "$keycloak" KC_DB_URL_DATABASE)
    keycloak_database=${keycloak_database:-keycloak}
fi
keycloak_role=$(setting "$keycloak" KC_DB_USERNAME)
keycloak_role=${keycloak_role:-keycloak}

image=$(docker inspect --format '{{.Image}}' "$app")
user=$(docker inspect --format '{{.Config.User}}' "$app")
[ -n "$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "'"$media"'"}}x{{end}}{{end}}' "$app")" ] ||
    die "nothing is mounted at $media in '$app': its files would not be in the backup"

# restore.sh has a database of this name while it replaces the data, and leaves it if it fails.
marker=sunquizzed_restoring_$app_database
whole() {
    local found
    found=$(docker exec -i "$postgres" psql -w -X -q -tA -v ON_ERROR_STOP=1 -v name="$marker" -U "$app_role" \
        -d postgres <<< "SELECT 1 FROM pg_database WHERE datname = (:'name')::name")
    [ -z "$found" ] ||
        die "a restore is running, or one failed half way: run restore.sh again. If you have given up" \
            "on it, drop the database '$marker'."
}
whole

mkdir -p "$1"
target=$(cd "$1" && pwd)
backup=$target/sunquizzed-$(date +%Y-%m-%d-%H%M%S)
work=$backup.partial
mkdir "$work"
clean_up() {
    status=$?
    if [ "$status" -ne 0 ]; then
        rm -rf "$work"
        echo "BACKUP FAILED. Nothing was saved." >&2
    fi
}
trap clean_up EXIT
trap 'exit 1' INT TERM HUP

# The databases first: a file that is uploaded from here on is then at worst one too many.
docker exec "$postgres" pg_dump -w -U "$app_role" -Fc "$app_database" > "$work/sunquizzed.dump"
docker exec "$postgres" pg_dump -w -U "$keycloak_role" -Fc "$keycloak_database" > "$work/keycloak.dump"

# Read through a container of the app's image, so that a volume and a folder work alike.
pack() {
    docker run --rm --network none --volumes-from "$app:ro" --user "$user" --workdir "$media" \
        --entrypoint bash "$image" -o pipefail -c "$media_files -print0 | tar --null -T - -cf -"
}
# Again if a file was deleted between being listed and being read.
pack > "$work/media.tar" || pack > "$work/media.tar"
# One that started while this was saved.
whole

# How the two containers are set up, passwords included. restore.sh does not read it.
for container in "$app" "$keycloak"; do
    docker inspect --format '== {{.Name}}
image: {{.Config.Image}}
user: {{.Config.User}}
memory: {{.HostConfig.Memory}}
restart: {{.HostConfig.RestartPolicy.Name}}
networks: {{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}
ports: {{json .HostConfig.PortBindings}}
mounts: {{range .Mounts}}{{if eq .Type "volume"}}{{.Name}}{{else}}{{.Source}}{{end}}:{{.Destination}} {{end}}
arguments: {{json .Config.Cmd}}
variables:
{{range .Config.Env}}  {{println .}}{{end}}' "$container"
done > "$work/settings.txt"

# Written last: a folder without it, or that does not match it, is not a whole backup.
(cd "$work" && sha256sum sunquizzed.dump keycloak.dump media.tar > SHA256SUMS)
sync
mv "$work" "$backup"
echo "Saved $backup"
