#!/usr/bin/env python3
"""Fixture-style self-check for the Loon plugins in this repository.

Usage:
    python3 tools/check_plugins.py            # check all plugins
    python3 tools/check_plugins.py --self-test  # run inline fixture tests

Checks (stdlib only, no network):
  * plugin header carries the community ten-field set + #!source hash
  * #!source equals sha256 of the plugin's raw download URL
  * every ${param} reference is defined in [Argument] and vice versa
  * no arg1..argN placeholder parameter names
  * script object parameters use shorthand {${name}}, not {name: ${name}}
  * no legacy syntax remnants (script-path=, http-request, %APPEND%, ...)
  * script URLs pointing at this repo exist as files
  * literal rewrite/script hostnames are covered by [MitM] hostname
  * binary_body_mode entries also set requires_body=true
  * desc states the Loon 3.5.4 five-permission requirement
  * every [Rule] line carries an explicit plugin policy (DIRECT / PROXY /
    REJECT family); a missing policy silently defaults to DIRECT (allow)
  * no [IP Rewrite] section (removed in Loon 3.5.4 release)
  * [General] keys stay inside the official plugin whitelist
  * no PROCESS rules (macOS only; iOS ignores the whole logical rule)
  * README carries a loon://import?plugin= link per plugin whose decoded
    URL hashes to that plugin's #!source
  * JS files pass `node --check` when node is available
Warnings (do not fail): [Rule] line-tail enable=${...} (community syntax,
not in official docs -- verify on device).
"""
import hashlib
import pathlib
import re
import shutil
import subprocess
import sys
import urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW_BASE = "https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/"
REQUIRED_HEADER = ["name", "desc", "author", "homepage", "icon", "openUrl",
                   "system", "loon_version", "date", "tag", "source"]
LEGACY = ["script-path=", "http-request", "http-response", "%APPEND%",
          "[URL Rewrite]", "requires-body", "binary-body-mode", "img-url"]
# ${...} names that are Loon built-ins, not [Argument] parameters
BUILTINS = {"url", "request.method", "response.status"}
# Official plugin [General] whitelist (nsloon.app Plugin docs); anything
# else is silently ignored when declared from a plugin.
GENERAL_WHITELIST = {"bypass-tun", "include-tun", "skip-proxy", "real-ip",
                     "always-real-ip", "dns-server", "doh-server",
                     "doq-server", "doh3-server", "ipv6-vif"}
POLICY_RE = re.compile(r"^(DIRECT|PROXY|REJECT(-[A-Z]+)*)$")


def top_level_segments(line):
    """Split a rule line on commas outside quotes and parentheses."""
    segs, cur, depth, quote = [], [], 0, None
    for ch in line:
        if quote:
            cur.append(ch)
            if ch == quote:
                quote = None
        elif ch in "\"'":
            quote = ch
            cur.append(ch)
        elif ch == "(":
            depth += 1
            cur.append(ch)
        elif ch == ")":
            depth -= 1
            cur.append(ch)
        elif ch == "," and depth == 0:
            segs.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    segs.append("".join(cur).strip())
    return segs


def parse(text):
    header, args, sections = {}, [], {}
    section = None
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#!") and "=" in line:
            k, v = line[2:].split("=", 1)
            header[k.strip()] = v.strip()
        elif line.startswith("[") and line.endswith("]"):
            section = line[1:-1]
            sections.setdefault(section, [])
        elif section and line and not line.startswith("#"):
            sections[section].append(line)
            if section == "Argument" and "=" in line:
                args.append(line.split("=", 1)[0].strip())
    return header, args, sections


def check_plugin(path, text):
    errors, warnings = [], []
    rel = path.relative_to(ROOT).as_posix() if path.is_relative_to(ROOT) else path.name
    header, args, sections = parse(text)

    for field in REQUIRED_HEADER:
        if field not in header:
            errors.append(f"{rel}: missing header #!{field}")
    expected = hashlib.sha256((RAW_BASE + rel).encode()).hexdigest()
    if header.get("source") and header["source"] != expected:
        errors.append(f"{rel}: #!source hash mismatch (expected {expected[:12]}...)")

    refs = set(re.findall(r"\$\{([A-Za-z_][A-Za-z0-9_.]*)\}", text)) - BUILTINS
    for name in sorted(refs - set(args)):
        errors.append(f"{rel}: ${{{name}}} used but not defined in [Argument]")
    for name in sorted(set(args) - refs):
        errors.append(f"{rel}: argument {name} defined but never used")
    for name in args:
        if re.fullmatch(r"arg\d+", name):
            errors.append(f"{rel}: placeholder parameter name {name}; use a semantic name")

    for m in re.finditer(r"\b([A-Za-z_][A-Za-z0-9_]*): \$\{\1\}", text):
        errors.append(f"{rel}: explicit object parameter {m.group(0)!r}; "
                      "official Script V2 syntax is shorthand {${name}}")
        break

    for token in LEGACY:
        if token in text:
            errors.append(f"{rel}: legacy syntax remnant {token!r}")

    for url in re.findall(r'script\("([^"]+)"', text):
        if url.startswith(RAW_BASE):
            local = url[len(RAW_BASE):].split("?")[0]
            if not (ROOT / local).exists():
                errors.append(f"{rel}: script file not in repo: {local}")

    for line in sections.get("Script", []):
        if "binary_body_mode=true" in line and "requires_body=true" not in line:
            errors.append(f"{rel}: binary_body_mode without requires_body: {line[:60]}...")

    if "权限（Loon 3.5.4+" not in header.get("desc", ""):
        errors.append(f"{rel}: desc does not state the Loon 3.5.4 "
                      "five-permission requirement")

    for name in sections:
        if name.lower() == "ip rewrite":
            errors.append(f"{rel}: [IP Rewrite] was removed in Loon 3.5.4; "
                          "the section is skipped / rejected there")
    for line in sections.get("General", []):
        key = line.split("=", 1)[0].strip().lower()
        if key not in GENERAL_WHITELIST:
            errors.append(f"{rel}: [General] key {key!r} is outside the "
                          "official plugin whitelist and would be ignored")

    for line in sections.get("Rule", []):
        if re.search(r"\bPROCESS(-NAME|-PATH)?\s*,", line):
            errors.append(f"{rel}: PROCESS rule is macOS-only and iOS "
                          f"ignores the whole logical rule: {line[:60]}")
            continue
        segs = top_level_segments(line)
        # Options (no-resolve, enable=${...}) may trail the policy.
        if not any(POLICY_RE.match(s) for s in segs[1:]):
            errors.append(f"{rel}: [Rule] line has no explicit policy "
                          f"(defaults to DIRECT/allow): {line[:60]}")

    if any(re.search(r",\s*enable=\$\{", line) for line in sections.get("Rule", [])):
        warnings.append(f"{rel}: [Rule] enable=${{...}} is community syntax, "
                        "not in official docs; verify switch on device")

    # MitM coverage for literal hosts in rewrite/script regexes
    mitm = []
    for line in sections.get("MitM", []) + sections.get("MITM", []):
        if line.startswith("hostname"):
            mitm = [h.strip() for h in line.split("=", 1)[1].split(",")]
    def covered(host):
        for pat in mitm:
            if pat.startswith("-"):
                continue
            rx = "^" + re.escape(pat).replace(r"\*", "[^.]+").replace(r"\?", ".") + "$"
            if re.match(rx, host):
                return True
        return False
    body = "\n".join(sections.get("Rewrite", []) + sections.get("Script", []))
    hosts = set(re.findall(r"https\\?:\\/\\/([a-z0-9-]+(?:\\\.[a-z0-9-]+)+)\\?/", body))
    for raw in sorted(hosts):
        host = raw.replace("\\.", ".")
        if not covered(host):
            warnings.append(f"{rel}: host {host} not in [MitM] hostname list")
    return errors, warnings


def run_checks():
    errors, warnings = [], []
    plugins = sorted(ROOT.rglob("*.lpx"))
    for path in plugins:
        e, w = check_plugin(path, path.read_text())
        errors += e
        warnings += w
    readme = (ROOT / "README.md").read_text()
    for path in plugins:
        rel = path.relative_to(ROOT).as_posix()
        link = "loon://import?plugin=" + urllib.parse.quote(RAW_BASE + rel, safe="")
        if link not in readme:
            errors.append(f"README.md: missing one-tap import link for {rel}")
    for enc in re.findall(r"loon://import\?plugin=(https%3A[^\s)]+)",
                          readme, re.IGNORECASE):
        url = urllib.parse.unquote(enc)
        if not url.startswith(RAW_BASE) or not (ROOT / url[len(RAW_BASE):]).exists():
            errors.append(f"README.md: import link target not in repo: {url}")
            continue
        header, _, _ = parse((ROOT / url[len(RAW_BASE):]).read_text())
        digest = hashlib.sha256(url.encode()).hexdigest()
        if header.get("source") != digest:
            errors.append(f"README.md: import URL for {url[len(RAW_BASE):]} "
                          "does not hash to its #!source")
    node = shutil.which("node")
    for js in sorted(ROOT.rglob("*.js")):
        if node:
            r = subprocess.run([node, "--check", str(js)],
                               capture_output=True, text=True)
            if r.returncode != 0:
                errors.append(f"{js.relative_to(ROOT)}: node --check failed")
    for w in warnings:
        print("WARN ", w)
    for e in errors:
        print("ERROR", e)
    print(f"{len(plugins)} plugins checked, {len(errors)} errors, {len(warnings)} warnings")
    return 1 if errors else 0


GOOD = """#!name = 示例
#!desc = 示例。权限（Loon 3.5.4+）：五项均可关。
#!author = GgCat-1
#!homepage = https://github.com/GgCat-1/loon-scripts
#!icon = https://example.com/icon.png
#!openUrl = https://apps.apple.com/app/id1
#!system = iOS
#!loon_version = 3.5.1(983)
#!date = 2026-12-21
#!tag = 示例
#!source = {source}

[Argument]
adApi = switch,true,tag=广告接口

[General]
bypass-tun = 192.168.0.0/16

[Rule]
DOMAIN,ads.example.com,REJECT
AND,((URL-REGEX, "^http://example\\.com/a,b"), (USER-AGENT, "Example*")),REJECT-NO-DROP

[Script]
response if ${{url}} ~= /^https:\\/\\/api\\.example\\.com\\//i then script("https://example.com/x.js", ${{adApi}}) with requires_body=true

[MitM]
hostname = api.example.com
"""

BAD = GOOD.replace(", ${{adApi}})", ", {{adApi: ${{adApi}}}})").replace(
    "adApi = switch", "arg1 = switch")


def self_test():
    rel = "example.lpx"
    src = hashlib.sha256((RAW_BASE + rel).encode()).hexdigest()
    good_errors, _ = check_plugin(ROOT / rel, GOOD.format(source=src))
    bad_errors, _ = check_plugin(ROOT / rel, BAD.format(source=src))
    assert not good_errors, good_errors
    assert any("shorthand" in e for e in bad_errors), bad_errors
    assert any("placeholder" in e for e in bad_errors), bad_errors
    variants = {
        "no explicit policy": GOOD.replace(
            "DOMAIN,ads.example.com,REJECT", "DOMAIN,ads.example.com"),
        "[IP Rewrite]": GOOD + "\n[IP Rewrite]\n10.7.0.1 = reflect\n",
        "outside the official plugin whitelist": GOOD.replace(
            "bypass-tun = 192.168.0.0/16", "allow-wifi-access = true"),
        "PROCESS rule": GOOD.replace(
            "DOMAIN,ads.example.com,REJECT",
            "AND,((PROCESS-NAME,curl),(DOMAIN,ads.example.com)),REJECT"),
        "five-permission": GOOD.replace(
            "权限（Loon 3.5.4+）：五项均可关。", ""),
    }
    for needle, text in variants.items():
        errs, _ = check_plugin(ROOT / rel, text.format(source=src))
        assert any(needle in e for e in errs), (needle, errs)
    print("self-test passed (good fixture clean, "
          f"{1 + len(variants)} bad fixtures caught)")
    return 0


if __name__ == "__main__":
    sys.exit(self_test() if "--self-test" in sys.argv else run_checks())
