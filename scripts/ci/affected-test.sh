#!/usr/bin/env bash
# Tests affected.sh.
set -euo pipefail
cd "$(dirname "$0")"

failed=0
# The jobs that must run, then the changed paths. EVENT is the event of the workflow.
expect() {
    local wanted=$1 got
    shift
    got=$(printf '%s\n' "$@" | ./affected.sh "${EVENT:-pull_request}" | sed -n 's/=true$//p' | paste -sd ' ')
    if [ "$got" != "$wanted" ]; then
        echo "affected.sh, for $*: expected '$wanted', got '$got'" >&2
        failed=1
    fi
}

stack='images proxy keycloak hosting'
all="backend frontend $stack"

expect '' docs/process.md README.md backend/README.md .claude/agents/lead.md scripts/limits.json
expect 'frontend' frontend/README.md
expect "frontend $stack" frontend/src/theme/README.md
expect "$stack" keycloak/themes/sunquizzed/login/README.md
expect 'backend' backend/src/test/java/sunquizzed/QuizTest.java
expect "backend $stack" backend/src/main/java/sunquizzed/Quiz.java
expect "backend $stack" backend/pom.xml
expect "$all" backend/src/main/resources/db/migration/V26__add_a_type.sql
expect "$all" backend/src/main/resources/ready-quizzes/world-countries.json
expect "$all" backend/src/main/resources/map/countries.json
expect "$all" backend/src/main/resources/flags.json
expect "frontend $stack" frontend/src/app/app.ts
expect 'frontend images' frontend/src/app/quizzes/editor/quiz-editor.ts frontend/src/app/quizzes/types/type-form.ts
expect 'frontend images' frontend/src/app/quizzes/quiz-page.ts
expect "frontend $stack" frontend/src/app/quizzes/editor/quiz-editor.ts frontend/src/app/quizzes/blocks/or-stored.ts
expect "$stack" keycloak/realm.json
expect "$stack" e2e/tests/login.spec.ts
expect "$stack" compose.yaml
expect 'hosting' hosting/Dockerfile .dockerignore
expect '' hosting/README.md
expect "$stack" scripts/backup.sh scripts/restore.sh scripts/stack.sh
expect "$stack" docs/roadmap.md compose.yaml
expect "$all" .github/workflows/ci.yml
expect "$all" scripts/ci/images.sh
expect "$all" scripts/ci-local.sh
expect "$all" some-new-file
# What the workflow says when it cannot tell what changed.
expect "$all" unknown
EVENT=workflow_dispatch expect "$all" unknown
# A push to main runs no job that writes no cache.
EVENT=push expect '' docs/process.md
EVENT=push expect 'backend' backend/src/test/java/sunquizzed/QuizTest.java
EVENT=push expect 'images' compose.yaml
EVENT=push expect 'frontend images' frontend/src/app/app.ts
EVENT=push expect 'backend frontend images' unknown

exit "$failed"
