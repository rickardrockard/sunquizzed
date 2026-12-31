# Example: Nginx on an OPNsense router

The router is the reverse proxy of [Put it on the internet](../going-online.md#8-the-reverse-proxy), with the plugins **os-nginx** and **os-acme-client**. **Not tried on OPNsense**: see the end. Here the router is `192.168.1.1` and the server `192.168.1.20`.

## 1. Free ports 80 and 443

System, Settings, Administration ([docs](https://docs.opnsense.org/manual/settingsmenu.html)): set **TCP port** to another, such as `8443`, and tick the box under **HTTP Redirect** that disables the redirect rule. Save, and log in again at `https://192.168.1.1:8443`.

## 2. Certificate: Services, ACME Client

1. Settings: enable the plugin and auto renewal. Accounts: add one for Let's Encrypt.
2. Challenge Types: HTTP-01, service "OPNsense Web Service", interface WAN (or use DNS-01).
3. Automations: add "Restart Nginx (OPNsense plugin)".
4. Certificates: `quiz.example.com`, with that challenge type and automation. Issue it.

## 3. Proxy: Services, Nginx, Configuration

Fields that are not named here stay as they are. Turn on the advanced mode of a form to see them all.

| Where | Set |
|---|---|
| General Settings, Global HTTP Settings | Worker Connections `4096` |
| Upstream, Upstream Server | Server `192.168.1.20`, port `8090`, priority `1` |
| Upstream, Upstream | That server; **Keepalive** `64` |
| HTTP(S), Security Headers | Strict-Transport-Security time `31536000` |
| HTTP(S), Location, first | URL Pattern `/`, the upstream, **Upstream Keepalive Support** |
| HTTP(S), Location, second | URL Pattern `/api/live`, the upstream, **WebSocket Support** |
| HTTP(S), HTTP Server | Listen `80`, `[::]:80` and HTTPS `443`, `[::]:443`; server name `quiz.example.com`; both locations; the certificate; **HTTPS Only**; the security header; Maximum Body Size `60m` |
| General Settings | Enable nginx, then Apply |

**Both locations** need the upstream, and both must be chosen on the HTTP server. Without that for `/api/live`, ordinary pages work, but no game does: every `/api/live` is answered 400.

Leave off "Enable Security Rules" (the web application firewall), "Limit Requests" and caching. The plugin's bot blocking, by the browser's name, needs no change. If a tool of yours, such as a monitor, gets "banned", see Services, Nginx, Banned.

## 4. Firewall: Firewall, Rules, WAN

Pass TCP to **This Firewall**, ports 80 and 443. Forward nothing to the server, and allow nothing else in: OPNsense's own pages must not answer from the internet.

At home, the name then leads to the router itself, so no "NAT loopback" is needed.

## 5. The server

`TRUSTED_PROXY` is the router's address on the server's network, here `192.168.1.1`: check it as in [step 9](../going-online.md#9-trusted_proxy). Then do [step 14](../going-online.md#14-check-that-it-is-right), and check that `https://quiz.example.com:8443` does **not** open from mobile data.

**IPv6:** Nginx itself listens on IPv6 and reaches the app over IPv4, so the app sees the visitor's real IPv6 address. You may add an `AAAA` record; the rule of step 4 must then pass IPv6 too, and ACME validation must work over it.

## What is tried, and what is only read

**Tried:** stock Nginx 1.30.9, the version of OPNsense's [ports](https://github.com/opnsense/ports/blob/master/www/nginx/version.mk), with the configuration that the plugin's [templates](https://github.com/opnsense/plugins/tree/deb9d4f040d5ee95e36a19c1c679d9791a13e4b8/www/nginx/src/opnsense/service/templates/OPNsense/Nginx) (os-nginx 1.36) give for the choices above, without the parts that only OPNsense's build has: a flood of requests, login, uploads, a live game and the check of connections.

**Only read:** OPNsense itself, its menus and firewall, the ACME client ([source](https://github.com/opnsense/plugins/tree/deb9d4f040d5ee95e36a19c1c679d9791a13e4b8/security/acme-client)), [Nginx on OPNsense](https://docs.opnsense.org/manual/how-tos/nginx.html), and IPv6.
