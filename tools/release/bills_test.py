"""The bills of materials (tools/release-bills), as the command writes them on this tree with the programs a release is made with: npm,
and uv at the version the CI pins, both on the PATH. Each bill is held to its lock as another program reads the two, Python's own readers
of TOML and of JSON: every package the lock names, once for each source, at its version, and nothing else, and those the project asks for
itself; and two runs, to each other. The gates' job runs it on the anchor's environment, through the tests' guard (tools/python-suites):
  python -I tools/tests/confinement.py tools/release/bills_test.py
"""

import collections
import json
import os
import subprocess
import tempfile
import tomllib
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COMMAND = os.path.join(REPO, "tools", "release-bills")


def locked(lock):
    """The packages of a lock but the project it is of, each with its version, and how many sources the lock takes it from."""
    path = os.path.join(REPO, lock)
    if lock.endswith("uv.lock"):
        with open(path, "rb") as file:
            packages = tomllib.load(file)["package"]
        named = {(one["name"], one["version"], json.dumps(one["source"])) for one in packages if "." not in one["source"].values()}
        return collections.Counter((name, version) for name, version, _ in named)
    with open(path, encoding="utf-8") as file:
        packages = json.load(file)["packages"]
    named = {(one.get("name", at.split("node_modules/")[-1]), one["version"], one.get("integrity")) for at, one in packages.items() if at != "" and "link" not in one}
    return collections.Counter((name, version) for name, version, _ in named)


def bills(folder):
    """The command run into a folder: each file it wrote, by its name, and the lock its line says it is of."""
    ran = subprocess.run([COMMAND, folder], capture_output=True, text=True, timeout=120)
    if ran.returncode != 0:
        raise AssertionError("tools/release-bills ends %d:\n%s%s" % (ran.returncode, ran.stdout, ran.stderr))
    said = dict(line.strip().split(": ", 1) for line in ran.stdout.splitlines() if line.startswith("  "))
    read = {}
    for name in sorted(os.listdir(folder)):
        with open(os.path.join(folder, name), encoding="utf-8") as file:
            read[name] = (said[name].split(" packages of ")[1].split(", by ")[0], json.load(file))
    return read


class BillsTest(unittest.TestCase):
    def test_each_bill_holds_its_lock_and_two_runs_differ_in_their_time_and_number_alone(self):
        listed = subprocess.run(["git", "-C", REPO, "ls-files"], capture_output=True, text=True, check=True).stdout.splitlines()
        locks = sorted(path for path in listed if os.path.basename(path) in ("package-lock.json", "uv.lock"))
        with tempfile.TemporaryDirectory() as root:
            one, other = (bills(os.path.join(root, name)) for name in ("one", "other"))
        self.assertEqual(sorted(lock for lock, _ in one.values()), locks, "a bill for each lock")
        for name, (lock, bill) in one.items():
            with self.subTest(lock):
                self.assertEqual((bill["bomFormat"], bill["specVersion"]), ("CycloneDX", "1.5"))
                self.assertEqual(collections.Counter((c["name"], c["version"]) for c in bill["components"]), locked(lock))
                asked = [one.get("dependsOn", []) for one in bill["dependencies"] if one["ref"] == bill["metadata"]["component"]["bom-ref"]]
                self.assertEqual([len(asked), all(asked)], [1, True], "the packages the project itself asks for")
                again = other[name][1]
                self.assertNotEqual(bill["serialNumber"], again["serialNumber"])
                for each in (bill, again):
                    del each["serialNumber"], each["metadata"]["timestamp"]
                self.assertEqual(bill, again)


if __name__ == "__main__":
    unittest.main(verbosity=2)
