#!/bin/sh
# Tests who may register, resetting a password, backup and restore, changing secrets, what a failed start leaves
# running and running without Keycloak, in its own Compose project, which is removed afterwards.
# Arguments are passed to "docker compose up", such as --no-build.
set -eu

cd "$(dirname "$0")/.."
project=${COMPOSE_PROJECT_NAME:-sunquizzed}-keycloak-test
state=$(mktemp -d)
chmod 777 "$state"

# Set to add one more compose file.
override=
compose() {
    # shellcheck disable=SC2086 # "-f <file>", or nothing.
    docker compose -p "$project" -f compose.yaml -f e2e/compose.keycloak.yaml $override --profile e2e "$@"
}

clean_up() {
    status=$?
    [ "$status" -eq 0 ] || compose logs --no-color backend frontend db-setup keycloak
    docker rm --force --volumes "$project-other" > /dev/null 2>&1 || true
    compose down --volumes
    rm -rf "$state"
    exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

fail() {
    echo "FAILED: $*" >&2
    exit 1
}

# A step of restarts/keycloak.spec.ts, by its tag.
step() {
    compose run --rm -v "$state:/state" -e TEST_USER="$user" -e TEMPORARY_PASSWORD="${temporary:-}" \
        e2e npx playwright test -c restarts.config.ts --grep "@$1\\b(?!-)"
}

# Without service names, "up" would also start the tests.
up() {
    compose up --detach --wait --wait-timeout 180 "$@" backend frontend keycloak
}

# Keycloak alone, for a start that it must refuse, and what it must say.
refused() {
    message=$1
    shift
    if compose up --detach --wait --wait-timeout 180 --no-deps "$@" keycloak; then
        fail "Keycloak started, expected: $message"
    fi
    compose logs keycloak | grep -F "$message" || fail "no message: $message"
    if compose logs keycloak | grep -q 'Keycloak is ready for the app'; then
        fail "called ready: $message"
    fi
}

# A port that the system picks, on this machine only, and nothing from an .env file.
export FRONTEND_PORT=127.0.0.1:0 PUBLIC_URL= TRUSTED_PROXY=
export KEYCLOAK_ADMIN_PASSWORD= KEYCLOAK_OLD_ADMIN_PASSWORD= KEYCLOAK_CLIENT_SECRET=
export GOOGLE_CLIENT_ID= GOOGLE_CLIENT_SECRET=
# An existing installation may have any database password: nothing here may need it changed.
export DB_PASSWORD=' db $$ ${x} \ "quoted" ' KEYCLOAK_DB_PASSWORD=
# The administrator, whose password reaches the backend as it is written.
export ADMIN_USERNAME=keycloak-test-admin ADMIN_PASSWORD=' admin $$ ${x} \ "quoted" password '
user=e2e-$(date +%s)-$$

compose build e2e
# Build once, here. A later "up" that missed the build cache would restart the backend with a new
# image, and it would forget the logins that the steps below count on.
case " $* " in
    *' --no-build '*) ;;
    *)
        compose build backend frontend keycloak
        set -- "$@" --no-build
        ;;
esac

echo "== db-setup fails"
printf 'services:\n  db-setup:\n    environment:\n      PGDATABASE: no_such_database\n' > "$state/fails.yaml"
override="-f $state/fails.yaml"
if up "$@"; then
    fail "the stack started although db-setup could not do its work"
fi
# Before anything else is started: that "up" must have got as far as the frontend.
[ -n "$(compose ps --quiet --status running frontend)" ] || fail "the frontend was not started"
compose logs db-setup | grep -F 'ERROR: db-setup could not' || fail "no message"
compose up --detach --wait --wait-timeout 180 "$@" backend frontend
[ -z "$(compose ps --quiet --status running keycloak)" ] || fail "Keycloak runs"
step down-from-start
override=

up "$@"
# A volume of db-setup would be left behind at every "down".
db_setup=$(compose ps --all --quiet db-setup)
[ -z "$(docker inspect --format '{{range .Mounts}}{{.Destination}}{{end}}' "$db_setup")" ] ||
    fail "db-setup has a volume"
step register

echo "== Reset the password"
reply=$(compose exec -T keycloak reset-password "$user")
temporary=${reply##* }
step reset
if compose exec -T keycloak reset-password nobody-of-that-name; then
    fail "reset-password succeeded for an unknown user"
fi

echo "== Back up, and restore into an empty copy"
step before-backup
export COMPOSE_FILE=compose.yaml:e2e/compose.keycloak.yaml
backup() {
    scripts/backup.sh -p "$project" "$state/backups" < /dev/null
}
restore() {
    scripts/restore.sh -p "$project" --no-build "$@" < /dev/null
}
saved=$(backup) && saved=${saved#Saved } || fail "no backup"
[ "$(stat -c %a "$saved")" = 700 ] || fail "others can read the backup"
[ "$(stat -c %a "$saved/keycloak.dump")" = 600 ] || fail "others can read the backup"
if restore "$saved"; then
    fail "restored without asking"
fi
cp -r "$saved" "$state/cut"
truncate -s -100 "$state/cut/media.tar"
if restore --yes "$state/cut"; then
    fail "restored a backup that was cut short"
fi
# A stopped container of another project has as its media folder what a link leads to.
mkdir "$state/live"
chmod 777 "$state/live"
later=$state/live/00000000-0000-0000-0000-000000000000.jpg
echo "uploaded since the backup" > "$later"
ln -s live "$state/link"
docker create --name "$project-other" --label "com.docker.compose.project=$project-other" \
    -v "$state/live:/var/lib/sunquizzed/media" \
    "$(docker inspect --format '{{.Image}}' "$(compose ps --quiet backend)")" > /dev/null
if MEDIA_FOLDER=$state/link/ restore --yes "$saved" > "$state/refused" 2>&1; then
    fail "restored into the media folder of another project"
fi
cat "$state/refused"
grep -qF "is used by the Compose project '$project-other'" "$state/refused" || fail "refused for another reason"
[ -f "$later" ] || fail "the other project's file is gone"
[ -n "$(compose ps --quiet --status running backend)" ] || fail "the app was stopped"
docker rm --volumes "$project-other" > /dev/null
compose down --volumes
restore --yes "$saved" || fail "not restored"
step restored
unset COMPOSE_FILE

echo "== Change the client secret and the administrator password"
export KEYCLOAK_ADMIN_PASSWORD='changed "admin" \ $password' KEYCLOAK_CLIENT_SECRET='changed "client" \ $secret'
up "$@"
compose logs keycloak | grep -q 'The administrator password is now' || fail "password not changed"
step secrets
echo "== A login that the backend forgot while it was under way"
step before-restart
compose restart backend
up "$@"
# nginx may still hold a late "no such host" from the time without the backend, and answer 502 after it
# has answered well. A new nginx holds none.
compose restart frontend
up "$@"
step after-restart
# A test that asks for the backend to be killed in the middle of its game, by its tag. The further
# arguments are passed to "docker compose up".
killed_during() {
    tag=$1
    shift
    compose run --rm -T -v "$state:/state" e2e \
        npx playwright test -c restarts.config.ts --grep "@$tag" &
    job=$!
    while [ ! -e "$state/restart" ] && kill -0 "$job" 2> /dev/null; do
        sleep 0.2
    done
    if [ -e "$state/restart" ]; then
        compose kill backend
        up "$@"
        rm -f "$state/restart"
    fi
    wait "$job"
}
echo "== A game goes on after the backend was killed"
killed_during saved-game "$@"
killed_during pages-restart "$@"
# Logged in here, while Keycloak answers, and the backend is not restarted from here on.
step host

echo "== Who may register"
step gate

compose exec -T keycloak reset-password "$user" > /dev/null || fail "reset with the new password"

admin=$KEYCLOAK_ADMIN_PASSWORD secret=$KEYCLOAK_CLIENT_SECRET

# The provider "google" as Keycloak has it, or nothing.
google() {
    compose exec -T keycloak bash -c '. /usr/local/bin/kc-admin && login "$KC_BOOTSTRAP_ADMIN_PASSWORD" > /dev/null 2>&1 &&
        kc get identity-provider/instances -r sunquizzed'
}
echo "== Login with Google is set up at the start, and switched off without its variables"
[ "$(google)" = '[ ]' ] || fail "there is a provider without the variables: $(google)"
GOOGLE_CLIENT_ID=keycloak-test.apps.example GOOGLE_CLIENT_SECRET=GOCSPX-keycloak-test_secret
# Twice: the second start finds it there.
for start in first second; do
    compose up --detach --wait --wait-timeout 180 --no-deps --force-recreate keycloak
    made=$(google)
    echo "$made" | grep -qF '"enabled" : true' && echo "$made" | grep -qF "\"$GOOGLE_CLIENT_ID\"" ||
        fail "not set up at the $start start: $made"
done
if compose logs keycloak | grep -qF "$GOOGLE_CLIENT_SECRET"; then
    fail "Google's secret is in Keycloak's log"
fi
GOOGLE_CLIENT_ID='' GOOGLE_CLIENT_SECRET=''
compose up --detach --wait --wait-timeout 180 --no-deps keycloak
google | grep -qF '"enabled" : false' || fail "Google is still on: $(google)"

echo "== A client secret that Keycloak cannot store stops it"
# Longer than the column that holds it.
KEYCLOAK_CLIENT_SECRET=$(printf '%0300d' 0)
refused 'ERROR: Keycloak could not be configured: setting the client secret failed' "$@"

echo "== Passwords that Keycloak would rewrite are refused"
KEYCLOAK_CLIENT_SECRET=$secret
for password in 'x$$y' 'x${HOME}y' 'x\$y' ' leading space'; do
    KEYCLOAK_ADMIN_PASSWORD=$password
    refused 'ERROR: KEYCLOAK_ADMIN_PASSWORD cannot be used' "$@"
done
KEYCLOAK_ADMIN_PASSWORD=$admin KEYCLOAK_CLIENT_SECRET='x$$y'
refused 'ERROR: KEYCLOAK_CLIENT_SECRET cannot be used' "$@"
KEYCLOAK_CLIENT_SECRET=$secret

echo "== A wrong administrator password is refused"
export KEYCLOAK_ADMIN_PASSWORD=not-the-password
if up "$@"; then
    fail "the stack started with a wrong administrator password"
fi
compose logs keycloak | grep 'ERROR: KEYCLOAK_ADMIN_PASSWORD' || fail "no message"
[ -z "$(compose ps --quiet --status running keycloak)" ] || fail "Keycloak still runs"

echo "== Without Keycloak"
step down
# A game from start to end, with guests and the host who was logged in before.
compose run --rm -v "$state:/state" -e HOST_STATE=/state/host.json e2e npx playwright test full-game.spec.ts
