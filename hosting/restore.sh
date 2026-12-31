#!/usr/bin/env bash
# Replaces the app's and Keycloak's databases and the media files with those of a backup, made by
# backup.sh here or by scripts/backup.sh of a Compose installation, then starts the app. For
# containers without Compose. No other database is touched. Asks first; --yes answers for where
# there is no terminal. A Keycloak that holds other realms than ours and "master" gets only the realm
# of the app, "sunquizzed" or its KEYCLOAK_REALM, back, unless --all-of-keycloak says to replace its whole database.
#   restore.sh [--app sunquizzed] [--keycloak keycloak] [--postgres postgres] [--db-admin <role>]
#       [--all-of-keycloak] [--yes] <backup folder>
set -euo pipefail

media=/var/lib/sunquizzed/media
# The names that the backend gives its files. A media folder may hold other things, which stay.
media_files="find . -maxdepth 1 -type f -regextype posix-extended -regex '\./[0-9a-f-]{36}\.(jpg|mp3|m4a|mp4)'"

die() {
    echo "ERROR: $*" >&2
    exit 1
}

usage='usage: restore.sh [--app <container>] [--keycloak <container>] [--postgres <container>] [--db-admin <role>] [--all-of-keycloak] [--yes] <backup folder>'
app=sunquizzed keycloak=keycloak postgres=postgres admin='' yes='' all=''
while [[ ${1:-} == -* ]]; do
    case $1 in
        --app) app=${2:?$usage} && shift ;;
        --keycloak) keycloak=${2:?$usage} && shift ;;
        --postgres) postgres=${2:?$usage} && shift ;;
        --db-admin) admin=${2:?$usage} && shift ;;
        --all-of-keycloak) all=true ;;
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
# The app's realm, as its container is set. It goes into queries.
realm=$(setting "$app" KEYCLOAK_REALM)
realm=${realm:-sunquizzed}
[[ $realm =~ ^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$ && $realm != master ]] ||
    die "KEYCLOAK_REALM of '$app' is not the name of a realm. Nothing was changed."

# The realms of Keycloak that are neither ours nor its own: they belong to other apps.
schema=$(setting "$keycloak" KC_DB_SCHEMA)
# Runs the statements on stdin in the database $1, in which :'value' stands for $2.
in_database() {
    { echo 'SET search_path = :"schema";' && cat; } |
        docker exec -i "$postgres" psql -w -X -q -tA -v ON_ERROR_STOP=1 -v schema="${schema:-public}" \
            -v value="${2-}" -U "$admin" -d "$1"
}
others=''
exists=$(query "$keycloak_database" <<< "SELECT 1 FROM pg_database WHERE datname = :'name'")
if [ -n "$exists" ]; then
    table=$(in_database "$keycloak_database" <<< "SELECT to_regclass('realm')")
    if [ -n "$table" ]; then
        others=$(in_database "$keycloak_database" <<< \
            "SELECT string_agg(name, ', ' ORDER BY name) FROM realm WHERE name NOT IN ('master', '$realm')")
    elif [ -z "$all" ]; then
        # Set by KC_DB_URL or an argument, say: not knowing the realms is not the same as none.
        elsewhere=$(in_database "$keycloak_database" <<< \
            "SELECT string_agg(schemaname, ', ') FROM pg_tables WHERE tablename = 'realm'")
        [ -z "$elsewhere" ] ||
            die "refused: Keycloak's tables are in the schema '$elsewhere' of '$keycloak_database', not in" \
                "'${schema:-public}', so whether other apps have realms there cannot be told. Set" \
                "KC_DB_SCHEMA on '$keycloak', or add --all-of-keycloak to replace all of Keycloak." \
                "Nothing was changed."
    fi
fi
only_realm=''
[ -z "$others" ] || [ -n "$all" ] || only_realm=true
# A database that is not replaced as a whole may belong to whoever set it up.
if [ -z "$only_realm" ]; then
    owned "$keycloak_database" "$keycloak_role"
fi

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
if [ -n "$only_realm" ]; then
    echo "  the database '$app_database' in the container '$postgres'"
else
    echo "  the databases '$app_database' and '$keycloak_database' in the container '$postgres'"
fi
echo "  the media files in $folder"
if [ -n "$only_realm" ]; then
    echo "In Keycloak it replaces only the realm '$realm': its users, passwords and settings."
    echo "The other realms stay as they are: $others."
    echo "Keycloak is stopped for a few minutes, for their apps too."
elif [ -n "$others" ]; then
    echo "It replaces ALL of Keycloak: the other realms ($others) and 'master' go back to the backup too."
fi
if [ -z "$yes" ]; then
    [ -t 0 ] || die "no terminal to ask on: add --yes to go ahead. Nothing was changed."
    read -r -p "Type yes to go ahead: " answer
    [ "$answer" = yes ] || die "not restored. Nothing was changed."
fi

stage=start
work='' temporary=''
helper=sunquizzed-restore-$$
clean_up() {
    status=$?
    # What a restore of the realm alone makes for itself.
    if [ -n "$work" ]; then
        docker rm --force --volumes "$helper-export" "$helper-import" > /dev/null 2>&1 || true
        rm -rf "$work"
    fi
    [ -z "$temporary" ] || docker exec "$postgres" dropdb -w -U "$admin" --force --if-exists "$temporary" ||
        echo "WARNING: the temporary database $temporary is still there: drop it." >&2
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

# A new, empty database $1 of the role $2, and the dump $3 in it.
fill() {
    local database=$1 role=$2 dump=$3
    docker exec "$postgres" createdb -w -U "$admin" --owner="$role" --template=template0 --encoding=UTF8 "$database"
    # As databases.sql does: of the other roles, only administrators may connect.
    query "$database" <<< "REVOKE CONNECT ON DATABASE :\"name\" FROM PUBLIC" > /dev/null
    # Everything that is made belongs to the role, whatever it was called where the backup was made.
    docker exec -i "$postgres" pg_restore -w -U "$admin" --dbname="$database" --no-owner --role="$role" \
        --exit-on-error < "$dump"
}

# A container like Keycloak's, for one command of its kc.sh: made with the name $1 and the database
# setting $2, and not started.
like_keycloak() {
    local container=$1 database=$2 networks network memory optimized=()
    shift 2
    read -r -a networks <<< "$(docker inspect \
        --format '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}' "$keycloak")"
    network=${networks[0]:-$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$keycloak")}
    memory=$(docker inspect --format '{{.HostConfig.Memory}}' "$keycloak")
    # An image that was built beforehand, as the project's own, starts as it was built.
    case $(docker inspect --format '{{json .Config.Entrypoint}} {{json .Config.Cmd}}' "$keycloak") in
        *--optimized* | *start-keycloak*) optimized=(--optimized) ;;
    esac
    docker create --name "$container" --network "$network" --memory "$memory" \
        --user "$(docker inspect --format '{{.Config.User}}' "$keycloak")" --volumes-from "$keycloak" \
        --env-file "$work/env" -e "$database" --entrypoint /opt/keycloak/bin/kc.sh \
        "$(docker inspect --format '{{.Image}}' "$keycloak")" "$@" "${optimized[@]}" > /dev/null
    for network in "${networks[@]:1}"; do
        docker network connect "$network" "$container"
    done
}
# Runs it, and shows what it wrote only if it fails.
run_keycloak() {
    docker start --attach "$1" > "$work/log" 2>&1 || {
        tail -n 40 "$work/log" >&2
        die "Keycloak could not $2 the realm"
    }
}

if [ -n "$only_realm" ]; then
    # The realm is taken out of the backup by Keycloak itself, from a database that is only for this,
    # while everything still runs.
    echo "Reading the realm '$realm' from the backup..."
    work=$(mktemp -d)
    docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$keycloak" | sed '/^$/d' > "$work/env"
    temporary=sunquizzed_restore_$$
    fill "$temporary" "$keycloak_role" "$backup/keycloak.dump"
    if [[ $url =~ ^(jdbc:postgresql://[^/]+/)[^?]+(.*)$ ]]; then
        live_setting="KC_DB_URL=$url"
        temporary_setting="KC_DB_URL=${BASH_REMATCH[1]}$temporary${BASH_REMATCH[2]}"
    else
        live_setting="KC_DB_URL_DATABASE=$keycloak_database"
        temporary_setting="KC_DB_URL_DATABASE=$temporary"
    fi
    like_keycloak "$helper-export" "$temporary_setting" \
        export --realm "$realm" --file /tmp/sunquizzed-realm.json
    run_keycloak "$helper-export" "read"
    docker cp "$helper-export:/tmp/sunquizzed-realm.json" "$work/realm.json" > /dev/null
    # For Keycloak's user in the container; on this server the folder is closed to others.
    chmod 644 "$work/realm.json"
    like_keycloak "$helper-import" "$live_setting" \
        import --override true --file /tmp/sunquizzed-realm.json
    docker cp "$work/realm.json" "$helper-import:/tmp/sunquizzed-realm.json" > /dev/null
    # What belongs to this installation rather than to the backup.
    frontend=$(in_database "$keycloak_database" <<< "SELECT a.value FROM realm_attribute a
        JOIN realm r ON r.id = a.realm_id WHERE r.name = '$realm' AND a.name = 'frontendUrl'")
fi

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
# For backup.sh, which saves nothing while this database is there: it goes when all is restored.
marker=sunquizzed_restoring_$app_database
[ -n "$(query "$marker" <<< "SELECT 1 FROM pg_database WHERE datname = (:'name')::name")" ] ||
    docker exec "$postgres" createdb -w -U "$admin" "$marker"
replace() {
    echo "Restoring the database $1..."
    docker exec "$postgres" dropdb -w -U "$admin" --force --if-exists "$1"
    fill "$@"
}
replace "$app_database" "$app_role" "$backup/sunquizzed.dump"
if [ -z "$only_realm" ]; then
    replace "$keycloak_database" "$keycloak_role" "$backup/keycloak.dump"
else
    echo "Restoring the realm $realm..."
    run_keycloak "$helper-import" "import"
    # The app proves itself with its secret of today, which the backup's realm need not have, as
    # when it comes from another installation. Keycloak is stopped, and reads this at its start.
    secret=$(setting "$app" KEYCLOAK_CLIENT_SECRET)
    if [[ $secret =~ ^[A-Za-z0-9]+$ ]]; then
        in_database "$keycloak_database" "$secret" <<< "UPDATE client SET secret = :'value'
            WHERE client_id = 'sunquizzed' AND realm_id = (SELECT id FROM realm WHERE name = '$realm')"
    fi
    if [ -n "$frontend" ]; then
        in_database "$keycloak_database" "$frontend" <<< "DELETE FROM realm_attribute
            WHERE name = 'frontendUrl' AND realm_id = (SELECT id FROM realm WHERE name = '$realm');
            INSERT INTO realm_attribute (realm_id, name, value)
            SELECT id, 'frontendUrl', :'value' FROM realm WHERE name = '$realm'"
    fi
fi
echo "Restoring the media files..."
in_media "$media_files -delete && tar -xpf - --no-overwrite-dir" < "$backup/media.tar"
docker exec "$postgres" dropdb -w -U "$admin" "$marker"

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
