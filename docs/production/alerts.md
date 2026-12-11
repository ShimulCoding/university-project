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
Watch `systemctl status mu-backup.service`. Check `journalctl -u mu-backup.service` after the first nights. If you use a monitoring service with "missing ping" alerts, add one to the end of `backup.sh`'s success path.

## Students blocked by sign-in limits
Sign-in and sign-up allow 10 attempts per address every 15 minutes. Many phones on the same mobile network can share one address.

During a registration rush, look for `429` replies:
```
docker compose logs backend | grep -c ' 429 '
```
If more than 1% of requests during real registration are 429, tell the owner. **Do not loosen the limits** without the owner's decision.

## Tests of these alerts on the real server (to record here)
- [ ] Stop the backend for 3 minutes: the uptime alert arrives. Start it again.
- [ ] Run `DISK_ALERT_PERCENT=1 sh infra/production/disk-check.sh`: the disk alert arrives.
- [ ] First nightly backup present off-site.
