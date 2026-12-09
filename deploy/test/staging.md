# Staging on the VPS, behind Cloudflare (DEC-114, IR1050, IR1051, IR1052)

Staging is a second shared environment beside the lab server's test environment. It is the same stack, deployed the
same way (`deploy.sh` and the workflow "Deployment") on a VPS (Biznet Gio Cloud). Only people on an e-mail list can
open it.

Staging has a domain of its own, whose DNS Cloudflare serves. Each app and Keycloak has a host name of that domain. A
Cloudflare Tunnel on the VPS sends each host name to the app's port on the VPS's loopback, behind one Cloudflare Access
application that lets in the e-mail list with a one-time code. People need only a browser.

The VPS's public address publishes nothing of the stack; its ports are on `127.0.0.1` (`PUBLISH_ADDR`). The real broker
stays in the lab. Its own tunnel publishes it as `mqtt.<domain>`, behind an Access application that admits one service
token. The stack's `broker-link` signs in with that token, so the IoT bridge reaches the nodes without any port open in
the lab or on the VPS.

```
browser ── https://customer.<domain> ── Cloudflare (Access: e-mail list) ── tunnel ac-staging ── VPS 127.0.0.1:3200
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
   firewall. Docker bypasses ufw for the ports it publishes, so staging publishes its ports on `127.0.0.1` only.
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
   - Public hostnames: add the six host names of the apps and Keycloak, with the services in the table above.
2. **Sign-in method**: Settings > Authentication: *One-time PIN* on.
3. **Access application `AC staging`**: Access > Applications > Add an application > Self-hosted.
   - Domains: the same six host names.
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

## Later

- **The iOS apps** need a host name for the Core API (`api.<domain>` → `http://localhost:3205`). Access cannot sit in
  front of it with an e-mail sign-in, because the apps send their own bearer token. It needs its own Access rule, for
  example a bypass with rate limiting.
- **SSH through Cloudflare**: once the tunnel works, SSH can go through Access (`ssh.<domain>`, `cloudflared access
  ssh`). The public SSH port can then close in Biznet Gio's firewall.
