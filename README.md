# Sunquizzed

A real-time multiplayer quiz game. A host creates a quiz, starts a session and controls the pace while everyone answers at once. Usually the faster the correct answer, the higher the score; a quiz, or a single question, can instead give the same points however fast, or have no time limit.

Quizzes can be written and played: the host's screen shows the questions, and players answer on phones, tablets or computers. See the [roadmap](docs/roadmap.md).

Docker Compose, as below, is the quick way to try the app. To have it on the internet, follow [the guide](docs/going-online.md), which needs no Compose. It needs HTTPS and your own passwords.

## Run the game

You need Docker with Compose 2.30 or newer (`docker compose version`).

```sh
docker compose up
```

This builds the images, then starts PostgreSQL, the backend and the frontend, each when the one before it is healthy, and beside them [Keycloak](#accounts), which keeps the accounts. The first build downloads dependencies and takes a few minutes. Open <http://localhost:8090>. Add `-d --wait` to run in the background and return when everything is healthy.

A warning that the `buildx` plugin was not found is harmless: Compose builds the images without it.

| To | Run |
|---|---|
| Stop, keeping the data | `docker compose down` (after Ctrl+C, or from another terminal) |
| Upgrade, keeping the data | [Back up](#back-up-and-restore), then `git pull`, `docker compose build --pull` and `docker compose up -d --wait` (Docker Compose 2.30 or newer). Online, see [who may register](#who-may-register) |
| Reset, **deleting all data** | `docker compose down --volumes` |
| Read the logs | `docker compose logs -f` |
| Save or bring back the data | [Back up and restore](#back-up-and-restore) |

Started services come back by themselves after a crash or a restart of the computer; those you stopped stay stopped. Each keeps at most 30 MB of log.

### Logs and metrics

`docker compose logs backend` tells of games started and ended, failed logins and errors. An error response of the server has an `id`; search the log for it to see what went wrong. With `LOG_FORMAT=ecs` in `.env`, the app logs JSON lines. Wrong passwords are in `docker compose logs keycloak`, with the user name.

The metrics, in the format of Prometheus, are running games, players, live connections, errors by code, memory, database connections and file space. They are not served through the app's port:

```sh
docker compose exec frontend wget -qO- http://backend:8080/actuator/prometheus
```

### Play

1. On the computer with the big screen, open the app with [its network address](#open-it-on-a-phone-or-another-device), such as `http://192.168.1.20:8090`. With `localhost`, phones cannot use the address and QR code on the screen.
2. Under "Your quizzes", [log in](#accounts) and make a quiz with at least one question, then press "Start game". A question is "Multiple choice" (any number of answers may be correct, and players pick all of them), "Pick one" (exactly one is correct), "True or false" or "Free text" (players type the answer; those you list as accepted are right at once, and you judge the others during the game). Each also comes "with media", for a picture, sound or video. In "Match pairs" you write 2 to 6 pairs; players get the right side in a random order, move each item into place, and score only if all pairs are right. Under "Question types", on the page with your quizzes, you can also make types of your own, choosing what a question contains and how players answer.
3. Players scan the QR code, or open the address and type the PIN and a nickname. Tabs in one browser count as the same player.
4. Press "Start the game" when everyone is in, and go on at your own pace. A question with a time limit is first shown without its options or text field, for its delay: 3 seconds, or 5 with media, unless you set another (0 to 60) in the editor. Then they appear and the clock starts. In the editor, the quiz says whether faster answers score more (the usual), there is a time limit where speed gives no extra points, or no time limit; each question may choose for itself. Without a time limit, the options or text field appear at once, and the question closes when everyone has answered or you end it. In a multiple choice question, players pick their answers and then press the send button; in pick one and true or false, the first press sends; in free text, they type and then send. A sent answer cannot be changed.

The globe changes the language between English and Swedish.

A running game goes on when the app restarts, with players and points kept. If a question was on the screen, the game goes back to the step before it, and asks the question again when the host goes on. A game is removed 30 minutes after the host's page was last connected, or after 24 hours at the latest. Quizzes are kept, and so are the results of games in which a question closed and the host or a player was logged in: users see theirs under "Your games".

### How many players

Measured with simulated players on the server's own machine, a 24-thread desktop, so without Wi-Fi or phones; a smaller server is slower.

- A game takes 200 players, and they all get each result within 0.1 s.
- 4 full games and a fifth of 195 players can run at once; then the limit of 1000 live connections is reached. Answers took under 0.5 s, also when 800 answered in the same instant.
- One network address, such as a school, gets 500 connections: two full games, not three. Games already on go on undisturbed.
- In 40 runs, one after another, of four full games with pictures, the backend used at most 1.4 GB of its 2 GB.
- Pictures matter if the players are outside your home. One is at most 300 kB, so 200 phones are sent up to 60 MB: about 5 s at 100 Mbit/s upload and 24 s at 20 Mbit/s (calculated). On a slow line, use few pictures or give a long time to read.
- A restart in a game of 200: all are back within about 6 s, and the question is asked again.

### Settings

Settings come from environment variables or an untracked `.env` file:

| Variable | Default | Meaning |
|---|---|---|
| `FRONTEND_PORT` | `8090` | Port on this machine. The game is reachable from your network; `127.0.0.1:8090` limits it to this machine |
| `PUBLIC_URL` | empty | The address that players use, such as `https://quiz.example.com`, if it is not the one that pages are opened on, or has [another domain](#host-names). Scheme, host and optionally port |
| `TRUSTED_PROXY` | empty | The address or range of an [HTTPS proxy](#behind-an-https-proxy) in front of the app |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | empty | [Log in with Google](docs/going-online.md#log-in-with-google): both or neither, and an https `PUBLIC_URL` |
| `DB_PASSWORD` | `sunquizzed-dev-only` | **Development default, never for a real deployment.** It is set when the database is first created: see [Change the passwords](#change-the-passwords) |
| `KEYCLOAK_DB_PASSWORD` | that of `DB_PASSWORD` | Keycloak's own database role. Any text; a change applies at the next start |
| `KEYCLOAK_ADMIN_PASSWORD` | `sunquizzed-dev-only` | **Development default, never for a real deployment.** Keycloak's administrator, used by [`reset-password`](#forgotten-passwords). See below to change it |
| `KEYCLOAK_OLD_ADMIN_PASSWORD` | `sunquizzed-dev-only` | The previous administrator password, needed once when changing one that was not the default |
| `KEYCLOAK_CLIENT_SECRET` | `sunquizzed-dev-only` | **Development default, never for a real deployment.** What the app proves itself to Keycloak with. A change applies at the next start |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | empty | The login of [the administrator](#the-administrator). Without both there is none |

The limits of [media files](#media-files) are settings too. None is needed to start or to upgrade.

A new `KEYCLOAK_ADMIN_PASSWORD` applies at the next `docker compose up` if the old one was the default. Otherwise set `KEYCLOAK_OLD_ADMIN_PASSWORD` to the old one for that start. If neither is right, Keycloak stops with an error in its log, and the app runs without login.

With an `https` `PUBLIC_URL`, or an `http` one that is not an address of this computer or of a home network, the app is taken to be online. It then **does not start** while any of the four is at its development default: `docker compose up` fails, and `docker compose logs settings-check` names those to set. Some versions of Compose also name them in the output of `up`. Nor does it serve the description of its API, `/api/openapi`.

#### Change the passwords

A new installation only needs them in `.env` before its first start. These steps are for one that has run, and keep its data. In the app's folder (add `-p <name>` after `compose` for a [second copy](#run-a-second-copy)):

1. Start the database. The empty `PUBLIC_URL=` lets it start also when the app refuses to:

   ```sh
   PUBLIC_URL= docker compose up -d --wait db
   ```

2. [Back up](#back-up-and-restore), and keep a copy of `.env`, if you have one.
3. Make four passwords, of letters and digits: run `openssl rand -hex 24` four times.
4. Change the password in the database. It asks for the new `DB_PASSWORD` twice and shows nothing:

   ```sh
   docker compose exec db psql -U sunquizzed -d sunquizzed -c '\password'
   ```

5. Put all four in `.env`, replacing any lines with these names:

   ```sh
   DB_PASSWORD=<the one from step 4>
   KEYCLOAK_DB_PASSWORD=<the second>
   KEYCLOAK_ADMIN_PASSWORD=<the third>
   KEYCLOAK_CLIENT_SECRET=<the fourth>
   ```

   If the old administrator password was one of your own, also set `KEYCLOAK_OLD_ADMIN_PASSWORD` to it.
6. Run `docker compose up -d --wait`, then log in.

A [backup](#back-up-and-restore) from before holds the old administrator password: to restore one, set `KEYCLOAK_OLD_ADMIN_PASSWORD` to it.

`KEYCLOAK_ADMIN_PASSWORD` and `KEYCLOAK_CLIENT_SECRET` may not contain `$$`, `${` or `\$`, start or end with a space, or hold a line break: Keycloak would read them differently, so it refuses to start. `KEYCLOAK_DB_PASSWORD` may be any text.

### Accounts

Keycloak keeps the accounts, in the database. It needs about 0.6 GB of memory, more while many log in at once, and at most 1 GB. Hosts register with a user name and a password, while [they may](#who-may-register). Its login pages are under `/auth`; its administration pages are not served at all. Hosts log in to reach their quizzes: "Log in" on the start page, and "Register" on the login page the first time. Players need no account. A user deletes their account under "Your account". A login ends after 12 hours. Keycloak's pages are in the app's language.

After the fifth wrong password for a user name, logging in with that name is refused for about a minute, also with the right password. Each further wrong one locks it again, for a minute longer at every fifth, up to 15 minutes. A successful login, or 12 hours without a wrong password, starts the count again. Two wrong passwords within a second lock for a minute at once. The page says "wrong username or password" either way: wait, then try again. The lock ends by itself, but anyone who knows a name can lock it, and keep it locked by going on. Restarting Keycloak does not lift it; [`reset-password`](#forgotten-passwords) does.

Hosts register once, with a user name and a password of at least 8 characters that is not the user name or a very common one. The app sends no email, so whoever runs it resets a forgotten password. Log in before the players arrive, so that a lock does not hold up the game.

- **Passwords cross a local network unencrypted**, so use one that is not used elsewhere. Online use needs HTTPS.
- A login [behind an HTTPS proxy](#behind-an-https-proxy) needs `TRUSTED_PROXY`, and [another domain](#host-names) `PUBLIC_URL`.
- Whoever registers first gets the quizzes made before there was login, answers included, at each of their logins. Deleting that account deletes them. **After upgrading an installation that has quizzes, register before anyone else does.**
- Cookies ignore ports: every other app on the same host receives the session cookie, and must be trusted.
- If Keycloak does not run, players can still join games, and a host who is logged in already can host; no one new can log in.

#### Who may register

[The administrator](#the-administrator) chooses, and it applies at once:

- `open`: anyone who can open the app.
- `approval`: those with an [invite](#invites), which anyone may ask for.
- `closed`: those with an invite.

Accounts that exist log in under every mode. Until one is chosen it is `open`, but **`closed` with an `https` `PUBLIC_URL`**: an installation that was online before there was this setting stops taking registrations without an invite when it is upgraded, until the administrator opens it. The choice is kept apart for the two, so that one made at home never opens the app online. While the app cannot tell whether one may register, nobody can.

#### Invites

- An invite is a link that gives one account, in every mode, and works for 14 days. The app sends no email: the administrator copies the link and sends it. It is shown once; a lost link is replaced by a new one, and then the old one stops working.
- Whoever has the link can use it, so verify an email address before relying on it.
- Asking for an invite takes an email address. The address is stored with the request, and then with the account that the invite gives. The administrator sees it.
- No more are asked for while 100 requests are stored, approved ones included, until the administrator removes some or they are used or run out.
- If registering with a link stops halfway, after a user name was chosen, open the link again and log in.

#### The administrator

One login beside the accounts, at `/admin` in the app, such as <http://localhost:8090/admin>: to choose who may register and to manage users and what they made. It neither hosts nor plays, and its password opens everyone's data. To set it up, add both lines to `.env` and run `docker compose up -d`:

```sh
ADMIN_USERNAME=admin
ADMIN_PASSWORD='<at least 15 characters>'
```

Use a random password, such as one from `openssl rand -hex 24`. Keep the single quotes: without them Compose reads a `$` as the start of a variable. With a shorter password there is no administrator, and `docker compose logs backend` says so.

**To change the password**, or to replace a forgotten one, edit `.env` and run `docker compose up -d` again. That ends the administrator's sessions, and hosts have to log in again; running games go on. Without the two lines there is no administrator.

Five wrong passwords from one address lock it for 15 minutes. **[Behind a proxy](#behind-an-https-proxy) that is not in `TRUSTED_PROXY`, everyone counts as one address:** a stranger's five wrong passwords then lock the administrator out too. Over plain HTTP the password crosses the network unencrypted.

#### Forgotten passwords

The [administrator](#the-administrator) can give a user a new password, and lift a lock. Without one:

```sh
docker compose exec keycloak reset-password <user name>
```

It prints a temporary password, which the user must replace at the next login, and ends the user's sessions in Keycloak. A user who is reset this way, or blocked in Keycloak, keeps open sessions in the app for at most 12 hours, and an administrator who is disabled in Keycloak stays administrator here that long. `docker compose restart backend` ends them at once; running games go on.

#### A deletion that stopped half way

A deletion now finishes by itself: if Keycloak cannot delete the user, the backend tries again every 30 seconds and at each start, and logs a warning until then. Only an earlier version, without this, could leave an account whose user was gone from Keycloak. In the repository's folder, list such accounts (add `-p <name>` after `compose` for a [second copy](#run-a-second-copy)):

```sh
docker compose exec -T db psql -U sunquizzed -d sunquizzed < backend/maintenance/lost-accounts.sql
```

It changes nothing. If every account in the list should go, **with its quizzes, and its name and answers in saved games**, run:

```sh
docker compose exec -T db psql -U sunquizzed -d sunquizzed -v remove=yes < backend/maintenance/lost-accounts.sql
```

If Keycloak's database was lost and made again, every account is without a user, and the second command would remove them all.

### Media files

Images, sound and video that hosts upload to their questions are kept in a folder, and the database says whose they are. Hosts add them in the question editor, and see and delete them under "Your files".

| Variable | Default | Meaning |
|---|---|---|
| `MEDIA_FOLDER` | a Docker volume | A folder of this machine instead: see below |
| `MEDIA_IMAGE_MB` | `5` | Largest image, 1 to 50 (1 MB is 1024 × 1024 bytes) |
| `MEDIA_SOUND_MB` | `5` | Largest sound file |
| `MEDIA_VIDEO_MB` | `50` | Largest video |
| `MEDIA_TOTAL_GB` | `100` | All files together. When full, nobody can upload until it is raised or files are deleted |
| `MEDIA_USER_GB` | `10` | The files of one account together |

Uploads are also refused when the disk of the folder has less than 1 GB free. Accepted are JPEG and PNG images, which are stored as smaller JPEGs, MP3 and M4A (AAC) sound, and MP4 or MOV video with H.264. Other files, HEVC video among them, are refused.

A file stays until its owner deletes it, or deletes the question, quiz or account that used it. [A backup](#back-up-and-restore) holds them too.

#### From a link

The app can fetch the sound or video of a YouTube link into a host's own files, through a [MeTube](https://github.com/alexta69/metube) that you run yourself. Nothing of this is there unless `METUBE_ADDRESS` is set.

| Variable | Default | Meaning |
|---|---|---|
| `METUBE_ADDRESS` | empty | Where the app reaches MeTube, such as `192.168.1.10:8081`. An `https://` address and a path are allowed; a user name, a query or a fragment stop the app from starting |

- **MeTube must not be on the internet.** It has no login of its own, so anyone who reaches it can use it.
- Set `DELETE_FILE_ON_TRASHCAN` in MeTube to `true`, or to `ask` where your MeTube offers it. The app then has MeTube delete its copy of each file that it has fetched. With `true`, what you remove from the list in MeTube yourself is deleted from the disk too. Without either the copies stay, and the administrator's page says so.
- The administrator turns it on. After that, everyone with an account may use it.

#### A folder instead of a volume

To put the files on a disk of your choice, make the folder **before the first start** and let the app write to it. The backend runs as user 10001 and group 0, and nginx must be able to read:

```sh
sudo mkdir -p /srv/sunquizzed/media
sudo chown 10001:0 /srv/sunquizzed/media
sudo chmod 775 /srv/sunquizzed/media
```

Then set `MEDIA_FOLDER=/srv/sunquizzed/media` in `.env`, with the full path, and run `docker compose up -d`. A folder that Docker makes itself belongs to root, and uploads then fail: the backend says so in its log. Run the commands above and restart. Files uploaded before you change the folder are not moved: copy them over first (`docker compose cp backend:/var/lib/sunquizzed/media/. <folder>`, then the `chown` with `-R`).

### Back up and restore

```sh
scripts/backup.sh /srv/sunquizzed/backups
```

It saves all quizzes, accounts, results and media files in a new folder such as `sunquizzed-2026-12-29-030000`, while the app runs. It needs bash and Docker, but no terminal, and exits with a status other than 0 if it failed, leaving nothing. Only the user who ran it can read the folder. **Keep a backup as safe as your `.env`**: it holds password hashes, email addresses, the Keycloak client secret in plain text and Keycloak's private signing keys. **Keep a copy of `.env` somewhere safe as well**: the backup does not hold it. Copy backups to another disk or machine.

For a [second copy](#run-a-second-copy), or if the app was started under another project name (`docker compose ls` shows it, also for Unraid's Compose Manager), add `-p <name>` before the folder.

#### To restore

1. Stay calm: the backup is only read, never changed. If the app still runs, first [make a backup](#back-up-and-restore) of it as it is now: a restore that has begun cannot be undone.
2. Get the app's code on the machine, and put your `.env` back in its folder. On a new machine, no need to start the app first. A [media folder](#a-folder-instead-of-a-volume) of your own must be made first.
3. In the app's folder, run this with the folder of the backup, and type `yes` when asked:

   ```sh
   scripts/restore.sh /srv/sunquizzed/backups/sunquizzed-2026-12-29-030000
   ```

4. Wait until it says `Restored`, then log in and look at your quizzes.

It **replaces everything** in the app with the backup: what was made since is gone, games started since end, and an account that was deleted after the backup comes back, to be deleted again. Games that ran when the backup was made come back as they were then, and are removed at once if they started more than 24 hours ago. It refuses a backup that was cut short or damaged, before changing anything. If it stops half way, fix what it says and run the same command again. `-p <name>` restores into another copy (see below), and `--yes` skips the question where there is no terminal.

Accounts keep their passwords. So does Keycloak's administrator: `KEYCLOAK_ADMIN_PASSWORD` must be what it was at the time of the backup, or set `KEYCLOAK_OLD_ADMIN_PASSWORD` to that. The other passwords and secrets may be new ones.

#### Try a backup in a copy

This leaves the app as it is. The copy needs a port and media files of its own: your `.env` would otherwise give it those of the app. In the app's folder, in a terminal that you close afterwards:

```sh
export FRONTEND_PORT=8091 MEDIA_FOLDER=media    # "media": a Docker volume of the copy's own
scripts/restore.sh -p sunquizzed-try /srv/sunquizzed/backups/sunquizzed-2026-12-29-030000
```

Open <http://localhost:8091> (or the machine's address), log in and look. Then, in the same terminal, remove the copy:

```sh
docker compose -p sunquizzed-try down --volumes
```

If the media files are too large for a Docker volume, set `MEDIA_FOLDER` to another [folder](#a-folder-instead-of-a-volume) instead, never to the app's. The script refuses the folder of an app that has containers, also stopped ones. It cannot know of one whose containers were removed with `down`, or see that two paths lead to the same folder, as they can on a NAS: read the folder that it names before you type `yes`.

#### Every night

With cron, `0 3 * * * /path/to/sunquizzed/scripts/backup.sh /path/to/backups` does it. Without Compose, see [the guide](docs/going-online.md#12-back-up-every-night).

### Host names

The app answers to IP addresses, names without a dot, names under `.local`, `.lan`, `.internal` or `.home.arpa`, and the host of `PUBLIC_URL`. Other names get "421 This host name is not known to the app": a page on the internet could use them to reach the app on your network. If you open the app by another name, such as one that your router gives this machine, set `PUBLIC_URL`, for example `http://quizbox.fritz.box:8090`.

### Open it on a phone or another device

On another device, `localhost` means that device. Use this machine's address on the local network instead:

| This machine | Run | The address is |
|---|---|---|
| Linux | `ip -4 route get 1.1.1.1` | after `src` |
| macOS | `ipconfig getifaddr en0` (try `en1` if empty) | the output |
| Windows | `ipconfig` | "IPv4 Address" of the Wi-Fi or Ethernet adapter |

Then open `http://<address>:8090` on the device (or your `FRONTEND_PORT`). A host name containing `_` does not work, so use the IP address. If this machine is on both cable and Wi-Fi it has two addresses; if one fails, try the other.

#### If the device cannot connect

**On Android, check the browser's permission first.** A browser may need permission to reach devices on your network. On one Android phone, Chrome asked for access to local devices and the game loaded once that was allowed; Firefox on the same phone only said "unable to connect", without asking. So try Chrome and allow the access. If you denied that question earlier, or it never appears, check Chrome's [Local network access setting](https://support.google.com/chrome/answer/114662?co=GENIE.Platform%3DAndroid) under More > Settings > Site settings. On Android 17 or later, the permission an app may need is [Nearby devices](https://developer.android.com/privacy-and-security/local-network-permission): Settings > Apps > your browser > Permissions.

Type the whole address, starting with `http://` (the app itself has no `https`). Then find out whether the device reaches the game at all: run `docker compose logs -f frontend` and reload the page on the device. A new line at that moment means it got through, whatever address it shows; ignore the `127.0.0.1` / `Wget` lines, which are the health check. No new line means the request was stopped on the way, and these narrow down where:

| Try | If not, or if it fails |
|---|---|
| Does the device's address, in its Wi-Fi settings, start with the same three numbers as this machine's? | It is probably on another network. Join the same one, not a guest network |
| Turn off mobile data and any VPN on the device, and any VPN on this machine, then look up its address again. Leave them off while playing | Go on to the next check |
| Does another browser on the device work? | If only one browser fails, check that browser: see below |
| Does another device on the same Wi-Fi work? | If none does, check the router and this machine's firewall. If others do, check the first device |

- **Browser permission on an iPhone or iPad.** [Safari needs no permission](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy); for another browser, turn it on under Settings > Privacy & Security > Local Network if it is listed. For Android, see the top of this section.
- **Router.** Guest networks, and "client isolation" or "AP isolation", stop devices from reaching each other, sometimes only between Wi-Fi devices: a wired computer that connects does not rule this out.
- **Firewall on this machine.** On Windows and macOS, allow incoming connections for Docker. On Linux, Docker's published ports [bypass ufw](https://docs.docker.com/engine/network/packet-filtering-firewalls/), so a missing `ufw` rule is normally not the reason; other firewalls and hand-written rules can be.

### Behind an HTTPS proxy

The app serves plain HTTP. For HTTPS, put a proxy in front of it. [What the app needs of any proxy](docs/going-online.md#8-the-reverse-proxy) is in the guide.

With Nginx, this does all of it, and keeps its connections to the app open, so that a flood of requests does not use up its ports. Put it in the `http` block, with your own name, certificate and address of the app, and set `worker_connections` to at least 2048 in the `events` block:

```nginx
upstream sunquizzed {
    server 127.0.0.1:8090;
    keepalive 64;  # connections to the app are kept open
}
map $http_upgrade $connection_upgrade {
    default upgrade;
    "" "";
}
server {
    listen 80;
    server_name quiz.example.com;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl;
    server_name quiz.example.com;
    ssl_certificate     /etc/ssl/quiz.example.com/fullchain.pem;
    ssl_certificate_key /etc/ssl/quiz.example.com/privkey.pem;
    client_max_body_size 60m;
    # HSTS: browsers use only HTTPS for this name, for a year. Add it once HTTPS works.
    add_header Strict-Transport-Security "max-age=31536000" always;

    location / {
        proxy_pass http://sunquizzed;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
    }
}
```

Then set `TRUSTED_PROXY` to the address that the proxy connects from, as `docker compose logs frontend` shows it for a request through the proxy. It is what makes the app believe those two headers: without it, logging in fails, the live connection is refused unless `PUBLIC_URL` is the address of the proxy, and everyone shares the [limits against misuse](docs/adr/0020-limits-against-misuse.md) that are counted by address, such as those for wrong PINs, registrations and live connections: a room of players can then use them up for all others, and a stranger can lock [the administrator](#the-administrator) out. Name only an address that nothing but the proxy can connect from: with a proxy on the same machine, also set `FRONTEND_PORT=127.0.0.1:8090`. One proxy is supported, not a chain.

A test runs the app behind such a proxy: see [e2e/README.md](e2e/README.md#behind-an-https-proxy).

### Run a second copy

To run a second copy, give it its own project name and port. It gets its own database and accounts:

```sh
FRONTEND_PORT=8091 docker compose -p sunquizzed-2 up
```

If your `.env` sets `MEDIA_FOLDER`, give the second copy another one.

Use the same `-p` to stop or reset that copy.

## Test the running game

With the game running:

```sh
docker compose run --rm --build e2e
```

See [e2e/README.md](e2e/README.md), also for the limits that a run of all tests reaches.

## Start a working session

```sh
./start
```

This syncs with GitHub, shows the status and opens Claude Code with the project lead, who tells you where things stand, suggests the next step and asks any open questions. `./start --status` shows the status only.

You need Docker with Compose, Git, Python 3, an authenticated GitHub CLI (`gh`) and Claude Code. The first time, Claude Code asks whether you trust the folder.

## How it is organised

| Path | Contents |
|---|---|
| `docs/roadmap.md` | Goal and milestones |
| `docs/tasks/` | Tasks for the current milestone |
| `docs/questions.md` | Questions waiting for the user |
| `docs/architecture.md`, `docs/contracts/`, `docs/adr/` | Design, the contracts between backend and frontend, and the reasons |
| `docs/process.md` | How agents plan, build, review and merge |
| `.claude/agents/` | The roles: lead, architect, backend, frontend, platform, tester, reviewer |
| `scripts/project.py` | Status, and the check that keeps instructions within `scripts/limits.json` |
| `scripts/favicon.py` | Makes the icons from the symbol `logo` in `frontend/public/icons.svg`: change that, run this, commit |

## Security

[SECURITY.md](SECURITY.md) says how to report a fault in private.

## License

Sunquizzed is under the [MIT license](LICENSE). Two parts of the repository are others' work, under their own:

- The fonts Fraunces and Atkinson Hyperlegible Next, and their copies in Keycloak's theme: the SIL Open Font License 1.1 ([Fraunces](frontend/src/theme/fonts/OFL-fraunces.txt), [Atkinson Hyperlegible Next](frontend/src/theme/fonts/OFL-atkinson-hyperlegible-next.txt)).
- The Maven wrapper, `backend/mvnw` and `mvnw.cmd`: the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

The one image also holds [a notice](hosting/NOTICE) for what else it is made of.
