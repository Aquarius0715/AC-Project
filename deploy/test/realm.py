"""Writes the shared test environment's Keycloak realm (DEC-93): docker/keycloak/realm-ac.json, the local realm, with
the test URLs the apps return to after sign-in and this environment's own client secrets in place of the local ones.
The demo users take DEMO_USER_PASSWORD of the environment file when it names one (IR720), else they keep the local
passwords. Keycloak imports the file only while the realm does not exist, on the environment's first start;
docker/keycloak/configure.sh sets the same password on a realm that exists.

usage: python3 deploy/test/realm.py REALM_IN REALM_OUT SETTINGS  (the URLs and secrets from the environment file)
"""

import json
import os
import sys
import tempfile
from urllib.parse import urlsplit, urlunsplit


REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../.."))


def local_path(path: str) -> str:
    """`path` made absolute; it must be inside the working directory, the repository, the temporary directory or the
    user's home, so this script reads and writes no file elsewhere (IR945)."""
    if path == "/dev/stdin":  # settings piped in, as the tests send them
        return path
    full = os.path.realpath(path)
    roots = tuple(os.path.join(os.path.realpath(r), "") for r in (os.getcwd(), REPO, tempfile.gettempdir(), os.path.expanduser("~")))
    if full.startswith(roots):  # the path is used only where the check passed: CodeQL's form (IR945)
        return full
    sys.exit(f"{path}: outside the working directory, the repository, the temporary directory and the home directory")


APPS = {  # client -> the apps that sign in with it
    "ac-customer-web": ["CUSTOMER_WEB_URL"],
    "ac-partner-web": ["PARTNER_WEB_URL"],
    "ac-technician-web": ["TECHNICIAN_WEB_URL"],
    "ac-admin-web": ["ADMIN_WEB_URL"],
}
SECRETS = {
    "ac-customer-web": "AC_WEB_CLIENT_SECRET",
    "ac-partner-web": "AC_WEB_CLIENT_SECRET",
    "ac-technician-web": "AC_WEB_CLIENT_SECRET",
    "ac-admin-web": "AC_ADMIN_WEB_CLIENT_SECRET",
    "ac-identity-admin": "IDP_ADMIN_CLIENT_SECRET",
}


def on_host(url: str, host: str) -> str:
    """The app's address with its host name replaced: the same port and scheme, another address it answers on (IR651)."""
    parts = urlsplit(url)
    port = f":{parts.port}" if parts.port else ""
    return urlunsplit((parts.scheme, host + port, parts.path, "", "")).rstrip("/")


def read_settings(path: str) -> dict[str, str]:
    """KEY=value lines, a value in single or double quotes without them; comments and blank lines skipped."""
    values = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            key, sep, value = line.rstrip("\n").partition("=")
            if not sep or key.startswith("#"):
                continue
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "'\"":
                value = value[1:-1]
            values[key.strip()] = value
    return values


def main() -> None:
    source, target, settings_path = local_path(sys.argv[1]), local_path(sys.argv[2]), local_path(sys.argv[3])
    settings = read_settings(settings_path)

    def setting(name: str) -> str:
        value = settings.get(name, "")
        if not value:
            sys.exit(f"realm.py: {name} is not set in {settings_path}")
        return value

    with open(source, encoding="utf-8") as f:
        realm = json.load(f)
    clients = {c["clientId"]: c for c in realm["clients"]}
    hosts = [h.strip() for h in settings.get("PUBLIC_HOSTS", "").split(",") if h.strip()]
    for client_id, apps in APPS.items():
        client = clients[client_id]
        urls = [setting(app).rstrip("/") for app in apps]
        urls += [on_host(url, host) for url in list(urls) for host in hosts if on_host(url, host) not in urls]  # IR651
        client["redirectUris"] = [f"{url}/*" for url in urls]
        client["webOrigins"] = urls
    for client_id, name in SECRETS.items():
        clients[client_id]["secret"] = setting(name)
    demo_password = settings.get("DEMO_USER_PASSWORD", "")
    if demo_password:  # the demo users' passwords are in the repository: this environment has its own (IR720)
        for user in realm["users"]:
            for credential in user.get("credentials", []):
                if credential.get("type") == "password":
                    credential["value"] = demo_password
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # it holds secrets: Keycloak runs as this user (KEYCLOAK_UID, IR945)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(realm, f, ensure_ascii=False, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
