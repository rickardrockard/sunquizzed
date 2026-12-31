# The app's one image

nginx and the backend in one container (ADR 0026), beside a PostgreSQL 15 to 18 and a Keycloak 26.8.4 or newer. How to run it, and every setting, is in [Put it on the internet](../docs/going-online.md).

| File | What it is |
|---|---|
| `Dockerfile` | Built from the repository root: `docker build -f hosting/Dockerfile -t sunquizzed .` |
| `NOTICE` | What others made, in the image: `/usr/share/doc/sunquizzed/`, beside our `LICENSE` |
| `start` | The entry point: the app, `keycloak-files`, `keycloak-realm` and `version` |
| `databases.sql` | The two roles and databases, once |
| `backup.sh`, `restore.sh` | For a server without Compose. Beside other realms, the restore takes only `sunquizzed` out of the backup, with Keycloak's own export and import |
| `realm.mjs` | Makes the realm file from `keycloak/realm.json`, while building |

`e2e/hosting-test.sh` tests all of it.

## Test versions

A branch as an image, `:preview` and `:preview-<commit>`, never `latest` or a version. In GitHub: Actions, **Publish**, **Run workflow**, choose the branch and `preview`, or:

```sh
gh workflow run publish.yml --ref <branch> -f what=preview
```

The branch must have this way of publishing: merge `main` into an older one. Checks that have passed for the commit, such as those of its pull request, are not run again. How to run one is in [step 15](../docs/going-online.md#15-try-unfinished-work-beside-it).

**Old ones** stay until removed, at no cost for a public package. To remove one, open the package `sunquizzed` on GitHub and delete the version tagged `preview-<commit>`. It also has an untagged version for each processor, which releases have too: delete only those whose digest `docker buildx imagetools inspect ghcr.io/rickardrockard/sunquizzed:preview-<commit>` listed before.
