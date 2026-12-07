#!/usr/bin/env bash
# Create a console login (Firebase Auth, project lumeniq-platform).
# The password is typed at the prompt: never on the command line, never in
# shell history. With no admin claim the login is a consultant; an email on the
# certifier list (CONSOLE_CERTIFIER_EMAILS) sees only the Hotelbeds page.
#
# Public self sign-up is switched off on lumeniq-platform, so this uses the
# admin endpoint with your gcloud login (needs access to lumeniq-platform).
# The login is created with emailVerified=true: an @firstclass.com.au address
# only counts as staff once verified (src/lib/staffPolicy.ts).
#
#   scripts/create-console-login.sh hotelbeds-cert@firstclass.com.au
set -euo pipefail

EMAIL="${1:-hotelbeds-cert@firstclass.com.au}"
PROJECT="lumeniq-platform"
TOKEN=$(gcloud auth print-access-token)

read -r -s -p "Password for $EMAIL: " PW; echo
read -r -s -p "Again: " PW2; echo
[ "$PW" = "$PW2" ] || { echo "Passwords don't match."; exit 1; }
[ "${#PW}" -ge 12 ] || { echo "Use at least 12 characters."; exit 1; }

BODY=$(EMAIL="$EMAIL" PW="$PW" python3 -c 'import json,os; print(json.dumps({"email":os.environ["EMAIL"],"password":os.environ["PW"],"emailVerified":True}))')
unset PW PW2

RESP=$(curl -s -X POST "https://identitytoolkit.googleapis.com/v1/projects/$PROJECT/accounts" \
  -H "Authorization: Bearer $TOKEN" -H "x-goog-user-project: $PROJECT" \
  -H "Content-Type: application/json" -d "$BODY")
unset BODY

if echo "$RESP" | grep -q '"localId"'; then
  echo "Created: $EMAIL"
else
  echo "Not created: $(echo "$RESP" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("error",{}).get("message","unknown error"))')"
  exit 1
fi
