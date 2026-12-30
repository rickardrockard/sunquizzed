# The app's one image

nginx and the backend in one container (ADR 0026), beside a PostgreSQL 14-18 and a Keycloak 26.8. How to run it, and every setting, is in [Put it on the internet](../docs/going-online.md).

| File | What it is |
|---|---|
| `Dockerfile` | Built from the repository root: `docker build -f hosting/Dockerfile -t sunquizzed .` |
| `NOTICE` | What others made, in the image: `/usr/share/doc/sunquizzed/`, beside our `LICENSE` |
| `start` | The entry point: the app, `keycloak-files` and `version` |
| `databases.sql` | The two roles and databases, once |
| `backup.sh`, `restore.sh` | For a server without Compose. Beside other realms, the restore takes only `sunquizzed` out of the backup, with Keycloak's own export and import |
| `realm.mjs` | Makes the realm file from `keycloak/realm.json`, while building |

`e2e/hosting-test.sh` tests all of it.
