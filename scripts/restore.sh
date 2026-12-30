#!/usr/bin/env bash
# Replaces the databases and media files of the app with those of a backup made by backup.sh, then
# starts it. Also for a new, empty copy. Asks first; --yes answers for where there is no terminal.
#   scripts/restore.sh [-p <project>] [--yes] [--no-build] <backup folder>
# --no-build uses the images that exist.
set -euo pipefail
repo=$(dirname "$(readlink -f "$0")")/..
# shellcheck source=stack.sh
. "$repo/scripts/stack.sh"

usage='usage: scripts/restore.sh [-p <project>] [--yes] [--no-build] <backup folder>'
yes='' build=()
while [[ ${1:-} == -* ]]; do
    case $1 in
        -p) project_args=(-p "${2:?$usage}") && shift ;;
        --yes) yes=true ;;
        --no-build) build=(--no-build) ;;
        *) die "$usage" ;;
    esac
    shift
done
[ $# -eq 1 ] || die "$usage"
[ -d "$1" ] || die "there is no folder $1"
backup=$(cd "$1" && pwd)
cd "$repo"

# Before anything is touched: is this a whole backup?
whole() {
    [[ $backup != *.partial ]] && cd "$backup" && [ -f SHA256SUMS ] &&
        [ "$(sed 's/^[0-9a-f]*  //' SHA256SUMS | LC_ALL=C sort | tr '\n' ' ')" = 'keycloak.dump media.tar sunquizzed.dump ' ] &&
        sha256sum --check --strict --quiet SHA256SUMS
}
echo "Checking the backup..."
(whole) || die "refused: $backup was cut short, is damaged or is not a backup. Nothing was changed. Try another backup."

project=$(project_name)
# A second copy that is run from the app's own folder reads its .env, and MEDIA_FOLDER with it.
folder=$(media_source)
[ -n "$folder" ] || die "cannot tell where the media folder of '$project' is. Nothing was changed."
if [[ $folder == /* ]]; then
    other=$(other_user_of "$project" "$folder")
    [ -z "$other" ] || die "refused: the media folder $folder is used by the Compose project '$other'," \
        "and a restore into '$project' would replace its files. Nothing was changed." \
        "To try a backup in a copy, give the copy its own: put MEDIA_FOLDER=media (a Docker volume of" \
        "its own) or another folder before the command. To restore '$other' itself, use -p $other."
    files="the folder $folder"
else
    files="the Docker volume ${project}_$folder"
fi
echo "This replaces ALL quizzes, accounts, results and files of the Compose project '$project'"
echo "with those of $backup."
echo "The media files in $files are replaced."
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
        start) echo "RESTORE FAILED before any data was changed." >&2 ;;
        data) echo "RESTORE FAILED half way. The backup is unharmed: fix the error above and run the same command again." >&2 ;;
        up)
            echo "The data is restored, but the app did not start. See 'docker compose -p $project logs'." >&2
            echo "If Keycloak says that KEYCLOAK_ADMIN_PASSWORD is wrong: the backup holds the password of" >&2
            echo "then. Set KEYCLOAK_OLD_ADMIN_PASSWORD to it in .env and run 'docker compose -p $project up -d'." >&2
            ;;
    esac
}
trap clean_up EXIT
trap 'exit 1' INT TERM HUP

echo "Starting the database..."
compose up --detach --wait "${build[@]}" db
# Keycloak's database role, which its dump needs.
compose run --rm -T --no-deps db-setup < /dev/null
# The container through which the files are written; it is not started here.
compose create "${build[@]}" backend
in_media "test -w ." < /dev/null ||
    die "the media folder cannot be written to: see \"A folder instead of a volume\" in README.md"

echo "Stopping the app..."
compose stop frontend backend keycloak
stage=data
for database in sunquizzed keycloak; do
    echo "Restoring the database $database..."
    compose exec -T db dropdb -U sunquizzed --maintenance-db=postgres --force --if-exists "$database" < /dev/null
    compose exec -T db pg_restore -U sunquizzed -d postgres --create --exit-on-error < "$backup/$database.dump"
done
echo "Restoring the media files..."
in_media "$media_files -delete && tar -xpf - --no-overwrite-dir" < "$backup/media.tar"

stage=up
echo "Starting the app..."
compose up --detach --wait --wait-timeout 300 "${build[@]}"
echo "Restored $backup into '$project'."
