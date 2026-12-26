"""Run the browser-based test pages in headless Chrome.

Usage:
    .venv/Scripts/python.exe tests/run_browser_tests.py unit
    .venv/Scripts/python.exe tests/run_browser_tests.py e2e
    .venv/Scripts/python.exe tests/run_browser_tests.py all

No third-party Python packages are required: a local static HTTP server is
started on an ephemeral port and headless Chrome is asked to dump the test
page DOM after the tests have finished.
"""

from __future__ import annotations

import argparse
import html
import http.server
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CHROME_CANDIDATES = [
    os.environ.get("CHROME_PATH"),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    shutil.which("google-chrome"),
    shutil.which("chromium"),
    shutil.which("chrome"),
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = True


def find_chrome():
    for candidate in CHROME_CANDIDATES:
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit("Chrome/Edge not found; set CHROME_PATH")


def strip_tags(value):
    return re.sub(r"<[^>]+>", "", value)


def parse_summary(page_html, test_kind):
    summary_match = re.search(
        r'<h1 id="summary"[^>]*>(.*?)</h1>', page_html, re.S
    )
    results_match = re.search(
        r'<pre id="results">(.*?)</pre>', page_html, re.S
    )
    summary = ""
    results = ""
    if summary_match:
        summary = html.unescape(strip_tags(summary_match.group(1))).strip()
    if results_match:
        results = html.unescape(strip_tags(results_match.group(1))).strip()
    return summary, results


def run_page(kind, url, timeout, virtual_time_budget):
    chrome = find_chrome()
    tmp_root = ROOT / ".tmp"
    tmp_root.mkdir(exist_ok=True)
    profile = tempfile.mkdtemp(prefix="chrome-test-", dir=str(tmp_root))
    cmd = [
        chrome,
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--user-data-dir=" + profile,
        "--enable-logging=stderr",
        "--allow-file-access-from-files",
        "--window-size=1440,960",
        "--virtual-time-budget=" + str(virtual_time_budget),
        "--dump-dom",
        url,
    ]
    try:
        proc = subprocess.run(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=timeout,
        )
        page_html = proc.stdout.decode("utf-8", errors="replace")
        log = proc.stderr.decode("utf-8", errors="replace")
        summary, results = parse_summary(page_html, kind)
        print("=== " + kind + " tests ===")
        print(summary or "(no summary found)")
        if results:
            print("")
            print(results)
        console_lines = [
            line for line in log.splitlines() if "INFO:CONSOLE" in line
        ]
        if console_lines:
            print("")
            print("--- browser console ---")
            for line in console_lines[:20]:
                print(line[:1000])
        if not summary:
            print(
                "\nERROR: test page did not finish (no summary). "
                "Chrome exit code: %s" % proc.returncode
            )
            print(log[-3000:])
            return False
        return "ALL PASS" in summary and "FAILED" not in summary
    except subprocess.TimeoutExpired:
        print("ERROR: %s tests timed out after %ss" % (kind, timeout))
        return False
    finally:
        shutil.rmtree(profile, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("kind", choices=["unit", "e2e", "all"], nargs="?", default="all")
    args = parser.parse_args()

    httpd = Server(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        kinds = ["unit", "e2e"] if args.kind == "all" else [args.kind]
        all_ok = True
        for kind in kinds:
            if kind == "unit":
                url = "http://127.0.0.1:%d/tests/unit-tests.html" % port
                ok = run_page("unit", url, timeout=90, virtual_time_budget=8000)
            else:
                url = "http://127.0.0.1:%d/tests/e2e.html" % port
                ok = run_page("e2e", url, timeout=150, virtual_time_budget=60000)
            all_ok = all_ok and ok
        sys.exit(0 if all_ok else 1)
    finally:
        httpd.shutdown()
        httpd.server_close()


if __name__ == "__main__":
    main()
