# Alerts

## Site down
Use an external uptime monitor that checks every minute and alerts the owner by email or phone:
- `https://<domain>/` (frontend through Caddy)
- `https://<domain>/health` (backend through Caddy)

## Disk filling up
`infra/production/disk-check.sh` alerts when the root disk reaches 80%. Uploads and backup staging grow over time.

Install it with cron (`/etc/cron.d/mu-disk`):
```
*/15 * * * * root sh /opt/mu/infra/production/disk-check.sh >/dev/null
```
Set `ALERT_URL` in `infra/production/.env` to a URL that notifies you when it receives a POST, for example a monitoring service's failure-ping URL.

Tested on Linux (2026-12-12):
- At a 1% threshold it reports and exits 1.
- At 101% it exits 0.
- With an unreachable `ALERT_URL` it still exits 1.

## Backup failed
If the nightly backup fails, systemd runs `mu-backup-failed.service`. It sends "nightly backup failed" to `ALERT_URL` through `infra/production/notify.sh`. Install both units together (see `restore-runbook.md`). Then test the alert once on the server:
```
systemctl start mu-backup-failed.service
```
The alert must arrive.

## Students blocked by sign-in limits
Many phones on the same mobile network can share one address, so these limits count differently:
- Sign-up: 60 attempts per address every 15 minutes.
- Failed sign-ins: 10 per address every 15 minutes. Successful ones do not count.
- Staying signed in: 30 renewals every 15 minutes, counted per account, not per address.
- Password recovery: 10 per address every 15 minutes.

During a registration rush, count the `429` replies (run from `/opt/mu`):
```
sh infra/production/count-429.sh 1h
```
This prints the 429 count, the total requests and the share. The smoke test checks that it finds real 429s.

If more than 1% of requests during real registration are 429, tell the owner. **Do not loosen the limits** without the owner's decision.

## Tests of these alerts on the real server (to record here)
- [ ] Stop the backend for 3 minutes: the uptime alert arrives. Start it again.
- [ ] Run `DISK_ALERT_PERCENT=1 sh infra/production/disk-check.sh`: the disk alert arrives.
- [ ] First nightly backup present off-site.
- [ ] `systemctl start mu-backup-failed.service`: the backup-failure alert arrives.
- [ ] Real reboot (`reboot`). Within 5 minutes `https://<domain>/health` returns 200 with no manual step. A payment-proof upload tried before ClamAV has finished loading gets the "scanning unavailable" 503 and nothing is stored. The smoke test's restart check restarts containers only, not the host.
