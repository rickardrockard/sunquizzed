# Put it on the internet

The app is one container. Beside it run a PostgreSQL (14 to 18) and a Keycloak (26.8), and in front of it a reverse proxy that does HTTPS. **On Unraid, start at [the Unraid page](examples/unraid.md):** it takes you through these steps with its own commands. There is an example for [Nginx on OPNsense](examples/opnsense.md) too. To only try the app on one computer, Docker Compose is quicker: see the [README](../README.md#run-the-game).

Run the server's commands as `root`, with bash. Replace `quiz.example.com` with your name, `192.168.1.20` with the server's address and `/srv/sunquizzed` with a folder of your choice.

## 1. Before you start

- A name, `quiz.example.com`, that points to your public address. At home, ask your provider whether you share that address (CGNAT): then ports cannot be forwarded.
- Publish an `A` record (IPv4). Add an `AAAA` record only if your proxy sees the real addresses of IPv6 visitors. A proxy installed on a router or a computer does; one in a Docker container without IPv6 in Docker sees them all as one address, and they share the [limits against misuse](adr/0020-limits-against-misuse.md).
- A fixed address for the server, Docker on it, and about 3 GB of free memory.
- A computer with Git and Docker to build the app. It can be the server.

## 2. Build the app and copy it to the server

No image is published yet. Build it for the server's kind of processor (otherwise add `--platform`, such as `--platform linux/arm64`):

```sh
git clone <address of the repository> sunquizzed && cd sunquizzed
docker build -f hosting/Dockerfile --build-arg VERSION=$(git rev-parse --short HEAD) -t sunquizzed .
docker save sunquizzed | ssh root@192.168.1.20 docker load
ssh root@192.168.1.20 mkdir -p /srv/sunquizzed
scp hosting/databases.sql hosting/backup.sh hosting/restore.sh root@192.168.1.20:/srv/sunquizzed/
```

If you build on the server, only copy the three files.

## 3. The database

On the server from here on. `PG` is the name of your PostgreSQL container, which joins a network of the app's. It may hold other databases: the app uses two of its own, `sunquizzed` and `keycloak`.

```sh
cd /srv/sunquizzed
PG=postgres
docker network create quiz
docker network connect quiz "$PG"
[ -e passwords ] || (
umask 077
for name in DB_PASSWORD KEYCLOAK_DB_PASSWORD KEYCLOAK_ADMIN_PASSWORD KEYCLOAK_CLIENT_SECRET ADMIN_PASSWORD; do
    echo "$name=$(openssl rand -hex 24)"
done > passwords
)
. ./passwords
docker exec -i "$PG" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
    -v app_password="$DB_PASSWORD" -v keycloak_password="$KEYCLOAK_DB_PASSWORD" < databases.sql
```

- **Keep a copy of `passwords`** somewhere safe. A `passwords` file that is there already is used, not replaced.
- `-U postgres` is the administrator of your PostgreSQL (its `POSTGRES_USER`).
- If the server already has a database or role called `sunquizzed` or `keycloak`, stop: change the names in `databases.sql`, and set `DB_NAME`, `DB_USER`, `KC_DB_URL` and `KC_DB_USERNAME` to match in the next step.
- Without a PostgreSQL: `docker run -d --name postgres --restart unless-stopped -e POSTGRES_PASSWORD=<a password> -v sunquizzed-db:/var/lib/postgresql postgres:18.7-trixie`, then the above.
- A container that is removed and made again, as for an upgrade, leaves the network: connect it again.

## 4. Settings

In the same terminal. `app.env` holds the app's [settings](#settings), `keycloak.env` Keycloak's.

```sh
(
umask 077
cat > app.env <<END
PUBLIC_URL=https://quiz.example.com
TRUSTED_PROXY=
DB_HOST=$PG
DB_PASSWORD=$DB_PASSWORD
KEYCLOAK_CLIENT_SECRET=$KEYCLOAK_CLIENT_SECRET
ADMIN_USERNAME=admin
ADMIN_PASSWORD=$ADMIN_PASSWORD
KEYCLOAK_USER=1000:0
END
cat > keycloak.env <<END
KC_DB=postgres
KC_DB_URL=jdbc:postgresql://$PG:5432/keycloak
KC_DB_USERNAME=keycloak
KC_DB_PASSWORD=$KEYCLOAK_DB_PASSWORD
KC_DB_POOL_MAX_SIZE=20
KC_HTTP_RELATIVE_PATH=/auth
KC_HTTP_ENABLED=true
KC_HOSTNAME_STRICT=false
KC_PROXY_HEADERS=xforwarded
KC_CACHE=local
KC_BOOTSTRAP_ADMIN_USERNAME=admin
KC_BOOTSTRAP_ADMIN_PASSWORD=$KEYCLOAK_ADMIN_PASSWORD
JAVA_OPTS_KC_HEAP=-Xms64m -Xmx384m
MALLOC_ARENA_MAX=2
END
)
```

`PUBLIC_URL` is required: with `https`, the app refuses development passwords and registration starts closed. With `TRUSTED_PROXY` set, the app does not start without it. Values are written as they are, without quotes.

## 5. Keycloak

**Never publish Keycloak's port, and never let it be reachable from the internet.** No `-p`: the app passes on what a browser needs, and checks who may register. Keycloak's own port skips that check and serves its administration.

An unchanged Keycloak gets the app's realm and look from two files that the app's image writes:

```sh
docker run --rm --user 0 -v /srv/sunquizzed/keycloak:/out --env-file app.env sunquizzed keycloak-files
cat > run-keycloak.sh <<'END'
docker stop keycloak 2> /dev/null; docker rm keycloak 2> /dev/null
docker run -d --name keycloak --network quiz --memory 1g --restart unless-stopped \
    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/keycloak.env \
    -v /srv/sunquizzed/keycloak/import:/opt/keycloak/data/import:ro \
    -v /srv/sunquizzed/keycloak/providers:/opt/keycloak/providers:ro \
    quay.io/keycloak/keycloak:26.8.4 start --import-realm
END
bash run-keycloak.sh
```

The files belong to the user in `KEYCLOAK_USER` of `app.env`, `1000:0`, as which Keycloak runs. If you run it with `--user`, the group must be `0`, such as `--user 99:0`, or it does not start; then set `KEYCLOAK_USER=99:0` in `app.env` **before** `keycloak-files`. Every later run, as at an upgrade, reads it there.

### Or: the project's Keycloak image

If your Keycloak is for this app only, you can use the image in `keycloak/` instead. It needs no files, sets the client secret and the lock after wrong passwords at every start, and has `docker exec keycloak reset-password <user>`. In return it needs the administrator's password at every start, and you build it again for each security fix of Keycloak.

On the computer that builds, in the repository:

```sh
docker build -t sunquizzed-keycloak keycloak
docker save sunquizzed-keycloak | ssh root@192.168.1.20 docker load
```

On the server, instead of the commands above:

```sh
(
umask 077
cat > keycloak.env <<END
KC_DB_URL=jdbc:postgresql://$PG:5432/keycloak
KC_DB_USERNAME=keycloak
KC_DB_PASSWORD=$KEYCLOAK_DB_PASSWORD
KC_BOOTSTRAP_ADMIN_PASSWORD=$KEYCLOAK_ADMIN_PASSWORD
KEYCLOAK_CLIENT_SECRET=$KEYCLOAK_CLIENT_SECRET
KC_DB_POOL_MAX_SIZE=20
JAVA_OPTS_KC_HEAP=-Xms64m -Xmx384m
MALLOC_ARENA_MAX=2
END
)
cat > run-keycloak.sh <<'END'
docker stop keycloak 2> /dev/null; docker rm keycloak 2> /dev/null
docker run -d --name keycloak --network quiz --memory 1g --restart unless-stopped \
    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/keycloak.env sunquizzed-keycloak
END
bash run-keycloak.sh
```

## 6. The app

```sh
mkdir -p media backups
chown 10001:0 media && chmod 775 media
cat > run-app.sh <<'END'
docker stop sunquizzed 2> /dev/null; docker rm sunquizzed 2> /dev/null
docker run -d --name sunquizzed --network quiz --memory 2g --restart unless-stopped \
    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/app.env \
    -p 192.168.1.20:8090:8080 -v /srv/sunquizzed/media:/var/lib/sunquizzed/media sunquizzed
END
bash run-app.sh
```

- **`-p`** names the server's own IPv4 address, or `127.0.0.1:8090:8080` for a proxy installed on the server itself (not in a container). A plain `8090:8080` also listens on IPv6, where clients can look like your proxy.
- **After a change in `app.env`**, run `bash run-app.sh` again; after one in `keycloak.env`, `bash run-keycloak.sh`. A restart of the app, for this or any reason, logs hosts out; a running game goes on, with its players and points.
- **Check:** `docker logs sunquizzed`. At start the app refuses development passwords on an `https` `PUBLIC_URL`, and writes a line for each fault that it finds in its Keycloak or database. Keycloak takes about a minute at first.

## 7. Moving from an installation made with Compose

Only if you have one, with quizzes, accounts and files to keep. Your PostgreSQL must be version 18, as Compose's is.

1. There, in the app's folder, with the app running: `git pull` (no restart needed), then `scripts/backup.sh ~/sunquizzed-backup`. If it was started under another project name, add `-p <name>` (`docker compose ls`).
2. There, `docker compose stop`, so that nothing is added afterwards. Its data stays.
3. From there, copy the backup: `scp -r ~/sunquizzed-backup/sunquizzed-<date> root@192.168.1.20:/srv/sunquizzed/backups/`.
4. **With the project's Keycloak image only:** in `run-keycloak.sh`, add `-e KEYCLOAK_OLD_ADMIN_PASSWORD=sunquizzed-dev-only` before the image's name (your `KEYCLOAK_ADMIN_PASSWORD` there, if you set one), and run `bash run-keycloak.sh`.
5. On the server, restore it over the new, empty installation, and type `yes`:

   ```sh
   cd /srv/sunquizzed
   bash restore.sh --postgres "$PG" backups/sunquizzed-<date>
   ```

6. **With an unchanged Keycloak only:** it now has the old client secret and administrator password. Set the new ones (`OLD_PASSWORD` is your `KEYCLOAK_ADMIN_PASSWORD` there, if you set one):

   ```sh
   . ./passwords
   docker exec -i -e OLD_PASSWORD=sunquizzed-dev-only -e NEW_PASSWORD="$KEYCLOAK_ADMIN_PASSWORD" \
       -e SECRET="$KEYCLOAK_CLIENT_SECRET" keycloak bash -eu <<'END'
   kc() { /opt/keycloak/bin/kcadm.sh "$@" --config /tmp/move.config; }
   tries=0
   until KC_CLI_PASSWORD=$OLD_PASSWORD kc config credentials --server http://127.0.0.1:8080/auth \
       --realm master --user admin; do
       tries=$((tries + 1))
       [ "$tries" -lt 24 ] || { echo "Gave up. Is OLD_PASSWORD right, and does Keycloak run?"; exit 1; }
       sleep 5
   done
   id=$(kc get clients -r sunquizzed -q clientId=sunquizzed --fields id --format csv --noquotes)
   kc update "clients/$id" -r sunquizzed -s "secret=$SECRET"
   KC_CLI_PASSWORD=$NEW_PASSWORD kc set-password -r master --username admin
   rm /tmp/move.config
   echo Done
   END
   ```

   It waits for Keycloak, and gives up after a few minutes. With "Invalid user credentials", `OLD_PASSWORD` is wrong: run the block again with the right one.

Accounts keep their passwords. Who may register does not move along: online it is `closed` until you choose. Old test accounts move along: see step 10.

## 8. The reverse proxy

The app serves plain HTTP on the port of step 6. The proxy must:

| What | Needed |
|---|---|
| Name | A host name of its own, with the app at `/` |
| HTTPS | A trusted certificate; HTTP redirects to HTTPS; once that works, HSTS (`Strict-Transport-Security: max-age=31536000`) |
| Headers to the app | `Host` as the browser sent it, `X-Forwarded-Proto: https`, and the client's address added last to `X-Forwarded-For` |
| WebSocket | Pass on the upgrade on `/api/live` |
| Largest request | 20 MB: a little over the largest [media file](../README.md#media-files), so that the app, not the proxy, refuses one that is too large |
| Connections to the app | HTTP/1.1, up to 64 **kept open**, with no `Connection: close` or other `Connection` header from the client on ordinary requests |
| Connections in all | Two for each player: at least 2048 (Nginx: `worker_connections`) |
| Leave off | Caching, a web application firewall, and request limits by address (a whole class can share one) |

A proxy that opens a new connection for each request can run out of ports when flooded, and then nobody reaches the app.

The [README's Nginx configuration](../README.md#behind-an-https-proxy) is one that does this.

**Reachable from the internet:** ports 80 and 443 of the proxy, and nothing else. Never the app's port, Keycloak, PostgreSQL, the proxy's administration or the server's.

## 9. TRUSTED_PROXY

The app must know which address is your proxy. **Until it does, logging in says "wrong username or password": that is expected, and do not try again until this step is done.** Open `https://quiz.example.com` on a phone **on mobile data**, then on the server:

```sh
docker logs sunquizzed 2>&1 | grep '"GET / HTTP' | grep -v curl | tail -3
```

The first thing on the phone's line is the address that the proxy connects from. Set it in `app.env`, such as `TRUSTED_PROXY=192.168.1.1`, and run `bash run-app.sh`. Reload on the phone: the new line must start with the phone's public address. A private one there (starting `10.`, `172.16.` to `172.31.`, or `192.168.`) means that the app does not see who visits, and everyone shares one limit: check `TRUSTED_PROXY`, and the `AAAA` advice in step 1.

| The proxy | The address is usually |
|---|---|
| Another machine, such as a router | That machine's address |
| A container on the server, in a Docker network of its own or `bridge` | The gateway of the network `quiz`, not the proxy's own |
| A container with its own address on your network | That address |
| Installed on the server, not in a container | The gateway of the network `quiz` |

The gateway: `docker network inspect -f '{{(index .IPAM.Config 0).Gateway}}' quiz`. With it, the server itself and its other containers are believed too.

## 10. The administrator, registration and invites

Log in at `https://quiz.example.com/admin` as `admin`, with `ADMIN_PASSWORD` from `passwords`. This page is reachable from the internet, so keep that password long and random.

Choose [who may register](../README.md#who-may-register): **open** (anyone), **by request** (an invite is needed, and anyone can ask for one) or **closed** (an invite is needed). For your own first account, make yourself an invite. [Invites](../README.md#invites) are links that you send yourself.

**After a move or a restore, look through the users and invites here.** Invites that were used or cancelled after the backup come back, and test accounts come along.

## 11. After a restart of the server

The three containers start again with Docker, in no particular order: the app and Keycloak are started again until the database answers. Your PostgreSQL container must start by itself too (`docker update --restart unless-stopped "$PG"`). One that you stopped yourself stays stopped. [Unraid](examples/unraid.md#when-the-array-stops-and-starts) differs.

## 12. Back up every night

`backup.sh` saves the two databases, the media files and the containers' settings in a new folder, while the app runs. It reads only the two databases that the containers name. Run it once by hand, then every night, such as from `root`'s crontab. This line removes backups after 30 days (`--postgres` is the name of your PostgreSQL container):

```sh
0 3 * * * bash /srv/sunquizzed/backup.sh --postgres postgres /srv/sunquizzed/backups && find /srv/sunquizzed/backups -maxdepth 1 -name 'sunquizzed-*' -mtime +30 -exec rm -rf {} +
```

Copy backups to another machine too, and keep them as safe as `passwords`: they hold passwords (`settings.txt`), password hashes, email addresses and Keycloak's keys.

**To restore**, over the running app (make a backup of it first: a restore cannot be undone):

```sh
bash /srv/sunquizzed/restore.sh --postgres postgres /srv/sunquizzed/backups/sunquizzed-<date>
```

It replaces everything in the two databases and the media files, and refuses a damaged backup, a database that belongs to another role, one that something else is connected to, and a media folder that another container uses. If the names of your containers differ, add `--app` and `--keycloak`.

**On a new server**, do steps 2 to 6 first, with your `passwords` file copied there before step 3. With other passwords, an unchanged Keycloak needs step 7.6 afterwards.

**Try a backup** on a computer with the repository and Docker Compose, which leaves the server alone. `KEYCLOAK_OLD_ADMIN_PASSWORD` is the server's `KEYCLOAK_ADMIN_PASSWORD`:

```sh
export FRONTEND_PORT=8091 MEDIA_FOLDER=media PUBLIC_URL= TRUSTED_PROXY= KEYCLOAK_OLD_ADMIN_PASSWORD=<it>
scripts/restore.sh -p sunquizzed-try <the backup folder>
docker compose -p sunquizzed-try down --volumes    # when you have logged in and looked
```

## 13. Upgrade

On the server, back up, and keep the image that works:

```sh
cd /srv/sunquizzed
bash backup.sh --postgres postgres backups && docker tag sunquizzed sunquizzed:before
```

Then build and copy the new one as in step 2, after `git pull`, the three files included. Then on the server:

```sh
docker run --rm --user 0 -v /srv/sunquizzed/keycloak:/out --env-file app.env sunquizzed keycloak-files --overwrite
docker restart keycloak
bash run-app.sh
```

Changes to Keycloak's realm and new Keycloak versions are told in the release notes: the realm is imported only once. With the project's Keycloak image, build and copy it again instead of the first two lines, and run `bash run-keycloak.sh`. To go back, run `docker tag sunquizzed:before sunquizzed`, `bash run-app.sh` and restore the backup.

## 14. Check that it is right

- From a phone on mobile data, `https://quiz.example.com` works, and `http://<your public address>:8090` does not.
- `http://quiz.example.com` changes to `https`.
- While closed, the login page has no "Register", and `https://quiz.example.com/api/registration` says `invite_needed` or `registration_closed`.
- `https://quiz.example.com/actuator/health` and `/auth/admin/` say "not found".
- `docker ps` shows no published port for Keycloak.
- The log of step 9 shows the phone's public address.
- Logging in works, a picture can be uploaded, and a game with one phone goes through.
- Connections are kept open. Run the first line on any computer, then at once the second on the server, with the address of step 9. A line with `ESTABLISHED` is right; only `TIME_WAIT`, or nothing, is not:

  ```sh
  for i in $(seq 20); do curl -s -o /dev/null https://quiz.example.com/api/info; done
  docker run --rm --network container:sunquizzed busybox:1.37.0 netstat -tn | grep '192.168.1.1:'
  ```

At home, `https://quiz.example.com` should work too. If it does not, your router lacks "NAT loopback". Do not use `http://192.168.1.20:8090` instead: passwords cross it unencrypted.

## Settings

Every setting of the app's image, as lines of `app.env`:

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `PUBLIC_URL` | **yes** | empty | The address that players use, such as `https://quiz.example.com` |
| `TRUSTED_PROXY` | **yes** | empty | The address or range of the proxy: step 9 |
| `DB_HOST` | **yes** | `localhost` | The PostgreSQL server |
| `DB_PASSWORD` | **yes** | empty | The password of the app's database role |
| `KEYCLOAK_CLIENT_SECRET` | **yes** | empty | What the app proves itself to Keycloak with. 32 or more random letters and digits |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | **yes** | empty | [The administrator](../README.md#the-administrator). The password needs 15 characters, or there is no administrator, and online nobody can register |
| `DB_PORT`, `DB_NAME`, `DB_USER` | no | `5432`, `sunquizzed`, `sunquizzed` | Where the app's database is |
| `KEYCLOAK_URL` | no | `http://keycloak:8080` | Where the app reaches Keycloak |
| `MEDIA_IMAGE_MB`, `MEDIA_SOUND_MB`, `MEDIA_VIDEO_MB` | no | `5`, `5`, `15` | The largest file of each kind: see [media files](../README.md#media-files) |
| `MEDIA_TOTAL_GB`, `MEDIA_USER_GB` | no | `100`, `10` | All files together, and of one account |
| `JAVA_HEAP` | no | a quarter of `--memory`, or `512m` | The Java heap, such as `1g` |
| `LOG_FORMAT` | no | empty | `ecs` for the app's log as JSON lines |
| `KEYCLOAK_USER` | no; **yes** with `--user` on Keycloak | `1000:0` | The user that Keycloak runs as. Read by `keycloak-files`, not by the app |

Beside them, for `docker run`:

- **User:** the image runs as `10001:0`, or what `--user` says. The media folder must be that user's to write. Mount a folder, not a named volume, which gets the owner `10001` while it is empty.
- **`keycloak-files --overwrite`** replaces the files.
- **Version:** `docker run --rm sunquizzed version`.

## What is tried, and what is only read

**Tried** on Linux with Docker 29 and no Compose, with a PostgreSQL 18 container that held another database and a Keycloak 26.8.4: steps 2 to 7 (both Keycloaks), backup, restore, a restore tried with Compose, the database away at start, and login, upload and games behind an HTTPS proxy with a certificate of our own, and an upgrade of the app (step 13) with Keycloak as `99:0`. **Not tried:** another processor, a second server, Let's Encrypt, a router, port forwarding, IPv6 from the internet, the crontab line, a restart of a real server, and a new version of Keycloak.
