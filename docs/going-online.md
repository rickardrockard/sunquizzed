# Put it on the internet

The app is one container. Beside it run a PostgreSQL (15 to 18) and a Keycloak (26.8.4 or newer), and in front of it a reverse proxy that does HTTPS. **On Unraid, start at [the Unraid page](examples/unraid.md):** it takes you through these steps with its own commands. There is an example for [Nginx on OPNsense](examples/opnsense.md) too. To only try the app on one computer, Docker Compose is quicker: see the [README](../README.md#run-the-game).

Run the server's commands as `root`, with bash. Replace `quiz.example.com` with your name, `192.168.1.20` with the server's address and `/srv/sunquizzed` with a folder of your choice.

## 1. Before you start

- A name, `quiz.example.com`, that points to your public address. At home, ask your provider whether you share that address (CGNAT): then ports cannot be forwarded.
- Publish an `A` record (IPv4). Add an `AAAA` record only if your proxy sees the real addresses of IPv6 visitors. A proxy installed on a router or a computer does; one in a Docker container without IPv6 in Docker sees them all as one address, and they share the [limits against misuse](adr/0020-limits-against-misuse.md).
- A fixed address for the server, Docker on it, and about 3 GB of free memory.

## 2. Get the app

On the server: the published image, and three files that go with it.

```sh
mkdir -p /srv/sunquizzed && cd /srv/sunquizzed
docker pull ghcr.io/rickardrockard/sunquizzed:latest
version=$(docker run --rm ghcr.io/rickardrockard/sunquizzed:latest version)
for file in databases.sql backup.sh restore.sh; do
    curl -fsSLO https://raw.githubusercontent.com/rickardrockard/sunquizzed/v$version/hosting/$file
done
```

`latest` is the newest version. A tag such as `:1.0.0` keeps one until you change it.

**Or build it yourself,** on a computer with Git and Docker, for the server's kind of processor (otherwise add `--platform`, such as `--platform linux/arm64`). Then write `sunquizzed` wherever this guide has `ghcr.io/rickardrockard/sunquizzed:latest`:

```sh
git clone https://github.com/rickardrockard/sunquizzed && cd sunquizzed
docker build -f hosting/Dockerfile --build-arg VERSION=$(git rev-parse --short HEAD) -t sunquizzed .
docker save sunquizzed | ssh root@192.168.1.20 docker load
ssh root@192.168.1.20 mkdir -p /srv/sunquizzed
scp hosting/databases.sql hosting/backup.sh hosting/restore.sh root@192.168.1.20:/srv/sunquizzed/
```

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
- **A Keycloak that exists** has its database already: run the `psql` command with `grep sunquizzed databases.sql |` before it, instead of `< databases.sql` after it.
- If the two databases and roles are there from before, skip the `psql` command, and put their passwords in `passwords`.
- If another app uses a database or role called `sunquizzed` or `keycloak`, stop: change the names in `databases.sql`, and set `DB_NAME`, `DB_USER`, `KC_DB_URL` and `KC_DB_USERNAME` to match in the next step.
- Without a PostgreSQL: `docker run -d --name postgres --restart unless-stopped -e POSTGRES_PASSWORD=<a password> -v sunquizzed-db:/var/lib/postgresql postgres:18.7-trixie`, then the above.
- A container that is removed and made again, as for an upgrade, leaves the network: connect it again.

## 4. Settings

In the same terminal. `app.env` holds the app's [settings](#settings), `keycloak.env` Keycloak's.

```sh
(
umask 077
printf '%s\n' \
    PUBLIC_URL=https://quiz.example.com \
    TRUSTED_PROXY= \
    "DB_HOST=$PG" \
    "DB_PASSWORD=$DB_PASSWORD" \
    "KEYCLOAK_CLIENT_SECRET=$KEYCLOAK_CLIENT_SECRET" \
    ADMIN_USERNAME=admin \
    "ADMIN_PASSWORD=$ADMIN_PASSWORD" \
    KEYCLOAK_USER=1000:0 > app.env
printf '%s\n' \
    KC_DB=postgres \
    "KC_DB_URL=jdbc:postgresql://$PG:5432/keycloak" \
    KC_DB_USERNAME=keycloak \
    "KC_DB_PASSWORD=$KEYCLOAK_DB_PASSWORD" \
    KC_DB_POOL_MAX_SIZE=20 \
    KC_HTTP_RELATIVE_PATH=/auth \
    KC_HTTP_ENABLED=true \
    KC_HOSTNAME_STRICT=false \
    KC_PROXY_HEADERS=xforwarded \
    KC_CACHE=local \
    KC_BOOTSTRAP_ADMIN_USERNAME=admin \
    "KC_BOOTSTRAP_ADMIN_PASSWORD=$KEYCLOAK_ADMIN_PASSWORD" \
    'JAVA_OPTS_KC_HEAP=-Xms64m -Xmx384m' \
    MALLOC_ARENA_MAX=2 > keycloak.env
)
```

`PUBLIC_URL` is required: with `https`, the app refuses development passwords and registration starts closed. With `TRUSTED_PROXY` set, the app does not start without it. Values are written as they are, without quotes.

## 5. Keycloak

If you have a Keycloak that serves other apps, read [that case](#or-a-keycloak-that-exists) instead.

**Never publish Keycloak's port, and never let it be reachable from the internet.** No `-p`: the app passes on what a browser needs, and checks who may register. Keycloak's own port skips that check and serves its administration.

An unchanged Keycloak gets the app's realm and look from two files that the app's image writes:

```sh
docker run --rm --user 0 -v /srv/sunquizzed/keycloak:/out --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-files
printf '%s\n' \
    'docker stop keycloak 2> /dev/null; docker rm keycloak 2> /dev/null' \
    'docker run -d --name keycloak --network quiz --memory 1g --restart unless-stopped \' \
    '    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/keycloak.env \' \
    '    -v /srv/sunquizzed/keycloak/import:/opt/keycloak/data/import:ro \' \
    '    -v /srv/sunquizzed/keycloak/providers:/opt/keycloak/providers:ro \' \
    '    quay.io/keycloak/keycloak:26.8.4 start --import-realm' > run-keycloak.sh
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
printf '%s\n' \
    "KC_DB_URL=jdbc:postgresql://$PG:5432/keycloak" \
    KC_DB_USERNAME=keycloak \
    "KC_DB_PASSWORD=$KEYCLOAK_DB_PASSWORD" \
    "KC_BOOTSTRAP_ADMIN_PASSWORD=$KEYCLOAK_ADMIN_PASSWORD" \
    "KEYCLOAK_CLIENT_SECRET=$KEYCLOAK_CLIENT_SECRET" \
    KC_DB_POOL_MAX_SIZE=20 \
    'JAVA_OPTS_KC_HEAP=-Xms64m -Xmx384m' \
    MALLOC_ARENA_MAX=2 > keycloak.env
)
printf '%s\n' \
    'docker stop keycloak 2> /dev/null; docker rm keycloak 2> /dev/null' \
    'docker run -d --name keycloak --network quiz --memory 1g --restart unless-stopped \' \
    '    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/keycloak.env sunquizzed-keycloak' \
    > run-keycloak.sh
bash run-keycloak.sh
```

### Or: a Keycloak that exists

A Keycloak, 26.8.4 or newer, that serves other apps can serve this one too, with a realm of its own, `sunquizzed`:

- **Path:** it must run under `/auth` (`KC_HTTP_RELATIVE_PATH=/auth`), for all its apps.
- **Behind the app:** it needs `KC_HTTP_ENABLED=true` and `KC_PROXY_HEADERS=xforwarded`.
- **Network:** keep the one it has, and add the app's: `docker network connect quiz <its name>`. If its name is not `keycloak`, set `KEYCLOAK_URL=http://<its name>:8080` in `app.env`, and add `--keycloak <its name>` to `backup.sh` and `restore.sh`.
- **The two files:** set `KEYCLOAK_USER` in `app.env` to the ids that it runs as, and run the `keycloak-files` command above. Mount `keycloak/import/sunquizzed.json` at `/opt/keycloak/data/import/sunquizzed.json` and `keycloak/providers/sunquizzed-keycloak.jar` at `/opt/keycloak/providers/sunquizzed-keycloak.jar`, both read only. Add `--import-realm` after `start`, and make the container anew. If you build it with `kc.sh build`, build it again with the jar.
- **With `KC_HOSTNAME` set:** it must end in `/auth`, and so must `KC_HOSTNAME_ADMIN` (without it, the admin pages are not found). In the realm `sunquizzed`, set Realm settings, **Frontend URL**, to `<PUBLIC_URL>/auth`, or logins fail with "Invalid parameter: redirect_uri". Set `TRUSTED_PROXY` ([step 9](#9-trusted_proxy)) before the first login.
- **A public address of its own** passes the app's check of who may register. Let its proxy pass on only the other apps' realms and `/auth/resources/`.
- **The jar** counts in every realm: an app that asks for a language on the login page gets it, before the user's stored one.
- **Backups:** `backup.sh` saves Keycloak's whole database. `restore.sh` puts back only the realm `sunquizzed`, and leaves the others as they are: [step 12](#12-back-up-every-night). Both need its database in the same PostgreSQL container, set by `KC_DB_…` variables.

## 6. The app

```sh
mkdir -p media backups
chown 10001:0 media && chmod 775 media
printf '%s\n' \
    'docker stop sunquizzed 2> /dev/null; docker rm sunquizzed 2> /dev/null' \
    'docker run -d --name sunquizzed --network quiz --memory 2g --restart unless-stopped \' \
    '    --security-opt no-new-privileges \' \
    '    --log-opt max-size=10m --log-opt max-file=3 --env-file /srv/sunquizzed/app.env \' \
    '    -p 192.168.1.20:8090:8080 -v /srv/sunquizzed/media:/var/lib/sunquizzed/media ghcr.io/rickardrockard/sunquizzed:latest' \
    > run-app.sh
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

6. **With an unchanged Keycloak of its own only** (with one that serves other apps, the restore has set the client secret already): it now has the old client secret and administrator password. Set the new ones (`OLD_PASSWORD` is your `KEYCLOAK_ADMIN_PASSWORD` there, if you set one):

   ```sh
   . ./passwords
   docker exec -e OLD_PASSWORD=sunquizzed-dev-only -e NEW_PASSWORD="$KEYCLOAK_ADMIN_PASSWORD" \
       -e SECRET="$KEYCLOAK_CLIENT_SECRET" keycloak bash -euc '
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
   '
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
| Largest request | 60 MB: a little over the largest [media file](../README.md#media-files), so that the app, not the proxy, refuses one that is too large |
| Connections to the app | HTTP/1.1, up to 64 **kept open**, with no `Connection: close` or other `Connection` header from the client on ordinary requests |
| Connections in all | Two for each player: at least 2048 (Nginx: `worker_connections`) |
| Leave off | Caching, a web application firewall, and request limits by address (a whole class can share one) |
| `X-Frame-Options` | Not added, or `SAMEORIGIN`: with `DENY`, "Try" on a quiz shows both screens empty |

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

To do this with your own account, press **Make administrator** on your user there. **Administration** on your account page then leads straight in, without that password.

Choose [who may register](../README.md#who-may-register): **open** (anyone), **by request** (an invite is needed, and anyone can ask for one) or **closed** (an invite is needed). For your own first account, make yourself an invite. [Invites](../README.md#invites) are links that you send yourself.

**After a move or a restore, look through the users and invites here.** Invites that were used or cancelled after the backup come back, and test accounts come along.

## Log in with Google

Optional. A new account still needs an invite or open registration, and whoever has one links Google to it with its password, under "Your account". It needs an `https` `PUBLIC_URL`.

### At Google

In the [Google Cloud console](https://console.cloud.google.com/), under **Google Auth Platform**. The console changes often, so look for these:

- **A project**, a new one or one of yours.
- **Branding:** the app's name, an email address for users and one for Google to reach you. Home page `https://quiz.example.com`, privacy text `https://quiz.example.com/manual#privacy`, and your domain among the authorised domains.
- **Audience:** user type **External**. Then **publish** the app, so that it is "In production": while "Testing", only the users that you list there can log in.
- **No scopes to add:** the app asks for `openid` only, so Google [needs no verification](https://support.google.com/cloud/answer/13463073). It then shows your domain, not the app's name and logo, which take a [verification of the brand](https://support.google.com/cloud/answer/15549049).
- **Clients:** a new client of the type **Web application**, with the authorised redirect URI `https://quiz.example.com/auth/realms/sunquizzed/broker/google/endpoint` (another `KEYCLOAK_REALM` in place of `sunquizzed`). Copy the client ID and the secret at once: Google shows the secret [only then](https://support.google.com/cloud/answer/15549257).

A change there can take some hours to work. Google deletes a client that nobody has used for six months, and mails you first.

### On the server

Add the two to `app.env`, without quotes:

```sh
GOOGLE_CLIENT_ID=<the client ID>
GOOGLE_CLIENT_SECRET=<the secret>
```

Then set up Keycloak and start the app again, as at an [upgrade](#13-upgrade):

```sh
cd /srv/sunquizzed
docker run --rm --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-update | docker exec -i keycloak bash
bash run-app.sh
```

**Never run `keycloak-update` without the pipe, or save what it prints: it holds the secret.** What comes out of the pipe names the redirect URI: compare it with Google's. Check with a Google account that the login page has the button, and that "Link Google" works.

**With the project's Keycloak image,** put the two lines in `keycloak.env` too and run `bash run-keycloak.sh` instead of the `keycloak-update` line. **With Docker Compose,** put them in `.env` and run `docker compose up -d`.

- **A Keycloak that serves other apps:** only the app's realm is changed, and the other apps do not get the button. Name your container in the line, and see [step 13](#13-upgrade) if it cannot log in. One client at Google can serve several realms, or a [test version](#15-try-unfinished-work-beside-it) too, with a redirect URI for each.
- **A provider `google` that you made by hand** in the app's realm is taken over: its client ID, secret and settings are replaced by the app's. Remove mappers that you added to it, or the app's accounts get what they fetch. Without the two variables, `keycloak-update` switches it off.

**To turn it off,** remove the two lines and run the same commands. The provider is switched off and the links are kept, so it works again if you put the lines back. Whoever has no password needs a new one from the administrator, which also removes the link.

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

It replaces everything in the two databases and the media files. **If Keycloak holds other realms** besides `master`, it replaces only the realm `sunquizzed` there, with its users and passwords: the other realms stay as they are, Keycloak is stopped for a few minutes, and the realm keeps the Frontend URL that it has now and gets the client secret of `app.env`. It says which of the two it will do before it asks. To replace all of Keycloak, add `--all-of-keycloak`. It refuses a damaged backup, a database that belongs to another role, one that something else is connected to, and a media folder that another container uses. If the names of your containers differ, add `--app` and `--keycloak`.

**On a new server**, do steps 2 to 6 first, with your `passwords` file copied there before step 3. With other passwords, an unchanged Keycloak of its own needs step 7.6 afterwards.

**Try a backup** on a computer with the repository and Docker Compose, which leaves the server alone. `KEYCLOAK_OLD_ADMIN_PASSWORD` is the server's `KEYCLOAK_ADMIN_PASSWORD`:

```sh
export FRONTEND_PORT=8091 MEDIA_FOLDER=media PUBLIC_URL= TRUSTED_PROXY= KEYCLOAK_OLD_ADMIN_PASSWORD=<it>
scripts/restore.sh -p sunquizzed-try <the backup folder>
docker compose -p sunquizzed-try down --volumes    # when you have logged in and looked
```

## 13. Upgrade

**First read [what has changed](../CHANGELOG.md)** since your version: some versions need a step of their own, once. Then, on the server: back up, get the new image and files, and start again with them.

```sh
cd /srv/sunquizzed
bash backup.sh --postgres postgres backups
docker pull ghcr.io/rickardrockard/sunquizzed:latest
version=$(docker run --rm ghcr.io/rickardrockard/sunquizzed:latest version)
for file in databases.sql backup.sh restore.sh; do
    curl -fsSLO https://raw.githubusercontent.com/rickardrockard/sunquizzed/v$version/hosting/$file
done
docker run --rm --user 0 -v /srv/sunquizzed/keycloak:/out --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-files --overwrite
sed -i 's|keycloak/keycloak:[0-9.]*|keycloak/keycloak:26.8.4|' run-keycloak.sh
bash run-keycloak.sh
docker run --rm --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-update | docker exec -i keycloak bash
bash run-app.sh
```

If you built the image before, first keep it (`docker tag sunquizzed sunquizzed:before`, the name to go back to) and change `sunquizzed` at the end of `run-app.sh` to `ghcr.io/rickardrockard/sunquizzed:latest`. If you still build it, do step 2 again after `git pull`, and then the commands from `keycloak-files` on with `sunquizzed`.

**Whether it took:** the version that runs is at the bottom of the start page, the host's pages and the administrator's.

- **The Keycloak version** is the one this page names; the `sed` line writes it in `run-keycloak.sh`. A newer Keycloak is fine too, then leave the line out.
- **The realm** is imported only once, so `keycloak-update` brings the one you have up to date: the rules for passwords, how long a login lasts, the lock after wrong passwords and the ways to log in. It overwrites your own changes to those, and can be run any number of times.
- **A Keycloak that exists:** restart it instead of the `sed` and `run-keycloak.sh` lines, and put its name in the `keycloak-update` line. If that cannot log in, give it an administrator of the Keycloak:

```sh
read -rsp 'Password: ' KC_BOOTSTRAP_ADMIN_PASSWORD && export KC_BOOTSTRAP_ADMIN_PASSWORD
docker run --rm --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-update |
    docker exec -i -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD keycloak bash
unset KC_BOOTSTRAP_ADMIN_PASSWORD
```

With the project's Keycloak image, build and copy it again instead of the `keycloak-files`, `sed` and `keycloak-update` lines: it updates its realm at every start.

**To go back,** name the version from before in `run-app.sh`, such as `:1.0.0` for `:latest` (`docker run --rm ghcr.io/rickardrockard/sunquizzed:latest version` tells what you have, before you upgrade), run `bash run-app.sh`, and restore the backup.

## 14. Check that it is right

- From a phone on mobile data, `https://quiz.example.com` works, and `http://<your public address>:8090` does not.
- `http://quiz.example.com` changes to `https`.
- While closed, the login page has no "Register", and `https://quiz.example.com/api/registration` says `invite_needed` or `registration_closed`.
- `https://quiz.example.com/actuator/health` and `/auth/admin/` say "not found".
- `docker ps` shows no published port for Keycloak.
- The log of step 9 shows the phone's public address.
- Logging in works, a picture can be uploaded, and a game with one phone goes through.
- Live games get through: on `https://quiz.example.com/admin`, "Test the connection" says that the live connection works. If it does not, see **WebSocket** in [step 8](#8-the-reverse-proxy).
- Connections are kept open. Run the first line on any computer, then at once the second on the server, with the address of step 9. A line with `ESTABLISHED` is right; only `TIME_WAIT`, or nothing, is not:

  ```sh
  for i in $(seq 20); do curl -s -o /dev/null https://quiz.example.com/api/info; done
  docker run --rm --network container:sunquizzed busybox:1.37.0 netstat -tn | grep '192.168.1.1:'
  ```

At home, `https://quiz.example.com` should work too. If it does not, your router lacks "NAT loopback". Do not use `http://192.168.1.20:8090` instead: passwords cross it unencrypted.

## 15. Try unfinished work beside it

A test version is unfinished work from a branch, published as `:preview` (the newest) and `:preview-<commit>`. `latest` never points to one.

It runs beside your installation in the same PostgreSQL and Keycloak, with a database and a realm of its own. It has its own users and quizzes, and neither app can read or delete the other's users.

**Never give it the ordinary database.** It may change the tables, and the only way back is to restore a backup, which loses what was added since. It refuses to start with a database or realm called `sunquizzed`.

The steps use a plain `http` address on your own network, so it needs no name, certificate or proxy. Keycloak needs nothing new: the app's files of step 5 are there already.

**1. A database.** In a terminal of the PostgreSQL container (`docker exec -it postgres bash`), with a new password of letters and digits and, after `-U`, its administrator:

```sh
psql -U postgres -c "CREATE ROLE sunquizzed_test LOGIN PASSWORD '<password>'" -c 'CREATE DATABASE sunquizzed_test OWNER sunquizzed_test' -c 'REVOKE CONNECT ON DATABASE sunquizzed_test FROM PUBLIC'
```

**2. A folder for its files,** on the server:

```sh
mkdir -p /srv/sunquizzed-test/media && chown 10001:0 /srv/sunquizzed-test/media && chmod 775 /srv/sunquizzed-test/media
```

**3. A container.** Copy the ordinary app's, change these, and start it. With the files of steps 4 and 6, that is a copy of `app.env` and of `run-app.sh`, the second pointing to the first.

| What | Change to |
|---|---|
| Name | `sunquizzed-test` |
| Image | `ghcr.io/rickardrockard/sunquizzed:preview` |
| Published port | `8091`, to `8080` as before |
| Folder at `/var/lib/sunquizzed/media` | `/srv/sunquizzed-test/media` |
| `PUBLIC_URL` | `http://192.168.1.20:8091` |
| `TRUSTED_PROXY` | empty |
| `KEYCLOAK_REALM` (new) | `sunquizzed-test` |
| `KEYCLOAK_CLIENT_SECRET` | a new one, 32 or more random letters and digits |
| `DB_NAME` and `DB_USER` (new) | `sunquizzed_test` |
| `DB_PASSWORD` | that of step 1 |
| `ADMIN_PASSWORD` | a new one, 15 characters or more |

Everything else stays, such as `DB_HOST`, `KEYCLOAK_URL` and the network.

**4. A realm.** In a terminal of the new container, run `sunquizzed-start keycloak-realm` and copy all that it prints. In Keycloak's administration, at its usual address, press **Create realm**, paste into the field of **Resource file**, and press **Create**. Or by command, with your Keycloak's name and its administrator:

```sh
docker exec sunquizzed-test sunquizzed-start keycloak-realm |
    docker exec -i keycloak /opt/keycloak/bin/kcadm.sh create realms -f - --no-config \
        --server http://127.0.0.1:8080/auth --realm master --user admin --password '<its password>'
```

Then open `http://192.168.1.20:8091`. Log in as the administrator at `/admin`.

**Over `http`:** logging in, registering and games work on your network. The buttons that copy or share a link or password are missing: select the text instead. Passwords cross your network unencrypted, so use ones that you use nowhere else. Anyone on the network can register. **Never forward port 8091 from the internet.** For a name with HTTPS instead, set `PUBLIC_URL` and `TRUSTED_PROXY` as for the ordinary one, add the name to the proxy as in [step 8](#8-the-reverse-proxy), to port 8091, and then do step 4.

**A newer test version:** get the image again and make the container anew, as in [step 13](#13-upgrade). The login pages keep the look of your installation's files. To keep one version, name `:preview-<commit>` instead of `:preview`: `docker exec sunquizzed-test sunquizzed-start version` tells which you run.

**To start over,** as when a test version does not start on the data of an earlier one, or to remove it: delete the container, the realm `sunquizzed-test` in Keycloak (Realm settings, **Action**, **Delete**), the folder, and the database, in the PostgreSQL container:

```sh
psql -U postgres -c 'DROP DATABASE sunquizzed_test WITH (FORCE)' -c 'DROP ROLE sunquizzed_test'
```

While the test realm exists, a [restore](#12-back-up-every-night) of the ordinary installation puts back its own realm only, as beside another app.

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
| `KEYCLOAK_REALM` | no | `sunquizzed` | The app's realm in Keycloak. Another name lets a second installation share the Keycloak ([step 15](#15-try-unfinished-work-beside-it)). Changed on an installation in use, its accounts no longer match |
| `MEDIA_IMAGE_MB`, `MEDIA_SOUND_MB`, `MEDIA_VIDEO_MB` | no | `5`, `5`, `50` | The largest file of each kind: see [media files](../README.md#media-files) |
| `MEDIA_TOTAL_GB`, `MEDIA_USER_GB` | no | `100`, `10` | All files together, and of one account |
| `METUBE_ADDRESS` | no | empty | Your own MeTube, never on the internet: see [from a link](../README.md#from-a-link) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | empty | [Log in with Google](#log-in-with-google): both or neither, and an https `PUBLIC_URL` |
| `JAVA_HEAP` | no | a quarter of `--memory`, or `512m` | The Java heap, such as `1g` |
| `LOG_FORMAT` | no | empty | `ecs` for the app's log as JSON lines |
| `KEYCLOAK_USER` | no; **yes** with `--user` on Keycloak | `1000:0` | The user that Keycloak runs as. Read by `keycloak-files`, not by the app |

Beside them, for `docker run`:

- **User:** the image runs as `10001:0`, or what `--user` says. The media folder must be that user's to write. Mount a folder, not a named volume, which gets the owner `10001` while it is empty.
- **`keycloak-files --overwrite`** replaces the files.
- **Version:** `docker run --rm ghcr.io/rickardrockard/sunquizzed:latest version`.

## What is tried, and what is only read

**Tried** with a locally built image on Linux with Docker 29 and no Compose, with a PostgreSQL 18 container that held another database and a Keycloak 26.8.4: steps 2 to 7 (both Keycloaks), backup, restore, a restore tried with Compose, the database away at start, and login, upload and games behind an HTTPS proxy with a certificate of our own, and an upgrade of the app (step 13) with Keycloak as `99:0`. **Not tried:** another processor, a second server, Let's Encrypt, a router, port forwarding, IPv6 from the internet, the crontab line, a restart of a real server, and a new version of Keycloak. **A Keycloak that exists:** the restore of one realm beside another is tried (`e2e/hosting-test.sh`); mounting the two files into a Keycloak with other apps, `KC_HOSTNAME` there, and pulling the published image are not. **Step 15:** two installations in one Keycloak 26.8.4 and PostgreSQL, one over plain `http`, with registration, login, the restore of one and each client kept out of the other's realm (`e2e/hosting-test.sh`). A published test image and a graphical container manager are not.
