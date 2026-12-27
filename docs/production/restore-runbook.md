# Backup and restore runbook (single server)

## What is backed up
Every night at 02:30 (server time), `mu-backup.timer` runs `infra/production/backup/backup.sh`:

1. Database: `pg_dump -Fc` of the `mu` database as `mu_admin`.
2. Uploaded files: a tar of the `uploads` volume (payment proofs, complaint evidence, supporting documents).
3. Both files go into one archive, `mu-YYYY-MM-DD.tar.age`, encrypted with `age` to the owner's **public** key (`BACKUP_AGE_RECIPIENT`). The server cannot decrypt its own backups.
4. The archive is streamed off the server with `rclone` to `BACKUP_REMOTE`. Uploaded files never take extra disk space on the server. While it is being sent it is called `*.partial`; it gets its final name only when complete.
5. Old archives are pruned with `retention.mjs`: the newest 14 daily backups, plus the newest backup of each of the last 8 weeks.

The script fails loudly on any error, using `set -euo pipefail` and refusing an empty dump. A failed run triggers `mu-backup-failed.service`, which alerts the owner through `ALERT_URL`. Details are in `journalctl -u mu-backup.service`.

## One-time setup (owner)
1. On your own computer, run `age-keygen -o mu-backup.key`.
   - Store `mu-backup.key` **offline** (password manager or a USB key). Without it, backups cannot be restored.
   - Put the printed public key (`age1...`) in the server's `.env` as `BACKUP_AGE_RECIPIENT`.
2. Create the off-site storage and configure it with `rclone config` on the server. Set `BACKUP_REMOTE`, for example `offsite:mu-backups/mu`.
3. Install and start the timer:
   ```
   cp infra/production/backup/mu-backup.service infra/production/backup/mu-backup-failed.service infra/production/backup/mu-backup.timer /etc/systemd/system/
   systemctl daemon-reload && systemctl enable --now mu-backup.timer
   systemctl start mu-backup.service   # run one backup now and check it
   ```

## Restore (into a fresh stack)
Use this after losing the server, or for a practice drill on a scratch machine.

1. Prepare the stack:
   - Check out `main`, build the images and fill in `infra/production/.env`.
   - Make sure the database and uploads volumes are **new** (empty). The script refuses to restore over existing tables or files.
2. Copy the newest archive and your private key to the machine.
3. Run `bash infra/production/backup/restore.sh mu-YYYY-MM-DD.tar.age /path/to/mu-backup.key`. It:
   - starts the database
   - restores the uploads
   - restores the dump in one transaction (tables stay owned by `mu_migrator`)
   - recreates `mu_runtime` with the reviewed grants
   - starts the whole stack

   If it fails, it leaves the database and uploads empty. Fix the cause and run the same command again.
4. Check:
   - a staff member and a student can sign in
   - an event is listed
   - an uploaded proof opens
5. Delete the private key from the machine once you are done.

## Practice drill evidence
`scripts/production/verify-backup-restore.sh` proves the failure cases in about a minute: a broken backup never replaces a good one, a damaged archive leaves nothing behind, and a restore never mixes with existing data.

`scripts/production/smoke-local.sh` performs a full drill on every run:
1. It takes an encrypted backup to a local "off-site" folder and checks the archive is age-encrypted, with no readable dump inside.
2. It deletes the database and uploads volumes.
3. It restores them into a fresh stack.
4. It confirms both accounts are back, the student can sign in, and the uploaded files are byte-identical (SHA-256).

Result on 2026-12-12 (WSL Docker): **all 6 drill checks passed** as part of 32/32 smoke checks.

Still to do: repeat the drill once on the real server with its real off-site storage before launch (Task 8), and record how long the restore took there.
