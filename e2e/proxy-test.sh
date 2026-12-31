#!/bin/sh
# Tests the stack behind an HTTPS proxy, in its own Compose project, which is removed afterwards.
# Arguments are passed to "docker compose up", such as --no-build.
set -eu

cd "$(dirname "$0")/.."
project=${COMPOSE_PROJECT_NAME:-sunquizzed}-proxy-test

# Never a folder that a .env file names: the tests upload files.
export MEDIA_FOLDER=media MEDIA_IMAGE_MB= MEDIA_SOUND_MB= MEDIA_VIDEO_MB= MEDIA_TOTAL_GB= MEDIA_USER_GB=

# Of its own: with the https PUBLIC_URL below, the app refuses the development ones.
export DB_PASSWORD=proxy-test-db KEYCLOAK_DB_PASSWORD= KEYCLOAK_ADMIN_PASSWORD=proxy-test-admin \
    KEYCLOAK_OLD_ADMIN_PASSWORD= KEYCLOAK_CLIENT_SECRET=proxy-test-client
export ADMIN_USERNAME=proxy-test ADMIN_PASSWORD=proxy-test-administrator

compose() {
    docker compose -p "$project" -f compose.yaml -f e2e/compose.proxy.yaml --profile e2e "$@"
}

clean_up() {
    status=$?
    [ "$status" -eq 0 ] || compose logs --no-color
    compose down --volumes
    exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

# As the administrator, from inside the frontend's container, over the plain port.
open_registration() {
    # shellcheck disable=SC2016 # Expanded in the container.
    compose exec -T -e ADMIN_USERNAME -e ADMIN_PASSWORD frontend sh -euc '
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
}

compose build e2e https-proxy

# TRUSTED_PROXY and PUBLIC_URL reach the containers through compose.yaml.
for trusted in false true; do
    if [ "$trusted" = true ]; then
        export TRUSTED_PROXY=127.0.0.1 PUBLIC_URL=
    else
        export TRUSTED_PROXY= PUBLIC_URL=https://quiz.example.test
    fi
    export PROXY_TEST_TRUSTED="$trusted"
    echo "== TRUSTED_PROXY='$TRUSTED_PROXY' PUBLIC_URL='$PUBLIC_URL'"
    # A new backend also forgets the wrong PINs of the round before.
    compose up --detach --wait --wait-timeout 180 --force-recreate "$@" \
        backend frontend keycloak https-proxy
    # With an https PUBLIC_URL registration is closed until the administrator opens it, and the
    # tests register users.
    [ "$trusted" = true ] || open_registration
    compose run --rm e2e
done

# Then without that proxy, but with an nginx that does not pass on the upgrade of the WebSocket.
export TRUSTED_PROXY= PUBLIC_URL=
compose down --volumes
compose() {
    docker compose -p "$project" -f compose.yaml -f e2e/compose.noupgrade.yaml --profile e2e "$@"
}
compose up --detach --wait --wait-timeout 180 "$@" backend frontend keycloak
compose run --rm e2e
