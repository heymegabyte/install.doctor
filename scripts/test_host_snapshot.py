import hashlib
import pathlib
import tempfile
import unittest
import host_snapshot as backup


class SnapshotTests(unittest.TestCase):
    def test_exact_approval(self):
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory).resolve() / "service.conf"
            path.write_bytes(b"enabled=true\n")
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            self.assertEqual(backup.capture({str(path): digest}), {str(path): "enabled=true\n"})
            path.write_bytes(b"secret")
            with self.assertRaises(ValueError):
                backup.capture({str(path): digest})
            link = path.with_suffix(".link")
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                backup.capture({str(link): hashlib.sha256(b"secret").hexdigest()})

    def test_no_public_repo(self):
        with self.assertRaises(ValueError):
            backup.publish("owner/repo", {}, lambda route: {"private": False})

    def test_roundtrip(self):
        calls = []
        current = {"sha": "initial", "type": "file", "content": ""}
        def request(route, payload=None):
            if route == "repos/owner/repo":
                return {"private": True, "full_name": "owner/repo"}
            if payload:
                self.assertEqual(payload["sha"], "initial")
                calls.append(payload)
                current.update(payload)
            return current
        for _ in range(2):
            backup.publish("owner/repo", {"approved": "true"}, request)
        self.assertEqual(len(calls), 1)

    def test_readback(self):
        def request(route, payload=None):
            if route == "repos/owner/repo":
                return {"private": True, "full_name": "owner/repo"}
            return {"sha": "initial", "type": "file", "content": ""}
        with self.assertRaises(ValueError):
            backup.publish("owner/repo", {"approved": "true"}, request)

    def test_wrong_machine(self):
        events = []
        with self.assertRaises(ValueError):
            backup.run({"ping": "mock", "host": "zen", "hostname": "unrelated"},
                       lambda url, event: events.append(event), lambda *_: self.fail())
        self.assertEqual(events, ["/start", "/fail"])

    def test_registry_and_success_signal(self):
        hosts = "macos legion omen zen proxmox coolify pbs opnsense haos".split()
        self.assertEqual(set(hosts), backup.HOSTS)
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory).resolve() / "service.conf"
            path.write_bytes(b"enabled=true\n")
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            for host in hosts:
                events = []
                config = dict(host=host, hostname=backup.socket.gethostname(), owner="heymegabyte",
                              approved={str(path): digest}, ping="mock")
                backup.run(config, lambda url, event: events.append(event),
                           lambda repo, files: events.append(repo))
                self.assertEqual(events, ["/start", f"heymegabyte/{host}.megabyte.space", ""])
