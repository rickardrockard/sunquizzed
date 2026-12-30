#!/usr/bin/env bash
# Saves the databases (the app's and Keycloak's) and the media files in a new folder below <folder>,
# readable by its owner only. The app keeps running. Needs no terminal; exit status 0 means that the
# backup is complete.
#   scripts/backup.sh [-p <project>] <folder>
set -euo pipefail
umask 077
repo=$(dirname "$(readlink -f "$0")")/..
# shellcheck source=stack.sh
. "$repo/scripts/stack.sh"

usage='usage: scripts/backup.sh [-p <project>] <folder>'
if [ "${1:-}" = -p ]; then
    project_args=(-p "${2:?$usage}")
    shift 2
fi
[ $# -eq 1 ] && [[ $1 != -* ]] || die "$usage"
mkdir -p "$1"
target=$(cd "$1" && pwd)
cd "$repo"

project=$(project_name)
[ -n "$(compose ps --quiet --status running db)" ] ||
    die "the database of the Compose project '$project' is not running. Start the app, or name its project with -p ('docker compose ls' lists them)."

backup=$target/sunquizzed-$(date +%Y-%m-%d-%H%M%S)
work=$backup.partial
mkdir "$work"
clean_up() {
    status=$?
    if [ "$status" -ne 0 ]; then
        rm -rf "$work"
        echo "BACKUP FAILED. Nothing was saved." >&2
    fi
}
trap clean_up EXIT
trap 'exit 1' INT TERM HUP

# The databases first: a file that is uploaded from here on is then at worst one too many.
for database in sunquizzed keycloak; do
    compose exec -T db pg_dump -U sunquizzed -Fc "$database" < /dev/null > "$work/$database.dump"
done
# Again if a file was deleted between being listed and being read.
pack="$media_files -print0 | tar --null -T - -cf -"
in_media "$pack" ro < /dev/null > "$work/media.tar" ||
    in_media "$pack" ro < /dev/null > "$work/media.tar"
# Written last: a folder without it, or that does not match it, is not a whole backup.
(cd "$work" && sha256sum sunquizzed.dump keycloak.dump media.tar > SHA256SUMS)
sync
mv "$work" "$backup"
echo "Saved $backup"
