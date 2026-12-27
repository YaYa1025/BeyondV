"""Browser regression for the BeyondV X post metrics detail panel.

The test loads the real extension into an isolated Edge profile and serves only
a local X-like fixture. It inspects the closed shadow roots through CDP.
"""
import argparse
import json
import os
import re
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(
    os.environ.get("BEYONDV_EXTENSION", ROOT / "extension/.output/chrome-mv3")
)
SCREEN_ROOT = ROOT / "verify/screens/beyondv-0.1.19"
VIEWPORT = {"width": 1280, "height": 800}


def fixture_html():
    created = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
    copy = (
        "Short post used to verify a downward metrics panel near the top of the "
        "timeline while keeping the native action row usable."
    )

    def article(ident, text):
        return f"""
<article data-testid="tweet" data-fixture-post="{ident}">
  <div class="post-head">
    <a href="/writer">Writer</a>
    <a class="permalink" href="/writer/status/{ident}"><time datetime="{created}">15m</time></a>
  </div>
  <div data-testid="tweetText">{text}</div>
  <div role="group" class="media" data-testid="VideoPlayer">
    <button type="button" aria-label="Play video">Play</button>
    <button type="button" aria-label="Transcript">Transcript</button>
  </div>
  <div role="group" class="actions" aria-label="Post actions">
    <button type="button" aria-label="3 replies">Reply 3</button>
    <button type="button" aria-label="2 reposts">Repost 2</button>
    <button type="button" aria-label="8 likes">Like 8</button>
    <a href="/writer/status/{ident}/analytics" aria-label="12,000 views">Views 12K</a>
  </div>
</article>"""

    return f"""<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BeyondV overlay fixture</title>
  <style>
    :root {{
      color-scheme: light;
      --bg: #ffffff;
      --ink: #0f1419;
      --muted: #536471;
      --line: #eff3f4;
      --action: #1d9bf0;
    }}
    :root[data-theme="dark"] {{
      color-scheme: dark;
      --bg: #000000;
      --ink: #e7e9ea;
      --muted: #8b98a5;
      --line: #2f3336;
      --action: #1d9bf0;
    }}
    * {{ box-sizing: border-box; }}
    html, body {{ margin: 0; padding: 0; background: var(--bg); color: var(--ink); }}
    body {{ font: 15px/1.45 system-ui, sans-serif; }}
    .profile {{ position: fixed; top: 0; left: 0; z-index: 50; padding: 6px 10px; background: var(--bg); }}
    main {{ width: min(600px, 100%); margin: 0 auto; border-inline: 1px solid var(--line); }}
    .spacer {{ height: 520px; }}
    article {{ min-height: 144px; padding: 12px 16px; border-bottom: 1px solid var(--line); background: var(--bg); }}
    .post-head {{ display: flex; gap: 8px; align-items: center; }}
    .post-head a {{ color: inherit; font-weight: 700; text-decoration: none; }}
    .permalink {{ margin-left: auto; color: var(--muted); font-size: 12px; }}
    [data-testid="tweetText"] {{ margin: 9px 0 8px; min-height: 54px; }}
    .actions {{ display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 34px; }}
    .media {{ display: flex; gap: 8px; margin-bottom: 8px; }}
    .media button {{
      min-width: 48px; padding: 3px 8px; border: 1px solid var(--line); border-radius: 8px;
      background: var(--bg); color: var(--muted); font: 600 11px system-ui, sans-serif;
    }}
    .actions button, .actions a {{
      min-width: 64px; padding: 5px 8px; border: 0; border-radius: 8px;
      background: color-mix(in srgb, var(--action) 10%, var(--bg));
      color: var(--action); font: 600 12px system-ui, sans-serif; text-decoration: none;
    }}
  </style>
</head>
<body>
  <a class="profile" data-testid="AppTabBar_Profile_Link" href="/alice">Profile</a>
  <main data-testid="primaryColumn">
    <div role="tab" aria-selected="true">Following</div>
    <div class="spacer" style="height: 30px"></div>
    {article("1", copy)}
    <div class="spacer"></div>
    {article("2", copy)}
    <div class="spacer"></div>
    {article("3", copy)}
    <div class="spacer" style="height: 1100px"></div>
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
        "Runtime.evaluate", {"expression": f"document.querySelector({json.dumps(selector)})"}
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
  const s = getComputedStyle(el);
  return {
    top: r.top, left: r.left, bottom: r.bottom, right: r.right,
    width: r.width, height: r.height,
    opacity: Number(s.opacity), visibility: s.visibility, display: s.display,
    position: s.position, overflowY: s.overflowY,
    backgroundColor: s.backgroundColor, color: s.color,
    outlineWidth: s.outlineWidth, outlineStyle: s.outlineStyle,
    transitionDuration: s.transitionDuration,
    scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
  };
};
"""


def host_state(cdp, ident):
    return shadow_eval(
        cdp,
        f'[data-bv-post="{ident}"]',
        "function(){"
        + RECT_JS
        + """
        const b = this.querySelector('button');
        const inline = this.querySelector('.bv-inline');
        const detail = this.querySelector('.bv-detail-copy') || this.querySelector('small');
        return {
          button: rect(b),
          detail: rect(detail),
          focused: !!b && this.activeElement === b && b.matches(':focus-visible'),
          expanded: b ? b.getAttribute('aria-expanded') : null,
          inlineOpen: inline ? inline.classList.contains('open') : false,
          ariaHidden: inline ? inline.getAttribute('aria-hidden') : null,
          text: detail ? detail.textContent : '',
        };
        }""",
    )


def portal_state(cdp):
    return shadow_eval(
        cdp,
        "[data-bv-detail-layer]",
        "function(){"
        + RECT_JS
        + """
        const tip = this.querySelector('.bv-tip');
        return tip ? {
          rect: rect(tip),
          text: tip.textContent,
          placement: tip.dataset.placement || null,
          scrollable: tip.classList.contains('scrollable'),
          open: tip.classList.contains('show'),
        } : null;
        }""",
    )


def is_visible(rect):
    return bool(
        rect
        and rect["width"] > 0
        and rect["height"] > 0
        and rect["display"] != "none"
        and rect["visibility"] != "hidden"
        and rect["opacity"] > 0.05
    )


def visible_detail(cdp, ident):
    host = host_state(cdp, ident)
    portal = portal_state(cdp)
    if portal and is_visible(portal["rect"]):
        return {
            "kind": "floating",
            "rect": portal["rect"],
            "text": portal["text"],
            "placement": portal["placement"],
            "scrollable": portal["scrollable"],
            "host": host,
        }
    if host and is_visible(host["detail"]):
        return {
            "kind": "inline",
            "rect": host["detail"],
            "text": host["text"],
            "placement": "inline",
            "scrollable": False,
            "host": host,
        }
    return None


def intersects(first, second, gap=0):
    if not first or not second:
        return False
    return (
        first["left"] < second["right"] + gap
        and first["right"] > second["left"] - gap
        and first["top"] < second["bottom"] + gap
        and first["bottom"] > second["top"] - gap
    )


def within_viewport(rect, width, height, margin=0):
    return (
        rect["left"] >= margin - 0.75
        and rect["top"] >= margin - 0.75
        and rect["right"] <= width - margin + 0.75
        and rect["bottom"] <= height - margin + 0.75
    )


def scroll_article(page, ident, top):
    page.evaluate(
        """({ident, top}) => {
          const el = document.querySelector(`article[data-fixture-post="${ident}"]`);
          const r = el.getBoundingClientRect();
          window.scrollTo(0, window.scrollY + r.top - top);
        }""",
        {"ident": ident, "top": top},
    )
    page.wait_for_timeout(120)


def host_box(page, ident):
    box = page.locator(f'[data-bv-post="{ident}"]').bounding_box()
    if not box:
        raise AssertionError(f"overlay host {ident} is not visible")
    return box


def park_mouse(page):
    page.mouse.move(2, 2)
    page.wait_for_timeout(320)


def hover_host(page, ident):
    box = host_box(page, ident)
    x = box["x"] + min(48, max(8, box["width"] / 2))
    y = box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.wait_for_timeout(260)


def focus_host_button(page, cdp, ident):
    park_mouse(page)
    page.evaluate("() => document.body.focus()")
    for _ in range(60):
        page.keyboard.press("Tab")
        focused = shadow_eval(
            cdp,
            f'[data-bv-post="{ident}"]',
            """function(){
              const b=this.querySelector('button');
              return !!(b && this.activeElement===b && b.matches(':focus-visible'));
            }""",
        )
        if focused:
            page.wait_for_timeout(260)
            return True
    raise AssertionError(f"could not focus overlay button {ident} with Tab")


def action_box(page, ident):
    # The media and poll groups also use role="group"; the native action row
    # is the one that carries the reply/repost/like controls.
    box = page.locator(
        f'article[data-fixture-post="{ident}"] [role="group"]:has(button[aria-label="8 likes"])'
    ).bounding_box()
    if not box:
        raise AssertionError(f"action bar {ident} not found")
    return {
        "left": box["x"],
        "top": box["y"],
        "right": box["x"] + box["width"],
        "bottom": box["y"] + box["height"],
    }


def set_theme(page, theme, explicit=True):
    page.evaluate(
        """({theme, explicit}) => {
          document.documentElement.dataset.theme = theme;
          document.documentElement.style.colorScheme = explicit ? theme : 'normal';
        }""",
        {"theme": theme, "explicit": explicit},
    )
    page.wait_for_timeout(80)


def luminance(color):
    match = re.match(r"rgba?\(([^)]+)\)", color)
    if not match:
        return None
    values = [float(v.strip()) for v in match.group(1).split(",")[:3]]
    channels = []
    for value in values:
        channel = value / 255
        channels.append(
            channel / 12.92
            if channel <= 0.04045
            else ((channel + 0.055) / 1.055) ** 2.4
        )
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]


def capture(page, out, name):
    page.wait_for_timeout(180)
    page.screenshot(path=out / f"{name}.png")


def assert_not_clipped(state, label):
    assert state and state["kind"] == "floating", f"{label}: missing floating panel"
    rect = state["rect"]
    assert rect["overflowY"] == "hidden", f"{label}: unexpected scroll area: {rect}"
    assert rect["scrollHeight"] <= rect["clientHeight"] + 1, (
        f"{label}: panel content clipped: {rect}"
    )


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
        page = context.pages[0]
        page.on("pageerror", lambda error: print("pageerror:", error))
        page.goto("https://x.com/home")
        page.locator('[data-bv-post="1"]').wait_for(timeout=20000)
        page.wait_for_timeout(600)
        cdp = context.new_cdp_session(page)
        cdp.send("DOM.enable")
        width, height = VIEWPORT["width"], VIEWPORT["height"]

        # Top: current build opens upward and clips outside the viewport.
        scroll_article(page, "1", 2)
        hover_host(page, "1")
        top = visible_detail(cdp, "1")
        observations["top"] = top
        observations["top_actions"] = action_box(page, "1")
        capture(page, out, "top_1280")

        # Middle: current build still opens upward instead of preferring below.
        park_mouse(page)
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        middle = visible_detail(cdp, "2")
        observations["middle"] = middle
        observations["middle_actions"] = action_box(page, "2")
        capture(page, out, "middle_1280")

        # Escape closes a hover-only preview even without button focus.
        park_mouse(page)
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        assert visible_detail(cdp, "2"), "hover panel did not open before Escape"
        page.keyboard.press("Escape")
        page.wait_for_timeout(220)
        observations["hover_escape"] = visible_detail(cdp, "2")
        scroll_article(page, "3", (height - 144) / 2)
        page.evaluate(
            """() => {
              const link=document.querySelector('article[data-fixture-post="3"] .permalink');
              link.focus();
            }"""
        )
        page.keyboard.press("Tab")
        page.wait_for_timeout(260)
        observations["focus_after_hover_escape"] = visible_detail(cdp, "3")
        page.keyboard.press("Tab")
        page.wait_for_timeout(260)

        # Bottom: must flip upward when there is no room below.
        park_mouse(page)
        scroll_article(page, "3", height - 80)
        hover_host(page, "3")
        bottom = visible_detail(cdp, "3")
        observations["bottom"] = bottom
        observations["bottom_actions"] = action_box(page, "3")
        capture(page, out, "bottom_1280")

        # Narrow: current 340px tooltip overflows a 320px viewport.
        park_mouse(page)
        page.set_viewport_size({"width": 320, "height": 700})
        scroll_article(page, "2", (700 - 144) / 2)
        hover_host(page, "2")
        narrow = visible_detail(cdp, "2")
        observations["narrow"] = narrow
        observations["narrow_actions"] = action_box(page, "2")
        capture(page, out, "narrow_320")

        # Light/dark appearance.
        park_mouse(page)
        page.set_viewport_size(VIEWPORT)
        set_theme(page, "dark")
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        dark = visible_detail(cdp, "2")
        observations["dark"] = dark
        observations["dark_actions"] = action_box(page, "2")
        capture(page, out, "dark_1280")

        # Fallback theme detection without an explicit color-scheme property.
        park_mouse(page)
        set_theme(page, "dark", explicit=False)
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        dark_fallback = visible_detail(cdp, "2")
        observations["dark_fallback"] = dark_fallback
        observations["dark_fallback_actions"] = action_box(page, "2")
        capture(page, out, "dark_fallback_1280")

        set_theme(page, "light", explicit=True)

        # Click opens an in-flow panel; clicking again closes it.
        park_mouse(page)
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        page.locator('[data-bv-post="2"]').click(position={"x": 36, "y": 12})
        page.wait_for_timeout(260)
        expanded = visible_detail(cdp, "2")
        expanded_host = host_state(cdp, "2")
        observations["expanded"] = expanded
        observations["expanded_host"] = expanded_host
        observations["expanded_actions"] = action_box(page, "2")
        capture(page, out, "expanded_1280")
        page.locator('[data-bv-post="2"]').click(position={"x": 36, "y": 12})
        page.wait_for_timeout(260)
        collapsed = visible_detail(cdp, "2")
        collapsed_host = host_state(cdp, "2")
        observations["collapsed"] = collapsed
        observations["collapsed_host"] = collapsed_host
        page.locator('[data-bv-post="2"]').click(position={"x": 36, "y": 12})
        page.wait_for_timeout(260)
        shadow_eval(
            cdp,
            '[data-bv-post="2"]',
            "function(){const b=this.querySelector('button'); if(b) b.focus();}",
        )
        page.keyboard.press("Escape")
        page.wait_for_timeout(220)
        observations["inline_escape"] = visible_detail(cdp, "2")
        observations["inline_escape_host"] = host_state(cdp, "2")
        page.keyboard.press("Tab")
        page.wait_for_timeout(320)

        # Hover out hides the floating detail.
        park_mouse(page)
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        assert visible_detail(cdp, "2"), "hover detail did not appear"
        park_mouse(page)
        page.wait_for_timeout(320)
        observations["after_leave"] = visible_detail(cdp, "2")

        # Keyboard focus opens the panel; leaving focus closes it.
        scroll_article(page, "2", (height - 144) / 2)
        focus_host_button(page, cdp, "2")
        focused = visible_detail(cdp, "2")
        focused_host = host_state(cdp, "2")
        observations["focused"] = focused
        observations["focused_host"] = focused_host
        capture(page, out, "focus_1280")
        page.keyboard.press("Escape")
        page.wait_for_timeout(220)
        observations["focus_escape"] = visible_detail(cdp, "2")
        page.keyboard.press("Tab")
        page.wait_for_timeout(320)
        observations["after_blur"] = visible_detail(cdp, "2")

        # Resize and scroll keep a focused detail aligned while it stays visible.
        focus_host_button(page, cdp, "2")
        scroll_article(page, "2", 240)
        page.set_viewport_size({"width": 360, "height": 520})
        page.wait_for_timeout(220)
        resized = visible_detail(cdp, "2")
        observations["resized"] = resized
        capture(page, out, "resize_360x520")
        page.set_viewport_size(VIEWPORT)
        focus_host_button(page, cdp, "2")
        scroll_article(page, "2", height - 80)
        page.wait_for_timeout(220)
        scrolled = visible_detail(cdp, "2")
        observations["scrolled"] = scrolled
        capture(page, out, "scroll_flip_1280")
        page.keyboard.press("Escape")
        park_mouse(page)

        # Both vertical sides too short: panel clamps inside the viewport and scrolls.
        page.set_viewport_size({"width": 360, "height": 120})
        scroll_article(page, "2", 0)
        focus_host_button(page, cdp, "2")
        short = visible_detail(cdp, "2")
        observations["short"] = short
        capture(page, out, "short_top_360x120")
        if short and short["kind"] == "floating":
            page.keyboard.press("End")
            page.wait_for_timeout(120)
            scrolled_short = shadow_eval(
                cdp,
                "[data-bv-detail-layer]",
                """function(){
                  const tip=this.querySelector('.bv-tip');
                  if(!tip) return null;
                  return {
                    scrollTop:tip.scrollTop,
                    maxScroll:tip.scrollHeight-tip.clientHeight,
                    clientHeight:tip.clientHeight,
                    scrollHeight:tip.scrollHeight,
                    scrollable:tip.classList.contains('scrollable'),
                  };
                }""",
            )
            observations["short_scroll"] = scrolled_short
            page.evaluate("window.dispatchEvent(new Event('resize'))")
            page.wait_for_timeout(220)
            observations["short_scroll_after"] = shadow_eval(
                cdp,
                "[data-bv-detail-layer]",
                """function(){
                  const tip=this.querySelector('.bv-tip');
                  if(!tip) return null;
                  return {
                    scrollTop:tip.scrollTop,
                    maxScroll:tip.scrollHeight-tip.clientHeight,
                    clientHeight:tip.clientHeight,
                    scrollHeight:tip.scrollHeight,
                    scrollable:tip.classList.contains('scrollable'),
                  };
                }""",
            )
            capture(page, out, "short_bottom_360x120")
        page.set_viewport_size(VIEWPORT)
        page.keyboard.press("Escape")
        park_mouse(page)

        # No safe readable space: hover stays closed rather than covering actions.
        # Clicking still expands the complete details in flow.
        page.set_viewport_size({"width": 360, "height": 120})
        page.evaluate(
            """() => {
              const article=document.querySelector('article[data-fixture-post="2"]');
              const text=article.querySelector('[data-testid=tweetText]');
              text.style.display='none';
              const host=document.querySelector('[data-bv-post="2"]').getBoundingClientRect();
              window.scrollBy(0,host.top-16);
            }"""
        )
        page.wait_for_timeout(160)
        hover_host(page, "2")
        observations["extreme_host"] = host_state(cdp, "2")
        observations["extreme_actions"] = action_box(page, "2")
        observations["extreme_hover"] = visible_detail(cdp, "2")
        page.locator('[data-bv-post="2"]').click(position={"x": 36, "y": 12})
        page.wait_for_timeout(260)
        observations["extreme_inline"] = visible_detail(cdp, "2")
        observations["extreme_inline_actions"] = action_box(page, "2")
        page.evaluate(
            """() => {
              document.querySelector('[data-bv-post="2"]')
                .scrollIntoView({block:'end', inline:'nearest'});
            }"""
        )
        page.wait_for_timeout(120)
        capture(page, out, "extreme_inline_360x120")
        shadow_eval(
            cdp,
            '[data-bv-post="2"]',
            "function(){this.querySelector('button').click(); return true}",
        )
        page.wait_for_timeout(220)
        page.evaluate(
            """() => {
              const text=document.querySelector('article[data-fixture-post="2"] [data-testid=tweetText]');
              text.style.display='';
            }"""
        )
        page.set_viewport_size(VIEWPORT)
        park_mouse(page)

        # Browser zoom equivalents on a 1280x800 window.
        zoom_observations = {}
        for percent in (80, 100, 125, 150):
            factor = percent / 100
            zoom_width = round(1280 / factor)
            zoom_height = round(800 / factor)
            cdp.send(
                "Emulation.setDeviceMetricsOverride",
                {
                    "width": zoom_width,
                    "height": zoom_height,
                    "deviceScaleFactor": factor,
                    "mobile": False,
                    "screenWidth": 1280,
                    "screenHeight": 800,
                },
            )
            page.wait_for_timeout(180)
            scroll_article(page, "2", (zoom_height - 144) / 2)
            hover_host(page, "2")
            zoom_state = visible_detail(cdp, "2")
            zoom_observations[str(percent)] = {
                "innerWidth": page.evaluate("innerWidth"),
                "innerHeight": page.evaluate("innerHeight"),
                "dpr": page.evaluate("devicePixelRatio"),
                "detail": zoom_state,
            }
            capture(page, out, f"zoom_{percent}")
            park_mouse(page)
        cdp.send("Emulation.clearDeviceMetricsOverride")
        observations["zoom"] = zoom_observations
        page.set_viewport_size(VIEWPORT)

        # Pinch zoom must fit inside the visible viewport, not the full layout viewport.
        cdp.send(
            "Emulation.setDeviceMetricsOverride",
            {
                "width": 800,
                "height": 600,
                "deviceScaleFactor": 1,
                "mobile": True,
                "screenWidth": 800,
                "screenHeight": 600,
            },
        )
        cdp.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 2})
        page.wait_for_timeout(240)
        scroll_article(page, "2", 180)
        focus_host_button(page, cdp, "2")
        pinch_view = page.evaluate(
            """() => ({
              left: visualViewport.offsetLeft,
              top: visualViewport.offsetTop,
              width: visualViewport.width,
              height: visualViewport.height,
              scale: visualViewport.scale,
            })"""
        )
        observations["pinch_zoom"] = {
            "viewport": pinch_view,
            "detail": visible_detail(cdp, "2"),
        }
        capture(page, out, "pinch_scale_2")
        cdp.send("Emulation.setPageScaleFactor", {"pageScaleFactor": 1})
        cdp.send("Emulation.clearDeviceMetricsOverride")
        page.set_viewport_size(VIEWPORT)
        page.wait_for_timeout(180)

        # Reduced motion disables the panel transition.
        page.emulate_media(reduced_motion="reduce")
        scroll_article(page, "2", (height - 144) / 2)
        hover_host(page, "2")
        reduced = visible_detail(cdp, "2")
        observations["reduced_motion"] = reduced
        capture(page, out, "reduced_motion")
        page.emulate_media(reduced_motion="no-preference")

        context.close()

    (out / "observations.json").write_text(
        json.dumps(observations, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    if phase == "before":
        top_detail = observations["top"]
        middle_detail = observations["middle"]
        narrow_detail = observations["narrow"]
        assert top_detail and top_detail["rect"]["top"] < 0, (
            f"expected top clipping before fix, got {top_detail}"
        )
        assert middle_detail and middle_detail["rect"]["bottom"] <= (
            middle_detail["host"]["button"]["top"] + 1
        ), f"expected upward default before fix, got {middle_detail}"
        assert narrow_detail and narrow_detail["rect"]["bottom"] <= (
            narrow_detail["host"]["button"]["top"] + 1
        ), (
            f"expected upward default on narrow viewport before fix, got {narrow_detail}"
        )
        print("overlay baseline defects reproduced")
        return

    width, height = VIEWPORT["width"], VIEWPORT["height"]
    for ident, label in (("1", "top"), ("2", "middle"), ("3", "bottom")):
        state = observations[label]
        anchor = state["host"]["button"]
        assert state and state["kind"] == "floating", f"{label}: no floating panel"
        assert within_viewport(state["rect"], width, height, 8), (
            f"{label}: panel outside viewport: {state['rect']}"
        )
        assert not intersects(state["rect"], anchor, 2), (
            f"{label}: panel overlaps its trigger: {state}"
        )
        assert not intersects(state["rect"], observations[f"{label}_actions"], 1), (
            f"{label}: panel overlaps native action buttons: {state}"
        )
        assert state["text"].strip(), f"{label}: empty detail text"
        assert_not_clipped(state, label)
        if label == "top":
            assert state["rect"]["top"] >= state["host"]["button"]["bottom"], (
                f"top: expected downward panel, got {state}"
            )
        elif label == "middle":
            assert state["rect"]["top"] >= state["host"]["button"]["bottom"], (
                f"middle: expected downward panel, got {state}"
            )
        elif label == "bottom":
            assert state["rect"]["bottom"] <= state["host"]["button"]["top"], (
                f"bottom: expected upward panel, got {state}"
            )

    assert observations["narrow"]["rect"]["left"] >= 0
    assert observations["narrow"]["rect"]["right"] <= 320
    assert_not_clipped(observations["narrow"], "narrow")
    assert not intersects(
        observations["narrow"]["rect"], observations["narrow_actions"], 1
    )
    assert observations["hover_escape"] is None, "Escape did not close hover detail"
    assert (
        observations["focus_after_hover_escape"]
        and observations["focus_after_hover_escape"]["kind"] == "floating"
    ), "Escape suppression leaked into another post's keyboard focus"
    assert observations["focus_after_hover_escape"]["host"]["focused"], (
        "third post button did not receive keyboard focus"
    )
    assert observations["after_leave"] is None, "hover panel stayed open after leaving"
    assert observations["focused"] and observations["focused"]["kind"] == "floating"
    assert_not_clipped(observations["focused"], "focused")
    assert observations["focused_host"]["button"]["outlineWidth"] != "0px"
    assert observations["focus_escape"] is None, "Escape did not close focused detail"
    assert observations["after_blur"] is None, "focus panel stayed open after blur"
    assert observations["collapsed"] is None, "clicked panel did not collapse"
    assert observations["collapsed_host"]["expanded"] == "false"
    assert observations["expanded_host"]["expanded"] == "true"
    assert observations["expanded"] and observations["expanded"]["kind"] == "inline"
    assert within_viewport(observations["expanded"]["rect"], width, height, 0)
    assert not intersects(
        observations["expanded"]["rect"], observations["expanded_actions"], 1
    )
    assert observations["inline_escape"] is None, "Escape did not close inline detail"
    assert observations["inline_escape_host"]["expanded"] == "false"

    assert observations["scrolled"] and observations["scrolled"]["kind"] == "floating"
    assert within_viewport(observations["scrolled"]["rect"], width, height, 8)
    assert_not_clipped(observations["scrolled"], "scrolled")
    assert observations["scrolled"]["placement"] == "top", (
        f"scroll flip did not move above: {observations['scrolled']}"
    )
    assert observations["resized"] and observations["resized"]["kind"] == "floating"
    assert within_viewport(observations["resized"]["rect"], 360, 520, 8)
    assert_not_clipped(observations["resized"], "resized")

    short = observations["short"]
    assert short and short["kind"] == "floating"
    assert within_viewport(short["rect"], 360, 120, 4), (
        f"short viewport panel clipped: {short['rect']}"
    )
    short_scroll = observations.get("short_scroll")
    assert short_scroll and short_scroll["scrollable"], (
        f"short viewport panel is not scrollable: {short_scroll}"
    )
    assert short_scroll["maxScroll"] > 0, (
        f"short viewport did not need scrolling: {short_scroll}"
    )
    assert short_scroll["scrollTop"] > 0, (
        f"keyboard did not scroll the short viewport panel: {short_scroll}"
    )
    short_scroll_after = observations.get("short_scroll_after")
    assert short_scroll_after and short_scroll_after["scrollable"], (
        f"short viewport panel lost scrolling after redraw: {short_scroll_after}"
    )
    assert abs(short_scroll_after["scrollTop"] - short_scroll["scrollTop"]) <= 1, (
        f"redraw reset detail scroll position: {short_scroll} -> {short_scroll_after}"
    )
    extreme_inline = observations["extreme_inline"]
    assert observations["extreme_hover"] is None, (
        f"unreadable floating panel should stay closed: {observations['extreme_hover']}"
    )
    assert extreme_inline and extreme_inline["kind"] == "inline", (
        f"extreme viewport did not fall back to inline details: {extreme_inline}"
    )
    assert extreme_inline["text"].strip(), "extreme inline detail is empty"
    assert extreme_inline["host"]["inlineOpen"] is True
    assert extreme_inline["rect"]["height"] > 10, (
        f"extreme inline detail is not readable: {extreme_inline}"
    )
    assert not intersects(
        extreme_inline["rect"], observations["extreme_inline_actions"], 1
    ), "extreme inline detail overlaps the action row"

    dark = observations["dark"]
    assert dark and dark["kind"] == "floating"
    assert not intersects(dark["rect"], observations["dark_actions"], 1)
    dark_bg = luminance(dark["rect"]["backgroundColor"])
    dark_fg = luminance(dark["rect"]["color"])
    assert dark_bg is not None and dark_bg < 0.18, f"dark panel bg too light: {dark}"
    assert dark_fg is not None and dark_fg > 0.55, f"dark panel text too dark: {dark}"
    assert_not_clipped(dark, "dark")

    dark_fallback = observations["dark_fallback"]
    assert dark_fallback and dark_fallback["kind"] == "floating"
    assert not intersects(
        dark_fallback["rect"], observations["dark_fallback_actions"], 1
    )
    fallback_bg = luminance(dark_fallback["rect"]["backgroundColor"])
    fallback_fg = luminance(dark_fallback["rect"]["color"])
    assert fallback_bg is not None and fallback_bg < 0.18, (
        f"dark fallback panel bg too light: {dark_fallback}"
    )
    assert fallback_fg is not None and fallback_fg > 0.55, (
        f"dark fallback panel text too dark: {dark_fallback}"
    )
    assert_not_clipped(dark_fallback, "dark fallback")

    light_bg = luminance(
        observations["middle"]["rect"]["backgroundColor"]
    )
    light_fg = luminance(observations["middle"]["rect"]["color"])
    assert light_bg is not None and light_bg > 0.75, (
        f"light panel bg too dark: {observations['middle']}"
    )
    assert light_fg is not None and light_fg < 0.35, (
        f"light panel text too light: {observations['middle']}"
    )

    for percent, item in observations["zoom"].items():
        detail = item["detail"]
        assert detail and detail["kind"] == "floating", (
            f"zoom {percent}: panel missing"
        )
        assert within_viewport(
            detail["rect"], item["innerWidth"], item["innerHeight"], 8
        ), f"zoom {percent}: clipped {detail['rect']} in {item}"
        assert_not_clipped(detail, f"zoom {percent}")

    pinch = observations["pinch_zoom"]
    pinch_view = pinch["viewport"]
    pinch_detail = pinch["detail"]
    assert pinch_detail and pinch_detail["kind"] == "floating", (
        f"pinch zoom: panel missing: {pinch}"
    )
    assert pinch_view["scale"] == 2, f"pinch zoom scale mismatch: {pinch_view}"
    assert pinch_view["left"] > 0 or pinch_view["top"] > 0, (
        f"pinch zoom test did not exercise a panned visual viewport: {pinch_view}"
    )
    pinch_rect = pinch_detail["rect"]
    assert pinch_rect["left"] >= pinch_view["left"] - 0.75, (
        f"pinch zoom: panel left outside visual viewport: {pinch}"
    )
    assert pinch_rect["right"] <= pinch_view["left"] + pinch_view["width"] + 0.75, (
        f"pinch zoom: panel right outside visual viewport: {pinch}"
    )
    assert pinch_rect["top"] >= pinch_view["top"] - 0.75, (
        f"pinch zoom: panel top outside visual viewport: {pinch}"
    )
    assert pinch_rect["bottom"] <= pinch_view["top"] + pinch_view["height"] + 0.75, (
        f"pinch zoom: panel bottom outside visual viewport: {pinch}"
    )
    assert_not_clipped(pinch_detail, "pinch zoom")

    reduced = observations["reduced_motion"]
    assert reduced and reduced["kind"] == "floating"
    assert_not_clipped(reduced, "reduced motion")
    assert reduced["rect"]["transitionDuration"] in ("0s", "0s, 0s", "0s, 0s, 0s"), (
        f"reduced motion still animates: {reduced['rect']['transitionDuration']}"
    )
    print("overlay regression passed")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("before", "after"), default="after")
    args = parser.parse_args()
    run(args.phase)


if __name__ == "__main__":
    main()
