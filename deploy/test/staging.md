# Staging on the VPS, behind Cloudflare (DEC-114, IR1050, IR1051, IR1052, IR1058, IR1059)

Staging is a second shared environment beside the lab server's test environment. It is the same stack, deployed the
same way (`deploy.sh` and the workflow "Deployment") on a VPS (Biznet Gio Cloud). Only people on an e-mail list can
open it.

Staging has a domain of its own, whose DNS Cloudflare serves. Each app and Keycloak has a host name of that domain. A
Cloudflare Tunnel on the VPS sends each host name to the app's port on the VPS's loopback, behind one Cloudflare Access
application that lets in the e-mail list with a one-time code. People need only a browser.

The VPS's public address publishes nothing of the stack; its ports are on `127.0.0.1` (`PUBLISH_ADDR`). The real broker
stays in the lab. Its own tunnel publishes it as `mqtt.<domain>`, behind an Access application that admits one service
token. The stack's `broker-link` signs in with that token, so the IoT bridge reaches the nodes without any port open in
the lab or on the VPS. The iOS apps reach the Core API on `api.<domain>` with their own token, and sign in on
Keycloak's page behind the same Access application (§8).

```
browser ── https://customer.<domain> ── Cloudflare (Access: e-mail list) ── tunnel ac-staging ── VPS 127.0.0.1:3200
iOS app ── https://api.<domain> ── Cloudflare (Access: Bypass; rate limit) ── tunnel ac-staging ── VPS 127.0.0.1:3205
VPS broker-link ── mqtt.<domain> ── Cloudflare (Access: service token) ── tunnel ac-lab ── lab broker :1883
```

| Host name | Tunnel service (on the VPS) | What |
| --- | --- | --- |
| `customer.<domain>` | `http://localhost:3200` | Customer app |
| `partner.<domain>` | `http://localhost:3201` | Partner app |
| `technician.<domain>` | `http://localhost:3202` | Technician app |
| `admin.<domain>` | `http://localhost:3203` | HQ app |
| `portal.<domain>` | `http://localhost:3204` | Portal (every service address) |
| `auth.<domain>` | `http://localhost:8281` | Keycloak (sign-in pages, e-mail links) |
| `api.<domain>` | `http://localhost:3205` | Core API for the iOS apps (`/v1/` only, §8) |
| `mqtt.<domain>` | `tcp://<broker address>:1883`, on the **lab's** tunnel | the real broker |

The steps below are done once, by hand: in the Cloudflare dashboard, on the VPS, and on the lab server. Keep the real
broker's address and login, and the service token, out of the repository.

## 1. The domain on Cloudflare

1. In the Cloudflare dashboard, add the domain as a site (Free plan).
2. At the registrar, replace the domain's name servers with the two that Cloudflare shows.
3. Wait until the site says *Active*. This takes minutes to hours.

The host names above are made by the tunnels in steps 3 and 5. Cloudflare's certificate covers them, so do not add DNS
records for them by hand.

## 2. The VPS

1. Ubuntu (22.04 or later), x86_64.
   - Install Docker with the Compose plugin, 2.24 or later. Ubuntu's `docker.io` with `docker-compose-v2` and
     `docker-buildx` will do.
   - Install `git`, `python3` and `openssl`.
   - Add the deploying user to the group `docker`.
   - The VPS has 3 GB of memory, and the running stack takes about 2.7 GB, so the images are not built there. The
     workflow builds them on a GitHub-hosted runner and pushes them to GitHub Container Registry
     (`ghcr.io/aquarius0715/ac-*`). The deployment on the VPS pulls them with the job's own token (IR1051).
   - Add 4 GB of swap for the peaks:
     `sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab`.
2. Firewall: allow SSH only, with `sudo ufw allow OpenSSH && sudo ufw enable` and the same rule in Biznet Gio's own
   firewall. Docker bypasses ufw for the ports it publishes, so staging publishes its ports on `127.0.0.1` only. Step
   7.2 closes SSH too, once it goes through the tunnel.
3. As the deploying user, run `bash deploy/test/setup.sh staging` from a checkout. It asks for:
   - the domain (for example `example.com`);
   - the Access service token for `mqtt.<domain>` (step 5; press Enter to add it later in `~/ac-staging/env` as
     `REAL_MQTT_ACCESS_ID` and `REAL_MQTT_ACCESS_SECRET`);
   - the broker's login.

   It writes `~/ac-staging/env` with staging's own secrets, installs the unit `ac-staging-boot`, and prints the runner
   steps and the host names. An environment file from the first set-up (IR1050, private address `10.250.0.1`) has no
   domain: remove `~/ac-staging/env` before you run it again. setup.sh also removes that set-up's unit
   `ac-staging-address`.
4. Register the runner with the label `ac-staging` only. Do not add `ac-test`, or the lab server's jobs would run on the
   VPS.

## 3. The tunnel and Access for the apps

Use Cloudflare Zero Trust's Free plan (up to 50 users), with a team name of your choice.

1. **Tunnel `ac-staging`**: Networks > Tunnels > Create a tunnel > Cloudflared.
   - Install the connector on the VPS with the command the page shows (Debian, 64-bit; it ends with
     `sudo cloudflared service install …`).
   - Public hostnames: add the seven host names of the apps, Keycloak and the Core API, with the services in the table
     above.
2. **Sign-in method**: Settings > Authentication: *One-time PIN* on.
3. **Access application `AC staging`**: Access > Applications > Add an application > Self-hosted.
   - Domains: the six host names of the apps and Keycloak (not `api.<domain>`, §8).
   - Policy: *Allow*, include *Emails* with the list of addresses.
   - One sign-in then opens all six host names.
4. Check that `https://customer.<domain>` asks for the e-mail address before anything else, and that an address not on
   the list gets no code.

## 4. People on the list

Open `https://customer.<domain>` (or `partner.`, `technician.`, `admin.`, `portal.`). Enter your e-mail address and
then the code that Cloudflare sends to it. Then sign in to the app with a demo user.

The demo users' password is the one in staging's `DEMO_USER_PASSWORD`, not the repository's. Mail goes only to Mailpit
on the VPS. Read it through an SSH tunnel: `ssh -L 8225:127.0.0.1:8225 <vps>`, then <http://localhost:8225>.

## 5. The real devices (through Cloudflare, no port opened)

1. **Tunnel `ac-lab`**: create it like `ac-staging`, and install its connector on the lab server.
   - Public hostname `mqtt.<domain>`, service type **TCP**, URL `<broker address>:1883`.
2. **Service token**: Access > Service Auth > Create a service token `ac-staging-broker`. Copy its Client ID and Client
   Secret; Cloudflare shows the secret once.
3. **Access application `AC lab broker`**: Self-hosted, domain `mqtt.<domain>`.
   - Policy: action *Service Auth*, include *Service Token* `ac-staging-broker`.
   - Nothing else is let in.
4. On the VPS, `~/ac-staging/env` has `REAL_MQTT_ACCESS_HOST=mqtt.<domain>`, `REAL_MQTT_ACCESS_ID` and
   `REAL_MQTT_ACCESS_SECRET` (setup.sh asks for them). With them, a deployment starts `broker-link`
   (`deploy/test/compose.broker-link.yaml`, cloudflared `access tcp`). The bridge connects to
   `tcp://broker-link:1883`.

`REAL_MQTT_COMMANDS=1` (written by setup.sh) lets staging switch the real air conditioner, as the test environment
does, so both environments send commands to the same air conditioner. To make staging read-only, set it to `0` in
`~/ac-staging/env` or in the Environment secret.

## 6. GitHub

1. Settings > Environments > `staging`: allow deployments from the tags `staging*` only.
2. Add `staging*` to the tag ruleset that keeps the test tags to the owner.
3. Optional: the secret `AC_STAGING_ENV_FILE`, with the content of `~/ac-staging/env`. Without it, the job reads the
   server's file.
4. To deploy, tag a commit of main, for example `staging1.0.0r0`, and push the tag. Once CI has passed on that commit,
   the job "Build the staging images" runs on GitHub, then "Deploy to staging" runs on the VPS's runner.

On the VPS: `AC_ENV=staging bash ~/ac-staging/deploy.sh status | reset`.

## 7. Protection beyond Access (IR1058)

Access keeps out everyone not on the list, and Cloudflare's DDoS protection covers every host name it proxies, also
on the Free plan. These steps close the paths around them: the VPS's public address, the requests that Access lets
through (a session on the list, or a path with a Bypass policy) and the VPS itself. Do them in this order.

### 7.1 Rotate the tunnel's token

The token of `ac-staging` was pasted in a chat once. On its page in Networks > Tunnels, refresh (rotate) its token, then
on the VPS install the connector again with the new token:
`sudo cloudflared service uninstall && sudo cloudflared service install <new token>`. Check that
`https://customer.<domain>` still opens.

### 7.2 SSH through Cloudflare, and no open port

While the VPS publishes SSH, its public address can be attacked directly, past Cloudflare. Once SSH goes through the
tunnel, the address publishes nothing.

1. Until then, on the VPS, allow SSH keys only and ban repeated failures:
   - `/etc/ssh/sshd_config.d/00-ac.conf` with `PasswordAuthentication no`, `KbdInteractiveAuthentication no` and
     `PermitRootLogin no`, then `sudo systemctl reload ssh`. Keep the current session open and check a new login with
     your key first.
   - `sudo apt install fail2ban` (its `sshd` jail is on by default on Ubuntu).
2. Tunnel `ac-staging` > Public hostnames: add `ssh.<domain>`, service **SSH**, URL `localhost:22`.
3. Access > Applications: a self-hosted application `AC staging SSH`, domain `ssh.<domain>`, policy *Allow* with only
   the addresses of the people who run the server.
4. On your computer: install `cloudflared`, and add to `~/.ssh/config`:

   ```
   Host ssh.<domain>
     ProxyCommand cloudflared access ssh --hostname %h
     User <the deploying user>
   ```

   `ssh ssh.<domain>` opens the browser for the Access code once, then logs in with your key as before.
5. When that works, remove port 22 from Biznet Gio's firewall and from ufw (`sudo ufw delete allow OpenSSH`). The
   connector reaches `localhost:22` on the loopback, which ufw does not block. If the tunnel is down, Biznet Gio's
   web console still opens the VPS.
6. The VPS then accepts no connection from outside. The deployments are not affected, because the runner and the
   connector open their connections outward.

### 7.3 Security updates

`sudo apt install unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades` (answer *Yes*). Ubuntu then
installs its security updates every day. The VPS does not restart on its own. After a kernel update,
`/var/run/reboot-required` exists: restart it at a quiet time. The unit `ac-staging-boot` starts the stack again.

### 7.4 Cloudflare's settings for the domain (Free plan)

- **SSL/TLS > Edge Certificates**: *Always Use HTTPS* on, *Minimum TLS Version* 1.2. Leave HSTS off here: the apps
  send their own (IR354).
- **Security > WAF > Managed rules**: the *Cloudflare Free Managed Ruleset* is deployed. Leave it on.
- **Security > WAF > Custom rules** (5 on Free): one rule *Block* when the country is not one of yours, for example
  `(not ip.src.country in {"ID" "MY" "JP"})`. It covers every host name, also the paths Access lets through without a
  sign-in. Keep the VPS's own country in the list: broker-link reaches `mqtt.<domain>` through this zone from the
  VPS. Add a country before someone travels.
- **Security > WAF > Rate limiting rules** (1 on Free, counted per IP over 10 seconds, on the URI path only): for the
  Core API and the token endpoint, which the iOS apps reach without an Access sign-in:
  - when *URI Path* starts with `/v1/`, or equals `/realms/ac/protocol/openid-connect/token`;
  - 150 requests per 10 seconds, then *Block* for 10 seconds.

  The web apps' paths do not match it: their BFF calls the Core API on the VPS, not through Cloudflare. Behind it,
  web-edge limits each address to 20 requests a second, and the services limit each member's reads and writes a
  minute (IR1057).
- **Do not turn on *Bot Fight Mode***. On Free, no rule can skip it, and it challenges callers that are not browsers:
  the iOS apps and broker-link.
- **Under Attack Mode** (Overview > Quick Actions) is for an attack in progress only: it challenges every request, so
  the iOS apps and broker-link stop until it is off again.
- **Notifications**: add the DDoS attack alerts that the dashboard offers on the Free plan, to the people who run the
  server.

### 7.5 Access

- **Session duration**: in the application `AC staging`, 24 hours, so a lost laptop's session ends within a day.
- **Second factor**: the one-time code proves the e-mail address only. When everyone on the list has an account with
  a second factor (Google, Microsoft or GitHub), add it as an identity provider in Settings > Authentication and allow
  it in the application instead of the one-time PIN.
- **Logs**: Logs > Access shows each sign-in and each refusal. Look there after an alert.

### 7.6 Memory (as built)

A deployment to staging adds `deploy/test/compose.memory.yaml`: each container has a memory limit well above its own
use (Keycloak 1.5 GB, PostgreSQL 768 MB, a web app 512 MB, a Go service 384 MB, a worker 192 MB). A container that
grows past its limit, for example under a flood of requests, is killed and restarted, and the rest of the stack keeps
running. If one restarts again and again, `docker stats` on the VPS shows which. Raise its limit in that file.

## 8. The iOS apps on staging (IR1059)

The apps call the Core API and three of Keycloak's endpoints themselves, without a browser, so they cannot answer
Access's e-mail code there. Those get Bypass applications. Keycloak's sign-in page stays behind `AC staging`: the
app's sign-in sheet is a browser, and it asks for the e-mail code first. So only people on the list can sign in, and
the Core API takes only the tokens of such a sign-in.

1. **The host name.** Tunnel `ac-staging` has `api.<domain>` → `http://localhost:3205` (§3). web-edge answers there
   with the gateway's `/v1/` routes only, at most 20 requests a second per address (IR1057).
2. **Access application `AC staging API`**: Self-hosted, domain `api.<domain>`. Policy: action *Bypass*, include
   *Everyone*. The Core API checks each request's token itself. The rate limiting rule of §7.4 also counts these
   requests.
3. **Access application `AC staging sign-in endpoints`**: Self-hosted, with three domains, each with its path:
   - `auth.<domain>` path `realms/ac/.well-known/openid-configuration`
   - `auth.<domain>` path `realms/ac/protocol/openid-connect/token`
   - `auth.<domain>` path `realms/ac/protocol/openid-connect/logout`

   Policy: action *Bypass*, include *Everyone*. An application with a path takes precedence over `AC staging` for that
   path. Every other path of `auth.<domain>`, the sign-in page among them, stays behind `AC staging`.
4. **Check** from a computer that is not signed in to Access:
   - `curl -s https://auth.<domain>/realms/ac/.well-known/openid-configuration | head -c 80` shows Keycloak's JSON,
     not Access's page;
   - `curl -s -o /dev/null -w '%{http_code}\n' https://api.<domain>/v1/session` answers `401` (the Core API, no
     token);
   - `https://auth.<domain>/realms/ac/account` and `https://customer.<domain>` still ask for the e-mail address.
5. **The apps.** The repository names no domain. In `service/ios/Signing.local.xcconfig` (git-ignored, next to
   `DEVELOPMENT_TEAM`), add `AC_STAGING_DOMAIN = <domain>`. Build and install as for a phone (IR887). The sign-in
   screen then offers *Staging*. The first sign-in asks for the Access code in the sign-in sheet, then for the demo
   user's password (staging's `DEMO_USER_PASSWORD`). A build without the setting offers the other servers only.
