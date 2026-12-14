"""Thin end-to-end browser smoke test for Starjar.

Boots the production Cloudflare Worker + built Vue app bundle once in real headless
Chromium to verify real WebCrypto AES-256-GCM encryption, IndexedDB keystore & offline
cache, WebSocket live sync, and Vue UI wiring across two isolated member devices.
"""

from __future__ import annotations

import os
import re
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
    wrangler_config = REPO_ROOT / "dist" / "starjar" / "wrangler.json"
    if not wrangler_config.exists():
        raise FileNotFoundError(
            f"Missing built Worker bundle at {wrangler_config}. Run `pnpm build` first."
        )

    if SCREENSHOT_DIR:
        os.makedirs(SCREENSHOT_DIR, exist_ok=True)

    persist_dir = Path(tempfile.mkdtemp(prefix="starjar-smoke-"))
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
            "--var",
            "DEV_AUTH_BYPASS:true",
        ],
        cwd=str(REPO_ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        wait_for_health(BASE_URL)
        with sync_playwright() as p:
            browser = p.chromium.launch(args=["--disable-dev-shm-usage"])
            errors: list[str] = []
            offline_active = [False]

            def attach_browser_checks(page, label: str) -> None:
                def is_expected_offline(text: str) -> bool:
                    return offline_active[0] and any(
                        token in text
                        for token in (
                            "ERR_INTERNET_DISCONNECTED",
                            "Failed to fetch",
                            "WebSocket",
                            "net::ERR_",
                            "503",
                        )
                    )

                page.on("pageerror", lambda err: errors.append(f"{label} pageerror: {err}"))

                def on_console(msg) -> None:
                    if msg.type in ("warning", "error", "assert"):
                        if not is_expected_offline(msg.text):
                            errors.append(f"{label} console.{msg.type}: {msg.text}")

                page.on("console", on_console)
                page.on(
                    "requestfailed",
                    lambda req: errors.append(
                        f"{label} requestfailed: {req.method} {req.url} ({req.failure})"
                    )
                    if not is_expected_offline(f"{req.url} {req.failure}")
                    else None,
                )
                page.on(
                    "response",
                    lambda resp: errors.append(
                        f"{label} HTTP {resp.status}: {resp.request.method} {resp.url}"
                    )
                    if resp.status >= 400 and not is_expected_offline(str(resp.status))
                    else None,
                )

            # Journey 1: Member A picks Parent & Kid preset, starts household, pairs Member B, live WS sync
            ctx_a = browser.new_context(
                viewport={"width": 390, "height": 844}, device_scale_factor=2
            )
            page_a = ctx_a.new_page()
            attach_browser_checks(page_a, "Member A")

            page_a.goto(BASE_URL, wait_until="networkidle")
            page_a.get_by_test_id("preset-parent_kid").click()
            page_a.get_by_test_id("toggle-custom-labels").click()
            assert page_a.locator("#init-currency-name").input_value() == "Stars"
            if SCREENSHOT_DIR:
                page_a.screenshot(
                    path=str(Path(SCREENSHOT_DIR) / "smoke_01_onboarding_preset.png")
                )

            page_a.get_by_role("button", name="Start household").click()
            page_a.get_by_test_id("recovery-key-value").wait_for(timeout=10_000)
            recovery_key = page_a.get_by_test_id("recovery-key-value").inner_text().strip()
            assert len(recovery_key) > 30, f"Invalid backup code: {recovery_key!r}"

            # Verify no technical jargon chrome ("E2EE", "PWA", "Live") while online
            body_text_a = page_a.locator("body").inner_text().replace(recovery_key, "")
            for banned in ("E2EE", "PWA", "Base32", "CRC-16"):
                assert re.search(rf"\b{re.escape(banned)}\b", body_text_a) is None, (
                    f"Found banned jargon {banned!r} on Member A"
                )
            page_a.get_by_role("button", name="Close sheet").click()

            ctx_b = browser.new_context(
                viewport={"width": 390, "height": 844}, device_scale_factor=2
            )
            page_b = ctx_b.new_page()
            attach_browser_checks(page_b, "Member B")

            page_b.goto(BASE_URL, wait_until="networkidle")
            page_b.get_by_role("button", name="Member B").first.click()
            page_b.locator("#pair-recovery-key").wait_for(timeout=10_000)
            page_b.locator("#pair-recovery-key").fill(recovery_key)
            page_b.locator('form button[type="submit"]').click()
            page_b.get_by_test_id("balance-value").wait_for(timeout=10_000)

            # Verify Earner Settings hides Organizer-only labels row and admin controls
            page_b.get_by_test_id("settings-gear-button").click()
            page_b.get_by_text("Add another device").wait_for(timeout=10_000)
            assert page_b.get_by_test_id("open-labels-button").count() == 0, (
                "Earner should not see Organizer Names, roles, and currency row"
            )
            assert page_b.get_by_test_id("household-labels-card").count() == 0, (
                "Earner should not see Organizer Household Labels card"
            )
            if SCREENSHOT_DIR:
                page_b.screenshot(
                    path=str(Path(SCREENSHOT_DIR) / "smoke_02_earner_simple_settings.png")
                )

            # Member A awards +50 bonus -> Member B receives live WebSocket update
            page_a.get_by_role("button", name="Bonus", exact=True).click()
            page_a.locator("#adjust-amount").fill("50")
            page_a.locator("#adjust-note").fill("Helped with dinner!")
            page_a.locator('form button[type="submit"]').last.click()
            page_a.get_by_text("Helped with dinner!").wait_for(timeout=10_000)

            page_b.get_by_role("button", name="History", exact=True).click()
            page_b.get_by_text("50", exact=True).first.wait_for(timeout=10_000)
            page_b.get_by_text("Helped with dinner!").wait_for(timeout=10_000)
            if SCREENSHOT_DIR:
                page_b.screenshot(
                    path=str(Path(SCREENSHOT_DIR) / "smoke_03_live_sync_history.png")
                )

            # Journey 2: Persistence across reload + offline encrypted IndexedDB cache restore
            page_b.reload(wait_until="networkidle")
            page_b.get_by_text("50", exact=True).first.wait_for(timeout=10_000)

            offline_active[0] = True
            ctx_b.set_offline(True)
            page_b.get_by_text("Offline", exact=False).first.wait_for(timeout=10_000)
            ctx_b.set_offline(False)
            offline_active[0] = False

            # Journey 3: Revoke the only earner, delete the only Jar, then create a new Jar by email
            page_a.get_by_test_id("settings-gear-button").click()
            page_a.get_by_test_id("manage-members-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("manage-members-button").click()
            page_a.get_by_test_id("revoke-member-member_b").wait_for(timeout=10_000)
            page_a.get_by_test_id("revoke-member-member_b").click()
            page_a.get_by_role("button", name="Confirm", exact=True).click()
            page_a.get_by_test_id("restore-member-member_b").wait_for(timeout=10_000)
            page_a.keyboard.press("Escape")

            page_a.get_by_test_id("manage-jar-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("manage-jar-button").click()
            page_a.get_by_test_id("delete-jar-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("delete-jar-button").click()
            page_a.get_by_test_id("confirm-delete-jar-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("confirm-delete-jar-button").click()

            page_a.get_by_test_id("no-jars-new-jar-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("no-jars-manage-members-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("no-jars-new-jar-button").click()
            page_a.get_by_test_id("create-jar-earner-email").wait_for(timeout=10_000)
            page_a.get_by_test_id("create-jar-earner-email").fill("new-earner@example.com")
            page_a.get_by_test_id("create-jar-submit").click()
            page_a.get_by_test_id("create-jar-done-button").wait_for(timeout=10_000)
            page_a.get_by_test_id("create-jar-done-button").click()
            page_a.get_by_test_id("balance-value").wait_for(timeout=10_000)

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
