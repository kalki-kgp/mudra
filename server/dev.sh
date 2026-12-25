#!/bin/sh
# Runs the server for this Mac and phones on the same Wi-Fi. The key stays in the Keychain.
cd "$(dirname "$0")" || exit 1
SARVAM_API_KEY=${SARVAM_API_KEY:-$(security find-generic-password -s 'Sarvam API key (year-end-hackathon)' -w)}
export SARVAM_API_KEY CLOUDFLARE_INCLUDE_PROCESS_ENV=true
exec npx wrangler dev --ip "${MUDRA_IP:-127.0.0.1}" --port 8799
