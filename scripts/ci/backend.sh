#!/usr/bin/env bash
# Job "backend" of ci.yml: the command in backend/README.md, with the Maven repository kept.
# With --cache-only, it fills the repository without running the tests.
set -euo pipefail
cd "$(dirname "$0")/../../backend"

name=${COMPOSE_PROJECT_NAME:-ci-$$}-maven
skip=
[ "${1:-}" != --cache-only ] || skip=-DskipTests

trap 'docker rm --force "$name" > /dev/null 2>&1 || true' EXIT
trap 'exit 1' INT TERM

mkdir -p "$HOME/.m2"
docker run --rm --init --name "$name" --network host --user "$(id -u):$(id -g)" \
    --group-add "$(stat -c %g /var/run/docker.sock)" \
    -v /var/run/docker.sock:/var/run/docker.sock -v "$PWD:/build" -w /build \
    -v "$HOME/.m2:/tmp/m2" -e HOME=/tmp -e MAVEN_USER_HOME=/tmp/m2 \
    eclipse-temurin:25.0.5.1_2-jdk-noble \
    ./mvnw -B -ntp -Dmaven.repo.local=/tmp/m2/repository ${skip:+"$skip"} verify
