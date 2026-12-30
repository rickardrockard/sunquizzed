# Shared by backup.sh and restore.sh, which source it.

media=/var/lib/sunquizzed/media
# The names that the backend gives its files. MEDIA_FOLDER may hold other things, which stay.
media_files="find . -maxdepth 1 -type f -regextype posix-extended -regex '\./[0-9a-f-]{36}\.(jpg|mp3|m4a|mp4)'"

die() {
    echo "ERROR: $*" >&2
    exit 1
}

# The Compose project: that of -p, or else the one that "docker compose" picks in this folder.
project_args=()
compose() {
    docker compose "${project_args[@]}" "$@"
}

project_name() {
    local config
    config=$(compose config) || return 1
    sed -n 's/^name: //p' <<< "$config"
}

# What "compose up" would mount as the media folder: a path, or the name of a volume in compose.yaml.
media_source() {
    local config
    config=$(compose config) || return 1
    awk -v target="$media" '
        /^[^ ]/ { section = $0 }
        /^  [^ ]/ { service = $0 }
        section == "services:" && service == "  backend:" && $1 == "source:" {
            sub(/^ *source: /, "")
            gsub(/^["\047]|["\047]$/, "")
            source = $0
        }
        section == "services:" && service == "  backend:" && $1 == "target:" && $2 == target { print source }
    ' <<< "$config"
}

# The Compose project, other than <project>, that has a container, running or not, with <folder> as
# its media folder; nothing if there is none. A link or another spelling of the path is the same
# folder.
other_user_of() {
    local project=$1 folder=$2 ids id mount other source
    ids=$(docker ps --all --quiet --filter label=com.docker.compose.project) || return 1
    for id in $ids; do
        # One that was removed since it was listed uses nothing.
        mount=$(docker inspect --format '{{$p := index .Config.Labels "com.docker.compose.project"}}{{range .Mounts}}{{if eq .Destination "'"$media"'"}}{{$p}}|{{.Source}}{{end}}{{end}}' "$id" 2> /dev/null) || continue
        [ -n "$mount" ] || continue
        other=${mount%%|*} source=${mount#*|}
        # Docker Desktop puts /host_mnt before the paths of the machine.
        source=${source#/host_mnt}
        [ "$other" != "$project" ] || continue
        if [ "$source" -ef "$folder" ] || [ "$(realpath -m "$source")" = "$(realpath -m "$folder")" ]; then
            echo "$other"
            return 0
        fi
    done
}

# Runs a command with the media folder of the backend's container, which need not be running, as the
# user of its image. No build, and it works with a volume and with MEDIA_FOLDER alike. With "ro" as
# the second argument it can only read.
in_media() {
    local container image
    container=$(compose ps --all --quiet backend)
    [ -n "$container" ] || die "the backend has no container: start the app once with 'docker compose up -d'"
    image=$(docker inspect --format '{{.Image}}' "$container")
    docker run --rm -i --network none --volumes-from "$container${2:+:$2}" --workdir "$media" \
        --entrypoint bash "$image" -o pipefail -c "$1"
}
