#!/usr/bin/env python3
"""Checks that the image of hosting/, given as the argument, ships the licenses that it must.

Our LICENSE and labels, and hosting/NOTICE for what others made: every Java library without the text
of its license inside must be named there, and every one under the EPL, for where its source is.
"""
import io
import json
import re
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
# What only the whole text of a license holds: a header that names one is not enough.
FULL_TEXTS = (
    "TERMS AND CONDITIONS FOR USE",  # Apache 2.0
    "Eclipse Public License - v 2.0",
    "Permission is hereby granted",  # MIT
    "Redistributions in binary",  # BSD
)


def docker(*arguments):
    return subprocess.run(["docker", *arguments], check=True, capture_output=True, text=True).stdout


def holds_a_text(jar):
    return any(
        re.search(r"(?i)^META-INF/.*(license|licence)[^/]*$", name)
        and any(mark in jar.read(name).decode(errors="replace") for mark in FULL_TEXTS)
        for name in jar.namelist()
    )


def under_the_epl(jar):
    manifest = jar.read("META-INF/MANIFEST.MF").decode(errors="replace")
    # Lines are cut at 72 bytes, and go on after a space.
    manifest = manifest.replace("\r\n ", "").replace("\n ", "")
    return re.search(r"(?m)^Bundle-License:.*(epl-|/epl)", manifest) is not None


def main():
    if len(sys.argv) != 2:
        sys.exit("usage: image_licenses.py <image>")
    image = sys.argv[1]
    faults = []
    labels = json.loads(docker("image", "inspect", "--format", "{{json .Config.Labels}}", image))
    for label, value in (("maintainer", "Rickard Henrikson"), ("org.opencontainers.image.licenses", "MIT")):
        if labels.get(label) != value:
            faults.append(f"the label {label} is {labels.get(label)!r}, not {value!r}")

    with tempfile.TemporaryDirectory() as work:
        container = docker("create", image).strip()
        try:
            for source, target in (
                ("/app/lib", "lib"),
                ("/usr/share/doc/sunquizzed", "doc"),
                ("/keycloak/sunquizzed-keycloak.jar", "keycloak.jar"),
            ):
                docker("cp", f"{container}:{source}", f"{work}/{target}")
        finally:
            docker("rm", "--volumes", container)

        license_text = (ROOT / "LICENSE").read_bytes()
        notice = (ROOT / "hosting/NOTICE").read_bytes()
        for name, expected in (("LICENSE", license_text), ("NOTICE", notice)):
            if (Path(work, "doc", name)).read_bytes() != expected:
                faults.append(f"/usr/share/doc/sunquizzed/{name} is not that of the repository")
        with zipfile.ZipFile(f"{work}/keycloak.jar") as jar:
            if "META-INF/LICENSE" not in jar.namelist() or jar.read("META-INF/LICENSE") != license_text:
                faults.append("the Keycloak jar has no copy of LICENSE")

        # "- name", maybe followed by words in brackets or after a comma.
        named = set(re.findall(r"(?m)^- ([A-Za-z0-9._-]+)(?=$| \(|,)", notice.decode()))
        jars = sorted(Path(work, "lib").glob("*.jar"))
        if not jars:
            faults.append("no jars in /app/lib")
        for path in jars:
            name = re.sub(r"-\d[^-]*(-\d+)?(\.Final)?\.jar$", "", path.name)
            with zipfile.ZipFile(io.BytesIO(path.read_bytes())) as jar:
                if name not in named and not holds_a_text(jar):
                    faults.append(f"{path.name} holds no license text: name {name} in hosting/NOTICE")
                if name not in named and under_the_epl(jar):
                    faults.append(f"{path.name} is under the EPL: say in hosting/NOTICE where its source is")

    for fault in faults:
        print(f"FAILED: {fault}", file=sys.stderr)
    if faults:
        sys.exit(1)
    print(f"Licenses of {image}: {len(jars)} jars checked")


if __name__ == "__main__":
    main()
