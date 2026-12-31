#!/usr/bin/env bash
# Tests the app's one image (hosting/) as a person would host it: with an unchanged PostgreSQL and
# Keycloak, started with "docker run" and no Compose, behind an HTTPS proxy. All that it makes is
# named after the project, and removed afterwards. With --no-build, the images <project>-app, -e2e and
# -https-proxy must exist already.
#   hosting-test.sh [--no-build] [install | restore | google]
# All parts by default; ci.yml runs them at the same time. Each sets up an installation of its own.
set -euo pipefail
cd "$(dirname "$0")/.."

build=true
[ "${1:-}" != --no-build ] || { build='' && shift; }
part=${1:-}
case $part in
    "" | install | restore | google) ;;
    *) echo "usage: hosting-test.sh [--no-build] [install | restore | google]" >&2 && exit 2 ;;
esac
# Whether the part $1 runs.
runs() { [ -z "$part" ] || [ "$part" = "$1" ]; }

name=${COMPOSE_PROJECT_NAME:-sunquizzed}-hosting-test
app=$name-app
e2e=$name-e2e
proxy=$name-https-proxy
# Those of the files that Dependabot keeps up to date.
keycloak_image=$(grep -om1 'quay\.io/keycloak/keycloak:[0-9.]*' hosting/Dockerfile)
postgres_image=$(grep -om1 'postgres:[0-9][0-9.a-z-]*' compose.yaml)
state=$(mktemp -d)
# The tests write here as another user.
chmod 777 "$state"

clean_up() {
    status=$?
    if [ "$status" -ne 0 ]; then
        for each in app keycloak proxy; do
            echo "--- log of $each"
            docker logs "$name-$each" 2>&1 | tail -n 200 || true
        done
    fi
    docker rm --force --volumes "$name-second" "$name-app" "$name-keycloak" "$name-proxy" "$name-postgres" "$name-tests" \
        "$name-once" > /dev/null 2>&1 || true
    docker volume rm "$name-media" "$name-media-second" > /dev/null 2>&1 || true
    docker network rm "$name" > /dev/null 2>&1 || true
    # Keycloak's files belong to its user.
    docker run --rm --user 0 -v "$state:/state" --entrypoint rm "$app" -rf /state/keycloak \
        > /dev/null 2>&1 || true
    rm -rf "$state"
    exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

fail() {
    echo "FAILED: $*" >&2
    exit 1
}

if [ -n "$build" ]; then
    docker build -f hosting/Dockerfile -t "$app" .
    docker build -t "$e2e" e2e
    docker build -t "$proxy" e2e/https-proxy
fi

secret=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
database_password=hosting-test-db keycloak_database_password=hostingtestkeycloakdb
admin_name=hosting-test admin_password=hosting-test-administrator
media=/var/lib/sunquizzed/media
app_container=$name-app

# A command of the image that must fail and say this. Its output is left in $output.
refuses() {
    local message=$1
    shift
    if output=$(timeout 60 docker run --rm --name "$name-once" "$@" 2>&1); then
        fail "expected to be refused: $message"
    fi
    echo "$output"
    grep -qF "$message" <<< "$output" || fail "no message: $message"
}

echo "== keycloak-files"
mkdir "$state/keycloak"
files() {
    docker run --rm --name "$name-once" --user 0 -v "$state/keycloak:/out" \
        -e KEYCLOAK_CLIENT_SECRET="$1" "$app" keycloak-files "${@:2}"
}
if runs install; then
for weak in "" short123 sunquizzed-dev-only "$(printf 'a%.0s' {1..48})"; do
    refuses 'ERROR: KEYCLOAK_CLIENT_SECRET' --user 0 -v "$state/keycloak:/out" \
        -e KEYCLOAK_CLIENT_SECRET="$weak" "$app" keycloak-files
done
refuses 'ERROR: mount the folder' --user 0 -e KEYCLOAK_CLIENT_SECRET="$secret" "$app" keycloak-files
refuses 'ERROR: run this as root' -v "$state/keycloak:/out" -e KEYCLOAK_CLIENT_SECRET="$secret" \
    "$app" keycloak-files
fi
files "$secret"
if runs install; then
refuses 'is there already. Nothing was changed' --user 0 -v "$state/keycloak:/out" \
    -e KEYCLOAK_CLIENT_SECRET="$secret" "$app" keycloak-files
files "$secret" --overwrite
# Its owner, group and mode, and who can read it.
seen() {
    docker run --rm --name "$name-once" --user "$1" -v "$state/keycloak:/out:ro" --entrypoint sh "$app" -c "$2"
}
[ "$(seen 0:0 'stat -c "%u:%g %a" /out/import /out/import/sunquizzed.json')" = $'1000:0 700\n1000:0 400' ] ||
    fail "the realm is not only Keycloak's to read"
if seen 10001:0 'cat /out/import/sunquizzed.json' > /dev/null 2>&1; then
    fail "another user can read the realm"
fi
fi

echo "== PostgreSQL and Keycloak, unchanged"
docker network create "$name" > /dev/null
docker run --detach --name "$name-postgres" --network "$name" --network-alias postgres \
    --tmpfs /var/lib/postgresql -e POSTGRES_PASSWORD=hosting-test-postgres "$postgres_image" > /dev/null
# Over TCP: the temporary server of a new database only listens on a socket.
timeout 60 sh -c "until docker exec $name-postgres pg_isready -q -h 127.0.0.1; do sleep 0.5; done"
docker exec -i "$name-postgres" psql -q -U postgres -v ON_ERROR_STOP=1 \
    -v app_password="$database_password" -v keycloak_password="$keycloak_database_password" \
    < hosting/databases.sql
docker run --detach --name "$name-keycloak" --network "$name" --network-alias keycloak --memory 1g \
    -v "$state/keycloak/import:/opt/keycloak/data/import:ro" \
    -v "$state/keycloak/providers:/opt/keycloak/providers:ro" \
    -e KC_DB=postgres -e KC_DB_URL=jdbc:postgresql://postgres:5432/keycloak -e KC_DB_USERNAME=keycloak \
    -e KC_DB_PASSWORD="$keycloak_database_password" -e KC_HTTP_RELATIVE_PATH=/auth -e KC_HTTP_ENABLED=true \
    -e KC_HOSTNAME_STRICT=false -e KC_PROXY_HEADERS=xforwarded -e KC_CACHE=local \
    -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=hosting-test-keycloak \
    "$keycloak_image" start --import-realm > /dev/null

if runs install; then
echo "== The app says when it cannot write its media folder"
refuses 'ERROR: the app cannot write to its media folder' --user 12345:12345 "$app"

echo "== Behind a proxy, only with an https PUBLIC_URL"
for url in '' http://quiz.example.com; do
    refuses 'ERROR: TRUSTED_PROXY is set' -e TRUSTED_PROXY=192.168.1.1 -e PUBLIC_URL="$url" "$app"
done

echo "== A failed start says why, at the end of its log"
refuses 'The app does not start: ' -e DB_HOST=127.0.0.1 -e DB_PASSWORD="$database_password" \
    -e KEYCLOAK_CLIENT_SECRET="$secret" "$app"
tail -n 3 <<< "$output" | grep -qF 'The app does not start: ' || fail "the reason is not at the end of the log"
if grep -qF '[notice]' <<< "$output"; then
    fail "nginx tells of its processes"
fi
fi

# Under a user id that the image does not know, without its group 0, and with a volume that is that
# user's. "nocopy": Docker would give an empty volume the owner that the image has, at each mount.
docker volume create "$name-media" > /dev/null
docker run --rm --name "$name-once" --user 0 -v "$name-media:$media" --entrypoint chown "$app" 12345:12345 "$media"
# The app, with the arguments of "docker run" that are given here too.
start_app() {
    docker run --detach --name "$name-app" --network "$name" --network-alias first-door --memory 2g \
        --security-opt no-new-privileges \
        --user 12345:12345 -v "$name-media:$media:nocopy" \
        -e PUBLIC_URL=https://first-door:8443 -e TRUSTED_PROXY=127.0.0.1 \
        -e DB_HOST=postgres -e DB_PASSWORD="$database_password" -e KEYCLOAK_CLIENT_SECRET="$secret" \
        -e ADMIN_USERNAME="$admin_name" -e ADMIN_PASSWORD="$admin_password" "$@" "$app" > /dev/null
}
start_app
# In the app's network: it connects to the app from 127.0.0.1, the trusted proxy.
docker run --detach --name "$name-proxy" --network "container:$name-app" "$proxy" > /dev/null

# Until the app and Keycloak's realm answer.
ready() {
    local tries=0
    until docker exec "$name-app" curl -fsS --fail-early -o /dev/null -o /dev/null http://127.0.0.1:8081/actuator/health/readiness \
        http://keycloak:8080/auth/realms/sunquizzed 2> /dev/null; do
        tries=$((tries + 1))
        [ "$tries" -lt 180 ] || fail "the app and Keycloak did not get ready"
        [ "$(docker inspect --format '{{.State.Running}}' "$name-app")" = true ] || fail "the app ended"
        sleep 1
    done
}
ready
log=$(docker logs "$name-app" 2>&1)
grep -q '^Sunquizzed ' <<< "$log" || fail "no version in the log"
grep -q '^Java heap: -XX:MaxRAMPercentage=25$' <<< "$log" || fail "the heap ignores the memory limit"

if runs install; then
echo "== The backend cannot be reached from outside the container"
docker run --rm --name "$name-once" --network "$name" --entrypoint bash "$app" -c '
    curl -fsS -o /dev/null -H "Host: first-door" http://first-door:8080/api/info || exit 1
    ! curl -sS -m 5 -o /dev/null http://first-door:8081/api/info 2> /dev/null' ||
    fail "the backend answers on the network, or nginx does not"
# Without the variables of Google, nginx lets nothing through below "broker/".
status=$(docker exec "$name-app" curl -s -w '%{http_code}' -H 'Host: first-door' \
    http://127.0.0.1:8080/auth/realms/sunquizzed/broker/google/login)
[ "${status##*$'\n'}" = 404 ] && grep -q '<center>nginx' <<< "$status" || fail "broker/ is open: $status"

echo "== Keycloak has our look"
page=$(docker exec "$name-app" curl -fsSL -c /tmp/jar -b /tmp/jar -H 'X-Forwarded-Proto: https' \
    -H 'Host: first-door:8443' http://127.0.0.1:8080/api/login/keycloak --connect-to first-door:8443:127.0.0.1:8443 -k)
grep -q 'theme/calm.css?v=' <<< "$page" || fail "the login page is not ours"
fi

# With an https PUBLIC_URL registration is closed until the administrator opens it, and the tests
# register users.
docker exec -e ADMIN_USERNAME="$admin_name" -e ADMIN_PASSWORD="$admin_password" "$name-app" sh -euc '
    api=http://127.0.0.1:8080/api/admin
    jar=$(mktemp)
    send() {
        token=$(awk "\$6 == \"XSRF-TOKEN\" { print \$7 }" "$jar")
        curl --fail --silent --show-error --cookie "$jar" --cookie-jar "$jar" \
            --header "X-XSRF-TOKEN: $token" --header "Content-Type: application/json" "$@"
    }
    curl --silent --output /dev/null --cookie-jar "$jar" "$api/overview"
    send --data "{\"username\":\"$ADMIN_USERNAME\",\"password\":\"$ADMIN_PASSWORD\"}" "$api/login"
    send --request PUT --data "{\"mode\":\"open\"}" "$api/registration"
    rm "$jar"
'

tests() {
    docker run --rm --name "$name-tests" --network "$name" --init --ipc host \
        -e BASE_URL=https://first-door:8443 -e PROXY_TEST_TRUSTED=true -e PGHOST=postgres -e PGDATABASE=sunquizzed \
        -e PGUSER=sunquizzed -e PGPASSWORD="$database_password" -e KEYCLOAK_CLIENT_SECRET="$secret" \
        -e ADMIN_USERNAME="$admin_name" -e ADMIN_PASSWORD="$admin_password" \
        -v "$PWD/keycloak/themes/sunquizzed/login/messages:/theme-messages:ro" \
        -v "$PWD/backend/src/test/resources/media:/media-samples:ro" \
        -v "$state:/state" "$e2e" npx playwright test "$@"
}

if runs install; then
echo "== Invites, login, the administrator, an upload and a full game, over HTTPS"
tests -c hosting.config.ts --grep-invert '@saved-game|@google'

echo "== \"docker stop\" ends the app cleanly, and a running game goes on"
tests -c hosting.config.ts --grep @saved-game &
job=$!
# The test asks for the restart in the middle of its game.
while [ ! -e "$state/restart" ] && kill -0 "$job" 2> /dev/null; do
    sleep 0.2
done
if [ -e "$state/restart" ]; then
    begin=$SECONDS
    docker stop --time 30 "$name-app" > /dev/null
    code=$(docker inspect --format '{{.State.ExitCode}}' "$name-app")
    echo "stopped in $((SECONDS - begin)) s with exit status $code"
    [ "$code" = 0 ] || fail "docker stop: exit status $code"
    docker start "$name-app" > /dev/null
    # The proxy is in the network that the app had.
    docker restart --time 0 "$name-proxy" > /dev/null
    ready
    rm -f "$state/restart"
fi
wait "$job"

log=$(docker logs "$name-app" 2>&1)
grep -q '"GET /api/logged-in HTTP' <<< "$log" && grep -q 'Started SunquizzedApplication' <<< "$log" ||
    fail "the log of nginx or the backend is not the container's"

fi # install

# The databases of PostgreSQL, as its administrator.
database() {
    docker exec -i "$name-postgres" psql -U postgres -qtA -v ON_ERROR_STOP=1 "$@"
}
# Keycloak's admin command line, as its administrator.
kc() {
    docker exec "$name-keycloak" /opt/keycloak/bin/kcadm.sh "$@" --no-config --server http://127.0.0.1:8080/auth \
        --realm master --user admin --password hosting-test-keycloak
}
# The users of another realm, or ours.
users() {
    kc get users -r "$1" --fields username --format csv --noquotes | sort | tr '\n' ' '
}

# A role of PostgreSQL cannot connect to a database that is not its own, after a restore neither.
kept_to_itself() {
    local output
    if output=$(docker exec -e PGPASSWORD="$database_password" "$name-postgres" \
        psql -h postgres -U sunquizzed -d keycloak -c 'SELECT 1' 2>&1); then
        fail "the app's role can connect to Keycloak's database"
    fi
    grep -q 'permission denied for database' <<< "$output" || fail "$output"
}
kept_to_itself

if runs install; then
echo "== \"keycloak-update\" brings a realm from before up to date"
realm_settings() {
    kc get realms/sunquizzed --fields passwordPolicy,ssoSessionMaxLifespan &&
        kc get authentication/required-actions -r sunquizzed --fields alias,enabled --format csv --noquotes
}
now=$(realm_settings)
grep -q '^CONFIGURE_TOTP,false' <<< "$now" && grep -q notUsername <<< "$now" ||
    fail "the imported realm has not the settings: $now"
kc update realms/sunquizzed -s 'passwordPolicy=length(8)' -s ssoSessionMaxLifespan=2592000
kc update authentication/required-actions/CONFIGURE_TOTP -r sunquizzed -s enabled=true
# Twice: it can be run any number of times.
for run in 1 2; do
    docker run --rm --name "$name-once" "$app" keycloak-update | docker exec -i "$name-keycloak" bash ||
        fail "keycloak-update, run $run"
    [ "$(realm_settings)" = "$now" ] || fail "not up to date after run $run: $(realm_settings)"
done

echo "== A second installation in the same PostgreSQL and Keycloak, with a realm of its own"
second=$name-second
secret2=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
refuses 'ERROR: KEYCLOAK_REALM' -e KEYCLOAK_REALM=master "$app"
# A test version takes neither the ordinary database nor the ordinary realm.
for ordinary in KEYCLOAK_REALM=second DB_NAME=second; do
    refuses 'ERROR: this is a test version' -e SUNQUIZZED_VERSION='test version, commit 0000000' -e "$ordinary" "$app"
done
database -c "CREATE ROLE second LOGIN PASSWORD 'hosting-test-second'" -c 'CREATE DATABASE second OWNER second'
# Without a proxy, over plain http, as a test version on a local network.
docker run --detach --name "$second" --network "$name" --network-alias second-door --memory 1g \
    -v "$name-media-second:$media" -e PUBLIC_URL=http://second-door:8080 \
    -e DB_HOST=postgres -e DB_NAME=second -e DB_USER=second -e DB_PASSWORD=hosting-test-second \
    -e KEYCLOAK_REALM=second -e KEYCLOAK_CLIENT_SECRET="$secret2" \
    -e ADMIN_USERNAME="$admin_name" -e ADMIN_PASSWORD="$admin_password-second" "$app" > /dev/null
# The realm, created while Keycloak runs, from what the app's container prints.
docker exec "$second" sunquizzed-start keycloak-realm > "$state/second-realm.json"
docker exec -i "$name-keycloak" /opt/keycloak/bin/kcadm.sh create realms -f - --no-config \
    --server http://127.0.0.1:8080/auth --realm master --user admin --password hosting-test-keycloak \
    < "$state/second-realm.json"
healthy() {
    local tries=0
    until [ "$(docker inspect --format '{{.State.Health.Status}}' "$1")" = healthy ]; do
        tries=$((tries + 1))
        [ "$tries" -lt 180 ] || fail "$1 is not healthy"
        sleep 1
    done
}
healthy "$second"

# Registers a user through an app's own pages, at $2: the browser's requests, with curl.
register() {
    docker exec "$1" bash -euc '
        jar=$(mktemp)
        page() { curl -fsSL -c "$jar" -b "$jar" "$@"; }
        link() { grep -o "$1=\"[^\"]*login-actions/registration[^\"]*" | head -n 1 | cut -d \" -f 2 | sed "s/&amp;/\&/g"; }
        full() { case $1 in /*) echo "$0$1" ;; *) echo "$1" ;; esac; }
        form=$(page "$(full "$(page "$0/api/login/keycloak" | link href)")")
        page -o /dev/null --data username="$1" --data password=Hosting-test-password \
            --data password-confirm=Hosting-test-password "$(full "$(link action <<< "$form")")"
        page "$0/api/account"' "$2" "$3"
}
before=$(users sunquizzed)
[ "$(register "$second" http://second-door:8080 second-person)" = '{"username":"second-person"}' ] ||
    fail "cannot register over plain http"
[ "$(users second)" = 'second-person ' ] || fail "not in its own realm: $(users second)"
[ "$(users sunquizzed)" = "$before" ] || fail "the ordinary realm has changed"

# Its own address serves its own realm's pages only.
status=$(docker exec "$second" curl -s -o /dev/null -w '%{http_code}' \
    "http://second-door:8080/auth/realms/sunquizzed/protocol/openid-connect/auth")
[ "$status" = 404 ] || fail "the second address serves the ordinary realm: $status"

# Neither client gets anywhere in the other's realm. $1 and $2: the realm and secret of the client,
# $3 the other realm.
kept_out() {
    docker exec "$second" bash -euc '
        base=http://keycloak:8080/auth
        ask() { curl -s -o /dev/null -w "%{http_code}" "$@"; }
        own() {
            curl -s --data grant_type=client_credentials --data scope=kc-admin-api \
                --data client_id=sunquizzed --data "client_secret=$2" "$base/realms/$1/protocol/openid-connect/token"
        }
        token=$(own "$0" "$1" | sed -n "s/.*\"access_token\":\"\([^\"]*\)\".*/\1/p")
        [ -n "$token" ]
        authorized=(-H "Authorization: Bearer $token")
        [ "$(ask "${authorized[@]}" "$base/admin/realms/$0/users")" = 200 ]
        id=00000000-0000-0000-0000-000000000000
        for status in "$(ask "${authorized[@]}" "$base/admin/realms/$2/users")" \
            "$(ask -X DELETE "${authorized[@]}" "$base/admin/realms/$2/users/$id")" \
            "$(ask --data grant_type=client_credentials --data client_id=sunquizzed --data "client_secret=$1" \
                "$base/realms/$2/protocol/openid-connect/token")"; do
            echo "$0 against $2: $status"
            case $status in 401 | 403) ;; *) exit 1 ;; esac
        done' "$@" || fail "the client of $1 is not kept out of $3"
}
kept_out second "$secret2" sunquizzed
kept_out sunquizzed "$secret" second

# Its restore, beside the ordinary realm, takes only its own.
containers_second=(--app "$second" --keycloak "$name-keycloak" --postgres "$name-postgres")
saved=$(hosting/backup.sh "${containers_second[@]}" "$state/second" < /dev/null) && saved=${saved#Saved } ||
    fail "no backup of the second"
kc delete "users/$(kc get users -r second --fields id --format csv --noquotes)" -r second
hosting/restore.sh "${containers_second[@]}" --yes "$saved" < /dev/null > "$state/restored" 2>&1 ||
    { cat "$state/restored" && fail "the second is not restored"; }
grep -qF "In Keycloak it replaces only the realm 'second'" "$state/restored" ||
    fail "it does not say what it replaces"
# The restore waits for the app, not for Keycloak, which it started again.
ready
[ "$(users second)" = 'second-person ' ] || fail "its user is not back"
[ "$(users sunquizzed)" = "$before" ] || fail "the ordinary realm has changed"
# Away again, so that the ordinary one is alone, as before.
docker rm --force --volumes "$second" > /dev/null
kc delete realms/second
database -c 'DROP DATABASE second WITH (FORCE)' -c 'DROP ROLE second'
fi # install

if runs restore; then

echo "== Back up and restore without Compose, and no other database is touched"
# Someone else's database on the same server.
database -c 'CREATE ROLE otherapp' -c 'CREATE DATABASE otherapp OWNER otherapp'
database -d otherapp -c 'CREATE TABLE precious AS SELECT 1 AS kept'
# One definition of the app's file names, in the three scripts that delete or read them.
[ "$(grep -h '^media_files=' hosting/backup.sh hosting/restore.sh scripts/stack.sh | sort -u | wc -l)" = 1 ] ||
    fail "the scripts do not agree on which files are the app's"
# A step of restarts/, by its file and tag, as a user who is made for this.
user=e2e-$(date +%s)-$$
step() {
    docker restart --time 0 "$name-proxy" > /dev/null
    docker run --rm --name "$name-tests" --network "$name" --init --ipc host \
        -e BASE_URL=https://first-door:8443 -e TEST_USER="$user" -e TEST_PASSWORD=E2e-first-password \
        -v "$state:/state" "$e2e" npx playwright test -c restarts.config.ts "$1" --grep "@$2\\b"
}
containers=(--app "$app_container" --keycloak "$name-keycloak" --postgres "$name-postgres")
restore() {
    hosting/restore.sh "${containers[@]}" "$@" < /dev/null
}
# Must be refused, with this message, and leave the app running.
not_restored() {
    local message=$1
    shift
    if restore "$@" > "$state/refused" 2>&1; then
        fail "restored, expected: $message"
    fi
    cat "$state/refused"
    grep -qF "$message" "$state/refused" || fail "no message: $message"
    [ "$(docker inspect --format '{{.State.Running}}' "$app_container")" = true ] || fail "the app is stopped"
}
step keycloak register
step backup before-backup
saved=$(hosting/backup.sh "${containers[@]}" "$state/backups" < /dev/null) && saved=${saved#Saved } ||
    fail "no backup"
[ "$(stat -c %a "$saved")" = 700 ] || fail "others can read the backup"
[ "$(stat -c %a "$saved/settings.txt")" = 600 ] || fail "others can read the settings"
grep -qF "DB_PASSWORD=$database_password" "$saved/settings.txt" || fail "the settings are not saved"
# While a restore runs, or after one that failed half way, there is nothing whole to save.
database -c 'CREATE DATABASE sunquizzed_restoring_sunquizzed'
if hosting/backup.sh "${containers[@]}" "$state/during" < /dev/null > "$state/refused" 2>&1; then
    fail "backed up while a restore was under way"
fi
grep -qF 'a restore is running, or one failed half way' "$state/refused" || fail "$(cat "$state/refused")"
[ -z "$(ls -A "$state/during" 2> /dev/null)" ] || fail "a part of a backup is left"
database -c 'DROP DATABASE sunquizzed_restoring_sunquizzed'

not_restored 'no terminal to ask on' "$saved"
cp -r "$saved" "$state/cut"
truncate -s -100 "$state/cut/media.tar"
not_restored 'was cut short' --yes "$state/cut"
database -c 'ALTER DATABASE keycloak OWNER TO otherapp'
not_restored "the database 'keycloak' belongs to 'otherapp'" --yes "$saved"
database -c 'ALTER DATABASE keycloak OWNER TO keycloak'
docker create --name "$name-once" -v "$name-media:$media" "$app" > /dev/null
not_restored 'is also used by the container' --yes "$saved"
docker rm --volumes "$name-once" > /dev/null
docker exec --detach "$name-postgres" psql -U postgres -d sunquizzed -c 'SELECT pg_sleep(60)'
not_restored 'something else is connected' --yes "$saved"
database -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE 'SELECT pg_sleep%'" > /dev/null

# A sha256sum as BusyBox's, which knows no long options.
mkdir "$state/short"
cat > "$state/short/sha256sum" <<END
#!/bin/sh
case " \$* " in *" --"*) echo "sha256sum: unrecognized option" >&2 && exit 1 ;; esac
exec $(command -v sha256sum) "\$@"
END
chmod +x "$state/short/sha256sum"
cp -r "$saved" "$state/changed"
printf x >> "$state/changed/keycloak.dump"
PATH="$state/short:$PATH" not_restored 'is damaged' --yes "$state/changed"
cp -r "$saved" "$state/half"
sed -i '1s/^.\{32\}//' "$state/half/SHA256SUMS"
not_restored 'is damaged' --yes "$state/half"

# Lose it all, then restore: the files, the quizzes, and Keycloak's whole database.
database -d sunquizzed -c 'DELETE FROM quiz'
docker exec "$app_container" sh -c "rm $media/*.*"
docker stop "$name-keycloak" > /dev/null
database -c 'DROP DATABASE keycloak WITH (FORCE)'
PATH="$state/short:$PATH" restore --yes "$saved" || fail "not restored"
ready
kept_to_itself
[ -z "$(database -c "SELECT datname FROM pg_database WHERE datname LIKE 'sunquizzed_restoring%'")" ] ||
    fail "a backup would still be refused"
step backup restored
[ "$(database -d otherapp -c 'SELECT kept FROM precious')" = 1 ] || fail "the other database was touched"

echo "== A restore beside another app's realm leaves that realm alone"
delete_user() {
    local id
    id=$(kc get users -r "$1" -q "username=$2" -q exact=true --fields id --format csv --noquotes)
    kc delete "users/$id" -r "$1"
}
kc create realms -s realm=otherapp -s enabled=true
kc create users -r otherapp -s username=alice -s enabled=true
# As in a backup from another installation: a secret that is not the app's.
client=$(kc get clients -r sunquizzed -q clientId=sunquizzed --fields id --format csv --noquotes)
kc update "clients/$client" -r sunquizzed -s secret=abcdefghijklmnopqrstuvwxyz0123456789
shared=$(hosting/backup.sh "${containers[@]}" "$state/shared" < /dev/null) && shared=${shared#Saved } ||
    fail "no backup"
# Since the backup: the other app's users changed, and ours is gone. The realm of this installation
# has a Frontend URL.
delete_user otherapp alice
kc create users -r otherapp -s username=bob -s enabled=true
delete_user sunquizzed "$user"
kc update realms/sunquizzed -s attributes.frontendUrl=https://first-door:8443/auth
untouched() {
    [ "$(users otherapp)" = 'bob ' ] || fail "the other realm was changed: $(users otherapp)"
    [ "$(docker inspect --format '{{.State.Running}}' "$app_container")" = true ] || fail "the app is stopped"
}
helpers_gone() {
    [ -z "$(docker ps --all --quiet --filter name=sunquizzed-restore-)" ] || fail "a container is left"
    [ -z "$(database -c "SELECT datname FROM pg_database WHERE datname LIKE 'sunquizzed_restore%'")" ] ||
        fail "a database is left"
}

# Realms that are not where they are looked for are not taken to be absent.
database -d keycloak -c 'CREATE SCHEMA moved' -c 'ALTER TABLE realm SET SCHEMA moved'
not_restored "Keycloak's tables are in the schema 'moved'" --yes "$shared"
database -d keycloak -c 'ALTER TABLE moved.realm SET SCHEMA public' -c 'DROP SCHEMA moved'

# One whose realm cannot be read changes nothing.
cp -r "$shared" "$state/unreadable"
truncate -s -2000 "$state/unreadable/keycloak.dump"
(cd "$state/unreadable" && sha256sum sunquizzed.dump keycloak.dump media.tar > SHA256SUMS)
not_restored 'RESTORE FAILED before any data was changed' --yes "$state/unreadable"
ready
untouched
helpers_gone

restore --yes "$shared" > "$state/restored" 2>&1 || { cat "$state/restored" && fail "not restored"; }
cat "$state/restored"
grep -qF "In Keycloak it replaces only the realm 'sunquizzed'" "$state/restored" ||
    fail "it does not say what it replaces"
ready
untouched
helpers_gone
[ "$(kc get realms/sunquizzed --fields 'attributes(frontendUrl)' --format csv --noquotes)" = \
    https://first-door:8443/auth ] || fail "the Frontend URL is gone"
# The same user id, or their quizzes would not be theirs, and the same password.
step backup restored

restore --all-of-keycloak --yes "$shared" > "$state/restored" 2>&1 ||
    { cat "$state/restored" && fail "not restored"; }
cat "$state/restored"
grep -qF 'It replaces ALL of Keycloak: the other realms (otherapp)' "$state/restored" ||
    fail "it does not say what it replaces"
ready
[ "$(users otherapp)" = 'alice ' ] || fail "Keycloak was not replaced as a whole: $(users otherapp)"

fi # restore

if runs install; then
echo "== If nginx or the backend ends, the container ends with a failure"
for program in java nginx; do
    docker start "$name-app" > /dev/null
    ready
    # The oldest of that name: of nginx the master.
    docker exec "$name-app" bash -c '
        for each in $(ls /proc | grep -E "^[0-9]+$" | sort -n); do
            [ "$(cat /proc/$each/comm 2> /dev/null)" != "$0" ] || { kill -TERM "$each"; exit; }
        done
        exit 1' "$program" || fail "no process $program"
    code=$(timeout 60 docker wait "$name-app")
    echo "without $program: exit status $code"
    [ "$code" != 0 ] || fail "the container ended well without $program"
done

echo "== Without a limit on the memory the heap is fixed, and the version is told"
# With no proxy in front, a PUBLIC_URL without https is fine.
docker run --detach --name "$name-once" --network "$name" --tmpfs /tmp -e PUBLIC_URL=http://tower:8090 \
    "$app" > /dev/null
sleep 2
log=$(docker logs "$name-once" 2>&1)
docker rm --force "$name-once" > /dev/null
grep -q '^Java heap: -Xmx512m$' <<< "$log" || fail "no fixed heap: $log"
docker run --rm --name "$name-once" "$app" version
fi # install

if runs google; then
echo "== Login with Google, with a realm of the same Keycloak as Google"
client_id=hosting-test.apps.example
google_secret=GOCSPX-hosting-test_secret
google=(-e GOOGLE_CLIENT_ID="$client_id" -e GOOGLE_CLIENT_SECRET="$google_secret")
public=https://first-door:8443

refuses 'ERROR: set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET' -e GOOGLE_CLIENT_ID="$client_id" "$app"
refuses 'ERROR: the login with Google needs PUBLIC_URL' "${google[@]}" -e PUBLIC_URL=http://tower:8090 "$app"
refuses 'ERROR: the login with Google needs PUBLIC_URL' "${google[@]}" "$app" keycloak-update

docker rm --force "$name-app" "$name-proxy" > /dev/null
start_app "${google[@]}"
docker run --detach --name "$name-proxy" --network "container:$name-app" "$proxy" > /dev/null
ready
# The part before this one, if it ran, left the realm a secret that is not the app's.
client=$(kc get clients -r sunquizzed -q clientId=sunquizzed --fields id --format csv --noquotes)
kc update "clients/$client" -r sunquizzed -s "secret=$secret"

update() {
    docker run --rm --name "$name-once" -e PUBLIC_URL="$public" "$@" "$app" keycloak-update |
        docker exec -i "$name-keycloak" bash
}
# All that "keycloak-update" makes for Google.
google_settings() {
    local account id
    account=$(kc get clients -r sunquizzed -q clientId=account --fields id --format csv --noquotes)
    id=$(kc get clients -r sunquizzed -q clientId=sunquizzed --fields id --format csv --noquotes)
    kc get identity-provider/instances -r sunquizzed
    kc get identity-provider/instances/google/mappers -r sunquizzed
    kc get authentication/flows/first%20broker%20login/executions -r sunquizzed
    kc get "clients/$id/scope-mappings/clients/$account" -r sunquizzed --fields name
    kc get authentication/required-actions/idp_link/config -r sunquizzed
}
kc create realms -s realm=standin -s enabled=true -s sslRequired=none > /dev/null 2>&1
untouched_realm=$(kc get realms/standin)
made=$(update "${google[@]}") || fail "keycloak-update with Google"
grep -qxF "$public/auth/realms/sunquizzed/broker/google/endpoint" <<< "$made" || fail "no redirect URI: $made"
first=$(google_settings)
made+=$(update "${google[@]}") || fail "keycloak-update with Google, again"
[ "$(google_settings)" = "$first" ] || fail "the second run changed something"
for each in '"providerId" : "google"' '"defaultScope" : "openid"' '"prompt" : "select_account"' \
    '"trustEmail" : false' '"storeToken" : false' '"disableUserInfo" : "true"' '"syncMode" : "IMPORT"' \
    '"template" : "${CLAIM.none}"' '"name" : "manage-account-links"' \
    '"max_auth_age" : "0"'; do
    grep -qF "$each" <<< "$first" || fail "not set up: $each in $first"
done
[ "$(kc get realms/standin)" = "$untouched_realm" ] &&
    [ "$(kc get identity-provider/instances -r standin)" = '[ ]' ] || fail "another realm was changed"

# Where the app's own hint takes a login: to Google, asking for a number only.
to() {
    docker exec "$name-app" curl -ksS -b /tmp/google-jar -c /tmp/google-jar -o /dev/null -w '%{redirect_url}' "$1"
}
asked=$(to "$(to "$(to "$public/api/login/keycloak")&kc_idp_hint=google")")
for each in https://accounts.google.com/ 'scope=openid&' prompt=select_account "client_id=$client_id"; do
    grep -qF "$each" <<< "$asked&" || fail "Google is not asked for $each: $asked"
done

# The stand-in: a client and users with an address and a name, which the app must not get.
# Like Google, it tells of an address and a name only one who asks for them.
kc create clients -r standin -s 'defaultClientScopes=["basic"]' -s 'optionalClientScopes=["email","profile"]' \
    -s clientId=app -s secret=standin-secret \
    -s "redirectUris=[\"$public/auth/realms/sunquizzed/broker/google/endpoint\"]" > /dev/null 2>&1
for each in one two three four five six seven eight; do
    kc create users -r standin -s "username=$each" -s enabled=true -s "email=$each@example.com" \
        -s emailVerified=true -s "firstName=$each" -s lastName=Person > /dev/null 2>&1
    kc set-password -r standin --username "$each" --new-password Standin-password
done
# "google" becomes a provider of the kind "oidc" with the same settings and mapper.
mapper=$(kc get identity-provider/instances/google/mappers -r sunquizzed | sed -e 1d -e '$d' -e '/"id" :/d')
kc delete identity-provider/instances/google -r sunquizzed
standin=http://keycloak:8080/auth/realms/standin/protocol/openid-connect
kc create identity-provider/instances -r sunquizzed -s alias=google -s providerId=oidc -s displayName=Google \
    -s trustEmail=false -s storeToken=false -s 'config.defaultScope=openid' -s 'config.prompt=select_account' \
    -s config.syncMode=IMPORT -s config.disableUserInfo=true -s config.clientId=app \
    -s config.clientSecret=standin-secret -s config.clientAuthMethod=client_secret_post \
    -s "config.authorizationUrl=$standin/auth" -s "config.tokenUrl=$standin/token" > /dev/null 2>&1
echo "{$mapper}" | docker exec -i "$name-keycloak" /opt/keycloak/bin/kcadm.sh create \
    identity-provider/instances/google/mappers -r sunquizzed -f - --no-config \
    --server http://127.0.0.1:8080/auth --realm master --user admin --password hosting-test-keycloak > /dev/null 2>&1

tests -c hosting.config.ts --grep @google

# Gone again: switched off, and the links are kept.
links() {
    local id
    for id in $(kc get users -r sunquizzed --fields id --format csv --noquotes); do
        kc get "users/$id/federated-identity" -r sunquizzed --fields identityProvider --format csv --noquotes
    done | grep -cx google || true
}
linked=$(links)
[ "$linked" -ge 2 ] || fail "no links after the tests: $linked"
made+=$(update) || fail "keycloak-update without Google"
off=$(kc get identity-provider/instances/google -r sunquizzed)
grep -qF '"enabled" : false' <<< "$off" || fail "Google is still on: $off"
[ "$(links)" = "$linked" ] || fail "the links are gone"

for container in "$name-app" "$name-keycloak"; do
    if grep -qF "$google_secret" <<< "$made$(docker logs "$container" 2>&1)"; then
        fail "Google's secret is in a log ($container)"
    fi
done
fi # google
