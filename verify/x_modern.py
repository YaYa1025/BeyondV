"""Isolated Edge regression for the refreshed X web app and cross-origin API."""
from __future__ import annotations

import argparse
import json
import os
import struct
import tempfile
import zlib
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Route, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(os.environ.get("BEYONDV_EXTENSION", ROOT / "extension/.output/chrome-mv3"))
SCREENS = Path(os.environ.get("BEYONDV_SCREENS", ROOT / "verify/screens/beyondv-0.1.19"))

VIEWER_QUERY = "sUuqkmiut_Gy0VhiipdyZw"
PROFILE_QUERY = "gFItwaarqCVk6mXBeVywRA"
ORIGINALS_QUERY = "H4TPef4e8djoxcbc3j9F8g"


def solid_png(width: int = 16, height: int = 16, rgb: tuple[int, int, int] = (29, 155, 240)) -> bytes:
    row = b"\x00" + bytes(rgb) * width
    raw = row * height

    def chunk(kind: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
        )

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )


AVATAR_PNG = solid_png()

CORS = {
    "Access-Control-Allow-Origin": "https://x.com",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": (
        "Authorization, X-Csrf-Token, X-Twitter-Auth-Type, "
        "X-Twitter-Active-User, X-Twitter-Client-Language, Content-Type, "
        "X-Client-Transaction-Id"
    ),
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
}


def wait_until(page, expression: str, arg=None, timeout: float = 8, polling: float = 0.08):
    end = monotonic() + timeout
    last_error = None
    while monotonic() < end:
        try:
            if page.evaluate(expression, arg):
                return
        except Exception as error:  # navigation can briefly invalidate the page context
            last_error = error
        sleep(polling)
    raise AssertionError(f"timeout waiting for {expression!r}: {last_error}")


def modern_page(
    owner: str | None,
    *,
    dom_owner: str | None = None,
    script_owner: str | None = None,
    avatar_owner: str | None = None,
    initial_data_owner: str | None = None,
    account_menu_owner: str | None = None,
) -> str:
    # script_owner: None/"auto" -> prefetch viewerQuery for owner, a handle -> prefetch for it, "none" -> no prefetch.
    fetch_owner = owner if script_owner in (None, "auto") else script_owner
    if fetch_owner == "none":
        fetch_owner = None
    nav_link = ""
    if dom_owner:
        nav_link = (
            f'<a class="group/sidebar-item" href="/{dom_owner}" aria-label="个人资料">'
            '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/></svg>'
            f'<span>{dom_owner}</span></a>'
        )
    avatar_rail = ""
    if avatar_owner:
        avatar_rail = (
            '<button data-testid="SideNav_AccountSwitcher_Button" aria-label="Account menu" '
            'style="width:40px;height:40px;border-radius:9999px;border:1px solid #ddd;background:#f7f9f9">'
            f'<span data-testid="UserAvatar-Container-{avatar_owner}" '
            f'style="display:block;width:32px;height:32px;border-radius:9999px;background:#889"></span>'
            '</button>'
        )
    account_menu = ""
    if account_menu_owner:
        account_menu = (
            '<button aria-label="Account menu" '
            'style="display:flex;align-items:center;gap:8px;width:220px;margin:20px;padding:8px;'
            'border:1px solid #ddd;border-radius:9999px;background:#fff">'
            '<img src="https://pbs.twimg.com/profile_images/1/account-menu_400x400.jpg" '
            f'alt="Menu User @{account_menu_owner}" '
            'style="width:40px;height:40px;border-radius:9999px;object-fit:cover">'
            f'<span><b>Menu User</b><br>@{account_menu_owner}</span></button>'
        )
    viewer_fetch = ""
    if fetch_owner:
        viewer_fetch = f"""
<script>
document.cookie='ct0=fixture; path=/';
window.__viewerDone=false;
fetch('https://api.x.com/graphql/{VIEWER_QUERY}/viewerQuery?variables=%7B%7D&features=%7B%7D', {{
  headers:{{Authorization:'Bearer fixture', 'X-Csrf-Token':'fixture'}},
  credentials:'include'
}}).catch(()=>{{}}).finally(()=>{{window.__viewerDone=true;}});
</script>"""
    credential_fetch = ""
    if initial_data_owner and not fetch_owner:
        credential_fetch = f"""
<script>
document.cookie='ct0=fixture; path=/';
window.__credentialDone=false;
fetch('https://api.x.com/graphql/fixture/ExploreSidebarQuery?variables=%7B%7D&features=%7B%7D', {{
  headers:{{Authorization:'Bearer fixture', 'X-Csrf-Token':'fixture'}},
  credentials:'include'
}}).catch(()=>{{}}).finally(()=>{{window.__credentialDone=true;}});
</script>"""
    initial_data = ""
    if initial_data_owner:
        initial_data = (
            '<script>window.__INITIAL_DATA__={'
            f'viewerScreenName:"{initial_data_owner}",'
            'viewerId:"1001"};</script>'
        )
    return f"""<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>X</title></head>
<body style="margin:0;background:#fff;font:16px system-ui">
  <div style="display:flex;min-height:100vh">
    <nav aria-label="主要" style="width:220px;border-right:1px solid #ddd;padding:20px">
      {nav_link}
      <a href="/explore" style="display:block;margin-top:18px">探索</a>
      <a href="/notifications" style="display:block;margin-top:18px">通知</a>
      <a href="/chat" style="display:block;margin-top:18px">聊天</a>
    </nav>
    {avatar_rail}
    {account_menu}
    <main style="flex:1;padding:30px">
      <h1 style="margin-top:0">首页</h1>
      <article data-testid="tweet" style="height:160px;border:1px solid #ddd;border-radius:16px;padding:16px">
        新版 X 页面样本
      </article>
    </main>
  </div>
  {initial_data}
  {viewer_fetch}
  {credential_fetch}
</body>
</html>"""


class Fixture:
    def __init__(
        self,
        owner: str,
        dom_owner: str | None = None,
        *,
        avatar_owner: str | None = None,
        script_owner: str | None = None,
        initial_data_owner: str | None = None,
        account_menu_owner: str | None = None,
    ):
        self.owner = owner.lower()
        self.dom_owner = dom_owner.lower() if dom_owner else None
        self.avatar_owner = avatar_owner.lower() if avatar_owner else None
        self.script_owner = script_owner
        self.initial_data_owner = initial_data_owner.lower() if initial_data_owner else None
        self.account_menu_owner = account_menu_owner.lower() if account_menu_owner else None
        self.following = {"mira": False, "bob": False, "carol": True}
        self.api_calls: list[tuple[str, str]] = []

    @staticmethod
    def user(ident: str, handle: str, *, following=False, followed_by=False) -> dict:
        return {
            "rest_id": ident,
            "core": {"screen_name": handle, "name": handle.title()},
            "relationship_counts": {"followers": 2, "following": 1},
            "relationship_perspectives": {"following": following, "followed_by": followed_by},
            "is_blue_verified": handle == "mira",
        }

    def profile(self, handle: str) -> dict:
        handle = handle.lower()
        if handle == self.owner:
            user = self.user("1001", self.owner)
        elif handle == "mira":
            user = self.user("2001", "mira", following=self.following["mira"], followed_by=True)
        else:
            user = self.user("2002", handle, following=self.following.get(handle, False), followed_by=False)
        return {"data": {"user_result_by_screen_name": {"result": user}}}

    @staticmethod
    def roster(side: str, first_page: bool) -> dict:
        unique = []
        if side == "followers":
            unique = [
                {"rest_id": "2001", "core": {"screen_name": "mira", "name": "Mira"},
                 "relationship_perspectives": {"following": False, "followed_by": True},
                 "is_blue_verified": True},
                {"rest_id": "2002", "core": {"screen_name": "bob", "name": "Bob"},
                 "relationship_perspectives": {"following": False, "followed_by": False}},
            ]
            field = "followers_timeline"
        else:
            unique = [
                {"rest_id": "2003", "core": {"screen_name": "carol", "name": "Carol"},
                 "relationship_perspectives": {"following": True, "followed_by": False}},
            ]
            field = "following_timeline"
        entries = []
        entries.append({
            "entryId": "cursor-top-1",
            "content": {"cursorType": "Top", "value": "cursor-top"},
        })
        for user in unique:
            entries.append({
                "entryId": "user-" + user["rest_id"],
                "content": {"itemContent": {"user_results": {"result": user}}},
            })
        entries.append({
            "entryId": "cursor-bottom-0",
            "content": {"cursorType": "Bottom", "value": "0"},
        })
        return {
            "data": {
                "user_result_by_screen_name": {
                    "result": {
                        field: {
                            "timeline": {
                                "instructions": [{"type": "TimelineAddEntries", "entries": entries}],
                            }
                        }
                    }
                }
            }
        }

    @staticmethod
    def interaction(operation: str) -> dict:
        return {
            "data": {
                "timeline": {
                    "instructions": [{
                        "type": "TimelineAddEntries",
                        "entries": [{
                            "entryId": "cursor-bottom-0",
                            "content": {"cursorType": "Bottom", "value": "0"},
                        }],
                    }]
                }
            }
        }

    def handler(self, route: Route):
        request = route.request
        url = request.url
        if url.startswith("chrome-extension://"):
            route.continue_()
            return
        parsed = urlsplit(url)
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers=CORS, body="")
            return
        if parsed.hostname == "x.com":
            if parsed.path in ("/", "/home"):
                route.fulfill(
                    status=200,
                    content_type="text/html; charset=utf-8",
                    body=modern_page(
                        self.owner,
                        dom_owner=self.dom_owner,
                        avatar_owner=self.avatar_owner,
                        script_owner=self.script_owner,
                        initial_data_owner=self.initial_data_owner,
                        account_menu_owner=self.account_menu_owner,
                    ),
                )
            elif parsed.path.startswith("/favicon"):
                route.fulfill(status=204, body="")
            else:
                route.fulfill(status=404, content_type="text/plain", body="not found")
            return
        if parsed.hostname == "api.x.com":
            self.api_calls.append((request.method, url))
            query = parse_qs(parsed.query)
            path = parsed.path
            if path.endswith("/viewerQuery"):
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps({"data": {"viewer": {"user_results": {"result": self.user("1001", self.owner)}}}}),
                )
                return
            if path.endswith("/ExploreSidebarQuery"):
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body="{}",
                )
                return
            if path.endswith("/UserByScreenName"):
                raw = query.get("variables", ["{}"])[0]
                try:
                    variables = json.loads(raw)
                except Exception:
                    variables = {}
                handle = str(variables.get("screenName") or variables.get("screen_name") or self.owner)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.profile(handle)),
                )
                return
            if path.endswith("/Followers") or path.endswith("/Following"):
                side = "followers" if path.endswith("/Followers") else "following"
                raw = query.get("variables", ["{}"])[0]
                try:
                    cursor = str(json.loads(raw).get("cursor") or "")
                except Exception:
                    cursor = ""
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.roster(side, not cursor)),
                )
                return
            if any(path.endswith("/" + name) for name in
                   ("UserRepliesTimeline", "UserOriginalsTimeline", "NotificationsTimeline", "SearchTimeline")):
                operation = path.rsplit("/", 1)[-1]
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.interaction(operation)),
                )
                return
            if path == "/1.1/followers/list.json":
                users = [
                    self.user("2001", "mira", followed_by=True),
                    self.user("2002", "bob"),
                ]
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps({"users": users, "next_cursor_str": "0"}),
                )
                return
            if path in ("/1.1/friends/list.json",
                        "/1.1/friends/following/list.json", "/1.1/followers/list.json"):
                # Force the Following fallback through the cross-origin GraphQL path.
                route.fulfill(status=404, headers=CORS, content_type="application/json", body="{}")
                return
            if path in ("/1.1/friendships/create.json", "/1.1/friendships/destroy.json"):
                body = request.post_data or ""
                values = parse_qs(body)
                target_id = values.get("user_id", [""])[0]
                if target_id == "2001":
                    self.following["mira"] = path.endswith("/create.json")
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps({"id_str": target_id, "following": path.endswith("/create.json")}),
                )
                return
            route.fulfill(status=404, headers=CORS, content_type="application/json", body="{}")
            return
        if parsed.hostname == "pbs.twimg.com":
            if parsed.path.startswith("/profile_images/"):
                route.fulfill(
                    status=200,
                    content_type="image/png",
                    headers={"Access-Control-Allow-Origin": "*"},
                    body=AVATAR_PNG,
                )
            else:
                route.fulfill(status=404, body="")
            return
        route.abort()


def screenshot(page, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(path), full_page=True, animations="disabled")


def open_scenario(browser, fixture: Fixture, viewport: dict):
    profile = tempfile.TemporaryDirectory()
    context = browser.chromium.launch_persistent_context(
        profile.name,
        channel="msedge",
        headless=True,
        locale="zh-CN",
        viewport=viewport,
        args=[
            f"--disable-extensions-except={EXTENSION}",
            f"--load-extension={EXTENSION}",
            "--disable-background-networking",
            "--host-resolver-rules=MAP * ~NOTFOUND",
            "--no-proxy-server",
        ],
    )
    context.route("**/*", fixture.handler)
    context.set_default_timeout(8000)
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    panel = context.pages[0]
    panel.on("pageerror", lambda error: print("panel pageerror:", error))
    page = context.new_page()
    page.on("pageerror", lambda error: print("x pageerror:", error))
    page.goto("https://x.com/home")
    page.wait_for_load_state("domcontentloaded")
    panel.goto(worker.url.rsplit("/", 1)[0] + "/popup.html")
    return profile, context, worker, panel, page


def close_scenario(profile, context):
    context.close()
    profile.cleanup()


def run_before():
    with sync_playwright() as playwright:
        # 1. Collapsed modern navigation: the old package has no matching nav selector.
        fixture = Fixture("modern_user", dom_owner="modern_user")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 1200, "height": 760}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('无法确认账号')")
            assert panel.locator("#scanLists").is_disabled(), "old package scan button should be disabled"
            assert "@modern_user" not in panel.locator("body").inner_text()
            out = SCREENS / "x-before"
            screenshot(panel, out / "before-nav-popup.png")
            screenshot(page, out / "before-nav-page.png")
            observations = {
                "phase": "before",
                "account": "modern_user",
                "recognized": False,
                "scanDisabled": panel.locator("#scanLists").is_disabled(),
                "message": panel.locator("#status").inner_text(),
                "apiCalls": fixture.api_calls,
            }
            print("modern X before regression passed")
        finally:
            close_scenario(profile, context)

        # 2. Collapsed rail with only the avatar testid: the old package has no fallback.
        fixture = Fixture("avatar_user", avatar_owner="avatar_user", script_owner="none")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('无法确认账号')")
            assert panel.locator("#scanLists").is_disabled(), (
                "old package must not recognize the avatar-only rail"
            )
            assert "@avatar_user" not in panel.locator("body").inner_text()
            out = SCREENS / "x-before"
            screenshot(panel, out / "before-avatar-popup.png")
            screenshot(page, out / "before-avatar-page.png")
            observations["avatarOnly"] = {
                "recognized": False,
                "scanDisabled": True,
                "message": panel.locator("#status").inner_text(),
                "apiCalls": fixture.api_calls,
            }
            print("modern X avatar-only before regression passed")
        finally:
            close_scenario(profile, context)

        (out / "observations.json").write_text(
            json.dumps(observations, ensure_ascii=False, indent=2), encoding="utf-8"
        )


def run_after():
    observations = {}
    with sync_playwright() as playwright:
        # 1. New left navigation + new cross-origin viewer/API; full scan and action.
        fixture = Fixture("modern_user", dom_owner="modern_user")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 1200, "height": 760}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('@modern_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            out = SCREENS / "x-after"
            screenshot(panel, out / "after-popup.png")
            screenshot(page, out / "after-page.png")
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                """async () => {
                  const data = await chrome.storage.local.get('relations:modern_user');
                  return Array.isArray(data['relations:modern_user']) &&
                    data['relations:modern_user'].some(s => s.followers?.length === 2 && s.following?.length === 1);
                }""",
                timeout=20,
            )
            before_action = len(fixture.api_calls)
            action = panel.evaluate(
                "() => chrome.runtime.sendMessage({type:'followBack', account:'modern_user', target:'mira', id:'2001'})"
            )
            assert action is True, action
            action_calls = fixture.api_calls[before_action:]
            assert any(
                method == "POST" and url == "https://api.x.com/1.1/friendships/create.json"
                for method, url in action_calls
            ), action_calls
            assert any(
                method == "GET" and "/UserByScreenName" in url and url.startswith("https://api.x.com/graphql/")
                for method, url in action_calls
            ), action_calls
            observations["modernNav"] = {
                "recognized": True,
                "scanComplete": True,
                "followAction": True,
                "newApiHost": True,
                "apiCalls": fixture.api_calls,
            }
            screenshot(panel, out / "after-popup-follow.png")
        finally:
            close_scenario(profile, context)

        # 2. Collapsed rail with only the avatar testid; the new fallback
        # recovers the handle even without a viewerQuery prefetch.
        fixture = Fixture("avatar_user", avatar_owner="avatar_user", script_owner="none")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('@avatar_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            screenshot(panel, SCREENS / "x-after" / "after-avatar-only-popup.png")
            observations["avatarOnly"] = {
                "recognized": True,
                "scanEnabled": True,
                "message": panel.locator("#status").inner_text(),
            }
        finally:
            close_scenario(profile, context)

        # 2. The new navigation can be collapsed; viewerQuery still confirms the account.
        fixture = Fixture("viewer_user", dom_owner=None)
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('@viewer_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            screenshot(panel, SCREENS / "x-after" / "after-viewer-only-popup.png")
            observations["viewerOnly"] = {
                "recognized": True,
                "scanEnabled": True,
                "message": panel.locator("#status").inner_text(),
            }
        finally:
            close_scenario(profile, context)

        # 3. Refreshed X app: no profile link, no avatar testid, no viewerQuery
        # prefetch; identity must come from window.__INITIAL_DATA__.
        fixture = Fixture("data_user", script_owner="none", initial_data_owner="data_user")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(page, "() => window.__credentialDone === true")
            wait_until(panel, "() => document.body.innerText.includes('@data_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            screenshot(panel, SCREENS / "x-after" / "after-initial-data-popup.png")
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                """async () => {
                  const data = await chrome.storage.local.get('relations:data_user');
                  return Array.isArray(data['relations:data_user']) &&
                    data['relations:data_user'].some(s => s.followers?.length === 2 && s.following?.length === 1);
                }""",
                timeout=20,
            )
            credential_calls = [
                url for _method, url in fixture.api_calls
                if "/graphql/fixture/ExploreSidebarQuery" in url
            ]
            assert credential_calls, fixture.api_calls
            assert not any(
                "viewerQuery" in url for _method, url in fixture.api_calls
            ), fixture.api_calls
            observations["initialDataOnly"] = {
                "recognized": True,
                "scanComplete": True,
                "credentialCalls": credential_calls,
                "viewerQueryCalls": 0,
                "message": panel.locator("#status").inner_text(),
            }
        finally:
            close_scenario(profile, context)

        # 4. Refreshed X account menu: recover the avatar from the new menu button.
        fixture = Fixture(
            "menu_user",
            script_owner="none",
            initial_data_owner="menu_user",
            account_menu_owner="menu_user",
        )
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(page, "() => window.__credentialDone === true")
            wait_until(panel, "() => document.body.innerText.includes('@menu_user')")
            wait_until(
                panel,
                """() => {
                  const img = document.querySelector('.owner-face img');
                  return !!img && img.complete && img.naturalWidth > 0;
                }""",
            )
            avatar_src = panel.locator(".owner-face img").get_attribute("src") or ""
            assert "/profile_images/" in avatar_src, avatar_src
            out = SCREENS / "x-after"
            screenshot(panel, out / "after-account-menu-popup.png")
            observations["accountMenuAvatar"] = {
                "recognized": True,
                "avatarShown": True,
                "avatarLoaded": True,
                "message": panel.locator("#status").inner_text(),
            }
            print("modern X account-menu avatar after regression passed")
        finally:
            close_scenario(profile, context)

        # 5. Conflicting DOM and viewer identities stop collection without writes.
        fixture = Fixture("other_user", dom_owner="dom_user")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('@dom_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            before_conflict = len(fixture.api_calls)
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                "() => document.querySelector('.scanStatus')?.textContent.includes('当前登录账号与页面账号不一致')",
            )
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            conflict_calls = fixture.api_calls[before_conflict:]
            assert not any(
                "/UserByScreenName" in url or "/Followers" in url or "/Following" in url or
                "/followers/list.json" in url or "/friends/" in url
                for _method, url in conflict_calls
            ), conflict_calls
            assert panel.evaluate(
                """async () => {
                  const keys = [
                    'relations:dom_user', 'relations:other_user',
                    'partial:dom_user', 'partial:other_user',
                    'people:dom_user', 'people:other_user',
                  ];
                  return Object.keys(await chrome.storage.local.get(keys));
                }"""
            ) == []
            screenshot(panel, SCREENS / "x-after" / "after-conflict-popup.png")
            observations["conflict"] = {
                "recognized": True,
                "blockedAfterRefresh": True,
                "apiCallsAfterRefresh": conflict_calls,
                "message": panel.locator(".scanStatus").inner_text(),
            }
        finally:
            close_scenario(profile, context)

        # 6. A transient missing DOM identity must not clear an active mismatch
        # conflict or fall back to the reader session account for writes.
        fixture = Fixture("other_user", dom_owner="dom_user")
        profile, context, _worker, panel, page = open_scenario(
            playwright, fixture, {"width": 390, "height": 750}
        )
        try:
            wait_until(panel, "() => document.body.innerText.includes('@dom_user')")
            wait_until(panel, "() => !document.querySelector('#scanLists')?.disabled")
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                "() => document.querySelector('.scanStatus')?.textContent.includes('当前登录账号与页面账号不一致')",
            )
            page.evaluate("() => document.querySelector('a.group\\\\/sidebar-item')?.remove()")
            sleep(0.8)
            body_text = panel.locator("body").inner_text()
            assert "检测到不同账号" in body_text, body_text
            before_blocked_scan = len(fixture.api_calls)
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                "() => document.querySelector('.scanStatus')?.textContent.includes('当前登录账号与页面账号不一致')",
            )
            blocked_calls = fixture.api_calls[before_blocked_scan:]
            assert not any(
                "/UserByScreenName" in url or "/Followers" in url or "/Following" in url
                for _method, url in blocked_calls
            ), blocked_calls
            assert panel.evaluate(
                """async () => {
                  const keys = [
                    'relations:dom_user', 'relations:other_user',
                    'partial:dom_user', 'partial:other_user',
                    'people:dom_user', 'people:other_user',
                  ];
                  return Object.keys(await chrome.storage.local.get(keys));
                }"""
            ) == []
            page.evaluate(
                """() => {
                  const link = document.createElement('a');
                  link.className = 'group/sidebar-item';
                  link.href = '/other_user';
                  link.setAttribute('aria-label', '个人资料');
                  link.textContent = 'other_user';
                  document.querySelector('nav').append(link);
                }"""
            )
            wait_until(
                panel,
                "() => document.body.innerText.includes('@other_user') && !document.body.innerText.includes('检测到不同账号')",
            )
            panel.locator("#scanLists").click()
            wait_until(
                panel,
                """async () => {
                  const data = await chrome.storage.local.get('relations:other_user');
                  return Array.isArray(data['relations:other_user']) &&
                    data['relations:other_user'].some(s => s.followers?.length === 2 && s.following?.length === 1);
                }""",
                timeout=20,
            )
            observations["transientDomMissing"] = {
                "keptConflict": True,
                "blockedScanCalls": blocked_calls,
                "recoveredAfterMatchedDom": True,
            }
        finally:
            close_scenario(profile, context)

    out = SCREENS / "x-after"
    out.mkdir(parents=True, exist_ok=True)
    (out / "observations.json").write_text(
        json.dumps(observations, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("modern X after regression passed")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("before", "after"), required=True)
    args = parser.parse_args()
    if args.phase == "before":
        run_before()
    else:
        run_after()


if __name__ == "__main__":
    main()
