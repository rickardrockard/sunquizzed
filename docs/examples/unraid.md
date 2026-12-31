# Example: the server is Unraid

Unraid has Docker but not Docker Compose, and none is needed. Follow this page from the top: it goes through the steps of [Put it on the internet](../going-online.md), and says where to use the guide's text and where Unraid needs its own. "Terminal" is Unraid's own.

| In the guide | On Unraid |
|---|---|
| `/srv/sunquizzed` (the files) | `/mnt/user/appdata/sunquizzed` |
| `/srv/sunquizzed/media` | `/mnt/user/sunquizzed/media` |
| `/srv/sunquizzed/backups` | `/mnt/user/backups/sunquizzed` |
| `run-keycloak.sh`, `run-app.sh` | Containers on the Docker tab: **Edit**, then **Apply** |

**Apply is grey** until a field has been changed: change any field and change it back.

## Before the steps

Read [step 1](../going-online.md#1-before-you-start). Then, in Unraid:

- Add two shares, `sunquizzed` and `backups`, with the array as primary storage. Do not export them, or `appdata`, to the network.
- Turn on SSH (Settings, Management Access, **Use SSH**), to copy files to the server.

## Step 2: get the app

In the terminal:

```sh
mkdir -p /mnt/user/appdata/sunquizzed && cd /mnt/user/appdata/sunquizzed
docker pull ghcr.io/rickardrockard/sunquizzed:latest
version=$(docker run --rm ghcr.io/rickardrockard/sunquizzed:latest version)
for file in databases.sql backup.sh restore.sh; do
    curl -fsSLO https://raw.githubusercontent.com/rickardrockard/sunquizzed/v$version/hosting/$file
done
```

To build it yourself instead, do as [step 2](../going-online.md#2-get-the-app) says, with `--platform linux/amd64` and `/mnt/user/appdata/sunquizzed` for the files, and write `sunquizzed` where this page has `ghcr.io/rickardrockard/sunquizzed:latest`.

## Step 3: the database

In the terminal, from here on. Your PostgreSQL container's other databases are not touched. Find its name, then its administrator (`POSTGRES_USER`; if the second command prints nothing, it is `postgres`). **Wherever this page names the container `postgres`, write your name:**

```sh
docker ps --format '{{.Names}}  {{.Image}}'
docker exec postgres printenv POSTGRES_USER
```

Create the app's network with `docker network create quiz`. Then, in the Docker tab, **Edit** your PostgreSQL container, choose `quiz` under **Additional Networks**, and **Apply**. That restarts it. Unraid keeps the choice (from Unraid 7.4; before that, run `docker network connect quiz postgres` instead, and again after each update or edit).

```sh
cd /mnt/user/appdata/sunquizzed
PG=postgres       # your container's name
PGADMIN=postgres  # its administrator
[ -e passwords ] || (
umask 077
for name in DB_PASSWORD KEYCLOAK_DB_PASSWORD KEYCLOAK_ADMIN_PASSWORD KEYCLOAK_CLIENT_SECRET ADMIN_PASSWORD; do
    echo "$name=$(openssl rand -hex 24)"
done > passwords
)
. ./passwords
docker exec -i "$PG" psql -U "$PGADMIN" -d postgres -v ON_ERROR_STOP=1 \
    -v app_password="$DB_PASSWORD" -v keycloak_password="$KEYCLOAK_DB_PASSWORD" < databases.sql
```

Keep a copy of `passwords` somewhere safe. If the databases or a Keycloak are there already, do as [step 3](../going-online.md#3-the-database) says.

## Step 4: settings

In the same terminal, run the block of [step 4](../going-online.md#4-settings) as it is, with your name in `PUBLIC_URL`. Then set the user that Keycloak will run as, Unraid's 99:

```sh
sed -i 's/^KEYCLOAK_USER=.*/KEYCLOAK_USER=99:0/' app.env
```

(In a new terminal, first repeat `cd`, `PG=` and `. ./passwords` from step 3.)

## Step 5: Keycloak

**A Keycloak that serves other apps:** do as [that case](../going-online.md#or-a-keycloak-that-exists) says, with these files under `/mnt/user/appdata/sunquizzed`. In its template, keep **Network Type** and add `quiz` under **Additional Networks** (before Unraid 7.4, `docker network connect quiz <its name>`), add the two Paths, and add `--import-realm` to Post Arguments.

An unchanged Keycloak gets the app's realm and look from two files:

```sh
docker run --rm --user 0 -v /mnt/user/appdata/sunquizzed/keycloak:/out --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-files
```

Then, in the Docker tab, press **Add Container**, turn on **Advanced View**, and fill in the first column. Ports, paths and variables are added with "Add another Path, Port, Variable".

| Field | Step 5: Keycloak | Step 6: the app |
|---|---|---|
| Name | `keycloak` | `sunquizzed` |
| Repository | `quay.io/keycloak/keycloak:26.8.4` | `ghcr.io/rickardrockard/sunquizzed:latest` |
| Network Type | Custom: `quiz` | Custom: `quiz` |
| Extra Parameters | `--env-file /mnt/user/appdata/sunquizzed/keycloak.env --user 99:0 --restart unless-stopped --memory 1g --log-opt max-size=10m --log-opt max-file=3` | `--env-file /mnt/user/appdata/sunquizzed/app.env --user 99:100 --security-opt no-new-privileges --restart unless-stopped --memory 2g --log-opt max-size=10m --log-opt max-file=3` |
| Post Arguments | `start --import-realm` | |
| Port | **none** | Container port `8080`, host port `8090` |
| Path 1 | `/opt/keycloak/data/import` from `/mnt/user/appdata/sunquizzed/keycloak/import`, read only | `/var/lib/sunquizzed/media` from `/mnt/user/sunquizzed/media`, read/write |
| Path 2 | `/opt/keycloak/providers` from `/mnt/user/appdata/sunquizzed/keycloak/providers`, read only | |
| Variables | none: they are in the env file | none: they are in the env file |

With the project's Keycloak image instead: Repository `sunquizzed-keycloak`, no Post Arguments, no paths, no `--user`; build and copy it, and write `keycloak.env`, as [step 5](../going-online.md#or-the-projects-keycloak-image) says.

- **Never give Keycloak a port.**
- The settings and passwords stay in the two env files, not in Unraid's template. After a change there: **Edit** the container and **Apply**.
- The Docker tab tells when there is a newer image of the app: see [Upgrade](#upgrade).

## Step 6: the app

Make the media folder, Unraid's user's to write:

```sh
mkdir -p /mnt/user/sunquizzed/media /mnt/user/backups/sunquizzed
chown 99:100 /mnt/user/sunquizzed/media && chmod 775 /mnt/user/sunquizzed/media
```

Then **Add Container** again, with the second column above, and check `docker logs sunquizzed`. Port `8090` listens on all of the server's addresses. That is fine with the proxy on the router; with a proxy on this server, see [step 6](../going-online.md#6-the-app) about IPv6.

## Step 7: only to move a Compose installation

Starting empty, skip it. Otherwise follow [step 7](../going-online.md#7-moving-from-an-installation-made-with-compose), copying the backup to `/mnt/user/backups/sunquizzed/`. In 7.4, add the variable `KEYCLOAK_OLD_ADMIN_PASSWORD` to the `keycloak` container and **Apply**. For 7.5:

```sh
cd /mnt/user/appdata/sunquizzed
bash restore.sh --postgres postgres /mnt/user/backups/sunquizzed/sunquizzed-<date>
```

## Steps 8 to 10: proxy, `TRUSTED_PROXY`, administrator

Set up the proxy of [step 8](../going-online.md#8-the-reverse-proxy): [Nginx on OPNsense](opnsense.md), or [SWAG](#if-the-proxy-runs-on-unraid-swag) on this server. Then find the proxy's address as [step 9](../going-online.md#9-trusted_proxy) says, set it, and **Edit** and **Apply** `sunquizzed`:

```sh
sed -i 's/^TRUSTED_PROXY=.*/TRUSTED_PROXY=192.168.1.1/' /mnt/user/appdata/sunquizzed/app.env
```

For [step 10](../going-online.md#10-the-administrator-registration-and-invites), this prints the administrator's password:

```sh
grep '^ADMIN_PASSWORD=' /mnt/user/appdata/sunquizzed/passwords
```

Then, for [step 11](../going-online.md#11-after-a-restart-of-the-server), turn on [Auto-Start](#when-the-array-stops-and-starts); for step 12, [the nightly backup](#back-up-every-night); and end with [step 14](../going-online.md#14-check-that-it-is-right).

## Log in with Google

Optional. Do [at Google](../going-online.md#at-google) as the guide says, and add the two lines to `/mnt/user/appdata/sunquizzed/app.env`. Then:

```sh
cd /mnt/user/appdata/sunquizzed
docker run --rm --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-update | docker exec -i keycloak bash
```

**Never run it without the pipe: its output holds the secret.** Then **Edit** and **Apply** `sunquizzed`, which reads `app.env` again. With the project's Keycloak image, put the lines in `keycloak.env` and **Edit** and **Apply** `keycloak` instead of the command. The rest, also a shared Keycloak and turning it off, is in [the guide](../going-online.md#log-in-with-google).

## When the array stops and starts

Unraid stops the containers made on its page, and starts again **only those with Auto-Start on**. In the Docker tab, turn Auto-Start on for your PostgreSQL, `keycloak` and `sunquizzed`, and keep PostgreSQL first. No wait times are needed: the app and Keycloak are started again until the database answers. Stop and start the array once to see that all three come back.

The guide's `run-*.sh` also work instead of the page. Unraid then lists the two as "3rd Party", without Auto-Start, and `--restart unless-stopped` starts them with Docker.

**The database is in your PostgreSQL container, and the two containers hold no data.** After Docker's vDisk is made anew, create the network `quiz` again, load the image again and add the containers from their templates.

## Back up every night

Instead of the crontab, install **User Scripts** from the Apps tab, and add a script with a daily schedule. Run it once by hand:

```sh
#!/bin/bash
backups=/mnt/user/backups/sunquizzed
bash /mnt/user/appdata/sunquizzed/backup.sh --postgres postgres "$backups" &&
    find "$backups" -maxdepth 1 -name 'sunquizzed-*' -mtime +30 -exec rm -rf {} +
```

To restore a backup, over the running app. It cannot be undone, so make a backup of today's data first:

```sh
bash /mnt/user/appdata/sunquizzed/restore.sh --postgres postgres /mnt/user/backups/sunquizzed/sunquizzed-<date>
```

## Upgrade

**First read [what has changed](../../CHANGELOG.md)** since your version: some versions need a step of their own, once. Then back up, and note the version that you have:

```sh
cd /mnt/user/appdata/sunquizzed
bash backup.sh --postgres postgres /mnt/user/backups/sunquizzed
docker exec sunquizzed sunquizzed-start version
```

Then, in the Docker tab, press **Check for Updates**, and **apply update** on `sunquizzed`. If you built the image before, keep it with `docker tag sunquizzed sunquizzed:before`, the name to go back to, and **Edit** `sunquizzed` instead, write `ghcr.io/rickardrockard/sunquizzed:latest` in Repository, and **Apply**.

Then get the new files:

```sh
cd /mnt/user/appdata/sunquizzed
version=$(docker exec sunquizzed sunquizzed-start version)
for file in databases.sql backup.sh restore.sh; do
    curl -fsSLO https://raw.githubusercontent.com/rickardrockard/sunquizzed/v$version/hosting/$file
done
docker run --rm --user 0 -v /mnt/user/appdata/sunquizzed/keycloak:/out --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-files --overwrite
docker restart keycloak
docker run --rm --env-file app.env ghcr.io/rickardrockard/sunquizzed:latest keycloak-update | docker exec -i keycloak bash
```

The last line brings the realm up to date, as [step 13](../going-online.md#13-upgrade) says, which also has the case of a Keycloak whose administrator has another password. If this page names a newer Keycloak than your container, **Edit** `keycloak`, write that version in Repository, and **Apply**, before the last line.

`app.env` must have `KEYCLOAK_USER=99:0`: without it, Keycloak cannot read the new files and does not start. With the project's Keycloak image: instead of the last three commands, build and copy that image again, and **Edit** and **Apply** `keycloak`.

**To go back,** **Edit** `sunquizzed`, write the version from before in Repository, such as `:1.0.0` for `:latest`, **Apply**, and restore the backup.

## A test version

Do [step 15](../going-online.md#15-try-unfinished-work-beside-it), with `/mnt/user/appdata/sunquizzed-test/media` for its folder and `chown 99:100`. The terminals of step 15 are **Console** on a container's icon.

For its step 3, in Unraid's terminal, `cp app.env app-test.env` in `/mnt/user/appdata/sunquizzed` and change the settings there, such as with `nano app-test.env`. Then **Add Container**, choose `sunquizzed` under **Template**, change the name, repository, host port and media path, write `app-test.env` for `app.env` in **Extra Parameters**, and **Apply**. A newer version is under **Check for Updates**.

## If the proxy runs on Unraid: SWAG

Use this only if no other machine, such as your router, is the proxy. Unraid's own pages use ports 80 and 443, so map other host ports to SWAG's, such as 180 to 80 and 1443 to 443, and forward the router's 80 and 443 to those. Add `quiz` to `SUBDOMAINS` and set up the certificate as [SWAG's guide](https://docs.linuxserver.io/general/swag/) says.

Save this as `/mnt/user/appdata/swag/nginx/proxy-confs/sunquizzed.subdomain.conf`:

```nginx
upstream sunquizzed {
    server 192.168.1.20:8090;
    keepalive 64;
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name quiz.*;
    include /config/nginx/ssl.conf;
    client_max_body_size 60m;
    location / {
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_pass http://sunquizzed;
    }
    location /api/live {
        include /config/nginx/proxy.conf;
        proxy_pass http://sunquizzed;
    }
}
```

In the same `nginx` folder:

- `nginx.conf`: change `worker_connections 1024;` to `worker_connections 2048;`.
- `ssl.conf`: the line `add_header Strict-Transport-Security …` must not start with `#`. That is HSTS.

Restart SWAG. Its fail2ban blocks an address outside your network for 10 minutes after 5 "401" answers in 10 minutes, which the app gives someone who opens a page that needs a login without one. To lift it: `docker exec swag fail2ban-client set nginx-unauthorized unbanip <address>`.

`TRUSTED_PROXY` is then the gateway of the network `quiz`, or SWAG's own address if it is on `br0` ("Host access to custom networks" must then be on).

## What is tried, and what is only read

**Tried** on Linux, not on Unraid: containers with the options and user ids of the table, and the command line that Unraid's page builds from them, with login, uploads and games; an upgrade with a built image, with the container made anew as Apply does; and SWAG's image of December 2026 with its own configuration files and the file above, against the app under Compose.

**Only read:** everything that is Unraid itself. From the source of Unraid 7.4.1: [the Add Container page](https://github.com/unraid/webgui/blob/7.4.1/emhttp/plugins/dynamix.docker.manager/include/CreateDocker.php) with Additional Networks and Apply, [what stops and starts with Docker](https://github.com/unraid/webgui/blob/7.4.1/etc/rc.d/rc.docker) and the [Docker tab](https://github.com/unraid/webgui/blob/7.4.1/emhttp/plugins/dynamix.docker.manager/include/DockerContainers.php). Also [Docker's restart rule](https://docs.docker.com/engine/containers/start-containers-automatically/), [start order](https://docs.unraid.net/unraid-os/using-unraid-to/run-docker-containers/managing-and-customizing-containers/), shares, User Scripts, the SSH setting, that Apply is grey at first ([source](https://github.com/unraid/webgui/blob/7.4.1/emhttp/plugins/dynamix/include/DefaultPageLayout/BodyInlineJS.php)), Let's Encrypt, the router, `br0` and fail2ban's blocking.
