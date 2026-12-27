# Server setup (single rented server)

Target: one Ubuntu 24.04 LTS **amd64** server with 2 vCPU and 4 GB RAM, in a region close to the students (Singapore is closest for Bangladesh). The owner creates and pays for every account. Secrets are typed or pasted only on the server.

## 1. Accounts the owner creates
| What | Purpose | Notes |
| --- | --- | --- |
| Server (VPS) | Runs everything | Ubuntu 24.04 amd64, 2 vCPU / 4 GB, at least 40 GB disk, SSH key login |
| Domain | Public address | Point an **A record** for the site name at the server's IPv4 address |
| Email provider | Password-reset and sign-in emails | Needs SMTP with TLS (port 587 STARTTLS or 465). Add its SPF and DKIM DNS records |
| Off-site storage | Encrypted backups | Any storage `rclone` supports (for example an S3-compatible bucket) |
| Uptime monitor | Alerts when the site is down | Checks `https://<domain>/` and `https://<domain>/health` every minute |

## 2. Prepare the server (as root)
```
apt-get update && apt-get -y upgrade
apt-get install -y unattended-upgrades ufw git age rclone
dpkg-reconfigure -f noninteractive unattended-upgrades
# SSH: keys only
sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config && systemctl reload ssh
# Firewall: only SSH and web
ufw default deny incoming && ufw allow 22/tcp && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
```
Add 2 GB of swap. The services may use up to 3.2 GB of the 4 GB, and building a new version needs memory too:
```
fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
echo 'vm.swappiness=10' > /etc/sysctl.d/99-mu.conf && sysctl --system >/dev/null
```
Install Docker Engine from Docker's official apt repository, following docs.docker.com/engine/install/ubuntu.

Docker's published ports bypass `ufw`. The stack publishes only 80 and 443 (Caddy). The database (5432) and ClamAV (3310) are never published.

## 3. Get the code and settings
```
git clone https://github.com/ShimulCoding/university-project.git /opt/mu
cd /opt/mu && git checkout main
cp infra/production/env.example infra/production/.env && chmod 600 infra/production/.env
```
Fill in every value in `infra/production/.env`:
- `SITE_ADDRESS` is your domain.
- Database passwords and JWT secrets: `openssl rand -hex 32`. Use letters and digits only: database passwords go inside connection URLs, and `/` or `@` would break them.
- `MFA_ENCRYPTION_KEY`: `openssl rand -base64 32`.
- The `SMTP_*` settings come from the email provider.
- `EMAIL_NOTIFICATIONS`: `payments` emails students when finance accepts or refuses a payment and when a complaint is answered, and tells reviewers about a waiting complaint. `all` also emails every registration. Check your plan's daily limit first: if a busy day uses it up, password-reset emails stop too.
- `BACKUP_*`: see `restore-runbook.md`.
- `ALERT_URL`: see `alerts.md`.

The placeholders are deliberately invalid, so the backend refuses to start until they are replaced.

Then check the file. It names every bad setting without printing its value:
```
sh infra/production/check-env.sh
```

## 4. Build and start
```
docker build -f infra/production/backend.Dockerfile --target runtime  -t mu-backend:launch .
docker build -f infra/production/backend.Dockerfile --target migrator -t mu-migrator:launch .
docker build -f infra/production/frontend.Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=https://<domain>/api -t mu-frontend:launch .
export COMPOSE_FILE=infra/production/compose.yaml
docker compose --env-file infra/production/.env up -d db
docker compose --env-file infra/production/.env --profile ops run --rm -T migrate
sh infra/production/db-roles.sh
docker compose --env-file infra/production/.env up -d      # first ClamAV start downloads signatures (10-20 min)
sh infra/production/create-first-admin.sh                   # once; shows the one-time MFA code
```
Expected:
- `https://<domain>/health` returns 200 with a valid certificate.
- From another machine, `nc -z <server> 5432` and `nc -z <server> 3310` both fail.

Then sign in at the System Admin sign-in and enter the one-time code to set up MFA. The code works once and expires after 24 hours. If it expires before use, and no other data exists yet, reset the empty database and run the steps again:
```
docker compose down
docker volume rm mu-launch_pgdata
```
Then repeat from `up -d db`.

If the only System Admin loses the password or the phone (and the recovery codes), run this on the server. It shows a one-time password link and a one-time setup code:
```
sh infra/production/restore-admin-access.sh
```
Everybody else is helped in the site: **Accounts → the person → Help this person sign in**. Speak to the person first, so that you do not hand access to somebody else.

## Before opening to students: the student list
Without a list, anyone can sign up with any Student ID, and the first person to use an ID keeps it. Ask the department for a list of Student IDs and email addresses, then import it under **Accounts → Student list for sign-up** (CSV, or paste two columns from Excel).

While a list is in use:
- Sign-up needs a listed Student ID **and** that student's own email address.
- Entries without an email check the ID only, so ask for emails.
- Existing accounts are not affected. Importing a new list each semester replaces the old one.

If someone already took another student's ID, find the account with the search on the same page and correct or suspend it.

## 5. Updating later
```
cd /opt/mu && git pull && bash infra/production/update.sh
```
`update.sh` does everything in the safe order:
1. Checks the settings and builds the new version while the site stays up.
2. Takes a backup.
3. Stops the app briefly, applies database migrations and runs `db-roles.sh` again. **This last step matters:** the app's database account only has rights on tables that are named one by one, so a new table is unusable until the rights are refreshed.
4. Starts the new version and waits until it is healthy.

If a migration or the rights refresh fails, the previous version is started again. If you ever migrate by hand, run `sh infra/production/db-roles.sh` afterwards.

A migration that adds tables or columns must also update the reviewed list in `docs/security-runtime-grants.sql`. `node scripts/scalability/verify-cutover-grant-contracts.mjs` fails when the list and the schema differ.

## After a reboot
Docker starts every container again by its restart policy. On a reboot, Docker does **not** wait for the health checks that order the first start, so:
- The backend may start before the database is ready. It exits and is restarted until the database answers.
- Until ClamAV has loaded its signatures (about 1-2 minutes), uploads are refused with "File scanning is unavailable" and nothing is stored.

Test this once on the server; see the checklist in `alerts.md`.

## Settings that must not change
- `TRUST_PROXY_HOPS` must stay `1`: Caddy is the only proxy.
- Do not add `trusted_proxies` to the Caddyfile.

Together these stop visitors from faking their address to dodge sign-in limits. The smoke test proves it, and proves it fails when both are changed.
