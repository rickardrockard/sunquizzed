#!/usr/bin/env bash
# Replaces the app's and Keycloak's databases and the media files with those of a backup, made by
# backup.sh here or by scripts/backup.sh of a Compose installation, then starts the app. For
# containers without Compose. No other database is touched. Asks first; --yes answers for where
# there is no terminal.
#   restore.sh [--app sunquizzed] [--keycloak keycloak] [--postgres postgres] [--db-admin <role>]
#       [--yes] <backup folder>
set -euo pipefail

media=/var/lib/sunquizzed/media
# The names that the backend gives its files. A media folder may hold other things, which stay.
media_files="find . -maxdepth 1 -type f -regextype posix-extended -regex '\./[0-9a-f-]{36}\.(jpg|mp3|m4a|mp4)'"

die() {
    echo "ERROR: $*" >&2
    exit 1
}

usage='usage: restore.sh [--app <container>] [--keycloak <container>] [--postgres <container>] [--db-admin <role>] [--yes] <backup folder>'
app=sunquizzed keycloak=keycloak postgres=postgres admin='' yes=''
while [[ ${1:-} == -* ]]; do
    case $1 in
        --app) app=${2:?$usage} && shift ;;
        --keycloak) keycloak=${2:?$usage} && shift ;;
        --postgres) postgres=${2:?$usage} && shift ;;
        --db-admin) admin=${2:?$usage} && shift ;;
        --yes) yes=true ;;
        *) die "$usage" ;;
    esac
    shift
done
[ $# -eq 1 ] || die "$usage"
[ -d "$1" ] || die "there is no folder $1"
backup=$(cd "$1" && pwd)

# Before anything is touched: is this a whole backup? Only the short option of sha256sum, which
# BusyBox has too; a line that is not a whole checksum keeps its start and fails the names.
whole() {
    [[ $backup != *.partial ]] && cd "$backup" && [ -f SHA256SUMS ] &&
        [ "$(sed -E 's/^[0-9a-f]{64}  //' SHA256SUMS | LC_ALL=C sort | tr '\n' ' ')" = 'keycloak.dump media.tar sunquizzed.dump ' ] &&
        sha256sum -c SHA256SUMS > /dev/null
}
echo "Checking the backup..."
(whole) || die "refused: $backup was cut short, is damaged or is not a backup. Nothing was changed. Try another backup."

# The value of a variable of a container; nothing if it has none.
setting() {
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" | sed -n "s/^$2=//p"
}

for container in "$app" "$keycloak" "$postgres"; do
    docker container inspect "$container" > /dev/null 2>&1 ||
        die "there is no container '$container'. Create them first; name yours with --app, --keycloak and --postgres."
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
for name in "$app_database" "$keycloak_database"; do
    case $name in postgres | template0 | template1) die "refused: '$name' is a database of PostgreSQL itself" ;; esac
done
[ "$app_database" != "$keycloak_database" ] || die "refused: the app and Keycloak name the same database"

# Who may drop and create databases: the user that the PostgreSQL container was set up with.
# shellcheck disable=SC2016 # Expanded in the container.
[ -n "$admin" ] || admin=$(docker exec "$postgres" sh -c 'echo "${POSTGRES_USER:-postgres}"')
# Runs the query on stdin, in which :'name' stands for $1.
query() {
    docker exec -i "$postgres" psql -w -X -q -tA -v ON_ERROR_STOP=1 -v name="${1-}" -U "$admin" -d postgres
}
super=$(query <<< 'SELECT rolsuper FROM pg_roles WHERE rolname = current_user') ||
    die "cannot log in to PostgreSQL as '$admin'. Name its administrator with --db-admin."
[ "$super" = t ] || die "'$admin' is not an administrator of PostgreSQL. Name one with --db-admin."

# A database is replaced only if it belongs to the role that its container logs in as, so that a
# wrong name never costs anyone else their data.
owned() {
    local database=$1 role=$2 owner
    [ -n "$(query "$role" <<< "SELECT 1 FROM pg_roles WHERE rolname = :'name'")" ] ||
        die "there is no role '$role' in '$postgres'. Run databases.sql first. Nothing was changed."
    owner=$(query "$database" <<< "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname = :'name'")
    [ -z "$owner" ] || [ "$owner" = "$role" ] ||
        die "refused: the database '$database' belongs to '$owner', not to '$role'. Nothing was changed."
}
owned "$app_database" "$app_role"
owned "$keycloak_database" "$keycloak_role"

# A dump of a newer PostgreSQL cannot be restored: found out now, not half way.
server=$(query <<< 'SHOW server_version_num')
for file in sunquizzed.dump keycloak.dump; do
    made=$(docker exec -i "$postgres" pg_restore --list < "$backup/$file" |
        sed -n 's/^; *Dumped from database version: \([0-9]*\).*/\1/p') ||
        die "PostgreSQL in '$postgres' cannot read $file: is it older than the one that made it? Nothing was changed."
    [ -n "$made" ] && [ "$made" -le $((server / 10000)) ] ||
        die "$file was made by PostgreSQL $made, which is newer than that of '$postgres'. Nothing was changed."
done

image=$(docker inspect --format '{{.Image}}' "$app")
user=$(docker inspect --format '{{.Config.User}}' "$app")
# The folder or volume that is the app's media folder.
media_of() {
    docker inspect --format '{{range .Mounts}}{{if eq .Destination "'"$media"'"}}{{.Source}}{{end}}{{end}}' "$1"
}
folder=$(media_of "$app")
[ -n "$folder" ] || die "nothing is mounted at $media in '$app'. Nothing was changed."
name=$(docker inspect --format '{{.Name}}' "$app")
for id in $(docker ps --all --quiet); do
    # One that was removed since it was listed uses nothing.
    other=$(media_of "$id" 2> /dev/null) || continue
    [ -n "$other" ] && [ "$(docker inspect --format '{{.Name}}' "$id")" != "$name" ] || continue
    if [ "$other" -ef "$folder" ] || [ "$(realpath -m "$other")" = "$(realpath -m "$folder")" ]; then
        die "refused: the media folder $folder is also used by the container" \
            "'$(docker inspect --format '{{.Name}}' "$id" | tr -d /)'. Nothing was changed."
    fi
done
# Runs a command in the media folder, as the app's user.
in_media() {
    docker run --rm -i --network none --volumes-from "$app" --user "$user" --workdir "$media" \
        --entrypoint bash "$image" -o pipefail -c "$1"
}
in_media "test -w ." < /dev/null ||
    die "the media folder $folder cannot be written to as user $user. Nothing was changed."

echo "This replaces ALL quizzes, accounts, results and files of the app '$app'"
echo "with those of $backup:"
echo "  the databases '$app_database' and '$keycloak_database' in the container '$postgres'"
echo "  the media files in $folder"
if [ -z "$yes" ]; then
    [ -t 0 ] || die "no terminal to ask on: add --yes to go ahead. Nothing was changed."
    read -r -p "Type yes to go ahead: " answer
    [ "$answer" = yes ] || die "not restored. Nothing was changed."
fi

stage=start
clean_up() {
    status=$?
    [ "$status" -ne 0 ] || return 0
    case $stage in
        start)
            docker start "$keycloak" "$app" > /dev/null
            echo "RESTORE FAILED before any data was changed. '$app' and '$keycloak' were started again." >&2
            ;;
        data)
            echo "RESTORE FAILED half way. The backup is unharmed: fix the error above and run the same" \
                "command again. '$app' and '$keycloak' stay stopped until then." >&2
            ;;
        up) echo "The data is restored, but the app did not start. See 'docker logs $app' and 'docker logs $keycloak'." >&2 ;;
    esac
}
trap clean_up EXIT
trap 'exit 1' INT TERM HUP

echo "Stopping the app..."
docker stop "$app" "$keycloak" > /dev/null
# With both stopped, nobody should be connected. Whoever is, is another app that uses this database.
sessions() {
    local database
    for database in "$app_database" "$keycloak_database"; do
        query "$database" <<< "SELECT count(*) FROM pg_stat_activity WHERE datname = :'name'"
    done | tr '\n' ' '
}
tries=0
until [ "$(sessions)" = "0 0 " ]; do
    tries=$((tries + 1))
    if [ "$tries" -ge 15 ]; then
        die "something else is connected to '$app_database' or '$keycloak_database'. Is another app or" \
            "Keycloak using it?"
    fi
    sleep 1
done

stage=data
replace() {
    local database=$1 role=$2 dump=$3
    echo "Restoring the database $database..."
    docker exec "$postgres" dropdb -w -U "$admin" --force --if-exists "$database"
    docker exec "$postgres" createdb -w -U "$admin" --owner="$role" --template=template0 --encoding=UTF8 "$database"
    # Everything that is made belongs to the role, whatever it was called where the backup was made.
    docker exec -i "$postgres" pg_restore -w -U "$admin" --dbname="$database" --no-owner --role="$role" \
        --exit-on-error < "$dump"
}
replace "$app_database" "$app_role" "$backup/sunquizzed.dump"
replace "$keycloak_database" "$keycloak_role" "$backup/keycloak.dump"
echo "Restoring the media files..."
in_media "$media_files -delete && tar -xpf - --no-overwrite-dir" < "$backup/media.tar"

stage=up
echo "Starting the app..."
docker start "$keycloak" "$app" > /dev/null
tries=0
until [ "$(docker inspect --format '{{.State.Health.Status}}' "$app")" = healthy ]; do
    tries=$((tries + 1))
    [ "$tries" -lt 300 ] || die "the app is not healthy after 5 minutes"
    sleep 1
done
echo "Restored $backup into '$app'."
