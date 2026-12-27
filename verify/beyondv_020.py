"""Isolated Edge regression for BeyondV 0.2.0 full text and request budget."""
from __future__ import annotations

import argparse
import json
import os
import tempfile
import time
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Route, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(os.environ.get("BEYONDV_EXTENSION", ROOT / "extension/.output/chrome-mv3"))
SCREENS = Path(os.environ.get("BEYONDV_SCREENS", ROOT / "verify/screens/beyondv-0.2.0"))

VIEWER_QUERY = "sUuqkmiut_Gy0VhiipdyZw"
OWNER_ID = "1001"
FULL_POST_ID = "9001"

CORS = {
    "Access-Control-Allow-Origin": "https://x.com",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": (
        "Authorization, X-Csrf-Token, X-Twitter-Auth-Type, "
        "X-Twitter-Active-User, X-Twitter-Client-Language, Content-Type, "
        "X-Client-Transaction-Id"
    ),
    "Access-Control-Expose-Headers": (
        "x-rate-limit-limit, x-rate-limit-remaining, x-rate-limit-reset"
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
        except Exception as error:
            last_error = error
        sleep(polling)
    raise AssertionError(f"timeout waiting for {expression!r}: {last_error}")


def user(ident: str, handle: str, *, followers: int = 2, following: int = 1,
         is_following: bool = False, followed_by: bool = False) -> dict:
    return {
        "rest_id": ident,
        "core": {"screen_name": handle, "name": handle.title()},
        "relationship_counts": {"followers": followers, "following": following},
        "relationship_perspectives": {
            "following": is_following,
            "followed_by": followed_by,
        },
        "is_blue_verified": handle == "mira",
    }


def page_html(owner: str, *, fulltext_article: bool = False) -> str:
    article = ""
    if fulltext_article:
        article = f"""
      <article data-testid="tweet" style="height:180px;border:1px solid #ddd;border-radius:16px;padding:16px">
        <div data-testid="User-Name"><a href="/writer">Writer</a></div>
        <a href="/writer/status/{FULL_POST_ID}">
          <time datetime="2026-12-20T12:00:00.000Z">刚刚</time>
        </a>
        <div data-testid="tweetText">页面短摘要</div>
        <span aria-label="12345 views"></span>
        <span aria-label="8 likes"></span>
        <span aria-label="2 replies"></span>
        <span aria-label="1 repost"></span>
      </article>"""
    else:
        article = """
      <article data-testid="tweet" style="height:160px;border:1px solid #ddd;border-radius:16px;padding:16px">
        新版 X 页面样本
      </article>"""
    return f"""<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>X</title></head>
<body style="margin:0;background:#fff;font:16px system-ui">
  <div style="display:flex;min-height:100vh">
    <nav aria-label="主要" style="width:220px;border-right:1px solid #ddd;padding:20px">
      <a data-testid="AppTabBar_Profile_Link" href="/{owner}" aria-label="Profile">个人资料</a>
      <a href="/explore" style="display:block;margin-top:18px">探索</a>
    </nav>
    <main style="flex:1;padding:30px">
      <h1 style="margin-top:0">首页</h1>
      {article}
    </main>
  </div>
  <script>
    document.cookie = 'ct0=fixture; path=/';
    window.__viewerDone = false;
    fetch('https://api.x.com/graphql/{VIEWER_QUERY}/viewerQuery?variables=%7B%7D&features=%7B%7D', {{
      headers: {{Authorization: 'Bearer fixture', 'X-Csrf-Token': 'fixture'}},
      credentials: 'include'
    }}).catch(() => {{}}).finally(() => {{ window.__viewerDone = true; }});
  </script>
</body>
</html>"""


class Fixture:
    def __init__(self, owner: str, scenario: str):
        self.owner = owner.lower()
        self.scenario = scenario
        self.calls: list[dict] = []
        self.reset_at_ms: int | None = None
        self.followers_429_sent = False
        self.full_text = "长文正文-" + ("全文内容" * 260) + "-结尾"

    def record(self, route: Route, *, status: int, cursor: str = ""):
        self.calls.append({
            "at": time.time(),
            "method": route.request.method,
            "path": urlsplit(route.request.url).path,
            "cursor": cursor,
            "status": status,
        })

    def viewer(self) -> dict:
        return {"data": {"viewer": {"user_results": {"result": user(OWNER_ID, self.owner)}}}}

    def profile(self, handle: str) -> dict:
        handle = handle.lower()
        if handle == self.owner:
            result = user(OWNER_ID, self.owner)
        elif handle == "writer":
            result = user("2002", "writer", followers=5000, following=10)
        else:
            result = user("2099", handle)
        return {"data": {"user_result_by_screen_name": {"result": result}}}

    def timeline(self) -> dict:
        tweet = {
            "rest_id": FULL_POST_ID,
            "core": {"user_results": {"result": user("2002", "writer", followers=5000, following=10)}},
            "views": {"count": "12345"},
            "legacy": {
                "id_str": FULL_POST_ID,
                "created_at": "Sun Dec 20 12:00:00 +0000 2026",
                "full_text": "页面短摘要",
                "lang": "zh",
                "favorite_count": 8,
                "reply_count": 2,
                "retweet_count": 1,
                "quoted_status_id_str": "9100",
                "in_reply_to_status_id_str": "8999",
                "entities": {
                    "urls": [{"expanded_url": "https://example.com/legacy-link"}],
                    "media": [{"ext_alt_text": "示意图说明"}],
                },
            },
            "note_tweet": {
                "note_tweet_results": {
                    "result": {
                        "text": self.full_text,
                        "entity_set": {
                            "urls": [{"expanded_url": "https://example.com/note-link"}],
                        },
                    },
                },
            },
        }
        return {"data": {"home": {"home_timeline_urt": {"instructions": [{
            "type": "TimelineAddEntries",
            "entries": [{
                "entryId": "tweet-" + FULL_POST_ID,
                "content": {"itemContent": {"tweet_results": {"result": tweet}}},
            }],
        }]}}}}

    @staticmethod
    def rest_user(handle: str, *, followed_by: bool = False) -> dict:
        ident = {"mira": "2001", "bob": "2002", "carol": "2003"}.get(handle, "2099")
        return user(
            ident,
            handle,
            followers=20,
            following=5,
            is_following=handle == "carol",
            followed_by=followed_by,
        )

    def followers_page(self, cursor: str) -> tuple[int, dict, dict]:
        now = time.time()
        reset_seconds = int(now) + 2
        reset_at = reset_seconds * 1000
        if self.scenario == "exhaust_retry":
            if cursor == "-1":
                self.reset_at_ms = (int(now) + 2) * 1000
                return 200, {
                    "x-rate-limit-limit": "15",
                    "x-rate-limit-remaining": "50",
                    "x-rate-limit-reset": str(int(now) + 2),
                }, {"users": [self.rest_user("mira", followed_by=True)], "next_cursor_str": "cursor-2"}
            self.reset_at_ms = (int(now) + 1) * 1000
            return 429, {
                "x-rate-limit-limit": "15",
                "x-rate-limit-remaining": "0",
                "x-rate-limit-reset": str(int(now) + 1),
            }, {"errors": [{"message": "Rate limit exceeded"}]}
        if self.scenario == "wait" and cursor == "-1":
            self.reset_at_ms = reset_at
            return 200, {
                "x-rate-limit-limit": "15",
                "x-rate-limit-remaining": "1",
                "x-rate-limit-reset": str(reset_seconds),
            }, {"users": [self.rest_user("mira", followed_by=True)], "next_cursor_str": "cursor-2"}
        if self.scenario == "retry" and cursor == "-1" and not self.followers_429_sent:
            self.followers_429_sent = True
            self.reset_at_ms = reset_at
            return 429, {
                "x-rate-limit-limit": "15",
                "x-rate-limit-remaining": "0",
                "x-rate-limit-reset": str(reset_seconds),
            }, {"errors": [{"message": "Rate limit exceeded"}]}
        if self.scenario == "stop" and cursor == "-1":
            self.reset_at_ms = (int(now) + 30) * 1000
            return 200, {
                "x-rate-limit-limit": "15",
                "x-rate-limit-remaining": "0",
                "x-rate-limit-reset": str(int(now) + 30),
            }, {"users": [self.rest_user("mira", followed_by=True)], "next_cursor_str": "cursor-2"}
        users = [self.rest_user("mira", followed_by=True), self.rest_user("bob")]
        return 200, {
            "x-rate-limit-limit": "15",
            "x-rate-limit-remaining": "50",
            "x-rate-limit-reset": str(reset_seconds),
        }, {"users": users, "next_cursor_str": "0"}

    def following_page(self) -> tuple[int, dict, dict]:
        reset_seconds = int(time.time()) + 2
        return 200, {
            "x-rate-limit-limit": "15",
            "x-rate-limit-remaining": "50",
            "x-rate-limit-reset": str(reset_seconds),
        }, {"users": [self.rest_user("carol")], "next_cursor_str": "0"}

    def rest_handler(self, route: Route, kind: str):
        parsed = urlsplit(route.request.url)
        query = parse_qs(parsed.query)
        cursor = query.get("cursor", ["-1"])[0]
        if kind == "followers":
            status, rate, body = self.followers_page(cursor)
        else:
            status, rate, body = self.following_page()
        self.record(route, status=status, cursor=cursor)
        headers = {**CORS, **rate}
        route.fulfill(
            status=status,
            headers=headers,
            content_type="application/json",
            body=json.dumps(body),
        )

    def roster(self, side: str) -> dict:
        field = "followers_timeline" if side == "followers" else "following_timeline"
        return {"data": {"user_result_by_screen_name": {"result": {
            field: {"timeline": {"instructions": [{
                "type": "TimelineAddEntries",
                "entries": [
                    {"entryId": "cursor-bottom-0", "content": {"cursorType": "Bottom", "value": "0"}},
                ],
            }]}},
        }}}}

    @staticmethod
    def empty_interactions() -> dict:
        return {"data": {"timeline": {"instructions": [{
            "type": "TimelineAddEntries",
            "entries": [
                {"entryId": "cursor-bottom-0", "content": {"cursorType": "Bottom", "value": "0"}},
            ],
        }]}}}

    @staticmethod
    def transaction_shell() -> str:
        body = (
            '<!doctype html><html><head>'
            '<meta name="twitter-site-verification" '
            'content="AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v">'
            '<script>var a={0:"ondemand.s"};var x=(f({})[e]||e)+"."+({0:"abc123"})</script>'
            '</head><body>'
        )
        curve = "M0 0C1 2 3 4 5 6" + "".join("C1 2 3 4 5 6" for _ in range(15))
        for i in range(4):
            body += f'<svg id="loading-x-anim-{i}"><path d="M0 0"></path><path d="{curve}"></path></svg>'
        body += "</body></html>"
        return body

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
                    body=page_html(self.owner, fulltext_article=self.scenario == "fulltext"),
                )
            elif parsed.path.endswith("/followers/list.json"):
                self.rest_handler(route, "followers")
            elif parsed.path.endswith("/friends/list.json") or parsed.path.endswith("/friends/following/list.json"):
                self.rest_handler(route, "following")
            elif parsed.path == "/i/jf/":
                if self.scenario == "search_stop":
                    reset_seconds = int(time.time()) + 30
                    self.record(route, status=429)
                    route.fulfill(
                        status=429,
                        headers={
                            "x-rate-limit-limit": "15",
                            "x-rate-limit-remaining": "0",
                            "x-rate-limit-reset": str(reset_seconds),
                        },
                        content_type="application/json",
                        body='{"errors":[{"message":"Rate limit exceeded"}]}',
                    )
                elif self.scenario == "ondemand_stop":
                    self.record(route, status=200)
                    route.fulfill(
                        status=200,
                        content_type="text/html; charset=utf-8",
                        body=self.transaction_shell(),
                    )
                else:
                    route.fulfill(status=404, content_type="text/plain", body="not found")
            elif parsed.path.startswith("/favicon"):
                route.fulfill(status=204, body="")
            else:
                route.fulfill(status=404, content_type="text/plain", body="not found")
            return
        if parsed.hostname == "api.x.com":
            query = parse_qs(parsed.query)
            path = parsed.path
            if path.endswith("/viewerQuery"):
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.viewer()),
                )
                return
            if path.endswith("/HomeTimeline"):
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.timeline()),
                )
                return
            if path.endswith("/UserByScreenName"):
                raw = query.get("variables", ["{}"])[0]
                try:
                    variables = json.loads(raw)
                except Exception:
                    variables = {}
                handle = str(variables.get("screenName") or variables.get("screen_name") or self.owner)
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.profile(handle)),
                )
                return
            if path.endswith("/Followers") or path.endswith("/Following"):
                side = "followers" if path.endswith("/Followers") else "following"
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.roster(side)),
                )
                return
            if path.endswith("/followers/list.json"):
                self.rest_handler(route, "followers")
                return
            if path.endswith("/friends/list.json") or path.endswith("/friends/following/list.json"):
                self.rest_handler(route, "following")
                return
            if any(path.endswith("/" + name) for name in (
                "UserRepliesTimeline", "UserOriginalsTimeline",
                "NotificationsTimeline", "SearchTimeline",
            )):
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.empty_interactions()),
                )
                return
            route.fulfill(status=404, headers=CORS, content_type="application/json", body="{}")
            return
        if parsed.hostname == "abs.twimg.com":
            if parsed.path.startswith("/responsive-web/client-web/ondemand.s."):
                if self.scenario == "ondemand_stop":
                    reset_seconds = int(time.time()) + 30
                    self.record(route, status=429)
                    route.fulfill(
                        status=429,
                        headers={
                            **CORS,
                            "Access-Control-Allow-Origin": "*",
                            "x-rate-limit-limit": "15",
                            "x-rate-limit-remaining": "0",
                            "x-rate-limit-reset": str(reset_seconds),
                        },
                        content_type="application/javascript",
                        body="rate limited",
                    )
                else:
                    self.record(route, status=200)
                    route.fulfill(
                        status=200,
                        headers={"Access-Control-Allow-Origin": "*"},
                        content_type="application/javascript",
                        body="var w=[1,2,3];(w[13],16);(w[44],16);(w[33],16);",
                    )
                return
            route.fulfill(
                status=404,
                headers={"Access-Control-Allow-Origin": "*"},
                content_type="text/plain",
                body="not found",
            )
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
    wait_until(panel, "() => document.body.innerText.includes('@' ) && !document.querySelector('#scanLists')?.disabled")
    return profile, context, worker, panel, page


def close_scenario(profile, context):
    context.close()
    profile.cleanup()


def wait_relations(panel, account: str, timeout: float = 30):
    wait_until(
        panel,
        """async (account) => {
          const key = 'relations:' + account;
          const data = await chrome.storage.local.get(key);
          return Array.isArray(data[key]) && data[key].some(
            snapshot => snapshot.followers?.length === 2 && snapshot.following?.length === 1
          );
        }""",
        account,
        timeout=timeout,
    )


def run_full_text(playwright) -> dict:
    fixture = Fixture("fulltext_user", "fulltext")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 1200, "height": 760}
    )
    try:
        wait_until(panel, "() => document.body.innerText.includes('@fulltext_user')")
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('posts:fulltext_user');
              return (data['posts:fulltext_user'] ?? []).some(
                post => post.postId === '9001' && post.textKind === 'excerpt'
              );
            }""",
            timeout=15,
        )
        status = page.evaluate(
            """async () => {
              document.cookie = 'ct0=fixture; path=/';
              const response = await fetch(
                'https://api.x.com/graphql/HomeTimelineQuery/HomeTimeline?variables=%7B%7D&features=%7B%7D',
                {
                  headers: {Authorization: 'Bearer fixture', 'X-Csrf-Token': 'fixture'},
                  credentials: 'include'
                }
              );
              await response.text();
              return response.status;
            }"""
        )
        assert status == 200, status
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('posts:fulltext_user');
              return (data['posts:fulltext_user'] ?? []).some(
                post => post.postId === '9001' &&
                  post.textKind === 'full' &&
                  typeof post.text === 'string' &&
                  post.text.length > 1000
              );
            }""",
            timeout=15,
        )
        before = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('posts:fulltext_user');
              const post = (data['posts:fulltext_user'] ?? []).find(row => row.postId === '9001');
              return {
                textKind: post.textKind,
                text: post.text,
                excerpt: post.excerpt,
                language: post.language,
                links: post.links,
                mediaAlt: post.mediaAlt,
                hasMedia: post.hasMedia,
                quoteId: post.quoteId,
                isQuote: post.isQuote,
                parentId: post.parentId,
                isReply: post.isReply,
              };
            }"""
        )
        assert before["textKind"] == "full", before
        assert len(before["text"]) == len(fixture.full_text), len(before["text"])
        assert len(before["excerpt"]) == 180, len(before["excerpt"])
        assert before["language"] == "zh", before
        assert before["links"] == [
            "https://example.com/legacy-link",
            "https://example.com/note-link",
        ], before["links"]
        assert before["mediaAlt"] == ["示意图说明"], before["mediaAlt"]
        assert before["hasMedia"] is True, before
        assert before["quoteId"] == "9100" and before["isQuote"] is True, before
        assert before["parentId"] == "8999" and before["isReply"] is True, before

        page.evaluate(
            """() => {
              const text = document.querySelector('[data-testid="tweetText"]');
              if (text) text.textContent = '更新后的页面摘要';
            }"""
        )
        sleep(2.5)
        after = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('posts:fulltext_user');
              const rows = (data['posts:fulltext_user'] ?? []).filter(row => row.postId === '9001');
              return rows.map(row => ({
                textKind: row.textKind,
                text: row.text,
                excerpt: row.excerpt,
              }));
            }"""
        )
        assert len(after) == 1, after
        assert after[0]["textKind"] == "full", after
        assert after[0]["text"] == before["text"], "DOM summary overwrote full text"
        assert after[0]["excerpt"] == before["excerpt"], "DOM summary overwrote excerpt"

        out = SCREENS / "full-text"
        screenshot(panel, out / "fulltext-popup.png")
        screenshot(page, out / "fulltext-page.png")
        return {
            "fullTextLength": len(before["text"]),
            "textKind": after[0]["textKind"],
            "excerptLength": len(after[0]["excerpt"]),
            "domOverwritePrevented": after[0]["text"] == before["text"],
            "fields": {
                "language": before["language"],
                "links": before["links"],
                "mediaAlt": before["mediaAlt"],
                "hasMedia": before["hasMedia"],
                "quoteId": before["quoteId"],
                "parentId": before["parentId"],
            },
            "apiCalls": fixture.calls[-4:],
        }
    finally:
        close_scenario(profile, context)


def run_budget_wait(playwright) -> dict:
    fixture = Fixture("budget_wait", "wait")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_relations(panel, "budget_wait")
        calls = fixture.calls[start:]
        follower_calls = [
            call for call in calls
            if call["path"].endswith("/followers/list.json") and call["method"] == "GET"
        ]
        assert len(follower_calls) == 2, follower_calls
        assert fixture.reset_at_ms is not None
        gap = follower_calls[1]["at"] - follower_calls[0]["at"]
        assert gap >= 1.0, gap
        assert follower_calls[1]["at"] * 1000 >= fixture.reset_at_ms - 150, (
            follower_calls[1]["at"] * 1000,
            fixture.reset_at_ms,
        )
        screenshot(panel, SCREENS / "budget" / "budget-wait-popup.png")
        screenshot(page, SCREENS / "budget" / "budget-wait-page.png")
        return {
            "complete": True,
            "followersCalls": len(follower_calls),
            "waitSeconds": round(gap, 3),
            "resetAtMs": fixture.reset_at_ms,
            "secondRequestAtMs": round(follower_calls[1]["at"] * 1000),
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def run_budget_stop(playwright) -> dict:
    fixture = Fixture("budget_stop", "stop")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        panel.evaluate(
            """async () => {
              await chrome.storage.local.set({
                'relations:budget_stop': [{sentinel: 'relations-keep'}],
                'interactions:budget_stop': [{sentinel: 'interactions-keep'}]
              });
            }"""
        )
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('partial:budget_stop');
              return Array.isArray(data['partial:budget_stop']) &&
                data['partial:budget_stop'].length > 0;
            }""",
            timeout=20,
        )
        wait_until(
            panel,
            "() => !document.querySelector('#scanLists')?.disabled && document.querySelector('.bv-hint')?.textContent.includes('名单不完整')",
            timeout=25,
        )
        calls = fixture.calls[start:]
        assert not any(
            call["path"].endswith("/friends/list.json") or
            call["path"].endswith("/friends/following/list.json") or
            call["path"].endswith("/UserRepliesTimeline") or
            call["path"].endswith("/UserOriginalsTimeline") or
            call["path"].endswith("/NotificationsTimeline") or
            call["path"].endswith("/SearchTimeline")
            for call in calls
        ), calls
        follower_calls = [
            call for call in calls
            if call["path"].endswith("/followers/list.json") and call["method"] == "GET"
        ]
        assert len(follower_calls) == 1, follower_calls
        data = panel.evaluate(
            """async () => {
              const keys = [
                'partial:budget_stop', 'relations:budget_stop',
                'interactions:budget_stop', 'total:budget_stop'
              ];
              const data = await chrome.storage.local.get(keys);
              return {
                partial: data[keys[0]],
                relations: data[keys[1]],
                interactions: data[keys[2]],
                total: data[keys[3]],
                status: document.querySelector('.bv-hint')?.textContent ?? ''
              };
            }"""
        )
        assert data["relations"] == [{"sentinel": "relations-keep"}], data["relations"]
        assert data["interactions"] == [{"sentinel": "interactions-keep"}], data["interactions"]
        assert data["partial"][0]["followers"][0]["handle"] == "mira", data["partial"]
        assert data["partial"][0]["following"] == [], data["partial"]
        assert "X 限流预计" in data["status"], data["status"]
        assert data["total"]["count"] == 2, data["total"]
        screenshot(panel, SCREENS / "budget" / "budget-stop-popup.png")
        screenshot(page, SCREENS / "budget" / "budget-stop-page.png")
        return {
            "stopped": True,
            "message": data["status"],
            "followersCallCount": len(follower_calls),
            "partialFollowers": 1,
            "relationsPreserved": True,
            "interactionsPreserved": True,
            "followupCallsBlocked": True,
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def run_429_retry(playwright) -> dict:
    fixture = Fixture("budget_retry", "retry")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_relations(panel, "budget_retry")
        calls = fixture.calls[start:]
        follower_calls = [
            call for call in calls
            if call["path"].endswith("/followers/list.json") and call["method"] == "GET"
        ]
        assert len(follower_calls) == 2, follower_calls
        assert follower_calls[0]["status"] == 429, follower_calls
        assert follower_calls[1]["status"] == 200, follower_calls
        gap = follower_calls[1]["at"] - follower_calls[0]["at"]
        assert gap >= 1.0, gap
        screenshot(panel, SCREENS / "budget" / "budget-429-popup.png")
        screenshot(page, SCREENS / "budget" / "budget-429-page.png")
        return {
            "completeAfterRetry": True,
            "followersStatuses": [call["status"] for call in follower_calls],
            "waitSeconds": round(gap, 3),
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def run_retry_exhaust(playwright) -> dict:
    fixture = Fixture("budget_exhaust", "exhaust_retry")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        panel.evaluate(
            """async () => {
              await chrome.storage.local.set({
                'relations:budget_exhaust': [{sentinel: 'relations-keep'}],
                'interactions:budget_exhaust': [{sentinel: 'interactions-keep'}]
              });
            }"""
        )
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('partial:budget_exhaust');
              return Array.isArray(data['partial:budget_exhaust']) &&
                data['partial:budget_exhaust'].some(snapshot =>
                  snapshot.followers?.some(member => member.handle === 'mira'));
            }""",
            timeout=25,
        )
        wait_until(
            panel,
            "() => !document.querySelector('#scanLists')?.disabled && document.querySelector('.bv-hint')?.textContent.includes('名单不完整')",
            timeout=25,
        )
        calls = fixture.calls[start:]
        follower_calls = [
            call for call in calls
            if call["path"].endswith("/followers/list.json") and call["method"] == "GET"
        ]
        assert [call["status"] for call in follower_calls] == [200, 429, 429, 429], follower_calls
        assert not any(
            call["path"].endswith("/friends/list.json") or
            call["path"].endswith("/friends/following/list.json") or
            call["path"].endswith("/Followers") or
            call["path"].endswith("/Following") or
            call["path"].endswith("/UserRepliesTimeline") or
            call["path"].endswith("/UserOriginalsTimeline") or
            call["path"].endswith("/NotificationsTimeline") or
            call["path"].endswith("/SearchTimeline")
            for call in calls
        ), calls
        data = panel.evaluate(
            """async () => {
              const keys = [
                'partial:budget_exhaust', 'relations:budget_exhaust',
                'interactions:budget_exhaust', 'total:budget_exhaust'
              ];
              const data = await chrome.storage.local.get(keys);
              return {
                partial: data[keys[0]],
                relations: data[keys[1]],
                interactions: data[keys[2]],
                total: data[keys[3]],
                status: document.querySelector('.bv-hint')?.textContent ?? ''
              };
            }"""
        )
        assert data["relations"] == [{"sentinel": "relations-keep"}], data["relations"]
        assert data["interactions"] == [{"sentinel": "interactions-keep"}], data["interactions"]
        assert data["partial"][0]["followers"][0]["handle"] == "mira", data["partial"]
        assert data["partial"][0]["following"] == [], data["partial"]
        assert "X 限流，重试后仍未恢复" in data["status"], data["status"]
        assert data["total"]["count"] == 2, data["total"]
        screenshot(panel, SCREENS / "budget" / "budget-retry-exhaust-popup.png")
        return {
            "stoppedAfterRetryExhaustion": True,
            "followerStatuses": [call["status"] for call in follower_calls],
            "followupCallsBlocked": True,
            "partialFollowers": 1,
            "relationsPreserved": True,
            "interactionsPreserved": True,
            "status": data["status"],
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def run_search_budget(playwright) -> dict:
    fixture = Fixture("budget_search", "search_stop")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_relations(panel, "budget_search")
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('interactions:budget_search');
              const store = data['interactions:budget_search'];
              return store && store.complete === false &&
                typeof store.error === 'string' && store.error.includes('X 限流预计');
            }""",
            timeout=25,
        )
        wait_until(
            panel,
            "() => document.querySelector('#scanLists')?.textContent.includes('刷新')",
            timeout=25,
        )
        calls = fixture.calls[start:]
        auth_calls = [call for call in calls if call["path"] == "/i/jf/"]
        assert len(auth_calls) == 1, auth_calls
        assert auth_calls[0]["status"] == 429, auth_calls
        assert not any(call["path"].endswith("/SearchTimeline") for call in calls), calls
        data = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('interactions:budget_search');
              return data['interactions:budget_search'];
            }"""
        )
        assert "X 限流预计" in data["error"], data
        screenshot(panel, SCREENS / "budget" / "budget-search-stop-popup.png")
        return {
            "stoppedAtSearchAuth": True,
            "jfStatus": auth_calls[0]["status"],
            "searchTimelineCalls": 0,
            "interactionsComplete": data["complete"],
            "interactionsError": data["error"],
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def run_ondemand_stop(playwright) -> dict:
    fixture = Fixture("budget_ondemand", "ondemand_stop")
    profile, context, _worker, panel, page = open_scenario(
        playwright, fixture, {"width": 390, "height": 750}
    )
    try:
        start = len(fixture.calls)
        panel.locator("#scanLists").click()
        wait_relations(panel, "budget_ondemand")
        wait_until(
            panel,
            """async () => {
              const data = await chrome.storage.local.get('interactions:budget_ondemand');
              const store = data['interactions:budget_ondemand'];
              return store && store.complete === false &&
                typeof store.error === 'string' && store.error.includes('X 限流预计');
            }""",
            timeout=25,
        )
        wait_until(
            panel,
            "() => document.querySelector('#scanLists')?.textContent.includes('刷新')",
            timeout=25,
        )
        calls = fixture.calls[start:]
        jf_calls = [call for call in calls if call["path"] == "/i/jf/"]
        ondemand_calls = [
            call for call in calls
            if call["path"].startswith("/responsive-web/client-web/ondemand.s.")
        ]
        assert len(jf_calls) == 1 and jf_calls[0]["status"] == 200, jf_calls
        assert len(ondemand_calls) == 1 and ondemand_calls[0]["status"] == 429, ondemand_calls
        assert not any(call["path"].endswith("/SearchTimeline") for call in calls), calls
        data = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get([
                'interactions:budget_ondemand', 'relations:budget_ondemand'
              ]);
              return {
                interactions: data['interactions:budget_ondemand'],
                relations: data['relations:budget_ondemand']
              };
            }"""
        )
        assert data["interactions"]["complete"] is False, data
        assert "X 限流预计" in data["interactions"]["error"], data
        assert len(data["relations"][0]["followers"]) == 2, data["relations"]
        screenshot(panel, SCREENS / "budget" / "budget-ondemand-stop-popup.png")
        return {
            "stoppedAtOnDemandScript": True,
            "jfStatus": jf_calls[0]["status"],
            "onDemandStatus": ondemand_calls[0]["status"],
            "searchTimelineCalls": 0,
            "interactionsComplete": data["interactions"]["complete"],
            "interactionsError": data["interactions"]["error"],
            "calls": calls,
        }
    finally:
        close_scenario(profile, context)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("after",), default="after")
    parser.parse_args()
    observations = {}
    with sync_playwright() as playwright:
        observations["fullText"] = run_full_text(playwright)
        observations["budgetWait"] = run_budget_wait(playwright)
        observations["budgetStop"] = run_budget_stop(playwright)
        observations["retry429"] = run_429_retry(playwright)
        observations["retryExhaust"] = run_retry_exhaust(playwright)
        observations["searchBudget"] = run_search_budget(playwright)
        observations["ondemandStop"] = run_ondemand_stop(playwright)
    SCREENS.mkdir(parents=True, exist_ok=True)
    (SCREENS / "observations.json").write_text(
        json.dumps(observations, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("BeyondV 0.2.0 full-text and request budget regression passed")


if __name__ == "__main__":
    main()
