#!/usr/bin/env bash
# Job "images" of ci.yml: the images, and the browser tests on a stack of the Compose project
# COMPOSE_PROJECT_NAME, which is removed afterwards. With --no-build, the images
# <project>-backend, -frontend and -keycloak must exist already.
#   images.sh [--no-build] [checks | <k>/<n>]
# Without the last argument, all of it. CI runs the parts at the same time: "checks" is all but the
# browser tests, and "1/2" every other file of them, from the first.
set -euo pipefail
cd "$(dirname "$0")/../.."

project=${COMPOSE_PROJECT_NAME:?set it to a name of your own}
# This script removes the data of its project. A person plays with "sunquizzed", the default name in
# a clone, or with "quizgame", the name from before the app was renamed.
if [ "$project" = sunquizzed ] || [ "$project" = quizgame ]; then
    echo "COMPOSE_PROJECT_NAME must not be $project" >&2
    exit 1
fi
build=true
if [ "${1:-}" = --no-build ]; then
    build=
    shift
fi
part=${1:-all}
[[ $part =~ ^(all|checks|[1-9]/[1-9])$ ]] || { echo "usage: images.sh [--no-build] [checks | <k>/<n>]" >&2; exit 2; }
# Whether this run has the checks, and the browser tests.
checks() { [ "$part" = all ] || [ "$part" = checks ]; }
tests() { [ "$part" != checks ]; }

# A port that the system picks, on this machine only, and nothing from an .env file.
export FRONTEND_PORT=127.0.0.1:0 PUBLIC_URL= TRUSTED_PROXY=
export GOOGLE_CLIENT_ID= GOOGLE_CLIENT_SECRET=
export MEDIA_FOLDER=media MEDIA_IMAGE_MB= MEDIA_SOUND_MB= MEDIA_VIDEO_MB= MEDIA_TOTAL_GB= MEDIA_USER_GB=
# No administrator: the stack starts without one.
export ADMIN_USERNAME= ADMIN_PASSWORD=
# JSON lines, which the backend's tests do not try: it is checked below.
export LOG_FORMAT=ecs
# The tests log in from one address more often than nginx otherwise allows.
export COMPOSE_FILE=compose.yaml:e2e/compose.suite.yaml

compose() {
    docker compose -p "$project" "$@"
}

work=$(mktemp -d)
clean_up() {
    status=$?
    [ "$status" -eq 0 ] || compose logs --no-color
    docker rm --force "$project-startup" "$project-backend-stub" "$project-late" > /dev/null 2>&1 || true
    docker network rm "$project-late" > /dev/null 2>&1 || true
    compose --profile e2e down --volumes
    docker image rm "$project-rebuild" > /dev/null 2>&1 || true
    rm -rf "$work"
    exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

if checks; then

# Keycloak's build context cannot reach frontend/, so its image holds copies.
echo "== Keycloak's pages have the theme of the app"
theme=keycloak/themes/sunquizzed/login/resources
diff -r frontend/src/theme "$theme/theme"
cmp frontend/public/favicon.ico "$theme/img/favicon.ico"

fi

[ -z "$build" ] || compose build backend frontend keycloak

if checks; then

echo "== The frontend image ships the licences of its libraries"
docker run --rm --name "$project-startup" --entrypoint grep "$project-frontend" -q '@angular/core' \
    /usr/share/nginx/html/3rdpartylicenses.txt

# The frontend image must refuse to start with each of these values.
refuses() {
    local variable=$1 value=$2 output status=0
    output=$(timeout 30 docker run --rm --name "$project-startup" -e "$variable=$value" "$project-frontend" 2>&1) || status=$?
    echo "$output"
    # 124 is the timeout: the container started and kept running.
    if [ "$status" -eq 0 ] || [ "$status" -eq 124 ] || ! grep -q "ERROR: $variable" <<< "$output"; then
        echo "FAILED: $variable=$value: exit status $status, expected a start-up error" >&2
        exit 1
    fi
}
echo "== The frontend image rejects malformed settings"
refuses BACKEND_URL backend:8080
refuses BACKEND_URL http://backend:8080/
refuses TRUSTED_PROXY proxy.example
refuses PUBLIC_URL quiz.example.com
refuses PUBLIC_URL https://.com
refuses PUBLIC_URL https://quiz.example.com/path
refuses MEDIA_VIDEO_MB "15m"

# "compose" with the address and the four secrets; an empty one is the development default.
with_settings() {
    PUBLIC_URL=$1 DB_PASSWORD=$2 KEYCLOAK_DB_PASSWORD=$3 KEYCLOAK_ADMIN_PASSWORD=$4 \
        KEYCLOAK_CLIENT_SECRET=$5 compose "${@:6}" 2>&1
}
# The whole stack must be refused, and the log must name exactly these. Not every version of Compose
# prints in the output of "up" what the hook writes.
refused_settings() {
    local names=$1 output
    shift
    if output=$(with_settings "$@" up --detach --no-build); then
        echo "$output"
        echo "FAILED: started with PUBLIC_URL=$1, expected a refusal naming $names" >&2
        exit 1
    fi
    echo "$output"
    # "up" ends with the hook, while the container still runs: its log may not be complete yet.
    status=$(docker wait "$(compose ps --all --quiet settings-check)")
    [ "$status" -eq 1 ] || { echo "FAILED: settings-check ended with $status" >&2; exit 1; }
    if ! grep -q "Set them in .env: $names\$" <<< "$(compose logs --no-color settings-check 2>&1)"; then
        echo "FAILED: the refusal does not name $names in the log" >&2
        exit 1
    fi
    if [ -n "$(compose ps --quiet --status running frontend backend keycloak db)" ]; then
        echo "FAILED: services run although the settings were refused" >&2
        exit 1
    fi
}
accepted_settings() {
    with_settings "$@" up --detach settings-check || {
        echo "FAILED: refused with PUBLIC_URL=$1" >&2
        exit 1
    }
}
echo "== Login with Google takes both variables and an https PUBLIC_URL"
# The variables of Google, the address, and what the log must say.
refused_google() {
    if GOOGLE_CLIENT_ID=$1 GOOGLE_CLIENT_SECRET=$2 with_settings "$3" own own own own \
        up --detach settings-check; then
        echo "FAILED: started with id '$1', secret '$2' and PUBLIC_URL=$3" >&2
        exit 1
    fi
    docker wait "$(compose ps --all --quiet settings-check)" > /dev/null
    grep -qF "$4" <<< "$(compose logs --no-color settings-check 2>&1)" || {
        echo "FAILED: the refusal does not say: $4" >&2
        exit 1
    }
}
refused_google id "" https://quiz.example.com "set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"
refused_google "" secret https://quiz.example.com "set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET"
refused_google id secret http://tower:8090 "Login with Google needs an https PUBLIC_URL"
refused_google id secret "" "Login with Google needs an https PUBLIC_URL"
GOOGLE_CLIENT_ID=id GOOGLE_CLIENT_SECRET=secret accepted_settings https://quiz.example.com own own own own
GOOGLE_CLIENT_ID= GOOGLE_CLIENT_SECRET=

echo "== With a PUBLIC_URL on the internet and a development password, the app does not start"
all="DB_PASSWORD KEYCLOAK_ADMIN_PASSWORD KEYCLOAK_CLIENT_SECRET"
refused_settings "$all" https://quiz.example.com "" "" "" ""
# Again: a container that was refused once must not count as done.
refused_settings "$all" https://quiz.example.com "" "" "" ""
refused_settings DB_PASSWORD " HTTPS://quiz.example.com" sunquizzed-dev-only own own own
refused_settings KEYCLOAK_DB_PASSWORD https://quiz.example.com own sunquizzed-dev-only own own
refused_settings KEYCLOAK_ADMIN_PASSWORD https://quiz.example.com own "" "" own
refused_settings KEYCLOAK_CLIENT_SECRET https://quiz.example.com own "" own ""
accepted_settings https://quiz.example.com own "" own own
# Over http too, if the address is not one of this machine or of a home network.
refused_settings "$all" http://quiz.example.com "" "" "" ""
refused_settings "$all" http://203.0.113.7:8090 "" "" "" ""
accepted_settings http://192.168.1.20:8090 "" "" "" ""
accepted_settings http://tower:8090 "" "" "" ""
accepted_settings http://[::1]:8090 "" "" "" ""
accepted_settings http://quizbox.local "" "" "" ""
accepted_settings http://localhost:8090 "" "" "" ""

# As "docker start" does, and "docker compose -p <name> start" away from compose.yaml.
echo "== A start that runs no hook does not wait long for the one of settings-check"
check=$(compose ps --all --quiet settings-check)
docker wait "$check" > /dev/null
begin=$SECONDS
docker start "$check" > /dev/null
status=$(docker wait "$check")
took=$((SECONDS - begin))
if [ "$status" -ne 0 ] || [ "$took" -ge 30 ]; then
    echo "FAILED: settings-check ended with $status after $took s" >&2
    exit 1
fi

fi

echo "== The stack"
# --no-build: compose.yaml would otherwise build again what was built above.
compose up --detach --wait --wait-timeout 180 --no-build

if checks; then

echo "== Without ADMIN_USERNAME and ADMIN_PASSWORD there is no administrator"
code=$(compose exec -T frontend curl --silent --output /dev/null --write-out '%{http_code}' \
    http://127.0.0.1:8080/api/admin/overview)
[ "$code" = 404 ] || { echo "FAILED: the administrator's overview answers $code" >&2; exit 1; }

echo "== Who may register is the backend's answer to the browser's cookies, and no other lets anyone in"
# A second frontend, in front of a backend that says one thing once, and writes down what it was asked.
gate() {
    docker run --detach --name "$project-backend-stub" --network "${project}_default" --entrypoint sh \
        "$project-frontend" -c "printf 'HTTP/1.1 $1\r\nContent-Length: 0\r\nConnection: close\r\n\r\n' | nc -l -p 8080" \
        > /dev/null
    docker run --rm --name "$project-startup" --network "${project}_default" \
        -e BACKEND_URL="http://$project-backend-stub:8080" "$project-frontend" sh -c '
            /docker-entrypoint.sh nginx > /dev/null 2>&1
            # nginx looks the name of the backend up after it has started.
            sleep 3
            curl --silent --output /dev/null --write-out "%{http_code} %header{location}\n" \
                --cookie "probe=kept" http://127.0.0.1:8080/auth/realms/sunquizzed/login-actions/registration'
    docker logs "$project-backend-stub"
    docker rm --force "$project-backend-stub" > /dev/null
}
answer=$(gate "403 Forbidden")
grep -q '^302 /?login=closed' <<< "$answer" && grep -q '^GET /api/registration ' <<< "$answer" &&
    grep -q '^Cookie: probe=kept' <<< "$answer" ||
    { echo "$answer"; echo "FAILED: the gate did not ask with the cookie, or did not close" >&2; exit 1; }
answer=$(gate "503 Service Unavailable")
grep -q '^302 /?login=failed' <<< "$answer" && grep -q '^GET /api/registration ' <<< "$answer" ||
    { echo "$answer"; echo "FAILED: the gate lets through although the backend cannot say" >&2; exit 1; }

echo "== A server whose name could not be looked up is soon looked up again"
# As when containers are recreated. On a network without a way out, Docker's DNS answers "Server
# failure" for a name that is not there, and nginx then waits resolver_timeout.
docker network create --internal "$project-late" > /dev/null
docker run --detach --name "$project-late" --network "$project-late" -e BACKEND_URL=http://late:8080 \
    "$project-frontend" > /dev/null
sleep 3
docker run --detach --name "$project-backend-stub" --network "$project-late" --network-alias late \
    --entrypoint sh "$project-frontend" \
    -c "printf 'HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n' | nc -l -p 8080" > /dev/null
# By default nginx would wait 30 s.
timeout 10 sh -c "until docker exec $project-late curl --silent --fail --output /dev/null \
    http://127.0.0.1:8080/api/info; do sleep 1; done" || answered=no
logs=$(docker logs "$project-late" 2>&1)
if [ "${answered:-}" = no ] || ! grep -q 'late could not be resolved (2: Server failure)' <<< "$logs"; then
    echo "$logs"
    echo "FAILED: no answer within 10 s of the server's start, or no failed lookup before it" >&2
    exit 1
fi
docker rm --force "$project-late" "$project-backend-stub" > /dev/null
docker network rm "$project-late" > /dev/null

echo "== The backend's memory does not grow with the processors"
# Without it glibc makes up to eight pools for each, and the backend grows to its limit under load.
compose exec -T backend grep -qz '^MALLOC_ARENA_MAX=2$' /proc/1/environ ||
    { echo "FAILED: the backend runs without MALLOC_ARENA_MAX=2" >&2; exit 1; }

echo "== Browsers keep the build's files, whose names change with their content"
files=$(compose exec -T frontend sh -c 'cd /usr/share/nginx/html && ls -- *.js *.css')
grep -q '^chunk-' <<< "$files" || { echo "FAILED: the build has no chunk-*.js" >&2; exit 1; }
for file in $files; do
    headers=$(compose exec -T frontend curl --silent --head "http://127.0.0.1:8080/$file")
    grep -qi '^Cache-Control: public, max-age=31536000, immutable' <<< "$headers" ||
        { echo "$headers"; echo "FAILED: /$file is not cached for long" >&2; exit 1; }
done
headers=$(compose exec -T frontend curl --silent --head http://127.0.0.1:8080/)
grep -qi '^Cache-Control: no-cache' <<< "$headers" ||
    { echo "$headers"; echo "FAILED: the start page may be kept by the browser" >&2; exit 1; }

echo "== nginx keeps its connections to the backend, so that a flood does not use up the ports"
# A new connection for each request would leave one behind in TIME_WAIT for each.
codes=$(compose exec -T frontend curl --silent --parallel --parallel-max 64 --output /dev/null \
    --write-out '%{http_code}\n' 'http://127.0.0.1:8080/api/info?[1-3000]')
[ "$(grep -c '^200$' <<< "$codes")" -eq 3000 ] || { echo "FAILED: not every request got 200" >&2; exit 1; }
left=$(compose exec -T frontend netstat -tn | awk '$5 !~ /^127\./ && $5 ~ /:8080$/ && $6 == "TIME_WAIT"' | wc -l)
if [ "$left" -ge 500 ]; then
    echo "FAILED: $left closed connections to the backend after 3000 requests" >&2
    exit 1
fi

fi

if tests; then

echo "== Browser tests"
# By turns rather than "--shard", which cuts the list in two: the long games are early in it, and
# one half took more than twice as long as the other.
only=()
if [ "$part" != all ]; then
    mapfile -t files < <(cd e2e && printf '%s\n' tests/*.spec.ts | LC_ALL=C sort |
        awk -v k="${part%/*}" -v n="${part#*/}" '(NR - 1) % n == k - 1')
    [ "${#files[@]}" -gt 0 ] || { echo "FAILED: no test file for part $part" >&2; exit 1; }
    only=(npx playwright test "${files[@]}")
fi
# The command in e2e/README.md. The default builder, so that the image is not copied from
# another builder into Docker.
BUILDX_BUILDER=default compose run --rm --build e2e "${only[@]}"

echo "== The frontend's log has no query strings, which hold the codes of logins"
logs=$(compose logs --no-color frontend 2>&1)
if ! grep -q '"GET /api/logged-in HTTP' <<< "$logs" || grep -q '/api/logged-in?' <<< "$logs"; then
    echo "FAILED: a login is missing from the log, or is there with its query string" >&2
    exit 1
fi

echo "== With LOG_FORMAT the backend logs JSON lines"
logs=$(compose logs --no-color --no-log-prefix backend 2>&1)
if ! grep -q '^{.*"message":"Game [0-9a-f-]* started with' <<< "$logs" || grep -v '^{' <<< "$logs"; then
    echo "FAILED: the backend's log lines above are not JSON, or no started game is in it" >&2
    exit 1
fi

fi

checks || exit 0

echo "== A backend that runs out of memory is started again"
compose -f compose.yaml -f e2e/compose.memory.yaml up --detach --wait --wait-timeout 180 --no-build backend
# Healthy before nginx has looked up the address of the new container: it does so every 2 s.
compose exec -T frontend curl --silent --fail --output /dev/null --retry 10 --retry-delay 1 \
    --retry-all-errors http://127.0.0.1:8080/api/info
BUILDX_BUILDER=default compose run --rm --build --no-deps e2e npx playwright test -c memory.config.ts
backend=$(compose ps --quiet backend)
restarts=$(docker inspect --format '{{.RestartCount}}' "$backend")
# Read in full first: "grep -q" at the end of a pipe would break it at the first match.
logs=$(docker logs "$backend" 2>&1)
if ! grep -q 'java.lang.OutOfMemoryError' <<< "$logs" || [ "$restarts" -lt 1 ]; then
    echo "FAILED: the backend did not end for lack of memory, or was not started again" >&2
    exit 1
fi

echo "== A change to a backend test does not rebuild the application"
# In a copy: the checkout is not changed.
tar -C backend --exclude=./target -cf - . | tar -C "$work" -xf -
# BuildKit if it is installed. Maven prints BUILD SUCCESS when it runs, and a cached step does not.
build() {
    if docker buildx version > /dev/null 2>&1; then
        BUILDKIT_PROGRESS=plain docker buildx build -t "$project-rebuild" "$work"
    else
        docker build -t "$project-rebuild" "$work"
    fi
}
# The first build is needed: what the images were built from is not always reused here.
build
# Without BuildKit, another build on the machine can make a step miss the cache once. Each try has a
# new change, so a Dockerfile that copies the tests fails them all.
test_file=$(find "$work/src/test" -name '*.java' | sort | sed -n 1p)
for try in 1 2 3; do
    echo "// changed $project $try" >> "$test_file"
    build 2>&1 | tee "$work/rebuild.log"
    grep -q 'BUILD SUCCESS' "$work/rebuild.log" || exit 0
done
echo 'FAILED: Maven ran again although only a test changed' >&2
exit 1
