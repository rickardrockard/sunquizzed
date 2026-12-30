# 0016: Media on a volume, written by the backend and served by nginx

Status: accepted when merged (2026-12-29)

## Context

Hosts upload files that others see: at most 100 GB, on one home server now, with several replicas in M8.

## Decision

**A plain folder,** `MEDIA_FOLDER`: a Docker volume or a path. The backend writes it, behind an interface, and nginx serves `/media/` from it, read-only. Rows in PostgreSQL say what exists; a row outlives its file, so only files that the database names are removed.

**In M8** the folder becomes a ReadWriteMany volume ([NFS, CephFS](https://kubernetes.io/docs/concepts/storage/persistent-volumes/#access-modes)), or nginx forwards `/media/` to an S3 bucket. Addresses stay the same.

**What a file is** follows from its bytes, never from its name or stated type:

| Kind | Accepted | Made harmless |
|---|---|---|
| Image | JPEG, PNG; at most 12 megapixels | decoded and written again as JPEG, at most 1600 pixels and 300 kB |
| Sound | MP3, M4A with AAC | ID3 tags cut off; as video |
| Video | MP4 or MOV with H.264, and AAC if any sound | the boxes `udta`, `meta` and `uuid`, and tracks of other kinds, blanked in place |

This removes places, and titles that give the answer away. The browser first turns any picture it can show, SVG included, into such a JPEG. nginx serves four fixed types, with `nosniff` and a `Content-Security-Policy` of `sandbox`.

**Space:** `storage_full` at the cap, or under 1 GB free on the disk.

## Alternatives

- **An S3-compatible server** adds a container, keys and a backup of its own, for one writer on one disk. MinIO, the usual choice, was [archived](https://github.com/minio/minio) in 2026. [Garage](https://garagehq.deuxfleurs.fr/) 2.6, [SeaweedFS](https://github.com/seaweedfs/seaweedfs) 4.59 and [RustFS](https://github.com/rustfs/rustfs) 1.1 are maintained.
- **PostgreSQL** gives one backup, but 100 GB of it, and seeking would need code.
- **Serving through the backend** worked, somewhat slower under load.
- **Converting video** with ffmpeg accepts everything, but adds a large program that reads hostile files.

## Consequences

- iPhone video in HEVC is refused.
- Animations stand still; transparency becomes white.
- Positions that an action camera stores among the video data stay, though nothing points to them.
- A proxy in front must allow large bodies: nginx's default is [1 MB](https://nginx.org/en/docs/http/ngx_http_core_module.html#client_max_body_size).
- Back up the folder too.
