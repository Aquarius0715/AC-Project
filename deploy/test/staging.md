# Staging on the VPS, behind Cloudflare (DEC-114, IR1050, IR1051, IR1052, IR1060)

Staging is a second shared environment beside the lab server's test environment. It is the same stack, deployed the
same way (`deploy.sh` and the workflow "Deployment") on a VPS (Biznet Gio Cloud). Only people on an e-mail list can
open it.

Staging has a domain of its own, whose DNS Cloudflare serves. Each app and Keycloak has a host name of that domain. A
Cloudflare Tunnel on the VPS sends each host name to the app's port on the VPS's loopback, behind one Cloudflare Access
application that lets in the e-mail list with a one-time code. People need only a browser.

The VPS's public address publishes nothing else of the stack; its ports are on `127.0.0.1` (`PUBLISH_ADDR`). The real ESP32
nodes connect to staging's own broker on TCP 8883, with mutual TLS (§5, IR1060). It is the one port the VPS opens.

```
browser ── https://customer.<domain> ── Cloudflare (Access: e-mail list) ── tunnel ac-staging ── VPS 127.0.0.1:3200
ESP32 node ── mqtts://mqtt.<domain>:8883 (DNS only, mutual TLS) ── VPS device-broker
```

| Host name | Tunnel service (on the VPS) | What |
| --- | --- | --- |
| `customer.<domain>` | `http://localhost:3200` | Customer app |
| `partner.<domain>` | `http://localhost:3201` | Partner app |
| `technician.<domain>` | `http://localhost:3202` | Technician app |
| `admin.<domain>` | `http://localhost:3203` | HQ app |
| `portal.<domain>` | `http://localhost:3204` | Portal (every service address) |
| `auth.<domain>` | `http://localhost:8281` | Keycloak (sign-in pages, e-mail links) |
| `mqtt.<domain>` | none: an `A` record to the VPS, DNS only (§5) | the real nodes' broker, port 8883 |

The steps below are done once, by hand: in the Cloudflare dashboard and on the VPS. Keep the domain, the nodes' keys
(`device_tls.h`) and the Wi-Fi login out of the repository.

## 1. The domain on Cloudflare

1. In the Cloudflare dashboard, add the domain as a site (Free plan).
2. At the registrar, replace the domain's name servers with the two that Cloudflare shows.
3. Wait until the site says *Active*. This takes minutes to hours.

The host names above are made by the tunnel in step 3. Cloudflare's certificate covers them, so do not add DNS
records for them by hand. `mqtt.<domain>` is the exception: step 5 adds it by hand, DNS only.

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
2. Firewall: allow SSH, and TCP 8883 for the real nodes (§5), with `sudo ufw allow OpenSSH && sudo ufw enable` and
   the same rules in Biznet Gio's own firewall. Docker bypasses ufw for the ports it publishes, so staging publishes its ports on `127.0.0.1` only.
3. As the deploying user, run `bash deploy/test/setup.sh staging` from a checkout. It asks for:
   - the domain (for example `example.com`);
   - the Access service token for the lab's broker (IR1052): press Enter, as §5's `device-certs.sh init` replaces it;
   - the broker's login: press Enter for the same reason.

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

## 5. The real devices: their own broker on the VPS (IR1060)

The ESP32 nodes connect from the internet to staging's own broker, `device-broker`
(`deploy/test/compose.device-broker.yaml`), on TCP 8883 of the VPS. This is the one port staging opens. Cloudflare does
not carry MQTT on the Free plan, so `mqtt.<domain>` is a DNS-only record that names the VPS's address.

```
ESP32 node ── mqtts://mqtt.<domain>:8883 (mutual TLS) ── VPS device-broker ── tcp://device-broker:1883 ── iot-bridge
```

- **Mutual TLS.** Staging has its own device CA (`deploy/test/device-certs.sh`). It signs the broker's certificate and
  one certificate per node. The broker lets in only a client with a certificate of that CA that is not revoked; others
  fail in the TLS handshake. A node checks the broker's certificate against the same CA and the host name.
- **One login and topic set per node.** The broker takes the certificate's name (`node_1`) as the login and the client
  ID, so a node cannot take another node's session. A node writes only `smarthome/ac/<its name>/{sensors,state,status,command/result}`
  and reads only its own `command` (`docker/mosquitto/device-acl`).
- **The bridge** connects inside the stack on 1883, which is not published, with its own password
  (`docker/mosquitto/bridge-acl`: it reads `smarthome/ac/#` and writes the nodes' commands).
- **The keys** stay on the VPS in `~/ac-staging/device-ca` (this user only). The CA's key is never mounted. The broker
  reads `device-ca/broker` and runs as the VPS's user.

### 5.1 Once, on the VPS and in the dashboards

1. **The certificates and the bridge's login**, as the deploying user, from a checkout of the repository:
   `bash deploy/test/device-certs.sh init mqtt.<domain>`. It makes the CA and the broker's certificate. It writes the
   bridge's password and sets `DEVICE_BROKER_HOST`, `REAL_MQTT_URL=tcp://device-broker:1883`, `REAL_MQTT_USER` and
   `REAL_MQTT_PASSWORD` in `~/ac-staging/env`. With `DEVICE_BROKER_HOST` set, deploy.sh starts `device-broker` and no
   longer starts `broker-link`. If the Environment secret `AC_STAGING_ENV_FILE` is set, copy the new lines into it too.
2. **Biznet Gio's firewall**: allow inbound TCP 8883. If the lab has a fixed public address, allow it from that address
   only. Docker bypasses ufw, so this firewall is the real guard; add `sudo ufw allow 8883/tcp` as well, so ufw's
   list shows the port.
3. **Cloudflare DNS**: an `A` record `mqtt` → the VPS's public address, with the proxy **off** (*DNS only*, grey
   cloud). If the lab's tunnel already has the public hostname `mqtt.<domain>` (the earlier set-up, IR1052), delete
   that hostname first.
4. **Deploy** staging: push a new `staging*` tag on a commit of main that has this change.
5. **Issue each node's certificate**: `bash deploy/test/device-certs.sh issue node_1` (the node's MQTT name). It writes
   `~/ac-staging/device-ca/nodes/node_1/device_tls.h`, the header for the node's firmware. Then flash the node
   (`docs/02-design/device-firmware.md` §9, IR1061).

Check from your computer that the port answers TLS and asks for a certificate:
`openssl s_client -connect mqtt.<domain>:8883 -servername mqtt.<domain> </dev/null` shows the broker's certificate
(`CN=mqtt.<domain>`) and *Acceptable client certificate CA names* with the device CA. A connection without a node
certificate is closed.

### 5.2 Later

- `bash deploy/test/device-certs.sh list` shows each certificate, its state and its end date. The broker's and the
  nodes' are valid 5 years, the CA 10 years.
- A node lost or given away: `bash deploy/test/device-certs.sh revoke node_1`. The script adds it to the list of
  revoked certificates and restarts the broker, so the node can no longer connect. Issue a new certificate with `issue`.
- A new domain: run `init` again with the new host name. It replaces the broker's certificate. The nodes keep theirs,
  but each needs a new `device_tls.h` from `issue`, because the header names the host. Revoke the node first.
- `init` again also writes a new bridge password, so deploy after it.
- The broker logs every connection and refusal: `docker logs ac-staging-device-broker-1`.

`REAL_MQTT_COMMANDS=1` (written by setup.sh) lets staging switch the real air conditioner. To make staging read-only,
set it to `0` in `~/ac-staging/env` or in the Environment secret.

The earlier way, the lab's broker through the lab's tunnel (`broker-link`, IR1052), still works when
`DEVICE_BROKER_HOST` is not set. Nodes flashed for staging's broker no longer send to the lab's broker, so the test
environment no longer sees them.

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
