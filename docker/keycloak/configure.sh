#!/usr/bin/env bash
# Brings an existing realm "ac" to the sign-in settings of realm-ac.json (IR646). Keycloak imports the realm file only
# while the realm does not exist, so a stack that already has its realm (the dev database, the shared test
# environment) gets the AC Project themes, the three languages and the password reset here. Safe to run again.
set -eu

KC=/opt/keycloak/bin/kcadm.sh
SERVER=${KEYCLOAK_INTERNAL_URL:-http://keycloak:8080}

"$KC" config credentials --server "$SERVER" --realm master --user "${KEYCLOAK_ADMIN_USER:-admin}" \
  --password "${KEYCLOAK_ADMIN_PASSWORD:-admin}"

"$KC" update realms/ac \
  -s displayName="AC Project" \
  -s loginTheme=ac \
  -s emailTheme=ac \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["en","ms","ja","id"]' \
  -s defaultLocale=en \
  -s resetPasswordAllowed=true \
  -s loginWithEmailAllowed=true \
  -s otpPolicyLookAheadWindow=1 \
  -s 'smtpServer.fromDisplayName=AC Project'

# One client per app (IR790), so the one sign-in page names the service: a realm imported before has only ac-web.
# ensure_client CLIENT_ID TITLE URL THEME creates the client with the claims the apps read when it is missing.
ensure_client() {
  [ -n "$3" ] || { echo "realm ac: no address for $1: CUSTOMER_WEB_URL, PARTNER_WEB_URL and TECHNICIAN_WEB_URL are required" >&2; exit 1; }
  cid=$("$KC" get clients -r ac -q "clientId=$1" --fields id --format csv --noquotes)
  if [ -z "$cid" ]; then
    "$KC" create clients -r ac -s "clientId=$1" -s "name=$2" -s publicClient=false \
      -s "secret=${AC_WEB_CLIENT_SECRET:-local-ac-web-secret}" -s standardFlowEnabled=true -s directAccessGrantsEnabled=false \
      -s "redirectUris=[\"$3/*\"]" -s "webOrigins=[\"$3\"]" -s 'attributes."pkce.code.challenge.method"=S256'
    cid=$("$KC" get clients -r ac -q "clientId=$1" --fields id --format csv --noquotes)
    for claim in tenant_id membership_id role; do
      "$KC" create "clients/$cid/protocol-mappers/models" -r ac -s "name=$claim" -s protocol=openid-connect \
        -s protocolMapper=oidc-usermodel-attribute-mapper -s consentRequired=false \
        -s "config.\"user.attribute\"=$claim" -s "config.\"claim.name\"=$claim" -s 'config."jsonType.label"=String' \
        -s 'config."id.token.claim"=true' -s 'config."access.token.claim"=true' -s 'config."userinfo.token.claim"=true'
    done
    echo "realm ac: client $1 created"
  fi
  "$KC" update "clients/$cid" -r ac -s "attributes.login_theme=$4"
}
ensure_client ac-customer-web "Customer app" "${CUSTOMER_WEB_URL%/}" ac-customer
ensure_client ac-partner-web "Partner app" "${PARTNER_WEB_URL%/}" ac-partner
ensure_client ac-technician-web "Technician app" "${TECHNICIAN_WEB_URL%/}" ac-technician

# The iOS apps (DEC-112): public clients (no secret on a phone) with PKCE, returning to the app's own URL scheme. The
# same claims as the web apps' clients; the redirect does not depend on the environment's addresses.
# ensure_native_client CLIENT_ID TITLE SCHEME THEME creates the client when it is missing.
ensure_native_client() {
  cid=$("$KC" get clients -r ac -q "clientId=$1" --fields id --format csv --noquotes)
  if [ -z "$cid" ]; then
    "$KC" create clients -r ac -s "clientId=$1" -s "name=$2" -s publicClient=true \
      -s standardFlowEnabled=true -s directAccessGrantsEnabled=false \
      -s "redirectUris=[\"$3://oauth/callback\"]" -s 'attributes."pkce.code.challenge.method"=S256' \
      -s "attributes.\"post.logout.redirect.uris\"=$3://oauth/signed-out"
    cid=$("$KC" get clients -r ac -q "clientId=$1" --fields id --format csv --noquotes)
    for claim in tenant_id membership_id role; do
      "$KC" create "clients/$cid/protocol-mappers/models" -r ac -s "name=$claim" -s protocol=openid-connect \
        -s protocolMapper=oidc-usermodel-attribute-mapper -s consentRequired=false \
        -s "config.\"user.attribute\"=$claim" -s "config.\"claim.name\"=$claim" -s 'config."jsonType.label"=String' \
        -s 'config."id.token.claim"=true' -s 'config."access.token.claim"=true' -s 'config."userinfo.token.claim"=true'
    done
    echo "realm ac: client $1 created"
  fi
  "$KC" update "clients/$cid" -r ac -s "attributes.login_theme=$4"
}
ensure_native_client ac-customer-ios "Customer iOS app" ac-customer ac-customer
ensure_native_client ac-technician-ios "Technician iOS app" ac-technician ac-technician

# HQ Admin has its own title and accent
id=$("$KC" get clients -r ac -q clientId=ac-admin-web --fields id --format csv --noquotes)
"$KC" update "clients/$id" -r ac -s 'attributes.login_theme=ac-hq'
# the apps answer on more than one address (PUBLIC_HOSTS, IR651): each address of each app may return a sign-in
if [ -n "${PUBLIC_HOSTS:-}" ]; then
  # urls_on_hosts URL...: every URL on its own host and on each listed host, as the quoted, comma-separated URIs
  urls_on_hosts() {
    out=""
    for url in "$@"; do
      scheme=${url%%://*}
      rest=${url#*://}
      hostport=${rest%%/*}
      port=${hostport#*:}
      [ "$port" = "$hostport" ] && port="" || port=":$port"
      out="$out\"$url/*\","
      for host in $(printf '%s' "$PUBLIC_HOSTS" | tr ',' ' '); do
        out="$out\"$scheme://$host$port/*\","
      done
    done
    printf '%s' "${out%,}"
  }
  origins() { printf '%s' "$1" | sed 's#/\*"#"#g'; }
  # each app's client gets that app's own addresses
  set_uris() {
    web=$(urls_on_hosts "${2%/}")
    webid=$("$KC" get clients -r ac -q "clientId=$1" --fields id --format csv --noquotes)
    "$KC" update "clients/$webid" -r ac -s "redirectUris=[$web]" -s "webOrigins=[$(origins "$web")]"
  }
  set_uris ac-customer-web "$CUSTOMER_WEB_URL"
  set_uris ac-partner-web "$PARTNER_WEB_URL"
  set_uris ac-technician-web "$TECHNICIAN_WEB_URL"
  admin=$(urls_on_hosts "${ADMIN_WEB_URL%/}")
  "$KC" update "clients/$id" -r ac -s "redirectUris=[$admin]" -s "webOrigins=[$(origins "$admin")]"
fi
# Keycloak 26.8.2 admits a service account to the admin API only with the built-in client scope kc-admin-api, which
# puts the admin audience in its token (CVE-2026-19688, IR731); identity-api's account gets it. A realm imported before
# has the scope but not on the client; a Keycloak before 26.8.2 has no such scope and needs none
scope=$("$KC" get client-scopes -r ac --fields id,name --format csv --noquotes | sed -n 's/^\([^,]*\),kc-admin-api$/\1/p')
if [ -n "$scope" ]; then
  admin_id=$("$KC" get clients -r ac -q clientId=ac-identity-admin --fields id --format csv --noquotes)
  "$KC" update "clients/$admin_id/default-client-scopes/$scope" -r ac
  echo "realm ac: identity-api's service account has the admin API scope"
fi
# the users of realm-ac.json, the demo accounts
demo_users="customer-a customer-b contractor-a contractor-b tech-internal-a tech-external-a tech-external-b
  hq-operator hq-restriction-manager hq-override-only"
# The account console (the portal's Account link) answers 401 to an account without the roles of the client "account"
# (IR950). Keycloak gives them to every account it creates, but not to the users of a realm file, so a realm imported
# before realm-ac.json named them gets them here. A role's users and the accounts are each read once
account_id=$("$KC" get clients -r ac -q clientId=account --fields id --format csv --noquotes)
having=$("$KC" get "clients/$account_id/roles/manage-account/users" -r ac --fields username --format csv --noquotes)
accounts=$("$KC" get users -r ac -q max=-1 --fields username --format csv --noquotes)
for user in $demo_users; do
  if grep -qx "$user" <<<"$accounts" && ! grep -qx "$user" <<<"$having"; then
    "$KC" add-roles -r ac --uusername "$user" --cclientid account --rolename manage-account --rolename view-profile
    echo "realm ac: $user can open the account console"
  fi
done
# the demo users' passwords are in the repository: an environment that names its own (the shared test environment's
# DEMO_USER_PASSWORD, IR720) sets it on every start; empty (dev, CI, E2E) leaves them as imported
if [ -n "${DEMO_USER_PASSWORD:-}" ]; then
  # deploy/test/realm.py sets the same password when it writes a new realm
  for user in $demo_users; do
    KC_CLI_PASSWORD=$DEMO_USER_PASSWORD "$KC" set-password -r ac --username "$user"   # from the environment, not the command line
  done
  echo "realm ac: the demo users have this environment's password"
fi
# The realm's pages run under a Content-Security-Policy without 'unsafe-inline' (IR946). The sign-in pages need nothing
# inline (themes/ac/login); the account console has inline blocks, one of them an import map with this database's own
# resource version, so their hashes are read from the page here, on every start.
page() { # page PATH: the body of a page of $SERVER (the image has no curl)
  hostport=${SERVER#http://}
  exec 3<>"/dev/tcp/${hostport%%:*}/${hostport##*:}"
  printf 'GET %s HTTP/1.0\r\nHost: %s\r\n\r\n' "$1" "$hostport" >&3
  cat <&3
  exec 3>&-
}
sha256() { # sha256 TEXT: the base64 SHA-256 a CSP hash source names
  hex=$(printf '%s' "$1" | sha256sum | cut -d' ' -f1)
  printf '%b' "$(printf '%s' "$hex" | sed 's/../\\x&/g')" | base64 -w0
}
hashes() { # hashes TAG HTML: the hash sources of the inline TAG blocks the browser applies
  rest=$2
  while [[ $rest == *"<$1"* ]]; do
    rest=${rest#*"<$1"}
    attributes=${rest%%>*}
    rest=${rest#*>}
    case $attributes in *src=* | *application/json*) continue ;; esac
    printf " 'sha256-%s'" "$(sha256 "${rest%%"</$1>"*}")"
  done
}
set_policy() { # set_policy REALM CONSOLE_PAGE FORM_TARGETS: the realm's policy, with the inline blocks of its console
  console=$(page "$2")
  scripts=$(hashes script "$console")
  [ -n "$scripts" ] || { echo "realm $1: the page $2 could not be read for its Content-Security-Policy" >&2; exit 1; }
  # the console's sign-in library opens these pages of the realm in frames
  for helper in 3p-cookies/step1.html 3p-cookies/step2.html login-status-iframe.html; do
    scripts="$scripts$(hashes script "$(page "/realms/$1/protocol/openid-connect/$helper")")"
  done
  "$KC" update "realms/$1" -s "browserSecurityHeaders.contentSecurityPolicy=default-src 'self'; script-src 'self'$scripts; style-src 'self'$(hashes style "$console"); img-src 'self' data:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; form-action 'self'$3; base-uri 'self'; object-src 'none'"
}
# a sign-in form may lead to this environment's apps only (a browser checks the redirects after it too)
apps=" ac-customer: ac-technician:"
for url in "$CUSTOMER_WEB_URL" "$PARTNER_WEB_URL" "$TECHNICIAN_WEB_URL" "$ADMIN_WEB_URL"; do
  origin=$(printf '%s' "$url" | cut -d/ -f1-3)
  apps="$apps $origin"
  port=${origin#*://}
  case $port in *:*) port=":${port##*:}" ;; *) port="" ;; esac
  for host in $(printf '%s' "${PUBLIC_HOSTS:-}" | tr ',' ' '); do
    apps="$apps ${origin%%://*}://$host$port"
  done
done
set_policy ac /realms/ac/account/ "$apps"
# the administration console is a page of the realm master; its sign-in page takes the theme without inline scripts
"$KC" update realms/master -s loginTheme=ac
set_policy master /admin/master/console/ ""
echo "realm ac: AC Project sign-in themes and languages are set"
