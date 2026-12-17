#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
if [ ! -t 0 ]; then echo "A private interactive terminal is required." >&2; exit 1; fi
if [ "${1:-}" = "--development" ]; then
  set -- --env-file=.env.local --env-file=.env.development.local
  unset NEON_DATABASE_URL BLM_PLATFORM_USER_ID
elif [ "${1:-}" = "--configured" ]; then
  set --
else
  echo "Choose --development or --configured (uses server environment)." >&2
  exit 1
fi
node "$@" -e 'console.log("Target",new URL(process.env.NEON_DATABASE_URL).hostname,"operator",process.env.BLM_PLATFORM_USER_ID)'
read -r -p "Confirm exact database hostname: " host
read -r -p "Platform email: " email
read -r -s -p "New unique password (16–128 characters): " secret
echo
read -r -s -p "Confirm password: " confirm
echo
[ "$secret" = "$confirm" ] || { echo "Passwords differ." >&2; exit 1; }
printf '%s' "$secret" | node "$@" --import tsx scripts/activate-platform.ts "$host" "$email"
