"""Browser regression for BeyondV tags on the redesigned X post structure.

The fixture mirrors the 2026 X web layout: an outer role=article card, an inner
article[role=none], a horizontal author row with a menu, and a post body without
the legacy tweetText test id. The test loads the real extension in an isolated
Edge profile and inspects the closed shadow root through CDP.
"""
import argparse
import json
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(
    os.environ.get("BEYONDV_EXTENSION", ROOT / "extension/.output/chrome-mv3")
)
SCREEN_ROOT = ROOT / "verify/screens/beyondv-0.2.1/tag-theme"
VIEWPORT = {"width": 1280, "height": 800}


def snowflake(moment):
    return str(((int(moment.timestamp() * 1000) - 1288834974657) << 22) + 17)


def fixture_html():
    now = datetime.now(timezone.utc)
    posts = [
        {
            "name": "modern-1",
            "id": snowflake(now - timedelta(minutes=15)),
            "age": "15m",
            "body": (
                "这是一条用于验证新版标签布局的短帖。正文仍保持完整，"
                "指标标签应在正文之前单独占一行。"
            ),
            "media": True,
        },
        {
            "name": "modern-2",
            "id": snowflake(now - timedelta(hours=2)),
            "age": "2h",
            "body": (
                "第二条帖子使用更长的正文来模拟多行内容。新版 X 的作者信息区"
                "和正文区仍然分层，标签条不应挤进作者、时间或右侧菜单。"
            ),
            "media": False,
        },
        {
            "name": "modern-3",
            "id": snowflake(now - timedelta(hours=5)),
            "age": "5h",
            "body": "",
            "media": True,
        },
    ]

    def card(post):
        ident = post["id"]
        body = (
            f'<div class="tweet-body" dir="auto" lang="zh"><span>{post["body"]}</span></div>'
            if post["body"]
            else ""
        )
        media = (
            """
        <div class="post-media" role="group" aria-label="Media">
          <div class="media-frame">Fixture media</div>
        </div>"""
            if post["media"]
            else ""
        )
        return f"""
      <div class="modern-card" role="article" data-fixture-post="{post["name"]}">
        <a class="stretch-link" href="/writer/status/{ident}" aria-label="Open post"></a>
        <article role="none">
          <div class="post-shell">
            <div class="avatar-col"><a href="/writer" aria-label="Writer profile">W</a></div>
            <div class="post-content">
              <div class="post-top">
                <div class="post-head-row">
                  <div class="x-middot-group">
                    <a class="author" href="/writer">Writer</a>
                    <span class="verified">✓</span>
                    <a class="permalink" href="/writer/status/{ident}">{post["age"]}</a>
                  </div>
                  <div class="post-head-actions" aria-label="Post header actions">
                    <button type="button">关注</button>
                    <button type="button" aria-label="More">···</button>
                  </div>
                </div>
                <div class="post-meta">@writer · 8,200 followers</div>
                {body}
              </div>
              {media}
              <div class="actions" role="group" aria-label="Post actions">
                <button type="button" aria-label="3 replies">3</button>
                <button type="button" aria-label="2 reposts">2</button>
                <button type="button" aria-label="8 likes">8</button>
                <a href="/writer/status/{ident}/analytics" aria-label="12,000 views">12K</a>
              </div>
            </div>
          </div>
        </article>
      </div>"""

    cards = "\n".join(card(post) for post in posts)
    return f"""<!doctype html>
<html lang="zh-CN" data-page-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BeyondV modern X tag fixture</title>
  <style>
    :root {{
      color-scheme: light;
      --bg: #ffffff;
      --ink: #0f1419;
      --muted: #536471;
      --line: #eff3f4;
      --action: #1d9bf0;
      --media: #dbeafe;
    }}
    :root[data-page-theme="dark"] {{
      color-scheme: dark;
      --bg: #000000;
      --ink: #e7e9ea;
      --muted: #8b98a5;
      --line: #2f3336;
      --action: #1d9bf0;
      --media: #16324f;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; padding: 0; background: var(--bg); color: var(--ink); }}
    body {{ font: 15px/1.45 system-ui, sans-serif; overflow-x: hidden; }}
    .profile {{
      position: fixed; z-index: 50; top: 0; left: 0; padding: 6px 10px;
      background: var(--bg); color: inherit;
    }}
    main {{ width: min(600px, 100%); margin: 0 auto; border-inline: 1px solid var(--line); }}
    .top-spacer {{ height: 48px; }}
    .modern-card {{
      position: relative; width: 100%; padding: 12px 16px;
      border-bottom: 1px solid var(--line); background: var(--bg);
    }}
    .stretch-link {{ position: absolute; inset: 0; pointer-events: none; }}
    .post-shell {{ display: flex; flex-direction: row; gap: 8px; width: 100%; min-width: 0; }}
    .avatar-col {{ flex: 0 0 40px; width: 40px; height: 40px; }}
    .avatar-col a {{
      display: grid; place-items: center; width: 40px; height: 40px;
      border-radius: 50%; background: var(--media); color: var(--ink); font-weight: 800;
      text-decoration: none;
    }}
    .post-content {{
      display: flex; flex: 1 1 auto; flex-direction: column;
      width: calc(100% - 48px); min-width: 0;
    }}
    .post-top {{ display: flex; flex-direction: column; gap: 3px; min-width: 0; }}
    .post-head-row {{
      display: flex; flex-direction: row; flex-wrap: nowrap; align-items: flex-start;
      gap: 8px; width: 100%; min-width: 0;
    }}
    .x-middot-group {{
      display: flex; flex: 0 0 auto; align-items: center; gap: 4px;
      min-width: 0; white-space: nowrap;
    }}
    .x-middot-group a {{ color: inherit; text-decoration: none; }}
    .author {{ font-weight: 750; }}
    .verified {{ color: var(--action); font-size: 12px; }}
    .permalink, .post-meta {{ color: var(--muted); font-size: 12px; }}
    .post-head-actions {{
      display: flex; flex: 0 0 220px; align-items: center; justify-content: flex-end;
      gap: 6px; min-width: 0;
    }}
    .post-head-actions button {{
      padding: 4px 8px; border: 0; border-radius: 999px;
      background: color-mix(in srgb, var(--action) 12%, var(--bg));
      color: var(--ink); font: 600 11px system-ui, sans-serif;
    }}
    .tweet-body {{
      display: block; width: 100%; max-width: 100%; margin-top: 3px;
      font-size: 15px; line-height: 1.5; overflow-wrap: anywhere;
    }}
    .post-media {{ margin-top: 9px; }}
    .media-frame {{
      display: grid; place-items: center; width: 100%; height: 96px;
      border-radius: 12px; background: var(--media); color: var(--muted);
      font-size: 12px;
    }}
    .actions {{
      display: flex; align-items: center; justify-content: space-between;
      gap: 8px; min-height: 32px; margin-top: 8px;
    }}
    .actions button, .actions a {{
      min-width: 48px; padding: 5px 8px; border: 0; border-radius: 8px;
      background: color-mix(in srgb, var(--action) 10%, var(--bg));
      color: var(--action); font: 600 12px system-ui, sans-serif;
      text-align: center; text-decoration: none;
    }}
    @media (max-width: 420px) {{
      .modern-card {{ padding-inline: 10px; }}
      .post-head-actions {{ display: none; }}
    }}
  </style>
</head>
<body>
  <a class="profile" data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a>
  <main data-testid="primaryColumn">
    <div class="top-spacer"></div>
    {cards}
    <div style="height:900px"></div>
  </main>
</body>
</html>"""


def cdp_call(cdp, obj_id, function, *args):
    result = cdp.send(
        "Runtime.callFunctionOn",
        {
            "objectId": obj_id,
            "functionDeclaration": function,
            "returnByValue": True,
            "arguments": [{"value": arg} for arg in args],
        },
    )
    if result.get("exceptionDetails"):
        raise RuntimeError(result["exceptionDetails"])
    return result.get("result", {}).get("value")


def shadow_object(cdp, selector):
    result = cdp.send(
        "Runtime.evaluate",
        {"expression": f"document.querySelector({json.dumps(selector)})"},
    )
    obj_id = result.get("result", {}).get("objectId")
    if not obj_id:
        return None
    described = cdp.send(
        "DOM.describeNode", {"objectId": obj_id, "depth": 1, "pierce": True}
    )
    roots = described.get("node", {}).get("shadowRoots") or []
    if not roots:
        return None
    resolved = cdp.send(
        "DOM.resolveNode", {"backendNodeId": roots[0]["backendNodeId"]}
    )
    return resolved.get("object", {}).get("objectId")


def shadow_eval(cdp, selector, function, *args):
    obj_id = shadow_object(cdp, selector)
    if not obj_id:
        return None
    return cdp_call(cdp, obj_id, function, *args)


RECT_JS = """
const rect = el => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return {
    top: r.top, left: r.left, bottom: r.bottom, right: r.right,
    width: r.width, height: r.height,
  };
};
const intersects = (a, b) => !!a && !!b
  && a.left < b.right - 1 && a.right > b.left + 1
  && a.top < b.bottom - 1 && a.bottom > b.top + 1;
"""


def host_selector(card):
    return f'[data-fixture-post="{card}"] [data-bv-post]'


def shadow_state(cdp, card):
    return shadow_eval(
        cdp,
        host_selector(card),
        "function(){"
        + RECT_JS
        + r"""
        const button = this.querySelector('button');
        const line = this.querySelector('.bv-tags');
        const inline = this.querySelector('.bv-inline');
        const detail = this.querySelector('.bv-detail-copy');
        const chips = line ? [...line.querySelectorAll('i')] : [];
        const lineRect = rect(line);
        return {
          skin: line ? line.className.split(/\s+/).filter(Boolean).pop() : null,
          line: lineRect,
          button: rect(button),
          inline: rect(inline),
          detail: rect(detail),
          expanded: button ? button.getAttribute('aria-expanded') : null,
          chips: chips.map(el => ({
            text: el.textContent,
            rect: rect(el),
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            overflow: el.scrollWidth > el.clientWidth + 1,
            outside: !!lineRect && (
              el.getBoundingClientRect().right > lineRect.right + 1
              || el.getBoundingClientRect().left < lineRect.left - 1
            ),
          })),
          lineOverflow: !!line && line.scrollWidth > line.clientWidth + 1,
          buttonOverflow: !!button && button.scrollWidth > button.clientWidth + 1,
        };
        }""",
    )


def page_state(page, cdp, card):
    dom = page.evaluate(
        """card => {
          const root = document.querySelector(`[data-fixture-post="${card}"]`);
          const host = root?.querySelector('[data-bv-post]');
          const content = root?.querySelector('.post-content');
          const top = root?.querySelector('.post-top');
          const head = root?.querySelector('.post-head-row');
          const author = root?.querySelector('.x-middot-group');
          const menu = root?.querySelector('.post-head-actions');
          const meta = root?.querySelector('.post-meta');
          const body = root?.querySelector('.tweet-body');
          const media = root?.querySelector('.post-media');
          const actions = root?.querySelector('.actions');
          const rect = el => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return {
              top: r.top, left: r.left, bottom: r.bottom, right: r.right,
              width: r.width, height: r.height,
            };
          };
          const parent = host?.parentElement ?? null;
          return {
            viewport: { width: innerWidth, height: innerHeight },
            documentOverflow: document.documentElement.scrollWidth > innerWidth + 1,
            host: rect(host),
            hostId: host?.getAttribute('data-bv-post') ?? null,
            hostParentClass: parent?.className ?? null,
            hostParentTag: parent?.tagName.toLowerCase() ?? null,
            hostInsideHead: !!head && !!host && head.contains(host),
            hostInsideTop: !!top && !!host && top.contains(host),
            content: rect(content),
            top: rect(top),
            head: rect(head),
            author: rect(author),
            menu: rect(menu),
            meta: rect(meta),
            body: rect(body),
            media: rect(media),
            actions: rect(actions),
            hostRatio: host && content ? host.getBoundingClientRect().width / content.getBoundingClientRect().width : null,
            hostCount: document.querySelectorAll('[data-bv-post]').length,
          };
        }""",
        card,
    )
    dom["shadow"] = shadow_state(cdp, card)
    return dom


def set_settings(worker, **changes):
    worker.evaluate(
        """changes => chrome.storage.local.get('settings').then(state => {
          const current = state.settings && typeof state.settings === 'object'
            ? state.settings : {};
          return chrome.storage.local.set({ settings: { ...current, ...changes } });
        })""",
        changes,
    )


def wait_ready(page, card):
    page.locator(host_selector(card)).wait_for(timeout=20000)
    page.wait_for_timeout(900)


def screenshot(page, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(path), animations="disabled")


def run(phase):
    out = SCREEN_ROOT / phase
    out.mkdir(parents=True, exist_ok=True)
    observations = {}
    with tempfile.TemporaryDirectory() as profile, sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            profile,
            channel="msedge",
            headless=True,
            locale="zh-CN",
            viewport=VIEWPORT,
            args=[
                f"--disable-extensions-except={EXTENSION}",
                f"--load-extension={EXTENSION}",
                "--disable-background-networking",
                "--host-resolver-rules=MAP * ~NOTFOUND",
                "--no-proxy-server",
            ],
        )

        def route_handler(route):
            url = route.request.url
            if url.startswith("chrome-extension://"):
                route.continue_()
            elif url.rstrip("/") == "https://x.com/home":
                route.fulfill(content_type="text/html; charset=utf-8", body=fixture_html())
            else:
                route.abort()

        context.route("**/*", route_handler)
        worker = (
            context.service_workers[0]
            if context.service_workers
            else context.wait_for_event("serviceworker")
        )
        page = context.pages[0]
        page.on("pageerror", lambda error: print("pageerror:", error))
        page.goto("https://x.com/home")
        wait_ready(page, "modern-1")
        cdp = context.new_cdp_session(page)
        cdp.send("DOM.enable")

        set_settings(
            worker,
            enhance=True,
            skin="heat",
            language="zh",
            theme="light",
            showViews=True,
            showSpeed=True,
            interactions=True,
            fansOn=True,
            density="compact",
            viewPosition="labels",
            action="mark",
            tags=True,
            hoverInfo=True,
        )
        page.wait_for_timeout(600)

        observations["wide"] = page_state(page, cdp, "modern-1")
        observations["wide_no_text"] = page_state(page, cdp, "modern-2")
        observations["wide_media_only"] = page_state(page, cdp, "modern-3")
        observations["wide_host_count"] = page.locator("[data-bv-post]").count()
        screenshot(page, out / "tag-heat-1280.png")

        skins = {}
        for skin in ("signal", "badges", "sticker", "terminal", "heat", "neon"):
            set_settings(worker, skin=skin)
            page.wait_for_timeout(420)
            skins[skin] = page_state(page, cdp, "modern-1")
            screenshot(page, out / f"skin-{skin}-1280.png")
        observations["skins"] = skins

        set_settings(worker, skin="neon", language="en")
        page.wait_for_timeout(520)
        observations["english"] = page_state(page, cdp, "modern-1")
        screenshot(page, out / "english-neon-1280.png")

        set_settings(worker, skin="heat", language="zh")
        page.wait_for_timeout(460)
        page.set_viewport_size({"width": 320, "height": 700})
        page.wait_for_timeout(260)
        observations["narrow_light"] = page_state(page, cdp, "modern-1")
        screenshot(page, out / "narrow-light-320.png")

        page.evaluate("() => { document.documentElement.dataset.pageTheme = 'dark'; }")
        set_settings(worker, skin="sticker")
        page.wait_for_timeout(520)
        observations["narrow_dark"] = page_state(page, cdp, "modern-1")
        screenshot(page, out / "narrow-dark-320.png")

        page.set_viewport_size(VIEWPORT)
        page.evaluate("() => { document.documentElement.dataset.pageTheme = 'light'; }")
        set_settings(worker, skin="heat")
        page.wait_for_timeout(520)
        host = page.locator(host_selector("modern-1"))
        host.click(position={"x": 30, "y": 10})
        page.wait_for_timeout(320)
        observations["expanded"] = page_state(page, cdp, "modern-1")
        screenshot(page, out / "expanded-1280.png")
        host.click(position={"x": 30, "y": 10})
        page.wait_for_timeout(260)
        observations["collapsed"] = page_state(page, cdp, "modern-1")

        context.close()

    (out / "observations.json").write_text(
        json.dumps(observations, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    def assert_no_overflow(state, label):
        assert state["shadow"], f"{label}: closed shadow root missing"
        assert state["shadow"]["line"], f"{label}: tag line missing"
        assert not state["documentOverflow"], f"{label}: document overflow"
        assert not state["shadow"]["lineOverflow"], f"{label}: tag line overflow"
        assert not state["shadow"]["buttonOverflow"], f"{label}: button overflow"
        for chip in state["shadow"]["chips"]:
            assert not chip["overflow"], f"{label}: chip clipped {chip}"
            assert not chip["outside"], f"{label}: chip outside line {chip}"

    if phase == "before":
        wide = observations["wide"]
        assert wide["hostInsideHead"], (
            f"expected old build to place tags in the author row: {wide}"
        )
        assert wide["hostRatio"] is not None and wide["hostRatio"] < 0.6, (
            f"expected old build to compress tags: {wide}"
        )
        print("tag theme modern before reproduced")
        return

    wide = observations["wide"]
    assert wide["hostCount"] == 3, f"expected one overlay per post: {wide['hostCount']}"
    assert wide["hostInsideTop"] and not wide["hostInsideHead"], (
        f"tags are not in the post text block: {wide}"
    )
    assert wide["hostParentClass"] == "post-top", (
        f"unexpected tag parent: {wide['hostParentClass']}"
    )
    assert wide["hostRatio"] is not None and wide["hostRatio"] >= 0.96, (
        f"tag line does not fill the content column: {wide['hostRatio']}"
    )
    assert wide["head"]["height"] < 30, f"author row grew unexpectedly: {wide['head']}"
    assert wide["meta"] and wide["host"]["top"] >= wide["meta"]["bottom"], (
        f"tags overlap the post metadata: {wide}"
    )
    assert wide["body"] and wide["host"]["bottom"] <= wide["body"]["top"] + 1, (
        f"tags overlap the post body: {wide}"
    )
    assert wide["media"] and wide["host"]["bottom"] <= wide["media"]["top"] + 1, (
        f"tags overlap the media block: {wide}"
    )
    assert wide["actions"] and wide["media"]["bottom"] <= wide["actions"]["top"] + 1, (
        f"media overlaps the action row: {wide}"
    )
    assert_no_overflow(wide, "wide")
    assert_no_overflow(observations["wide_no_text"], "wide no-text")
    assert_no_overflow(observations["wide_media_only"], "wide media-only")

    for card_name in ("wide_no_text", "wide_media_only"):
        state = observations[card_name]
        assert state["hostParentClass"] == "post-top", (
            f"{card_name}: fallback put tags in the wrong container: {state}"
        )
        assert state["hostRatio"] is not None and state["hostRatio"] >= 0.96, (
            f"{card_name}: fallback tag width is too narrow: {state}"
        )
        if state["media"]:
            assert state["host"]["bottom"] <= state["media"]["top"] + 1, (
                f"{card_name}: tags overlap media: {state}"
            )

    for skin in ("signal", "badges", "sticker", "terminal", "heat", "neon"):
        state = observations["skins"][skin]
        assert state["shadow"]["skin"] == skin, f"{skin}: theme was not applied"
        assert state["hostRatio"] is not None and state["hostRatio"] >= 0.96, (
            f"{skin}: theme width collapsed: {state}"
        )
        assert_no_overflow(state, skin)

    english = observations["english"]
    assert english["shadow"]["skin"] == "neon"
    assert english["shadow"]["line"]["height"] < 38, (
        f"English tags wrapped unexpectedly in the wide layout: {english['shadow']['line']}"
    )
    assert_no_overflow(english, "english")

    narrow = observations["narrow_light"]
    assert narrow["hostRatio"] is not None and narrow["hostRatio"] >= 0.96, (
        f"narrow tag width collapsed: {narrow}"
    )
    assert not narrow["hostInsideHead"], f"narrow tags remain in author row: {narrow}"
    assert narrow["host"]["right"] <= narrow["content"]["right"] + 1, (
        f"narrow tags exceed the content column: {narrow}"
    )
    assert_no_overflow(narrow, "narrow light")

    narrow_dark = observations["narrow_dark"]
    assert narrow_dark["shadow"]["skin"] == "sticker"
    assert narrow_dark["hostRatio"] is not None and narrow_dark["hostRatio"] >= 0.96
    assert_no_overflow(narrow_dark, "narrow dark")

    expanded = observations["expanded"]
    assert expanded["shadow"]["expanded"] == "true", (
        f"click did not expand details: {expanded['shadow']}"
    )
    assert expanded["shadow"]["detail"] and expanded["shadow"]["detail"]["height"] > 10, (
        f"expanded detail has no readable height: {expanded['shadow']}"
    )
    assert expanded["body"] and expanded["host"]["bottom"] <= expanded["body"]["top"] + 1, (
        f"expanded tags overlap the body: {expanded}"
    )
    assert expanded["actions"] and expanded["host"]["bottom"] <= expanded["actions"]["top"] + 1, (
        f"expanded tags overlap the action row: {expanded}"
    )
    collapsed = observations["collapsed"]
    assert collapsed["shadow"]["expanded"] == "false", (
        f"second click did not collapse details: {collapsed['shadow']}"
    )
    print("modern tag theme regression passed")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("before", "after"), default="after")
    args = parser.parse_args()
    run(args.phase)


if __name__ == "__main__":
    main()
