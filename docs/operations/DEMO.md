# Public demo server

**English** | [Deutsch](DEMO.de.md)

A public demo lets people try the shop and the admin without installing anything. This guide sets
one up on a free Oracle Cloud "Always Free" server (Ampere A1, arm64) – or on a Raspberry Pi at
home behind a Cloudflare Tunnel, without open ports (see
[Raspberry Pi + Cloudflare Tunnel](#raspberry-pi--cloudflare-tunnel)). It uses the normal release
files plus a small **demo kit** (folder [`docker/demo`](../../docker/demo) of the repository):

- the fictional demo "Lindenhafen Live" (the data of the README screenshots): two venues, a curved
  seating plan, six shows (one tonight with check-ins running, one with a waiting-room lobby, one
  admission-only club night), orders over the last weeks, invoices, scanner devices,
- a **3D seat view** of the fictional hall ("View from this seat" at the seated shows) with stage
  lights (light beams, halos, darker base light); the models ship with the image and are original
  work of this project
  ([`packages/core/assets/demo-models`](../../packages/core/assets/demo-models)),
- **demo mode** (`TIX_DEMO_MODE=1`): banner, a published demo login, blocked actions, no real
  e-mails or payments,
- an **automatic reset** (systemd timer): everything is wiped and seeded again, by default every
  6 hours (04:00, 10:00, 16:00, 20:00 Berlin time).

The kit is part of every release after `1.0.0-beta.1` (the image needs the `demo-seed` command).

## What demo mode does

| Area           | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Banner         | Shop and admin show "Demo – everything is reset every day at 04:00, 10:00, 16:00 and 20:00 …, no real tickets, payments or e-mails, enter made-up data only (demo orders are visible to every visitor)". The shop banner links to the admin; the checkout repeats the hint next to the e-mail field.                                                                                                                                                                                                                                                                                                                                                                |
| Demo login     | `/admin/login` shows (and pre-fills) the demo account `TIX_DEMO_ADMIN_EMAIL` / `TIX_DEMO_ADMIN_PASSWORD`. Its role is **event manager**: events, seating plan editor, pricing, orders, box office, statistics, check-in, waiting room, fees, media library. Wrong passwords never lock it (the address-wide limits are skipped for it, the per-client limits stay) and it gets no password reset links.                                                                                                                                                                                                                                                             |
| No super admin | The seed creates a super admin (`TIX_DEMO_OWNER_EMAIL`) with a random password that is never shown – settings, users, backups and banking stay closed to visitors. You can give it a password when you need it (see [below](#signing-in-as-super-admin)).                                                                                                                                                                                                                                                                                                                                                                                                           |
| Blocked        | For the demo account: changing its name, password, two-factor, passkeys and recovery codes, "sign out other sessions", uploading images or symbols, importing files with new images or symbols (the library can be used), deleting library images and symbols, the event cancellation and postponement assistants. For everybody: user management, backups and restore, the scanner APK upload, the metrics token, and saving the settings pages E-mail, PayPal, Security, Scanner, Customer accounts, SEO and custom start-page HTML (all other settings pages are for super admins only anyway). The server refuses them with "Not available in the public demo". |
| E-mail         | Every e-mail goes to the bundled mail catcher [Mailpit](https://mailpit.axllent.org/) – Settings → E-mail is ignored, nothing is ever delivered. Its web UI is **not public** (visitors' order e-mails would be readable by everybody); you open it through an SSH tunnel.                                                                                                                                                                                                                                                                                                                                                                                          |
| Payments       | PayPal is off and never contacted; bank transfer works. Orders get their tickets when an admin records the payment (order → Record payment).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Off            | Customer accounts (the verification e-mail cannot be read; guest checkout works, the order page link is shown after ordering), bank sync runs (FinTS, finAPI, IMAP – setting up bank connections needs the finance role, which the demo account does not have), uploads of backups to an external target, the update check. Search engines are kept out (noindex).                                                                                                                                                                                                                                                                                                  |
| Waiting room   | The show "Starcatchers – Summer Premiere" goes on sale two days after each reset; until then its pre-registration lobby with countdown is open.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Stays as usual | Rate limits, the seat locks, the virtual waiting room engine, the check-in API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

Everything a visitor changes (prices, plans, events, orders) is visible to the next visitor until
the reset. That is the point of a demo; the reset repairs it.

## What you need

| What         | Details                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| An account   | An Oracle Cloud account (Free Tier). Any other Linux server with Docker works the same way, skip Part 1 then. |
| A domain     | For example `demo.example.org`, with an **A** record you can point to the server.                             |
| Nothing else | No SMTP account, no PayPal, no bank: the demo sends nothing out.                                              |

## Part 1: The Oracle Cloud server

Oracle's console changes now and then; the names below were current when this was written. Oracle
describes the free resources in its [Always Free documentation](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

### 1. Create the instance

1. Sign in to the Oracle Cloud console, open **Compute → Instances → Create instance**.
2. **Image and shape → Edit**: image **Canonical Ubuntu 24.04** (or Oracle Linux 9), shape
   **Ampere → VM.Standard.A1.Flex**. 2 OCPU and 12 GB memory are plenty for a demo; the free
   allowance is 4 OCPU and 24 GB in total.
3. **Networking**: create a new virtual cloud network with a **public subnet** and keep
   **Assign a public IPv4 address** switched on.
4. **Add SSH keys**: upload your public key (or let Oracle generate a pair and download it).
5. **Boot volume**: the default (about 50 GB) is enough.
6. **Create**. If Oracle answers "Out of capacity", try another availability domain or try again
   later – free A1 capacity is limited in some regions.

Note the **public IP address** of the instance.

### 2. Open ports 80 and 443 in the cloud firewall

Oracle blocks everything but SSH by default. **Networking → Virtual cloud networks →** your network
**→ Security Lists → Default Security List → Add Ingress Rules**, twice:

| Source CIDR | IP protocol | Destination port |
| ----------- | ----------- | ---------------- |
| `0.0.0.0/0` | TCP         | `80`             |
| `0.0.0.0/0` | TCP         | `443`            |

### 3. Log in and open the ports in the server's own firewall

```bash
ssh -i path/to/key ubuntu@<public-ip>      # Oracle Linux: user opc
```

Oracle's **Ubuntu** images ship their own `iptables` rules that reject everything except SSH, in
addition to the cloud firewall. Open 80 and 443 in front of the REJECT rule and save the rules –
**before** you install Docker (saving later would also write Docker's own rules into the file):

```bash
REJECT_LINE=$(sudo iptables -L INPUT --line-numbers | awk '$2 == "REJECT" { print $1; exit }')
sudo iptables -I INPUT "$REJECT_LINE" -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT "$REJECT_LINE" -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo netfilter-persistent save
sudo iptables -L INPUT --line-numbers      # 80 and 443 now come before REJECT
```

**Oracle Linux** uses firewalld instead:

```bash
sudo firewall-cmd --permanent --add-service=http --add-service=https
sudo firewall-cmd --reload
```

### 4. Install Docker

Ubuntu: follow [Installing Docker → Ubuntu](INSTALL.md#ubuntu) in the install guide (Docker's own
repository has arm64 packages), then add yourself to the `docker` group and log in again:

```bash
sudo usermod -aG docker $USER
exit                                        # and ssh in again
docker compose version                      # 2.23.1 or newer
```

Oracle Linux: follow <https://docs.docker.com/engine/install/rhel/> (the RHEL packages work on
Oracle Linux), then `sudo systemctl enable --now docker`.

### 5. Point the domain to the server

Create an **A** record for your demo domain (e.g. `demo.example.org`) with the public IP. Check it
from the server: `getent hosts demo.example.org` must print that IP before you go on (Caddy needs it
for the certificate).

Using Cloudflare? Grey cloud (**DNS only**) is the simplest choice. With the orange cloud see
[Cloudflare](#cloudflare).

## Part 2: The demo

### 6. Download the files

```bash
export TIX_VERSION=1.0.0-beta.7
sudo mkdir -p /opt/tix-demo && sudo chown $USER: /opt/tix-demo && cd /opt/tix-demo   # root again in step 7
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$TIX_VERSION/docker-compose.yml
KIT=https://raw.githubusercontent.com/Renthner/tix-platform/v$TIX_VERSION/docker/demo
for f in docker-compose.override.yml Caddyfile reset-demo.sh env.demo.example \
  systemd/tix-demo-reset.service systemd/tix-demo-reset.timer; do curl -fLO "$KIT/$f"; done
mv env.demo.example .env && chmod +x reset-demo.sh
```

The folder now holds `docker-compose.yml` (the normal release file), `docker-compose.override.yml`
(demo mode, Mailpit, Caddy, memory limits – read automatically), `Caddyfile`, `.env`,
`reset-demo.sh` and the two systemd units.

### 7. Fill in `.env`

Put your domain into the first line and paste the block:

```bash
DOMAIN=demo.example.org   # <- your demo domain
KEYLINE=$(docker run --rm ghcr.io/renthner/tix:$TIX_VERSION keygen)
sed -i \
  -e "s|^DEMO_DOMAIN=.*|DEMO_DOMAIN=$DOMAIN|" \
  -e "s|^APP_URL=.*|APP_URL=https://$DOMAIN|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" \
  -e "s|^APP_ENCRYPTION_KEYS=.*|$KEYLINE|" \
  -e "s|^TIX_VERSION=.*|TIX_VERSION=$TIX_VERSION|" \
  .env
grep -E '^(DEMO_DOMAIN|APP_URL|TIX_VERSION|TIX_DEMO_ADMIN_EMAIL|TIX_DEMO_ADMIN_PASSWORD)=' .env
```

Optional changes in `.env`:

- `TIX_DEMO_ADMIN_EMAIL` / `TIX_DEMO_ADMIN_PASSWORD`: the published demo login (it is public –
  never reuse a real password).
- Imprint and privacy policy: see [Imprint and privacy of the demo](#imprint-and-privacy-of-the-demo)
  below (`TIX_DEMO_OPERATOR_*` and the optional `TIX_DEMO_*_URL` overrides).
- `TIX_DEMO_RESET_TIMES` / `TIX_DEMO_RESET_TIMEZONE`: what the banner announces (keep it in line
  with the timer, step 9).
- `TIX_WEB_PROCESSES`, `TIX_MEM_LIMIT`: two web processes in 3 GB are plenty; with 4 OCPU / 24 GB
  you may use 4 and `5g`.
- Leave Settings → Security alone: never make two-factor authentication mandatory in a demo (the
  shared demo login cannot set it up; the page is locked in demo mode anyway).
- The image tag: the pinned version above, or the channel `next` (newest release) if the demo
  should follow every release (`./reset-demo.sh --pull` then updates).

#### Imprint and privacy of the demo

A public website needs an imprint and a privacy policy. The seed builds both as built-in shop pages
(English and German) from the legal templates, filled with the data of the person running the demo,
plus a demo notice. Set these lines in `.env` before the first seed (the next reset applies
changes):

| Variable                         | Meaning                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `TIX_DEMO_OPERATOR_NAME`         | Name of the person or organisation running the demo (imprint, controller).            |
| `TIX_DEMO_OPERATOR_ADDRESS`      | Postal address, lines separated by `\n`, e.g. `Example Street 1\n12345 Example City`. |
| `TIX_DEMO_OPERATOR_EMAIL`        | Contact e-mail address, e.g. `demo@example.org`.                                      |
| `TIX_DEMO_OPERATOR_PHONE`        | Optional phone number.                                                                |
| `TIX_DEMO_HOSTING_NOTE`          | Hosting provider for the privacy policy (English, plain text).                        |
| `TIX_DEMO_HOSTING_NOTE_DE`       | The same in German (empty = the English text).                                        |
| `TIX_DEMO_SUPERVISORY_AUTHORITY` | Competent data protection authority.                                                  |
| `TIX_DEMO_LOG_RETENTION`         | Retention of web server logs, e.g. `14 days`.                                         |

The first three are required together – if one is missing, all operator data are ignored. Without
them the pages carry the placeholders of the templates. `TIX_DEMO_IMPRINT_URL`,
`TIX_DEMO_PRIVACY_URL` and `TIX_DEMO_TERMS_URL` stay optional overrides: an external address wins
over the built-in page (the demo has no terms of its own, so the checkout checkbox stays without a
link unless you set the terms URL). The templates are a starting point, not legal advice – have the
text reviewed.

Then hand the folder to root – `.env` holds the database password and the key ring:

```bash
sudo chown -R root:root /opt/tix-demo && sudo chmod 600 /opt/tix-demo/.env
```

From now on run the commands in `/opt/tix-demo` with `sudo` (or as root).

### 8. First start and seed

```bash
sudo ./reset-demo.sh
```

The first run downloads the images (a few minutes), starts everything, lets Caddy fetch the
certificate and seeds the demo (about two to five minutes on A1). It ends with
`[reset-demo] done in … s`. Open `https://demo.example.org` – the shop shows the banner – and
`https://demo.example.org/admin/login` with the demo login.

### 9. Reset automatically

```bash
sudo cp systemd/tix-demo-reset.service systemd/tix-demo-reset.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now tix-demo-reset.timer
systemctl list-timers tix-demo-reset.timer   # next run: 04:00, 10:00, 16:00 or 20:00 Berlin time
```

The units expect the kit in `/opt/tix-demo`; edit `WorkingDirectory` and `ExecStart` otherwise.
Logs: `journalctl -u tix-demo-reset.service` and `/opt/tix-demo/reset.log` – check them now and
then, a failed reset only shows up there (or add `OnFailure=` with your own notification unit to
the service). Reset right now: `sudo systemctl start tix-demo-reset.service` (or
`sudo ./reset-demo.sh`).

The timer resets **every 6 hours** – recommended, so nobody's changes stay visible for long.
**Once a night** instead: download `systemd/tix-demo-reset.timer.d/nightly.conf` from the kit to
`/etc/systemd/system/tix-demo-reset.timer.d/`, set `TIX_DEMO_RESET_TIMES=04:00` in `.env`, then
`sudo systemctl daemon-reload && sudo systemctl restart tix-demo-reset.timer` and
`sudo docker compose up -d` (new banner text).

The script only removes volumes it created itself (they carry the kit folder as a label) and
refuses to run when containers of the same project name come from another folder.

## Running the demo

### Reading the demo e-mails

The mail catcher listens on the server's loopback interface only. Open a tunnel from your own
computer and browse to <http://localhost:8025>:

```bash
ssh -i path/to/key -L 8025:127.0.0.1:8025 ubuntu@<public-ip>
```

E-mails to the fictional buyers of the seed (`@example.org`) are skipped on purpose; the catcher
shows the e-mails of orders visitors place.

### Signing in as super admin

The demo has no public super admin. To look at the settings yourself, give the seeded owner
account a password (until the next reset):

```bash
cd /opt/tix-demo
sudo docker compose run --rm tix create-admin --email owner@demo.example.org --name Owner --reset
```

The new password is printed once. Even the super admin cannot change the blocked settings or
users while demo mode is on.

### Updating to a new release

```bash
sudo -i                      # the folder belongs to root
cd /opt/tix-demo
NEW=<new version>
curl -fLO https://github.com/Renthner/tix-platform/releases/download/v$NEW/docker-compose.yml
KIT=https://raw.githubusercontent.com/Renthner/tix-platform/v$NEW/docker/demo
for f in docker-compose.override.yml Caddyfile reset-demo.sh; do curl -fLO "$KIT/$f"; done
chmod +x reset-demo.sh
sed -i "s|^TIX_VERSION=.*|TIX_VERSION=$NEW|" .env
./reset-demo.sh --pull
```

Compare `.env` with the new `env.demo.example` of the kit for new variables. With the channel
`next` in `.env` a plain `./reset-demo.sh --pull` is enough. Old images: `docker image prune`.

### Cloudflare

With the orange cloud, set SSL/TLS to **Full (strict)** and let Caddy trust Cloudflare's address
ranges, otherwise every visitor appears with a Cloudflare address (rate limits would hit everybody
at once). Put this block at the very top of the `Caddyfile` (current list:
<https://www.cloudflare.com/ips/>) and run `docker compose up -d --force-recreate caddy`:

```text
{
	servers {
		trusted_proxies static 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
	}
}
```

`TRUSTED_PROXIES=private_ranges` in `.env` stays: TIX trusts Caddy, Caddy trusts Cloudflare.

No open ports at all: see [Raspberry Pi + Cloudflare Tunnel](#raspberry-pi--cloudflare-tunnel) (the
same setup works on any server).

### Trying the kit locally

To test the kit on a laptop before you rent anything, use plain HTTP: in `.env` set
`DEMO_DOMAIN=:80`, `DEMO_HTTP_PORT=18140`, `DEMO_HTTPS_PORT=18443` and
`APP_URL=http://localhost:18140`, then run `./reset-demo.sh` and open <http://localhost:18140>.
Remove it with `docker compose down -v`.

## Raspberry Pi + Cloudflare Tunnel

The demo also runs on a Raspberry Pi at home – **no port forwarding, no public IP**. A
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/)
connects outwards to Cloudflare; Cloudflare serves `https://demo.example.org` and passes the
requests through the tunnel:

```text
Visitor -> Cloudflare (HTTPS) -> tunnel -> cloudflared (container) -> Caddy (plain HTTP) -> TIX
```

The kit switches over with `docker-compose.tunnel.yml` and `Caddyfile.tunnel`: Caddy then serves
plain HTTP on the Pi's loopback interface only (no certificates, ports 80/443 stay closed), keeps the
"being reset" page and `X-Robots-Tag`, and cloudflared runs as a container next to it. Like Caddy,
cloudflared keeps running during a reset. Caddy believes the visitor address (`CF-Connecting-IP`)
only from the cloudflared container (fixed address `10.213.149.10`), so the per-IP limits and the
login lockout count every visitor separately – not the whole tunnel as one client. A forged header
from anywhere else is ignored.

Skip Part 1 (Oracle) – the steps below replace it. Part 2 applies with the changes noted here.

### What you need for the Pi

| What                    | Details                                                                                                                                                                                                                                                   |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Raspberry Pi 4 or 5     | **4 GB RAM or more**. 2 GB is not supported: during a reset the application (about 800 MB), the seed run beside it (about 400 MB), PostgreSQL, the small services, Docker and the system need about 1.7 GB – a 2 GB Pi swaps heavily or kills containers. |
| A USB SSD (recommended) | PostgreSQL writes constantly and every reset rewrites the whole database: SD cards wear out within months and are slow. Any small SSD in a USB 3 case works; an SD card is fine for a short test.                                                         |
| Power and cooling       | The official power supply and a case with a heat sink or fan – a throttling Pi makes resets slow.                                                                                                                                                         |
| Ethernet                | A cable is more reliable than Wi-Fi.                                                                                                                                                                                                                      |
| A domain on Cloudflare  | The domain's DNS is managed by Cloudflare (the free plan is enough). The tunnel itself is free.                                                                                                                                                           |

### P1. Prepare the Pi

1. **Raspberry Pi Imager** → device "Raspberry Pi 4" (or 5) → operating system **Raspberry Pi OS
   Lite (64-bit)** (Docker needs 64-bit) → storage: the USB SSD (or SD card).
2. **Edit settings**: hostname (e.g. `tix-demo`), user and password, **SSH with your public key**
   (password authentication off; optional if you use Raspberry Pi Connect, see below), time zone.
   Wi-Fi: leave it empty if you use a cable; for a Wi-Fi Pi enter the (guest) network here.
3. Write the image, plug the SSD into a **blue USB 3 port**, remove the SD card and power up.
   Current Pi 4 bootloaders try USB when there is no SD card; a Pi 5 boots from USB out of the box.
   If the Pi 4 does not start from USB, boot once from an SD card with Raspberry Pi OS and run
   `sudo raspi-config` → **Advanced Options → Boot Order → USB Boot**, then
   `sudo rpi-eeprom-update -a` and reboot without the card.
4. Log in and update:

   ```bash
   ssh <user>@tix-demo.local
   sudo apt update && sudo apt full-upgrade -y && sudo reboot
   ```

5. **Automatic security updates**:

   ```bash
   sudo apt install -y unattended-upgrades
   sudo dpkg-reconfigure -plow unattended-upgrades     # answer "Yes"
   ```

6. **Swap.** Check with `swapon --show`. Newer images (based on Debian trixie) already set up a
   compressed swap in memory (zram) – keep it. Images based on bookworm use a small swap file
   (`dphys-swapfile`); raise it to 2 GB:

   ```bash
   sudo sed -i 's/^#\?CONF_SWAPSIZE=.*/CONF_SWAPSIZE=2048/; s/^#\?CONF_MAXSWAP=.*/CONF_MAXSWAP=2048/' /etc/dphys-swapfile
   sudo systemctl restart dphys-swapfile && swapon --show
   ```

7. **Docker** (Docker's convenience script supports Raspberry Pi OS 64-bit):

   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER
   exit                                         # and ssh in again
   docker compose version                       # 2.24.4 or newer
   docker info 2>&1 | grep -i "memory limit"    # must print nothing
   ```

   If `docker info` warns "No memory limit support", the memory limits of the kit are ignored. Add
   `cgroup_enable=memory cgroup_memory=1` to the end of the single line in
   `/boot/firmware/cmdline.txt` (older images: `/boot/cmdline.txt`) and reboot.

8. **Network isolation (recommended).** The demo is a public website: put the Pi into your router's
   guest network or its own VLAN, so a compromised demo cannot reach your other devices. The tunnel
   only needs outgoing connections (HTTPS and port 7844 to Cloudflare) – no port forwarding, nothing
   to open in the router.

   **FritzBox guest network:** in the guest network settings, "Restrict to surfing and mailing"
   (German: "Auf Surfen und Mailen beschränken") must be **off** – it blocks port 7844, so the
   tunnel cannot connect. "Devices may communicate with each other" can stay off.

9. **Remote maintenance without SSH (optional): Raspberry Pi Connect.** The Pi in the guest network
   cannot be reached from your PC, but Raspberry Pi Connect gives you a shell in the browser
   ([connect.raspberrypi.com](https://connect.raspberrypi.com), free Raspberry Pi ID) through an
   outgoing connection. On the Pi (console or Imager-set SSH, once):

   ```bash
   sudo apt install -y rpi-connect-lite     # remote shell only, no desktop needed
   rpi-connect on
   rpi-connect signin                        # prints a link: open it on any device and sign in
   loginctl enable-linger                    # start Connect at boot, without a login session
   ```

   Then open the Pi in your Raspberry Pi Connect account and choose **Connect via → Remote shell**.
   There is no file upload: fetch the kit files with `curl` on the Pi (step 6 of Part 2 does
   exactly that) and edit `.env` with `nano`.

### P2. Create the tunnel in Cloudflare

Cloudflare's dashboard changes now and then; the names below were current when this was written
([Cloudflare's guide](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/)).

1. <https://dash.cloudflare.com> → **Networking → Tunnels** (older dashboards: **Zero Trust →
   Networks → Tunnels**) → **Create a tunnel** → type **Cloudflared** → name it (e.g. `tix-demo`) →
   **Create Tunnel**.
2. Cloudflare shows install commands. Pick **Docker** and copy **only the token** – the long string
   after `--token` (it starts with `eyJ`). Do not run the command: the kit starts cloudflared itself.
   The token is a secret; whoever has it can serve your hostname.
3. Add the route: on the tunnel's **Routes** tab → **Add route → Published application** (older
   dashboards: **Public Hostname → Add a public hostname**):
   - **Subdomain** `demo`, **Domain** `example.org`, path empty,
   - **Service URL** `http://caddy:80` (older dashboards: type `HTTP`, URL `caddy:80`). `caddy` is
     the name of the Caddy service in the kit.

   Cloudflare creates the DNS record (a CNAME to the tunnel) automatically.

Settings of the domain in Cloudflare:

- **SSL/TLS**: the encryption mode does not affect the tunnel (the connection from Cloudflare to
  cloudflared is always encrypted). Keep **Automatic** or **Full (strict)**; never **Flexible**.
- **SSL/TLS → Edge Certificates → Always Use HTTPS: on** (required). Caddy tells TIX that every
  request came over HTTPS; a visitor on plain `http://` would get cookies the browser refuses.
- **Network → WebSockets: on** (the default) – the live seat plan needs it.
- **Caching**: Cloudflare does not cache HTML by default – keep it that way and do not add a
  "Cache Everything" rule (pages carry live seat states, sessions and per-request security
  headers). To be safe, add a cache rule for the demo hostname with **Bypass cache**.
- **Speed → Rocket Loader: off** – it rewrites scripts and breaks the content security policy.
- **Bot Fight Mode / WAF**: optional. Bot Fight Mode may challenge the check-in app's API calls;
  leave it off if you try the scanner app against the demo.

### P3. Install the demo on the Pi

Follow [Part 2](#part-2-the-demo) (steps 6 to 9) with these changes:

- **Step 6**: download the two tunnel files as well:

  ```bash
  for f in docker-compose.tunnel.yml Caddyfile.tunnel; do curl -fLO "$KIT/$f"; done
  ```

- **Step 7**: after the `sed` block, switch the tunnel on and use the Pi sizes: in `.env`, remove
  the `# ` before the lines of the blocks "Cloudflare Tunnel" and "Size: Raspberry Pi", delete the
  Oracle values of the block "Size" above them and paste the token. The relevant lines afterwards:

  ```bash
  DEMO_DOMAIN=demo.example.org
  APP_URL=https://demo.example.org
  TRUSTED_PROXIES=private_ranges
  HTTP_PORT=127.0.0.1:8080

  COMPOSE_FILE=docker-compose.yml:docker-compose.override.yml:docker-compose.tunnel.yml
  COMPOSE_PROFILES=cloudflared
  TUNNEL_TOKEN=eyJh...your-token...
  DEMO_LOCAL_PORT=8081

  TIX_WEB_PROCESSES=1
  WEB_MAX_OLD_SPACE_MB=512
  WORKER_MAX_OLD_SPACE_MB=512
  REALTIME_MAX_OLD_SPACE_MB=192
  TIX_MEM_LIMIT=1600m
  POSTGRES_MEM_LIMIT=512m
  REDIS_MEM_LIMIT=256m
  REDIS_MAXMEMORY=192mb
  ```

  `COMPOSE_FILE` must list all three files: once it is set, `docker-compose.override.yml` is no
  longer read automatically (without it the reset refuses to run). Keep `HTTP_PORT` on
  `127.0.0.1`: TIX trusts private addresses (`TRUSTED_PROXIES=private_ranges`), so a port open to
  your home network would let any device there choose its own IP address. PostgreSQL keeps its
  default memory settings (128 MB shared buffers already suit a Pi). On an 8 GB Pi (recommended) the Oracle sizes
  work too: `TIX_WEB_PROCESSES=2`, `TIX_MEM_LIMIT=3g`.

- **Step 8**: `sudo ./reset-demo.sh` downloads the arm64 images and starts everything including
  cloudflared. Expect about **3 to 8 minutes** per reset on a Pi 4 with an SSD (a fast PC needs
  about one minute; SD cards are slower) – the real time is in `reset.log` (`done in … s`). A
  minute after the start the tunnel shows **Healthy** in Cloudflare; open `https://demo.example.org`.
- **Step 9** (timer) is the same.

**Updating**: like [Updating to a new release](#updating-to-a-new-release), but download
`docker-compose.tunnel.yml` and `Caddyfile.tunnel` too. A new cloudflared version comes with the kit;
`sudo docker compose up -d cloudflared` applies it without a reset.

**Reading the demo e-mails**: without a PC connection to the Pi, read them in the Pi's shell:
`curl -s http://127.0.0.1:8025/api/v1/messages` (Mailpit's JSON list; `/api/v1/message/<ID>` shows
one message). With SSH or [Tailscale](https://tailscale.com/) on the Pi:
`ssh -L 8025:127.0.0.1:8025 <user>@<pi>`, then <http://localhost:8025>.

### Checking the visitor address

Sign in as super admin ([Signing in as super admin](#signing-in-as-super-admin)) and open Settings →
Checkout from a phone on mobile data: "Detected IP of your current request" must show the phone's
public address – not `10.213.149.10` and not a `172.x` address. Logs of the tunnel:
`sudo docker compose logs -f cloudflared`.

### cloudflared on the host instead of a container

If cloudflared already runs on the Pi itself (installed from Cloudflare's package repository and
set up with `sudo cloudflared service install <token>`):

- in `.env`: leave `COMPOSE_PROFILES` empty, remove `TUNNEL_TOKEN` and set
  `DEMO_TUNNEL_TRUSTED=private_ranges` – the host's cloudflared reaches Caddy through Docker's port
  forwarding, which arrives from a private Docker address,
- route **Service URL** `http://127.0.0.1:8081` (`DEMO_LOCAL_PORT`; write `127.0.0.1`, not
  `localhost` – the port is published for IPv4 only),
- then `sudo docker compose up -d`.

The port is bound to `127.0.0.1`, so only programs on the Pi itself can send a forged visitor
address. The container variant is preferred: Caddy then trusts exactly one address.

### The tunnel network

cloudflared and Caddy talk over a small Docker network `10.213.149.0/28`. If it collides with your
home network or another Docker network, change `DEMO_TUNNEL_SUBNET`, `DEMO_TUNNEL_PROXY_IP` and
`DEMO_TUNNEL_TRUSTED` (the address as `/32`) together in `.env` and run
`sudo docker compose up -d --force-recreate caddy cloudflared`.

Maintainers test this variant without a real tunnel with `node scripts/e2e/run-demo-tunnel.mjs`: a
container on cloudflared's address sends the Cloudflare headers, and forged headers from other
sources must be ignored.

## Troubleshooting

| Symptom                                                                    | Cause / fix                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Out of capacity" when creating the instance                               | Free A1 capacity is used up in that availability domain. Try another one or later; a smaller shape (1 OCPU / 6 GB) is fine for a demo.                                                                                                                                                                                                                                                                 |
| Browser cannot connect / certificate errors                                | Ports 80 and 443 must be open in the security list (step 2) **and** on the server (step 3); the A record must point to the server. `docker compose logs caddy` names the problem. After many failed attempts Let's Encrypt asks you to wait about an hour.                                                                                                                                             |
| "The demo is being reset" for a long time                                  | The reset failed or is still running: `journalctl -u tix-demo-reset.service -n 100` or `tail -n 100 reset.log`, then `./reset-demo.sh` again.                                                                                                                                                                                                                                                          |
| Reset fails with "refusing to wipe"                                        | `docker-compose.override.yml` of the kit is missing (or not listed in `COMPOSE_FILE` in `.env`) or demo mode was switched off. The script never wipes an installation that is not a demo.                                                                                                                                                                                                              |
| Reset fails with "was not created by this demo kit" or "containers from …" | Another stack uses the same `COMPOSE_PROJECT_NAME`, or the volumes were created without the script (e.g. a plain `docker compose up` before the first reset). Use a unique project name; remove stray volumes only after checking them (`docker volume inspect`).                                                                                                                                      |
| Reset fails with "did not create a fresh demo"                             | Old data survived the wipe – check `docker volume ls` for the project and run the reset again.                                                                                                                                                                                                                                                                                                         |
| `demo-seed` says the database is not empty                                 | The database holds data the seed did not create (exit code 3) – only happens when you ran something else against the demo. Run `./reset-demo.sh` (it starts from empty volumes).                                                                                                                                                                                                                       |
| The instance was stopped by Oracle                                         | Oracle may reclaim Always Free instances it considers idle (see Oracle's Always Free documentation for the current rules). A visited demo is rarely idle. Oracle describes the rule for Always Free accounts; an account upgraded to "Pay As You Go" keeps the free allowance – check the current rules there. Start the instance again in the console – Docker and the timer come back by themselves. |
| Memory: containers restart, `docker stats` shows a container at its limit  | Lower `TIX_WEB_PROCESSES` or raise `TIX_MEM_LIMIT` in `.env` (stay below the server's memory), then `docker compose up -d`.                                                                                                                                                                                                                                                                            |
| Tunnel: Cloudflare error 1033 / tunnel "Down"                              | cloudflared is not connected: `sudo docker compose logs cloudflared` ("Provided Tunnel token is not valid": copy the token again into `TUNNEL_TOKEN`, then `sudo docker compose up -d cloudflared`). `reset.log` warns "cloudflared is not running".                                                                                                                                                   |
| Tunnel: Cloudflare error 502                                               | The route points to the wrong service: **Service URL** `http://caddy:80` (container) or `http://127.0.0.1:8081` (cloudflared on the host).                                                                                                                                                                                                                                                             |
| Tunnel: every visitor has the same IP / login locked for everybody         | Caddy does not trust cloudflared: `DEMO_TUNNEL_TRUSTED` must be cloudflared's address (`DEMO_TUNNEL_PROXY_IP` as `/32`), or `private_ranges` for cloudflared on the host. See [Checking the visitor address](#checking-the-visitor-address).                                                                                                                                                           |
| Disk full                                                                  | `docker image prune` removes the images of earlier releases; `docker system df` shows the usage.                                                                                                                                                                                                                                                                                                       |
