// Makes the realm file for an own Keycloak from the one of our Keycloak image, keycloak/realm.json,
// with what keycloak/bin/start-keycloak sets afterwards: the settings of keycloak/realm-settings, and
// the client's secret. @REALM@ and @SECRET@ stand for the realm's name and the secret until "keycloak-files"
// or "keycloak-realm" runs.
//   node realm.mjs <realm.json> <realm-settings> <out>
import { readFileSync, writeFileSync } from 'node:fs';

const [source, lock, out] = process.argv.slice(2);
const realm = JSON.parse(readFileSync(source, 'utf8'));
for (const line of readFileSync(lock, 'utf8').split('\n')) {
  // "-NAME" is for a realm that is there already: realm.json switches these off in a new one.
  if (!line || line.startsWith('#') || line.startsWith('-')) continue;
  const [, key, value] = /^([A-Za-z]+)=(.+)$/.exec(line) ?? [];
  if (!key) throw new Error(`Not a setting: ${line}`);
  realm[key] = /^(true|false|[0-9]+)$/.test(value) ? JSON.parse(value) : value;
}
const client = realm.clients.find((each) => each.clientId === 'sunquizzed');
client.secret = '@SECRET@';
realm.realm = '@REALM@';
writeFileSync(out, `${JSON.stringify(realm, null, 2)}\n`);
