"""Collect only reviewed, byte-identical text files for a private host repository."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys
import urllib.request


HOSTS = frozenset("macos legion omen zen proxmox coolify pbs opnsense haos".split())


def capture(approved):
    if not isinstance(approved, dict) or not approved:
        raise ValueError("empty approval")
    result = {}
    for name, digest in approved.items():
        path = Path(name)
        if not path.is_absolute() or path.resolve(strict=True) != path or path.is_symlink():
            raise ValueError("noncanonical path")
        if re.search(r"(?i)(secret|credential|token|password|\.env|\.ssh|\.pem|\.key|auth\.json)", name):
            raise ValueError("restricted path")
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError("not a single regular file")
            data = source.read(65537)
        if len(data) > 65536 or hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("unapproved content")
        if re.search(rb"(?i)(PRIVATE KEY|password|api[_-]?key|bearer |secret|token|\x00)", data):
            raise ValueError("restricted content")
        result[name] = data.decode()
    return result


def api(route, payload=None):
    args = ["gh", "api", "--hostname", "github.com", route]
    if payload is not None:
        args.extend(["--method", "PUT", "--input", "-"])
    output = subprocess.run(args, input=json.dumps(payload).encode() if payload else None,
                            capture_output=True, check=True, timeout=30)
    return json.loads(output.stdout)


def publish(repo, files, request=api):
    root = "repos/" + repo
    meta = request(root)
    if meta.get("private") is not True or meta["full_name"] != repo or meta.get("archived"):
        raise ValueError("destination mismatch")
    route = root + "/contents/snapshots/reviewed-config.json"
    content = json.dumps(files, sort_keys=True, indent=2).encode() + b"\n"
    if len(content) > 512000:
        raise ValueError("oversize snapshot")
    old = request(route)
    if old["type"] != "file" or old.get("target"):
        raise ValueError("unexpected destination type")
    if base64.b64decode(old["content"]) == content:
        return
    request(route, {"message": "Update reviewed host configuration", "sha": old["sha"],
                    "content": base64.b64encode(content).decode()})
    if base64.b64decode(request(route)["content"]) != content:
        raise ValueError("readback mismatch")


def ping(url, suffix):
    if not re.fullmatch(r"https://health(?:checks)?\.megabyte\.space/ping/[A-Za-z0-9_-]+(?:/[a-z0-9-]+)?", url):
        raise ValueError("unexpected health destination")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPHandler(),
                                         NoRedirect())
    with opener.open(url + suffix, data=b"", timeout=10) as response:
        if response.status != 200:
            raise ValueError("health signal rejected")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def run(config, signal=ping, write=publish):
    url = config["ping"]
    try:
        signal(url, "/start")
        host = config["host"]
        if socket.gethostname() != config["hostname"] or host not in HOSTS:
            raise ValueError("wrong host")
        if config["owner"] not in ("heymegabyte", "ProfessorManhattan"):
            raise ValueError("unexpected owner")
        write(config["owner"] + "/" + host + ".megabyte.space", capture(config["approved"]))
        signal(url, "")
    except Exception:
        signal(url, "/fail")
        raise


if __name__ == "__main__":
    try:
        with os.fdopen(os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW), "r") as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
                raise ValueError("config permissions")
            run(json.load(stream))
    except Exception:
        sys.exit("Host snapshot failed. Verify private configuration and GitHub access.")
