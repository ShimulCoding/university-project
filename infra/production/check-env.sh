#!/bin/sh
# Checks infra/production/.env (or $ENV_FILE) before the stack starts. Prints the
# name of each bad setting, never its value, and exits 1 if any is wrong.
#   sh infra/production/check-env.sh
set -u
cd "$(dirname "$0")/../.."
ENV_FILE=${ENV_FILE:-infra/production/.env}
[ -r "$ENV_FILE" ] || { echo "Cannot read $ENV_FILE" >&2; exit 1; }
PROBLEMS=0

value() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -1; }
bad() { echo "BAD $1: $2"; PROBLEMS=$((PROBLEMS + 1)); }
matches() { printf '%s' "$1" | grep -Eqx "$2"; }

for key in SITE_ADDRESS ADMIN_DB_PASSWORD MIGRATOR_DB_PASSWORD RUNTIME_DB_PASSWORD JWT_ACCESS_SECRET JWT_REFRESH_SECRET \
  MFA_ENCRYPTION_KEY SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM BACKUP_AGE_RECIPIENT BACKUP_REMOTE ALERT_URL; do
  v=$(value "$key")
  if [ -z "$v" ]; then bad "$key" "missing"; continue; fi
  case "$v" in *replace-*|replace-me) bad "$key" "still the env.example placeholder"; continue;; esac
done

site=$(value SITE_ADDRESS)
case "$site" in example.org|*.example.org) bad SITE_ADDRESS "still the example domain";; esac
matches "$site" '[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}' || bad SITE_ADDRESS "must be a plain domain name, without https:// or a path"

# Database passwords go inside postgresql:// URLs, so only URL-safe characters.
for key in ADMIN_DB_PASSWORD MIGRATOR_DB_PASSWORD RUNTIME_DB_PASSWORD; do
  matches "$(value "$key")" '[A-Za-z0-9_-]{32,}' || bad "$key" "use 32+ letters/digits only, e.g. openssl rand -hex 32"
done
[ "$(value ADMIN_DB_PASSWORD)" != "$(value MIGRATOR_DB_PASSWORD)" ] && [ "$(value MIGRATOR_DB_PASSWORD)" != "$(value RUNTIME_DB_PASSWORD)" ] \
  && [ "$(value ADMIN_DB_PASSWORD)" != "$(value RUNTIME_DB_PASSWORD)" ] || bad RUNTIME_DB_PASSWORD "the three database passwords must all differ"

for key in JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
  [ "$(printf '%s' "$(value "$key")" | wc -c)" -ge 32 ] || bad "$key" "must be at least 32 characters, e.g. openssl rand -hex 32"
done
[ "$(value JWT_ACCESS_SECRET)" != "$(value JWT_REFRESH_SECRET)" ] || bad JWT_REFRESH_SECRET "must differ from JWT_ACCESS_SECRET"
matches "$(value MFA_ENCRYPTION_KEY)" '[A-Za-z0-9+/]{43}=' || bad MFA_ENCRYPTION_KEY "must be 32 random bytes in base64: openssl rand -base64 32"
matches "$(value BACKUP_AGE_RECIPIENT)" 'age1[a-z0-9]{50,}' || bad BACKUP_AGE_RECIPIENT "must be the age public key (age1...) from age-keygen"
matches "$(value ALERT_URL)" 'https://[^ ]+' || bad ALERT_URL "must be an https:// URL"
case "$(value EMAIL_NOTIFICATIONS)" in ""|off|payments|all) ;; *) bad EMAIL_NOTIFICATIONS "must be off, payments or all";; esac
matches "$(value SMTP_PORT)" '587|465' || bad SMTP_PORT "must be 587 (STARTTLS) or 465 (TLS)"

if [ "$PROBLEMS" -gt 0 ]; then echo "Settings check failed: $PROBLEMS problem(s) in $ENV_FILE"; exit 1; fi
echo "Settings check passed: $ENV_FILE"
