#!/usr/bin/env python3
"""Prebacuje standalone Solr 9 na spoljni ZooKeeper (SolrCloud) na istom serveru."""

import argparse
import base64
import getpass
import hashlib
import json
import os
import pwd
import re
import shutil
import socket
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime

WORK = "/root/solr-to-zookeeper"
STATE_FILE = os.path.join(WORK, "state.json")

args = None
state = {}
creds = None


def info(msg):
    print(f"\n\033[1m{msg}\033[0m")


def ok(msg):
    print(f"  \033[32mOK\033[0m  {msg}")


def fail(msg):
    print(f"  \033[31mGRESKA\033[0m  {msg}")
    sys.exit(1)


def ask(question):
    return input(f"\n? {question} [y/N] ").strip().lower() in ("y", "yes", "d", "da")


def ask_strong(question):
    return input(f"\n!!! {question}\n    Otkucaj DA za nastavak: ").strip() == "DA"


def confirm_or_exit(question, strong=False):
    if not (ask_strong(question) if strong else ask(question)):
        print("\nPrekinuto. Skripta moze ponovo da se pokrene, uradjeni koraci se preskacu.")
        sys.exit(0)


def run(cmd, check=True, capture=True):
    print(f"  $ {' '.join(cmd)}")
    r = subprocess.run(cmd, capture_output=capture, text=True)
    if check and r.returncode != 0:
        fail(f"komanda nije uspela ({r.returncode}):\n{r.stdout}\n{r.stderr}")
    return r


def save_state():
    os.makedirs(WORK, mode=0o700, exist_ok=True)
    with open(STATE_FILE, "w") as f:
        json.dump(state, f, indent=2)


def load_state():
    global state
    if os.path.exists(STATE_FILE):
        with open(STATE_FILE) as f:
            state = json.load(f)


def read_include():
    values = {}
    with open(args.solr_include) as f:
        for line in f:
            m = re.match(r'^\s*([A-Z_]+)=["\']?([^"\'\n]*)["\']?\s*$', line)
            if m:
                values[m.group(1)] = m.group(2)
    return values


def set_include(updates):
    with open(args.solr_include) as f:
        lines = f.read().splitlines()
    for key, value in updates.items():
        new_line = f'{key}="{value}"'
        found = False
        for i, line in enumerate(lines):
            if re.match(rf"^\s*{key}=", line):
                lines[i] = new_line
                found = True
        if not found:
            lines.append(new_line)
    with open(args.solr_include, "w") as f:
        f.write("\n".join(lines) + "\n")


def port_open(port, host="127.0.0.1"):
    with socket.socket() as s:
        s.settimeout(2)
        return s.connect_ex((host, port)) == 0


def listen_addresses(port):
    r = run(["ss", "-ltnH", f"sport = :{port}"])
    return [line.split()[3].rsplit(":", 1)[0] for line in r.stdout.splitlines() if line.strip()]


def zk_four_letter(cmd):
    try:
        with socket.create_connection(("127.0.0.1", args.zk_port), timeout=3) as s:
            s.sendall(cmd.encode())
            return s.recv(4096).decode()
    except OSError:
        return ""


def http(path, params=None, data=None, ctype=None):
    url = f"http://127.0.0.1:{state['solr_port']}/solr{path}"
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, data=data)
    if ctype:
        req.add_header("Content-Type", ctype)
    if creds:
        token = base64.b64encode(f"{creds[0]}:{creds[1]}".encode()).decode()
        req.add_header("Authorization", f"Basic {token}")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            body = r.read().decode()
            status = r.status
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors="replace")
        status = e.code
    except urllib.error.URLError:
        return 0, {}
    try:
        return status, json.loads(body)
    except ValueError:
        return status, {"raw": body}


def ask_creds(label):
    global creds
    user = input(f"  {label} korisnik: ").strip()
    password = getpass.getpass(f"  {label} lozinka: ")
    creds = (user, password)


def ensure_creds():
    status, _ = http("/admin/info/system", {"wt": "json"})
    while status == 401 or status == 403:
        print("  Solr trazi admin korisnika.")
        ask_creds("Admin")
        status, _ = http("/admin/info/system", {"wt": "json"})
    return status


def wait_for(check, seconds, what):
    end = time.time() + seconds
    while time.time() < end:
        if check():
            ok(what)
            return
        time.sleep(2)
    fail(f"isteklo vreme: {what}")


def solr_mode():
    status, body = http("/admin/info/system", {"wt": "json"})
    return body.get("mode") if status == 200 else None


def solr_bin():
    return os.path.join(args.solr_dir, "bin", "solr")


def zk_ls(path, chroot=""):
    r = run([solr_bin(), "zk", "ls", path, "-z", f"localhost:{args.zk_port}{chroot}"], check=False)
    return r.stdout.split() if r.returncode == 0 else None


def java_home():
    java = shutil.which("java")
    if not java:
        return None
    return os.path.dirname(os.path.dirname(os.path.realpath(java)))


def dir_size(path):
    total = 0
    for root, _, files in os.walk(path):
        for name in files:
            fp = os.path.join(root, name)
            if not os.path.islink(fp):
                total += os.path.getsize(fp)
    return total


def discover_cores(solr_home):
    cores = []
    for root, dirs, files in os.walk(solr_home):
        if "core.properties" not in files:
            continue
        props = {}
        with open(os.path.join(root, "core.properties")) as f:
            for line in f:
                if "=" in line and not line.lstrip().startswith("#"):
                    k, v = line.split("=", 1)
                    props[k.strip()] = v.strip()
        name = props.get("name", os.path.basename(root))
        cores.append({"name": name, "dir": root})
        dirs.clear()
    return cores


def preflight():
    info("Provere")
    if os.geteuid() != 0:
        fail("skripta mora da se pokrene kao root")
    ok("root")

    for tool in ("systemctl", "useradd", "ss"):
        if not shutil.which(tool):
            fail(f"nedostaje {tool}")
    ok("systemctl, useradd")

    if not java_home():
        fail("java nije u PATH")
    ok(f"java: {java_home()}")

    if not os.access(solr_bin(), os.X_OK):
        fail(f"nema {solr_bin()}, promeni --solr-dir")
    r = run([solr_bin(), "version"], check=False)
    m = re.search(r"(\d+)\.(\d+)\.(\d+)", r.stdout + r.stderr)
    if not m or m.group(1) != "9":
        fail(f"potreban je Solr 9, nadjeno: {(r.stdout + r.stderr).strip()}")
    state["solr_version"] = m.group(0)
    ok(f"Solr {m.group(0)}")

    if not os.path.isfile(args.solr_include):
        fail(f"nema {args.solr_include}, promeni --solr-include")
    inc = read_include()
    state["solr_port"] = int(inc.get("SOLR_PORT", "8983"))
    state["solr_home"] = inc.get("SOLR_HOME", "/var/solr/data")
    ok(f"{args.solr_include}: port {state['solr_port']}, SOLR_HOME {state['solr_home']}")

    if not os.path.isdir(state["solr_home"]):
        fail(f"SOLR_HOME {state['solr_home']} ne postoji")

    if state.get("backup"):
        ok(f"nastavak prethodnog pokretanja, backup u {state['backup']}")
        return

    if not port_open(state["solr_port"]):
        fail(f"Solr ne radi na portu {state['solr_port']}, pokreni ga pre migracije")
    if ensure_creds() != 200:
        fail("Solr ne odgovara na /admin/info/system")
    mode = solr_mode()
    if mode != "std":
        fail(f"Solr nije standalone (mode={mode}), nema sta da se prebacuje")
    ok("Solr radi u standalone modu")

    if port_open(args.zk_port) and "imok" not in zk_four_letter("ruok"):
        fail(f"port {args.zk_port} je zauzet necim sto nije ZooKeeper")

    cores = discover_cores(state["solr_home"])
    for core in cores:
        ok(f"core {core['name']}: {core['dir']}")
    state["cores"] = cores

    need = dir_size(state["solr_home"])
    free = shutil.disk_usage("/root").free
    if free < need * 1.2:
        fail(f"za backup treba {need // 2**20} MB, slobodno je {free // 2**20} MB na /root")
    ok(f"mesto za backup: treba {need // 2**20} MB, slobodno {free // 2**20} MB")

    save_state()


def install_zookeeper():
    info("1. Instalacija ZooKeepera")
    target = f"/opt/apache-zookeeper-{args.zk_version}-bin"
    if os.path.isfile(os.path.join(args.zk_dir, "bin", "zkServer.sh")):
        ok(f"ZooKeeper vec postoji u {args.zk_dir}")
        return
    name = f"apache-zookeeper-{args.zk_version}-bin.tar.gz"
    url = f"https://archive.apache.org/dist/zookeeper/zookeeper-{args.zk_version}/{name}"
    print(f"  Preuzima {url}\n  Raspakuje u {target}, link {args.zk_dir}, korisnik zookeeper")
    confirm_or_exit("Instalirati ZooKeeper?")

    tarball = os.path.join(WORK, name)
    urllib.request.urlretrieve(url, tarball)
    with urllib.request.urlopen(url + ".sha512", timeout=60) as r:
        expected = re.search(r"[0-9a-fA-F]{128}", r.read().decode()).group(0).lower()
    h = hashlib.sha512()
    with open(tarball, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    if h.hexdigest() != expected:
        fail("SHA512 preuzetog fajla se ne poklapa")
    ok("SHA512 se poklapa")

    with tarfile.open(tarball) as t:
        t.extractall("/opt")
    if not os.path.exists(args.zk_dir):
        os.symlink(target, args.zk_dir)

    try:
        pwd.getpwnam("zookeeper")
    except KeyError:
        run(["useradd", "-r", "-s", "/bin/false", "-d", args.zk_data, "zookeeper"])
    for d in (args.zk_data, "/var/log/zookeeper"):
        os.makedirs(d, exist_ok=True)
    run(["chown", "-R", "zookeeper:zookeeper", target, args.zk_data, "/var/log/zookeeper"])

    if not os.path.isfile(os.path.join(args.zk_dir, "bin", "zkServer.sh")):
        fail("zkServer.sh ne postoji posle instalacije")
    ok(f"ZooKeeper {args.zk_version} instaliran")


def configure_zookeeper():
    info("2. Konfiguracija ZooKeepera")
    cfg_path = os.path.join(args.zk_dir, "conf", "zoo.cfg")
    cfg = (
        "tickTime=2000\n"
        "initLimit=10\n"
        "syncLimit=5\n"
        f"dataDir={args.zk_data}\n"
        f"clientPort={args.zk_port}\n"
        "clientPortAddress=127.0.0.1\n"
        "admin.enableServer=false\n"
        "4lw.commands.whitelist=mntr,conf,ruok\n"
    )
    if os.path.isfile(cfg_path) and open(cfg_path).read() == cfg:
        ok(f"{cfg_path} je vec ispravan")
        return
    print(f"  Upisuje {cfg_path}:\n" + "".join(f"    {l}\n" for l in cfg.splitlines()))
    confirm_or_exit("Upisati zoo.cfg?")
    with open(cfg_path, "w") as f:
        f.write(cfg)
    ok("zoo.cfg upisan")


def start_zookeeper():
    info("3. systemd servis za ZooKeeper")
    if "imok" in zk_four_letter("ruok"):
        ok(f"ZooKeeper vec radi na portu {args.zk_port}")
        check_zk_local()
        return
    unit_path = "/etc/systemd/system/zookeeper.service"
    unit = (
        "[Unit]\n"
        "Description=ZooKeeper\n"
        "After=network.target\n\n"
        "[Service]\n"
        "Type=forking\n"
        "User=zookeeper\n"
        f"Environment=JAVA_HOME={java_home()}\n"
        "Environment=ZOO_LOG_DIR=/var/log/zookeeper\n"
        f"PIDFile={args.zk_data}/zookeeper_server.pid\n"
        f"ExecStart={args.zk_dir}/bin/zkServer.sh start\n"
        f"ExecStop={args.zk_dir}/bin/zkServer.sh stop\n"
        "Restart=on-failure\n\n"
        "[Install]\n"
        "WantedBy=multi-user.target\n"
    )
    print(f"  Upisuje {unit_path}, ukljucuje i pokrece servis zookeeper")
    confirm_or_exit("Napraviti i pokrenuti servis zookeeper?")
    with open(unit_path, "w") as f:
        f.write(unit)
    run(["systemctl", "daemon-reload"])
    run(["systemctl", "enable", "--now", "zookeeper"])
    wait_for(lambda: "imok" in zk_four_letter("ruok"), 60, f"ZooKeeper odgovara imok na portu {args.zk_port}")
    check_zk_local()


def check_zk_local():
    addrs = listen_addresses(args.zk_port)
    if not addrs or any(a not in ("127.0.0.1", "[::ffff:127.0.0.1]") for a in addrs):
        fail(f"ZooKeeper ne slusa samo na 127.0.0.1, slusa na: {addrs}")
    ok("ZooKeeper slusa samo na 127.0.0.1")


def make_chroot():
    info("4. Chroot /solr u ZooKeeperu")
    root = zk_ls("/")
    if root is None:
        fail("solr zk ls ne moze da se poveze na ZooKeeper")
    if "solr" in root:
        ok("/solr vec postoji")
        return
    confirm_or_exit("Napraviti /solr u ZooKeeperu?")
    run([solr_bin(), "zk", "mkroot", "/solr", "-z", f"localhost:{args.zk_port}"])
    if "solr" not in (zk_ls("/") or []):
        fail("/solr nije napravljen")
    ok("/solr napravljen")


def solr_hash(password):
    salt = os.urandom(32)
    h = hashlib.sha256(hashlib.sha256(salt + password.encode()).digest()).digest()
    return base64.b64encode(h).decode() + " " + base64.b64encode(salt).decode()


def new_password(label):
    while True:
        p1 = getpass.getpass(f"  {label} lozinka: ")
        p2 = getpass.getpass(f"  {label} lozinka ponovo: ")
        if p1 and p1 == p2:
            return p1
        print("  Lozinke se ne poklapaju ili su prazne.")


def build_security_json(path):
    admin = input("  Admin korisnik: ").strip()
    admin_pw = new_password("Admin")
    search = input("  Search korisnik: ").strip()
    search_pw = new_password("Search")
    doc = {
        "authentication": {
            "class": "solr.BasicAuthPlugin",
            "blockUnknown": True,
            "realm": "solr",
            "forwardCredentials": False,
            "credentials": {admin: solr_hash(admin_pw), search: solr_hash(search_pw)},
        },
        "authorization": {
            "class": "solr.RuleBasedAuthorizationPlugin",
            "permissions": [
                {"name": "security-edit", "role": "admin"},
                {"name": "security-read", "role": "admin"},
                {"name": "collection-admin-edit", "role": "admin"},
                {"name": "core-admin-edit", "role": "admin"},
                {"name": "config-edit", "role": "admin"},
                {"name": "schema-edit", "role": "admin"},
                {"name": "configsets", "collection": None,
                 "path": ["/admin/configs", "/cluster/configs/*"], "role": "admin"},
                {"name": "all", "role": ["admin", "search"]},
            ],
            "user-role": {admin: "admin", search: "search"},
        },
    }
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(doc, f, indent=2)
    return admin, admin_pw


def upload_security():
    global creds
    info("5. security.json u ZooKeeper")
    if "security.json" in (zk_ls("/", "/solr") or []):
        ok("security.json vec postoji u /solr")
        return
    existing = os.path.join(state["solr_home"], "security.json")
    path = os.path.join(WORK, "security.json")
    if os.path.isfile(existing):
        print(f"  Koristi postojeci {existing}")
        confirm_or_exit("Upisati ga u ZooKeeper?")
        shutil.copy(existing, path)
    elif ask("Na serveru nema security.json. Napraviti novi sa admin i search korisnikom?"):
        creds = build_security_json(path)
        ok(f"napravljen {path}")
    else:
        confirm_or_exit("Solr ce raditi BEZ autentikacije. Svako ko dodje do porta moze da brise kolekcije.",
                        strong=True)
        return
    try:
        json.load(open(path))
    except ValueError:
        fail(f"{path} nije ispravan JSON")
    run([solr_bin(), "zk", "cp", f"file:{path}", "zk:/security.json", "-z", f"localhost:{args.zk_port}/solr"])
    if "security.json" not in (zk_ls("/", "/solr") or []):
        fail("security.json nije upisan")
    ok("security.json upisan u /solr")


def stop_and_backup():
    info("6. Zaustavljanje Solr-a i backup")
    if state.get("backup"):
        ok(f"backup vec postoji: {state['backup']}")
        return
    backup = os.path.join(WORK, "backup-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
    print(f"  Zaustavlja servis {args.solr_service}, kopira {state['solr_home']} i {args.solr_include} u {backup}")
    confirm_or_exit("Od ovog trenutka SVI projekti na ovom Solr-u nemaju pretragu, sve dok se ne zavrse migracija i reindeks.",
                    strong=True)
    run(["systemctl", "stop", args.solr_service])
    wait_for(lambda: not port_open(state["solr_port"]), 60, "Solr je zaustavljen")
    os.makedirs(backup)
    shutil.copy2(args.solr_include, os.path.join(backup, "solr.in.sh"))
    shutil.copytree(state["solr_home"], os.path.join(backup, "data"), symlinks=True)
    if dir_size(os.path.join(backup, "data")) != dir_size(state["solr_home"]):
        fail("velicina backupa se ne poklapa sa SOLR_HOME")
    state["backup"] = backup
    save_state()
    ok(f"backup u {backup}")
    print_rollback()


def disable_old_cores():
    info("7. Iskljucivanje starih coreova")
    active = [c for c in state["cores"] if os.path.isfile(os.path.join(c["dir"], "core.properties"))]
    if not active:
        ok("stari coreovi su vec iskljuceni")
        return
    print("  Preimenuje core.properties u core.properties.standalone, da ih cloud mod ne ucitava:")
    for c in active:
        print(f"    {c['dir']}")
    confirm_or_exit("Iskljuciti stare coreove?")
    for c in active:
        os.rename(os.path.join(c["dir"], "core.properties"), os.path.join(c["dir"], "core.properties.standalone"))
    ok("stari coreovi iskljuceni, podaci ostaju na disku")


def switch_include():
    info(f"8. Izmena {args.solr_include}")
    zk_host = f"localhost:{args.zk_port}/solr"
    inc = read_include()
    if inc.get("SOLR_MODE") == "solrcloud" and inc.get("ZK_HOST") == zk_host:
        ok("SOLR_MODE i ZK_HOST su vec postavljeni")
        return
    print(f'  SOLR_MODE="solrcloud"\n  ZK_HOST="{zk_host}"')
    confirm_or_exit(f"Upisati ovo u {args.solr_include}?")
    set_include({"SOLR_MODE": "solrcloud", "ZK_HOST": zk_host})
    inc = read_include()
    if inc.get("SOLR_MODE") != "solrcloud" or inc.get("ZK_HOST") != zk_host:
        fail("izmena nije upisana")
    ok("solr.in.sh izmenjen")


def start_cloud():
    info("9. Pokretanje Solr-a u cloud modu")
    if port_open(state["solr_port"]):
        ensure_creds()
        if solr_mode() == "solrcloud":
            ok("Solr vec radi u cloud modu")
            return
        fail("Solr radi, ali nije u cloud modu. Proveri solr.in.sh i log.")
    confirm_or_exit(f"Pokrenuti servis {args.solr_service}?")
    run(["systemctl", "start", args.solr_service])
    wait_for(lambda: port_open(state["solr_port"]), 120, "Solr slusa na portu")
    wait_for(lambda: http("/admin/info/system", {"wt": "json"})[0] in (200, 401), 120, "Solr odgovara")
    if ensure_creds() != 200:
        fail("Solr ne odgovara posle starta")
    if solr_mode() != "solrcloud":
        fail("Solr nije u cloud modu posle starta")
    ok("Solr radi u cloud modu")
    status, _ = http("/admin/collections", {"action": "LIST", "wt": "json"})
    if status != 200:
        fail(f"korisnik {creds[0] if creds else '(bez auth)'} nema pravo na Collections API ({status})")
    ok("Collections API dostupan")


def print_rollback():
    b = state["backup"]
    print(f"""
  Vracanje na standalone, ako zatreba:
    systemctl stop {args.solr_service}
    cp {b}/solr.in.sh {args.solr_include}
    rm -rf {state['solr_home']} && cp -a {b}/data {state['solr_home']}
    systemctl start {args.solr_service}""")


def report():
    info("Gotovo")
    print(f"  Solr radi u cloud modu na ZooKeeperu localhost:{args.zk_port}/solr.")
    print(f"  Stari coreovi su u backupu {state['backup']}/data i nisu prebaceni.")
    print_rollback()


def main():
    global args
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--solr-dir", default="/opt/solr")
    p.add_argument("--solr-include", default="/etc/default/solr.in.sh")
    p.add_argument("--solr-service", default="solr")
    p.add_argument("--zk-version", default="3.9.3")
    p.add_argument("--zk-dir", default="/opt/zookeeper")
    p.add_argument("--zk-data", default="/var/lib/zookeeper")
    p.add_argument("--zk-port", type=int, default=2181)
    args = p.parse_args()

    os.makedirs(WORK, mode=0o700, exist_ok=True)
    load_state()
    preflight()
    install_zookeeper()
    configure_zookeeper()
    start_zookeeper()
    make_chroot()
    upload_security()
    stop_and_backup()
    disable_old_cores()
    switch_include()
    start_cloud()
    report()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nPrekinuto.")
        sys.exit(130)
