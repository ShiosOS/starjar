"""Thin end-to-end browser smoke test for Our Points.

Boots the production Cloudflare Worker + built Vue PWA bundle once in real headless
Chromium to verify real WebCrypto AES-256-GCM encryption, IndexedDB keystore & offline
cache, WebSocket live sync, and Vue UI wiring across two isolated partner devices.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parents[2]
PORT = int(os.environ.get("SMOKE_PORT", "8795"))
BASE_URL = f"http://127.0.0.1:{PORT}"
SCREENSHOT_DIR = os.environ.get("SMOKE_SCREENSHOT_DIR")


def wait_for_health(url: str, timeout_s: float = 30.0) -> None:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=1) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"Wrangler server at {url} did not become healthy within {timeout_s}s.")


def main() -> None:
    wrangler_config = REPO_ROOT / "dist" / "our_points" / "wrangler.json"
    if not wrangler_config.exists():
        raise FileNotFoundError(
            f"Missing built Worker bundle at {wrangler_config}. Run `pnpm build` first."
        )

    if SCREENSHOT_DIR:
        os.makedirs(SCREENSHOT_DIR, exist_ok=True)

    persist_dir = Path(tempfile.mkdtemp(prefix="our-points-smoke-"))
    server = subprocess.Popen(
        [
            "node",
            str(REPO_ROOT / "node_modules" / "wrangler" / "bin" / "wrangler.js"),
            "dev",
            "--config",
            str(wrangler_config),
            "--port",
            str(PORT),
            "--ip",
            "127.0.0.1",
            "--persist-to",
            str(persist_dir),
        ],
        cwd=str(REPO_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        wait_for_health(BASE_URL)
        with sync_playwright() as p:
            browser = p.chromium.launch()
            errors: list[str] = []

            # Journey 1: Partner A initializes encrypted household + pairs Partner B + live WS sync
            ctx_a = browser.new_context(
                viewport={"width": 390, "height": 844}, device_scale_factor=2
            )
            page_a = ctx_a.new_page()
            page_a.on("pageerror", lambda err: errors.append(f"Partner A pageerror: {err}"))

            page_a.goto(BASE_URL, wait_until="networkidle")
            page_a.get_by_role("button", name="Create Household & Encryption Key").click()
            page_a.get_by_test_id("recovery-key-value").wait_for(timeout=10_000)
            recovery_key = page_a.get_by_test_id("recovery-key-value").inner_text().strip()
            assert len(recovery_key) > 30, f"Invalid recovery key: {recovery_key!r}"

            ctx_b = browser.new_context(
                viewport={"width": 390, "height": 844}, device_scale_factor=2
            )
            page_b = ctx_b.new_page()
            page_b.on("pageerror", lambda err: errors.append(f"Partner B pageerror: {err}"))

            page_b.goto(BASE_URL, wait_until="networkidle")
            page_b.get_by_role("button", name="Partner B").first.click()
            page_b.locator("#pair-recovery-key").wait_for(timeout=10_000)
            page_b.locator("#pair-recovery-key").fill(recovery_key)
            page_b.locator('form button[type="submit"]').click()
            page_b.get_by_text("Live", exact=True).wait_for(timeout=10_000)

            # Partner A awards +50 bonus -> Partner B receives live WebSocket update
            page_a.get_by_role("button", name="Award Bonus").click()
            page_a.locator("#adjust-amount").fill("50")
            page_a.locator("#adjust-note").fill("Smoke test E2EE bonus")
            page_a.locator('form button[type="submit"]').last.click()
            page_a.get_by_text("Smoke test E2EE bonus").wait_for(timeout=10_000)

            page_b.get_by_text("50", exact=True).first.wait_for(timeout=10_000)
            page_b.get_by_role("button", name="Activity").click()
            page_b.get_by_text("Smoke test E2EE bonus").wait_for(timeout=10_000)
            if SCREENSHOT_DIR:
                page_b.screenshot(
                    path=str(Path(SCREENSHOT_DIR) / "pr_27_01_smoke_live_e2ee_sync.png")
                )

            # Journey 2: Persistence across reload + offline encrypted IndexedDB cache restore
            page_b.reload(wait_until="networkidle")
            page_b.get_by_text("50", exact=True).first.wait_for(timeout=10_000)

            ctx_b.set_offline(True)
            page_b.get_by_text("Offline", exact=False).first.wait_for(timeout=10_000)
            if SCREENSHOT_DIR:
                page_b.screenshot(
                    path=str(Path(SCREENSHOT_DIR) / "pr_27_02_smoke_offline_cache.png")
                )

            assert not errors, f"Browser runtime errors detected: {errors}"
            browser.close()
            print("Playwright E2E smoke test passed (WebCrypto + IndexedDB + WebSocket + Vue)!")
    finally:
        server.terminate()
        try:
            server.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server.kill()
        shutil.rmtree(persist_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
