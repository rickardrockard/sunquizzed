#!/usr/bin/env bash
# Runs jobs of .github/workflows/ci.yml on this machine, at the same time: all of them, those named,
# or with --affected those that the change against main can affect.
#   scripts/ci-local.sh [--affected | [check] [backend] [frontend] [images] [proxy] [keycloak]
#                       [hosting]]
# Every run has Compose projects and images of its own, and removes them, so runs in different
# checkouts can go on side by side.
set -uo pipefail
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

all=(check backend frontend images proxy keycloak hosting)
jobs=("$@")
[ $# -gt 0 ] || jobs=("${all[@]}")
if [ "$*" = --affected ]; then
    base=$(git merge-base HEAD origin/main 2> /dev/null || git merge-base HEAD main) || exit 1
    changed=$(git diff --no-renames --name-only "$base" && git ls-files --others --exclude-standard) || exit 1
    jobs=(check)
    # An empty list would be read as one path that is not listed, which affects every job.
    [ -z "$changed" ] ||
        mapfile -t -O 1 jobs < <(scripts/ci/affected.sh <<< "$changed" | sed -n 's/=true$//p')
fi
for job in "${jobs[@]}"; do
    if [[ " ${all[*]} " != *" $job "* ]]; then
        echo "Unknown job '$job'. The jobs are: ${all[*]}" >&2
        exit 2
    fi
done

# Also for the scripts of the jobs, which name their projects after it. Never a person's own.
export COMPOSE_PROJECT_NAME="sqci-$$"
logs=$(mktemp -d)
failed=0
# The jobs that run, by process id.
declare -A running started

# The jobs remove their containers and volumes themselves. This is for one that was interrupted
# while it did.
remove_leftovers() {
    local project label ids
    for project in "$COMPOSE_PROJECT_NAME"{,-proxy-test,-keycloak-test}; do
        label="label=com.docker.compose.project=$project"
        ids=$(docker ps --all --quiet --filter "$label")
        # shellcheck disable=SC2086 # One id per line, here and below.
        [ -z "$ids" ] || docker rm --force --volumes $ids > /dev/null
        ids=$(docker volume ls --quiet --filter "$label")
        # shellcheck disable=SC2086
        [ -z "$ids" ] || docker volume rm $ids > /dev/null
        ids=$(docker network ls --quiet --filter "$label")
        # shellcheck disable=SC2086
        [ -z "$ids" ] || docker network rm $ids > /dev/null
    done
    ids=$(docker ps --all --quiet --filter "name=^$COMPOSE_PROJECT_NAME-(maven|node|startup)\$")
    # shellcheck disable=SC2086
    [ -z "$ids" ] || docker rm --force $ids > /dev/null
    # What e2e/hosting-test.sh makes without Compose.
    project=$COMPOSE_PROJECT_NAME-hosting-test
    ids=$(docker ps --all --quiet --filter "name=^$project-")
    # shellcheck disable=SC2086
    [ -z "$ids" ] || docker rm --force --volumes $ids > /dev/null
    docker volume rm "$project-media" > /dev/null 2>&1
    docker network rm "$project" > /dev/null 2>&1
}

clean_up() {
    local images
    # The images are removed here, not by the jobs.
    images=$(docker image ls --format '{{.Repository}}:{{.Tag}}' --filter "reference=$COMPOSE_PROJECT_NAME-*")
    # shellcheck disable=SC2086 # One name per line.
    [ -z "$images" ] || docker image rm $images > /dev/null
    [ "$failed" -ne 0 ] || rm -rf "$logs"
}

interrupted() {
    local pid
    # A second Ctrl-C must not stop the cleaning up.
    trap '' INT TERM HUP
    failed=1
    # The whole process group of each job: a shell runs its trap only when its command ends.
    for pid in "${!running[@]}"; do
        kill -TERM -- "-$pid" 2> /dev/null
    done
    wait
    remove_leftovers
    exit "$1"
}
trap clean_up EXIT
trap 'interrupted 130' INT
trap 'interrupted 143' TERM
trap 'interrupted 129' HUP

# A process group for each job, which Ctrl-C does not reach: interrupted() ends them.
set -m

took() {
    printf '%2dm %02ds' $(($1 / 60)) $(($1 % 60))
}

# The images of the jobs that start the app, built once: without BuildKit, builds of the same
# image at the same time fail. A second try, for when another run removes a cached image meanwhile.
build() {
    local image
    local compose=(docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f e2e/compose.proxy.yaml --profile e2e)
    "${compose[@]}" build backend frontend keycloak e2e https-proxy ||
        "${compose[@]}" build backend frontend keycloak e2e https-proxy || return 1
    # The names under which the scripts of proxy and keycloak look for them.
    for image in backend frontend keycloak e2e; do
        docker tag "$COMPOSE_PROJECT_NAME-$image" "$COMPOSE_PROJECT_NAME-proxy-test-$image" &&
            docker tag "$COMPOSE_PROJECT_NAME-$image" "$COMPOSE_PROJECT_NAME-keycloak-test-$image" || return 1
    done
    docker tag "$COMPOSE_PROJECT_NAME-https-proxy" "$COMPOSE_PROJECT_NAME-proxy-test-https-proxy" &&
        docker tag "$COMPOSE_PROJECT_NAME-https-proxy" "$COMPOSE_PROJECT_NAME-hosting-test-https-proxy" &&
        docker tag "$COMPOSE_PROJECT_NAME-e2e" "$COMPOSE_PROJECT_NAME-hosting-test-e2e" &&
        docker build -f hosting/Dockerfile -t "$COMPOSE_PROJECT_NAME-hosting-test-app" .
}

# The two steps of the job "hosting" that run something.
hosting() {
    scripts/ci/image_licenses.py "$COMPOSE_PROJECT_NAME-hosting-test-app" && e2e/hosting-test.sh --no-build
}

start() {
    local command
    case $1 in
        build) command=(build) ;;
        images) command=(scripts/ci/images.sh --no-build) ;;
        proxy | keycloak) command=("e2e/$1-test.sh" --no-build) ;;
        hosting) command=(hosting) ;;
        *) command=("scripts/ci/$1.sh") ;;
    esac
    # No terminal to read from: a job in the background would be stopped.
    "${command[@]}" < /dev/null > "$logs/$1.log" 2>&1 &
    running[$!]=$1
    started[$!]=$SECONDS
}

echo "$(git rev-parse --short HEAD)$([ -z "$(git status --porcelain)" ] || echo ' with uncommitted changes'), project $COMPOSE_PROJECT_NAME"
echo "Running: ${jobs[*]}"
begin=$SECONDS
# Those that wait for the images.
waiting=()
for job in "${jobs[@]}"; do
    case $job in
        images | proxy | keycloak | hosting) waiting+=("$job") ;;
        *) start "$job" ;;
    esac
done
[ ${#waiting[@]} -eq 0 ] || start build

# In the order in which they end.
while [ "${#running[@]}" -gt 0 ]; do
    if wait -n -p pid; then
        result=passed
    else
        result=FAILED
        failed=1
    fi
    job=${running[$pid]}
    printf '%-8s  %-6s  %s\n' "$job" "$result" "$(took $((SECONDS - started[$pid])))"
    unset "running[$pid]"
    [ "$job" = build ] || continue
    for job in "${waiting[@]}"; do
        if [ "$result" = passed ]; then
            start "$job"
        else
            printf '%-8s  %-6s\n' "$job" "not run"
        fi
    done
done
printf '%-8s  %-6s  %s\n' total "$([ "$failed" -eq 0 ] && echo passed || echo FAILED)" "$(took $((SECONDS - begin)))"

[ "$failed" -eq 0 ] || echo "Logs: $logs"
exit "$failed"
