"""Compare both deployed web roots with the exact runtime bytes in Git HEAD.

Run after successful simulation and production deployment:
    python -B tests/verify_web_release.py --out regression-evidence/web-release

Only public HTTPS files are read. This verifies deployed bytes, not real devices
or official WeChat compilation. No dependency beyond the Python standard library.
"""

import argparse
import concurrent.futures
import datetime
import hashlib
import http.client
import json
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path, PurePosixPath


ROOT = Path(__file__).resolve().parents[1]
PATHS = ["index.html", "release.json", "assets", "wx-minigame"]
SITES = {
    "github_pages": "https://yanmeng0113-ctrl.github.io/cyber-cemetery-proto/",
    "cloudflare_pages": "https://cyber-cemetery-proto.pages.dev/",
}
MAX_WORKERS = 8
REQUEST_TIMEOUT = 12
RUN_TIMEOUT = 240


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT)


def source_manifest():
    for comparison in [[], ["--cached"]]:
        result = subprocess.run(
            ["git", "diff", *comparison, "--quiet", "--", *PATHS], cwd=ROOT
        )
        if result.returncode:
            raise RuntimeError("Runtime files have uncommitted changes, or Git diff failed")
    commit = git("rev-parse", "--verify", "HEAD^{commit}").decode().strip()
    entries = []
    for record in git("ls-tree", "-r", "-z", commit, "--", *PATHS).split(b"\0"):
        if not record:
            continue
        metadata, raw_path = record.split(b"\t", 1)
        mode, kind, blob = metadata.decode().split()
        path = raw_path.decode("utf-8")
        parts = PurePosixPath(path).parts
        if path.startswith("/") or ".." in parts or ".git" in parts or "\\" in path:
            raise RuntimeError(f"Unsafe tracked path: {path}")
        if any(part.startswith(".") for part in parts) or path.endswith("project.private.config.json"):
            continue
        if kind != "blob" or mode not in ("100644", "100755"):
            raise RuntimeError(f"Unsupported runtime entry: {mode} {kind} {path}")
        entries.append((path, blob))
    if not {"index.html", "release.json", "wx-minigame/game.js"}.issubset(dict(entries)):
        raise RuntimeError("Required runtime entry is missing from HEAD")

    # Read Git blobs in one process; never hash an accidentally modified worktree.
    unique_blobs = list(dict.fromkeys(blob for _, blob in entries))
    raw = subprocess.run(
        ["git", "cat-file", "--batch"], cwd=ROOT,
        input=("\n".join(unique_blobs) + "\n").encode(),
        stdout=subprocess.PIPE, check=True,
    ).stdout
    blobs, offset = {}, 0
    for expected in unique_blobs:
        end = raw.index(b"\n", offset)
        blob, kind, size_text = raw[offset:end].decode().split()
        size = int(size_text)
        if blob != expected or kind != "blob":
            raise RuntimeError("Unexpected Git batch response")
        start = end + 1
        data = raw[start:start + size]
        if len(data) != size or raw[start + size:start + size + 1] != b"\n":
            raise RuntimeError("Truncated Git batch response")
        blobs[blob] = {"sha256": hashlib.sha256(data).hexdigest(), "bytes": size}
        offset = start + size + 1
    return commit, [{"path": path, **blobs[blob]} for path, blob in entries]


class SameSiteRedirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, base):
        self.base = urllib.parse.urlsplit(base)

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        target = urllib.parse.urlsplit(newurl)
        decoded_path = urllib.parse.unquote(target.path)
        if (target.scheme != "https" or target.netloc != self.base.netloc
                or not decoded_path.startswith(self.base.path)
                or ".." in PurePosixPath(decoded_path).parts or "\\" in decoded_path):
            raise urllib.error.URLError("Rejected redirect outside the deployed root")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def verify_file(site, base, expected, commit, deadline):
    path = expected["path"]
    url = base + urllib.parse.quote(path, safe="/") + "?verify_release=" + commit
    row = {"path": path, "expected_sha256": expected["sha256"],
           "expected_bytes": expected["bytes"], "attempts": [], "result": "http_failed"}
    opener = urllib.request.build_opener(SameSiteRedirect(base))
    for delay in (0, 2, 5):
        if time.monotonic() + delay >= deadline:
            row["attempts"].append({"error": "Run deadline reached"})
            break
        if delay:
            time.sleep(delay)
        attempt = {}
        try:
            request = urllib.request.Request(url, headers={
                "User-Agent": "StarGarden-ReleaseVerifier/1.0",
                "Cache-Control": "no-cache", "Accept-Encoding": "identity",
            })
            with opener.open(request, timeout=min(REQUEST_TIMEOUT, max(1, deadline - time.monotonic()))) as response:
                attempt["http_status"] = response.status
                # One extra byte is enough to reject a response larger than source.
                data = response.read(expected["bytes"] + 1)
                digest = hashlib.sha256(data).hexdigest()
                attempt.update(bytes_read=len(data))
                if len(data) > expected["bytes"]:
                    attempt.update(response_exceeds_expected_size=True, prefix_sha256=digest)
                else:
                    attempt["sha256"] = digest
                row["result"] = "matched" if (
                    response.status == 200 and len(data) == expected["bytes"]
                    and digest == expected["sha256"]
                ) else "mismatch"
        except (OSError, urllib.error.URLError, http.client.HTTPException, ValueError) as exc:
            attempt["error"] = str(exc)
            if isinstance(exc, urllib.error.HTTPError):
                attempt["http_status"] = exc.code
            row["result"] = "http_failed"
        row["attempts"].append(attempt)
        if row["result"] == "matched":
            break
    return site, row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="Directory for report.json")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    report = {
        "scope": "Deployed public file bytes against Git HEAD; not real-device or official WeChat verification.",
        "checked_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "limits": {"workers": MAX_WORKERS, "request_timeout_seconds": REQUEST_TIMEOUT,
                   "run_timeout_seconds": RUN_TIMEOUT, "max_attempts_per_file": 3},
        "cache_policy": "Cache-Control: no-cache and commit-specific query parameter",
        "sites": {}, "passed": False,
    }
    try:
        commit, files = source_manifest()
        report.update(source_commit=commit, source_file_count=len(files),
                      source_bytes=sum(f["bytes"] for f in files))
        report["sites"] = {name: {"url": url, "files": []} for name, url in SITES.items()}
        deadline = time.monotonic() + RUN_TIMEOUT
        with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
            futures = [pool.submit(verify_file, name, url, entry, commit, deadline)
                       for entry in files for name, url in SITES.items()]
            for future in concurrent.futures.as_completed(futures):
                name, row = future.result()
                report["sites"][name]["files"].append(row)
        for site in report["sites"].values():
            site["files"].sort(key=lambda row: row["path"])
            site["file_count"] = len(site["files"])
            for result in ("matched", "mismatch", "http_failed"):
                site[result] = sum(row["result"] == result for row in site["files"])
        report["passed"] = all(site["matched"] == len(files) for site in report["sites"].values())
    except Exception as exc:
        report["error"] = f"{type(exc).__name__}: {exc}"
    (args.out / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({**{k: v for k, v in report.items() if k != "sites"},
                      "sites": {name: {k: v for k, v in site.items() if k != "files"}
                                for name, site in report["sites"].items()}}, ensure_ascii=False, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
