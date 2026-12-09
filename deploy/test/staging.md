# Staging on the VPS, behind Cloudflare Zero Trust (DEC-114, IR1050)

Staging is a second shared environment beside the lab server's test environment. It is the same stack, deployed the
same way (`deploy.sh`, the workflow "Deployment"), on a VPS (Biznet Gio Cloud). Only people on an e-mail list open it.

There is no domain yet, so staging has no public host name. Its apps, Keycloak and the iOS apps' API are published on a
private address of its own, `10.250.0.1` by default (`PUBLISH_ADDR`). `setup.sh staging` puts that address on a dummy
interface. A Cloudflare Tunnel on the VPS carries traffic for that address, and the people on the list reach it with
the Cloudflare One Agent (WARP), after signing in with a one-time code sent to their e-mail. The VPS's public address
publishes nothing of the stack. Like the lab server, staging is plain HTTP on an IP address and ports, but the traffic
runs inside WARP's encrypted connection.

```
person (WARP, e-mail on the list) ── Cloudflare ── tunnel ac-staging ── cloudflared on the VPS ── 10.250.0.1:3200…
VPS (WARP, service token)         ── Cloudflare ── tunnel ac-lab     ── cloudflared in the lab ── real broker :1883
```

The steps below are done once, by hand, in the Cloudflare dashboard (Zero Trust), on the VPS and on the lab server.
They are not in the repository's automation. Keep the real broker's address and login out of the repository.

## 1. The VPS

1. Ubuntu (22.04 or later), x86_64. Install Docker with the Compose plugin (2.24 or later; Ubuntu's `docker.io` with
   `docker-compose-v2` and `docker-buildx` will do), `git`, `python3` and `openssl`. Add the deploying user to the
   group `docker`.
   - The VPS has 3 GB of memory, and the running stack takes about 2.7 GB. So the images are not built there.
     The workflow builds them on a GitHub-hosted runner and pushes them to GitHub Container Registry
     (`ghcr.io/aquarius0715/ac-*`), and the deployment on the VPS pulls them with the job's own token (IR1051).
   - Add 4 GB of swap for the peaks:
     `sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile && echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab`.
     With more memory later, nothing changes.
2. Firewall: allow SSH only (`sudo ufw allow OpenSSH && sudo ufw enable`, and the same in Biznet Gio's own firewall).
   Docker bypasses ufw for the ports it publishes, so nothing of the stack is published on `0.0.0.0`. Staging
   publishes its ports on the private address, and Mailpit on `127.0.0.1`.
3. As the deploying user: `git clone https://github.com/Aquarius0715/AC-Project.git ~/ac-staging-repo`, then
   `bash ~/ac-staging-repo/deploy/test/setup.sh staging`. It asks for the following:
   - the private address (Enter keeps `10.250.0.1`);
   - the real broker's address, as the lab's tunnel routes it (step 4);
   - the broker's login.

   It then writes `~/ac-staging/env` with staging's own secrets, installs the unit `ac-staging-address` (the dummy
   interface, before Docker) and the unit `ac-staging-boot`, and prints the runner steps.
4. Register the runner with the label `ac-staging` only. Do not add `ac-test`: the lab server's jobs would then
   run on the VPS.

## 2. Cloudflare Zero Trust

Use Zero Trust's Free plan (up to 50 users) and pick a team name; the agent asks for it at sign-in.

1. **Tunnel `ac-staging`**: Networks > Tunnels > Create a tunnel > Cloudflared.
   - Install the connector on the VPS with the command the page shows (Debian/Ubuntu, `cloudflared service install …`).
   - Private networks (CIDR): add `10.250.0.1/32`.
2. **Who may enrol**: Settings > WARP Client > Device enrollment permissions.
   - Add a rule *Allow*, selector *Emails*, with the list of addresses.
   - Login method: *One-time PIN*.
3. **Split tunnels**: Settings > WARP Client > Device settings > the default profile > Split Tunnels.
   - Choose *Include IPs and domains* and add `10.250.0.1/32`. Only staging's traffic then goes through WARP.
   - Why Include mode: the default *Exclude* mode leaves out `10.0.0.0/8`, so staging's address would not reach the
     tunnel. Removing `10.0.0.0/8` from Exclude instead would also send the lab network's 10.100.x.x through WARP.
4. **(Optional) Gateway network policy**:
   - Allow destination `10.250.0.1` for the same e-mail list, and block it for anyone else.
   - The enrolment rule already limits who has the agent; this policy limits each address on its own when the list
     shrinks.

## 3. People on the list

1. Install the Cloudflare One Agent (WARP): Windows, macOS, iOS and Android.
2. Sign in with the team name, then the e-mail address and the one-time code.
3. With the agent connected, open:

| App | Address |
| --- | --- |
| Customer | <http://10.250.0.1:3200> |
| Partner | <http://10.250.0.1:3201> |
| Technician | <http://10.250.0.1:3202> |
| HQ | <http://10.250.0.1:3203> |
| Portal | <http://10.250.0.1:3204> |

The demo users' password is the one in staging's `DEMO_USER_PASSWORD`, not the repository's. Mail goes only to Mailpit
on the VPS. Read it through an SSH tunnel: `ssh -L 8225:127.0.0.1:8225 <vps>`, then <http://localhost:8225>.

## 4. The real devices (through Cloudflare, no port opened)

The nodes stay on the lab's broker. The VPS reaches it through a second tunnel, which runs in the lab, and the VPS
itself is a WARP device with a service token. The lab server's own test environment is unchanged.

1. **Tunnel `ac-lab`**: create it like `ac-staging`, and install its connector on the lab server.
   - Private networks: add the broker's address as a `/32`.
2. **The VPS's service token**: Access > Service Auth > Create a service token, named `ac-staging-vps`.
   - In Device enrollment permissions, add a rule *Service Auth* for that token.
3. **The VPS's profile**: add a WARP device profile for that token (expression: the token's identity).
   - Split Tunnels: *Include*, with the broker's `/32` only.
4. **On the VPS**: install `cloudflare-warp` (Cloudflare's package repository). Write
   `/var/lib/cloudflare-warp/mdm.xml` with `organization` (the team name), `auth_client_id` and
   `auth_client_secret` (the token), then `sudo systemctl restart warp-svc`. Check with `warp-cli status`.
5. **Check from a container**: the IoT bridge connects from a container. Run
   `docker run --rm eclipse-mosquitto:2 mosquitto_sub -h <broker> -p 1883 -u <user> -P <password> -t 'smarthome/ac/#' -C 3 -v`.
   - It must print three readings.
   - If only the host connects, write it down and ask before changing anything.

`REAL_MQTT_COMMANDS=1` (written by setup.sh) lets staging switch the real air conditioner, as the test environment can.
Both environments then send commands to the same air conditioner. Set it to `0` in `~/ac-staging/env` (or in the
Environment secret) to make staging read-only.

## 5. GitHub

1. Settings > Environments > `staging`: allow deployments from the tags `staging*` only. Add `staging*` to the tag
   ruleset that keeps the test tags to the owner, so only the owner can create a staging tag.
2. Optional: the secret `AC_STAGING_ENV_FILE` with the content of `~/ac-staging/env`. Without it, the job reads the
   server's file.
3. To deploy, tag a commit of main, for example `staging1.0.0r0`, and push the tag. CI must pass on that commit. Then
   the job "Deploy to staging" runs on the VPS's runner.

On the VPS: `AC_ENV=staging bash ~/ac-staging/deploy.sh status | reset`.

## Later

- **A domain**: give each app a public host name on the tunnel, behind a Cloudflare Access application with the same
  e-mail list.
  - Set the `*_WEB_URL` and `KEYCLOAK_URL` values to those `https://` addresses. The apps then use `__Host-` cookies.
  - People then need only a browser, no agent.
- **The iOS apps**: they reach staging through WARP on the phone, or later through a public API host name that
  Access leaves to the app's own bearer token.
- **SSH through the tunnel**: sshd also answers on `10.250.0.1`. Once WARP works, SSH there, and close the public SSH
  port in Biznet Gio's firewall.
