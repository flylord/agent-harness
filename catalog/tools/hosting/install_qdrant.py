#!/usr/bin/env python3
"""Install Qdrant for PM on Debian 12 from the official .deb, step by step."""

import grp
import os
import pwd
import secrets
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

VERSION = "1.20.2"
DEB_NAME = f"qdrant_{VERSION}-1_amd64.deb"
DEB_URL = f"https://github.com/qdrant/qdrant/releases/download/v{VERSION}/{DEB_NAME}"
DEB_PATH = f"/tmp/{DEB_NAME}"
CONFIG = "/etc/qdrant/config.yaml"
CONFIG_BACKUP = "/etc/qdrant/config.yaml.orig"
UNIT = "/etc/systemd/system/qdrant.service"
DATA_DIRS = ["/var/lib/qdrant/storage", "/var/lib/qdrant/snapshots"]
USER = "qdrant"
URL = "http://127.0.0.1:6333/"

CONFIG_TEMPLATE = """storage:
  storage_path: /var/lib/qdrant/storage
  snapshots_path: /var/lib/qdrant/snapshots

service:
  host: 127.0.0.1
  http_port: 6333
  grpc_port: null
  api_key: {key}
  static_content_dir: /var/lib/qdrant/static

telemetry_disabled: true
"""

UNIT_CONTENT = """[Unit]
Description=Qdrant vector database
After=network.target

[Service]
User=qdrant
Group=qdrant
WorkingDirectory=/var/lib/qdrant
ExecStart=/usr/bin/qdrant
Restart=on-failure
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
"""


class StepError(Exception):
    pass


def log(message):
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def run(cmd, check=True):
    log(f"  $ {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True)
    if check and result.returncode != 0:
        raise StepError(
            f"Command failed ({result.returncode}): {' '.join(cmd)}\n{result.stdout}{result.stderr}".strip()
        )
    return result


def ask(question):
    while True:
        answer = input(f"{question} [y/n]: ").strip().lower()
        if answer in ("y", "yes", "d", "da"):
            return True
        if answer in ("n", "no", "ne"):
            return False


def installed_version():
    result = run(["dpkg-query", "-W", "-f=${Status} ${Version}", "qdrant"], check=False)
    if result.returncode != 0 or not result.stdout.startswith("install ok installed"):
        return None
    return result.stdout.split()[-1]


def read_key():
    if not os.path.exists(CONFIG):
        return None
    with open(CONFIG) as handle:
        for line in handle:
            stripped = line.strip()
            if stripped.startswith("api_key:"):
                value = stripped.split(":", 1)[1].strip().strip("\"'")
                return value or None
    return None


def http_status(key=None, path=""):
    request = urllib.request.Request(URL + path)
    if key is not None:
        request.add_header("api-key", key)
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status, response.read().decode()
    except urllib.error.HTTPError as error:
        return error.code, error.read().decode()
    except (urllib.error.URLError, OSError) as error:
        return None, str(error)


def step_download():
    if installed_version() == f"{VERSION}-1":
        return "skip", f"Qdrant {VERSION} is already installed, no download needed."
    if os.path.exists(DEB_PATH) and os.path.getsize(DEB_PATH) > 0:
        return "skip", f"{DEB_PATH} already exists."
    log(f"  downloading {DEB_URL}")
    try:
        urllib.request.urlretrieve(DEB_URL, DEB_PATH)
    except (urllib.error.URLError, OSError) as error:
        raise StepError(f"Download failed: {error}")
    return "done", f"Downloaded {DEB_PATH} ({os.path.getsize(DEB_PATH)} bytes)."


def step_install():
    current = installed_version()
    if current == f"{VERSION}-1":
        return "skip", f"Qdrant {current} is already installed."
    run(["apt-get", "install", "-y", DEB_PATH])
    return "done", f"Installed Qdrant {installed_version()} (/usr/bin/qdrant)."


def step_user():
    try:
        pwd.getpwnam(USER)
        return "skip", f"User {USER} already exists."
    except KeyError:
        pass
    run(["useradd", "--system", "--no-create-home", "--shell", "/usr/sbin/nologin", USER])
    return "done", f"Created system user {USER}."


def step_dirs():
    uid = pwd.getpwnam(USER).pw_uid
    gid = grp.getgrnam(USER).gr_gid
    changed = []
    for path in DATA_DIRS:
        if not os.path.isdir(path):
            os.makedirs(path)
            changed.append(f"created {path}")
        stat = os.stat(path)
        if stat.st_uid != uid or stat.st_gid != gid:
            shutil.chown(path, USER, USER)
            changed.append(f"chown {path}")
    if not changed:
        return "skip", "Data directories exist with owner qdrant."
    return "done", "; ".join(changed)


def step_config():
    key = read_key()
    reused = key is not None
    if key is None:
        key = secrets.token_hex(32)
    content = CONFIG_TEMPLATE.format(key=key)
    current = open(CONFIG).read() if os.path.exists(CONFIG) else None
    gid = grp.getgrnam(USER).gr_gid
    if current == content:
        stat = os.stat(CONFIG)
        if stat.st_gid == gid and (stat.st_mode & 0o777) == 0o640:
            return "skip", "Config is already correct."
    if current is not None and not os.path.exists(CONFIG_BACKUP):
        shutil.copy2(CONFIG, CONFIG_BACKUP)
        log(f"  original saved to {CONFIG_BACKUP}")
    with open(CONFIG, "w") as handle:
        handle.write(content)
    shutil.chown(CONFIG, "root", USER)
    os.chmod(CONFIG, 0o640)
    note = "existing API key kept" if reused else "new API key generated"
    return "done", f"Wrote {CONFIG} (127.0.0.1 only, gRPC off, telemetry off, {note})."


def step_unit():
    if os.path.exists(UNIT) and open(UNIT).read() == UNIT_CONTENT:
        return "skip", f"{UNIT} is already correct."
    with open(UNIT, "w") as handle:
        handle.write(UNIT_CONTENT)
    run(["systemctl", "daemon-reload"])
    return "done", f"Wrote {UNIT} and reloaded systemd."


def step_start():
    enabled = run(["systemctl", "is-enabled", "qdrant"], check=False).stdout.strip() == "enabled"
    active = run(["systemctl", "is-active", "qdrant"], check=False).stdout.strip() == "active"
    if enabled and active:
        run(["systemctl", "restart", "qdrant"])
        message = "Service was running, restarted it to load the current config."
    else:
        run(["systemctl", "enable", "--now", "qdrant"])
        message = "Service enabled and started."
    for _ in range(20):
        if http_status()[0] is not None:
            return "done", message
        time.sleep(1)
    logs = run(["journalctl", "-u", "qdrant", "-n", "30", "--no-pager"], check=False).stdout
    raise StepError(f"Qdrant did not answer on {URL} within 20s.\n{logs}")


def step_verify():
    key = read_key()
    status, _ = http_status(path="collections")
    if status != 401:
        raise StepError(f"GET /collections WITHOUT the key was not rejected (status {status}). The API key is not active.")
    log("  without key: GET /collections HTTP 401 (rejected, correct)")
    status, _ = http_status(key, "collections")
    if status != 200:
        raise StepError(f"GET /collections WITH the key failed: HTTP {status}")
    log("  with key: GET /collections HTTP 200")
    status, body = http_status(key)
    if status != 200 or f'"version":"{VERSION}"' not in body.replace(" ", ""):
        raise StepError(f"A request WITH the key failed: HTTP {status}\n{body}")
    log(f"  GET /: version {VERSION}")
    sockets = run(["ss", "-ltnp"], check=False).stdout
    lines = [line for line in sockets.splitlines() if "qdrant" in line]
    for line in lines:
        log(f"  {line}")
    local = [line.split()[3] for line in lines if len(line.split()) > 3]
    if not local:
        raise StepError("ss shows no listening socket for qdrant.")
    if any(not address.startswith("127.0.0.1:") for address in local):
        raise StepError("Qdrant listens on a public interface, it must be 127.0.0.1 only.")
    if any(address.endswith(":6334") for address in local):
        raise StepError("gRPC port 6334 is open, it must be disabled.")
    return "done", "Qdrant answers only on 127.0.0.1:6333, the key is required, gRPC is off."


STEPS = [
    ("Download the Qdrant .deb", step_download,
     f"rm -f {DEB_PATH}"),
    ("Install the Qdrant package", step_install,
     "apt-get remove -y qdrant   (keeps /etc/qdrant/config.yaml; 'apt-get purge -y qdrant' removes it too)"),
    ("Create the qdrant system user", step_user,
     f"userdel {USER}"),
    ("Create the data directories", step_dirs,
     "rm -rf " + " ".join(DATA_DIRS) + "   (DELETES all Qdrant data)"),
    ("Write /etc/qdrant/config.yaml", step_config,
     f"cp {CONFIG_BACKUP} {CONFIG}   (restores the packaged config)"),
    ("Install the systemd service", step_unit,
     f"rm -f {UNIT} && systemctl daemon-reload"),
    ("Enable and start the service", step_start,
     "systemctl disable --now qdrant"),
    ("Verify the installation", step_verify,
     "nothing to undo, this step only reads"),
]


def main():
    if os.geteuid() != 0:
        print("Run as root: sudo python3 scripts/install_qdrant.py")
        sys.exit(1)
    log(f"Qdrant {VERSION} installer, {len(STEPS)} steps.")
    for index, (title, action, undo) in enumerate(STEPS):
        log(f"Step {index + 1}/{len(STEPS)}: {title}. Working on it now.")
        try:
            status, message = action()
        except (StepError, OSError, KeyError) as error:
            log(f"ERROR in step {index + 1} ({title}):")
            print(str(error), flush=True)
            print("\nTo undo what this step may have done:", flush=True)
            print(f"  {undo}", flush=True)
            print("\nSteps finished before it, undo in reverse order if you want a clean server:", flush=True)
            for done_title, _, done_undo in reversed(STEPS[:index]):
                print(f"  {done_title}: {done_undo}", flush=True)
            sys.exit(1)
        if status == "skip":
            log(f"Already done, skipped: {message}")
        else:
            log(f"Finished: {message}")
        if index + 1 < len(STEPS):
            next_title = STEPS[index + 1][0]
            if not ask(f"Continue with step {index + 2}/{len(STEPS)}: {next_title}?"):
                log("Stopped by you. Run the script again to continue, finished steps are skipped.")
                sys.exit(0)
    key = read_key()
    log("All steps finished. Add to the PM app .env:")
    print(f"QDRANT_URL={URL.rstrip('/')}")
    print(f"QDRANT_API_KEY={key}")
    print("Then restart the app and run: npm run migration:run")


if __name__ == "__main__":
    main()
