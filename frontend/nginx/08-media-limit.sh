#!/bin/sh
# Writes the largest body that may be uploaded: the largest of the limits that the backend has for a
# file. nginx then turns away a larger one before any of it reaches the backend.
set -eu

largest=1
for name in MEDIA_IMAGE_MB MEDIA_SOUND_MB MEDIA_VIDEO_MB; do
    eval "value=\${$name-}"
    case "$value" in
        "" | *[!0-9]* | 0* | ?????*)
            echo "ERROR: $name is '$value'. It must be a whole number of MB, 1 to 4096." >&2
            exit 1
            ;;
    esac
    [ "$value" -le "$largest" ] || largest=$value
done
echo "client_max_body_size ${largest}m;" > /tmp/media-limit.conf
