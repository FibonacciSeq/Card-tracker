#!/usr/bin/env bash
# Makes the key that signs the customer Android app and gives GitHub a copy.
#
# Android accepts an update only when it is signed with the same key, so keep a
# safe copy of both files. Running this again keeps the key that is there and
# only gives GitHub its copy again.
set -euo pipefail
umask 077

folder="${1:-$HOME/Card-tracker-local}"
key="$folder/android-signing-key.p12"
password="$folder/android-signing-password.txt"
cd "$(dirname "$0")"

if [ -e "$key" ] && [ -e "$password" ]; then
  echo "Using the signing key that is already there."
elif [ -e "$key" ] || [ -e "$password" ]; then
  echo "Only one of these two files is there, so nothing was changed:" >&2
  printf '  %s\n' "$key" "$password" >&2
  exit 1
else
  mkdir -p "$folder"
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  openssl rand -hex 24 > "$work/password"
  openssl req -x509 -newkey rsa:4096 -sha256 -days 10950 -nodes -subj "/CN=Card Tracker" \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2> /dev/null
  openssl pkcs12 -export -name cardtracker -inkey "$work/key.pem" -in "$work/cert.pem" \
    -out "$work/key.p12" -passout "file:$work/password"
  mv -n "$work/password" "$password"
  mv -n "$work/key.p12" "$key"
  echo "Made a new signing key."
fi

base64 -w0 "$key" | gh secret set ANDROID_SIGNING_KEY
tr -d '\n' < "$password" | gh secret set ANDROID_SIGNING_PASSWORD

echo "Done. Keep a safe copy of these two files:"
printf '  %s\n' "$key" "$password"
