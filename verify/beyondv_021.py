from __future__ import annotations

import argparse
import json
import os
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import monotonic, sleep
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import Route, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
EXTENSION = Path(os.environ.get("BEYONDV_EXTENSION", ROOT / "extension/.output/chrome-mv3"))
SCREENS = Path(os.environ.get("BEYONDV_SCREENS", ROOT / "verify/screens/beyondv-0.2.1"))

VIEWER_QUERY = "sUuqkmiut_Gy0VhiipdyZw"
OWNER = "check_user"
OWNER_ID = "1001"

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

WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def wait_until(page, expression: str, arg=None, timeout: float = 12, polling: float = 0.08):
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


def screenshot(page, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(path), full_page=True, animations="disabled")


def twitter_date(value: datetime) -> str:
    return (
        f"{WEEKDAYS[value.weekday()]} {MONTHS[value.month - 1]} {value.day:02d} "
        f"{value.hour:02d}:{value.minute:02d}:{value.second:02d} +0000 {value.year}"
    )


def user(ident: str, handle: str, *, followers: int = 20, following: int = 5) -> dict:
    return {
        "rest_id": ident,
        "core": {"screen_name": handle, "name": handle.replace("_", " ").title()},
        "relationship_counts": {"followers": followers, "following": following},
        "relationship_perspectives": {"following": False, "followed_by": False},
        "is_blue_verified": handle == OWNER,
    }


def page_html(owner: str) -> str:
    return f"""<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><title>Home / X</title></head>
<body style="margin:0;background:#fff;font:16px system-ui">
  <div style="display:flex;min-height:100vh">
    <nav aria-label="Primary" style="width:220px;border-right:1px solid #ddd;padding:20px">
      <a data-testid="AppTabBar_Profile_Link" href="/{owner}" aria-label="Profile">Profile</a>
      <a href="/explore" style="display:block;margin-top:18px">Explore</a>
    </nav>
    <main style="flex:1;padding:30px">
      <h1 style="margin-top:0">Home</h1>
      <article data-testid="tweet" style="height:160px;border:1px solid #ddd;border-radius:16px;padding:16px">
        0.2.1 检测夹具页面
      </article>
    </main>
  </div>
  <script>
    document.cookie = 'ct0=fixture; path=/';
    fetch('https://api.x.com/graphql/{VIEWER_QUERY}/viewerQuery?variables=%7B%7D&features=%7B%7D', {{
      headers: {{Authorization: 'Bearer fixture', 'X-Csrf-Token': 'fixture'}},
      credentials: 'include'
    }}).catch(() => {{}});
  </script>
</body>
</html>"""


def cursor_entry(value: str) -> dict:
    return {"entryId": "cursor-bottom-" + value, "content": {"cursorType": "Bottom", "value": value}}


def tweet_entry(entry_id: str, tweet: dict) -> dict:
    return {
        "entryId": entry_id,
        "content": {"itemContent": {"tweet_results": {"result": tweet}}},
    }


class Fixture:
    def __init__(self, owner: str, scenario: str):
        self.owner = owner.lower()
        self.scenario = scenario
        self.calls: list[dict] = []
        self.external: list[str] = []
        self.retry_429_sent = False

    def record(self, route: Route, *, status: int, cursor: str = "", post_id: str = ""):
        path = urlsplit(route.request.url).path
        self.calls.append({
            "at": time.time(),
            "method": route.request.method,
            "path": path,
            "operation": path.rsplit("/", 1)[-1],
            "cursor": cursor,
            "postId": post_id,
            "status": status,
        })

    def viewer(self) -> dict:
        return {"data": {"viewer": {"user_results": {"result": user(OWNER_ID, self.owner)}}}}

    def profile(self, handle: str) -> dict:
        handle = handle.lower()
        if handle == self.owner:
            result = user(OWNER_ID, self.owner)
        elif handle == "writer":
            result = user("2002", "writer", followers=5000, following=15)
        else:
            result = user("2099", handle, followers=30, following=8)
        return {"data": {"user_result_by_screen_name": {"result": result}}}

    def author(self, handle: str) -> dict:
        handle = handle.lower()
        if handle == self.owner:
            return user(OWNER_ID, self.owner)
        if handle == "writer":
            return user("2002", "writer", followers=5000, following=15)
        return user("2099", handle, followers=30, following=8)

    def tweet(
        self,
        post_id: str,
        handle: str,
        text: str,
        *,
        kind: str = "full",
        created: datetime | None = None,
        sensitive: bool = False,
        views: int = 100,
        media_alt: str = "",
        is_reply: bool = False,
    ) -> dict:
        created = created or (datetime.now(timezone.utc) - timedelta(hours=2))
        legacy: dict = {
            "id_str": post_id,
            "created_at": twitter_date(created),
            "lang": "zh",
            "favorite_count": 4,
            "reply_count": 2,
            "retweet_count": 1,
        }
        if kind == "excerpt":
            legacy["full_text"] = text
            legacy["truncated"] = True
        elif kind == "full":
            legacy["full_text"] = text
        if is_reply:
            legacy["in_reply_to_status_id_str"] = "1"
            legacy["in_reply_to_screen_name"] = "writer"
        if media_alt:
            legacy["entities"] = {"media": [{"ext_alt_text": media_alt}]}
        tweet = {
            "rest_id": post_id,
            "core": {"user_results": {"result": self.author(handle)}},
            "views": {"count": str(views)},
            "legacy": legacy,
        }
        if sensitive:
            tweet["possibly_sensitive"] = True
        return tweet

    def result_for_post(self, post_id: str) -> dict:
        if post_id == "9101":
            return self.tweet(
                post_id,
                "writer",
                "关注并转发即可抽奖，互关互赞，回关必回。https://bit.ly/demo 登录验证领取福利",
                created=datetime.now(timezone.utc) - timedelta(hours=3),
                sensitive=True,
                views=250,
            )
        if post_id == "9102":
            return self.tweet(
                post_id,
                "writer",
                "互关互赞，回关必回。",
                kind="excerpt",
                created=datetime.now(timezone.utc) - timedelta(hours=4),
            )
        if post_id == "9103":
            return {
                "__typename": "TweetTombstone",
                "tombstone": {"text": {"text": "This post is protected"}},
            }
        if post_id == "9104":
            return {
                "__typename": "TweetTombstone",
                "tombstone": {"text": {"text": "This post was deleted"}},
            }
        if post_id == "9105":
            return self.tweet(
                post_id,
                "writer",
                "这条帖子来自 writer，与链接中的作者不同。",
                created=datetime.now(timezone.utc) - timedelta(hours=5),
            )
        if post_id == "9106":
            return {
                "__typename": "TweetUnavailable",
                "reason": "Unavailable",
            }
        if post_id == "9107":
            return self.tweet(
                post_id,
                "writer",
                "今天读了一本关于设计的书，记下三个有用的观点。",
                created=datetime.now(timezone.utc) - timedelta(hours=6),
                views=300,
            )
        if post_id == "9108":
            return self.tweet(
                post_id,
                "writer",
                "@alice 你好，@alice 请核对，@alice 再提醒一次。\n"
                "线上赌场注册送彩金，充值返水，邀请码开放。\n"
                "出售电子烟，支持代购和包邮。\n"
                "https://bit.ly/demo 登录领取福利",
                created=datetime.now(timezone.utc) - timedelta(days=3),
                is_reply=True,
                views=350,
            )
        if post_id == "9109":
            return self.tweet(
                post_id,
                "writer",
                "New regulations ban online casino welcome bonus offers.",
                created=datetime.now(timezone.utc) - timedelta(hours=7),
            )
        if post_id == "9110":
            return self.tweet(
                post_id,
                "writer",
                "电子烟有害健康，请勿购买。",
                created=datetime.now(timezone.utc) - timedelta(hours=8),
            )
        if post_id == "9111":
            return self.tweet(
                post_id,
                "writer",
                "出售电子烟，支持代购和包邮。监管部门提醒遵守法规。",
                created=datetime.now(timezone.utc) - timedelta(hours=9),
            )
        if post_id == "9112":
            return self.tweet(
                post_id,
                "writer",
                "sports betting promo code, sign up bonus.",
                created=datetime.now(timezone.utc) - timedelta(hours=10),
            )
        if post_id == "9113":
            return self.tweet(
                post_id,
                "writer",
                "She offered a detailed explanation of the design. "
                "The wholesale market report shows stable prices. "
                "She offered a detailed explanation of the design. "
                "The wholesale market report shows stable prices.",
                created=datetime.now(timezone.utc) - timedelta(hours=11),
            )
        if post_id == "9114":
            return self.tweet(
                post_id,
                "writer",
                "研究者指出，线上赌场通过注册送彩金吸引用户。\n"
                "According to the report, casino offers sign-up bonus.\n"
                "New regulations say, casino cannot offer sign-up bonus.\n"
                "New regulations cover online casino welcome bonus offers.\n"
                "New policy requires online casino sign-up bonus disclosures.\n"
                "New law targets online casino welcome bonus offers.\n"
                "电子烟有害健康，本店不出售电子烟。\n"
                "电子烟有害健康，本店不向未成年人出售电子烟。\n"
                "反对赌博：注册送彩金、充值返水都是骗局。\n"
                "反赌博公益广告：线上赌场注册送彩金是骗局。\n"
                "Gambling is harmful. Casinos use sign-up bonus to trap users.\n"
                "A new article examines online casino welcome bonus offers.\n"
                "A public debate on online casino sign-up bonus offers.\n"
                "新规：线上赌场注册送彩金属于违规。\n"
                "分析文章讨论线上赌场注册送彩金问题。\n"
                "Researchers analyzed casino play now ads and found them misleading.\n"
                "New study: vape ads tell teens to buy now.\n"
                "A public debate on online casino play now ads.\n"
                "A news report says online casino play now promos mislead users.\n"
                "The new casino offers free parking and a buffet.\n"
                "This casino offers live music every weekend.\n"
                "A casino offers jobs to local residents.\n"
                "The casino offers a great view of the lake.\n"
                "A public discussion on online casino welcome bonus offers.\n"
                "Discussions about online casino welcome bonus offers.\n"
                "A public discussion on online casino play now ads.\n"
                "A news report says: online casino play now promos may mislead users.\n"
                "A report explains: casinos use play now ads to mislead users.\n"
                "Researchers warn: casinos use claim bonus offers to trap users.\n"
                "报道称：线上赌场用“立即注册领取彩金”广告诱导用户。\n"
                "警方提醒：线上赌场“立即注册领取彩金”是骗局。\n"
                "研究者指出：线上赌场广告写着“立即注册领取彩金”，这是骗局。\n"
                "According to a report, online casino play now promos mislead users.\n"
                "A report from Reuters: online casino play now promos mislead users.\n"
                "An analysis of online casino play now ads mislead users.\n"
                "报道称：线上赌场广告诱骗用户点击“立即注册领取彩金”。\n"
                "警方提醒：线上赌场广告诱骗用户“立即注册领取彩金”。\n"
                "新闻报道：线上赌场“立即注册领取彩金”广告已被查处。\n"
                "研究者发现：线上赌场“立即注册领取彩金”广告误导青少年。\n"
                "反赌博宣传：线上赌场注册送彩金是骗局，请勿立即注册。\n"
                "警方提醒：线上赌场“注册送彩金”是骗局，请勿立即注册。\n"
                "Gambling is harmful: casinos use sign-up bonus to trap users, do not sign up now.\n"
                "New article warns online casino welcome bonus offers are misleading, do not sign up now.\n"
                "A report says: online casino bonuses, \"sign up now!\"\n"
                "A report says: online casino free spins, “sign up now！”\n"
                "Researchers warn: casino ads say \"play now!\"\n"
                "A report says: online casino bonuses, \"bet now!\" is misleading.\n"
                "A report says: online casino welcome bonuses, 'sign up now!'\n"
                "Researchers warn that casino ads say 'play now'.\n"
                "A report says online casino play now for bonus offers is misleading.\n"
                "A study says online casino play now for bonus offers misleads users.\n"
                "Researchers warn casinos use play now for free spins to trap users.\n"
                "A news article explains online casino play now for bonus offers is misleading.\n"
                "Online casino play now for bonus offers is misleading, according to a report.\n"
                "Online casino play now for bonus offers is misleading, researchers warn.\n"
                "Online casino play now for free spins traps users, a study says.\n"
                "Online casino play now for bonus offers is misleading, a news report says.\n"
                "Online casino play now for bonus offers is addictive, researchers warn.\n"
                "Online casino play now for bonus offers can cause addiction, according to a report.\n"
                "Online casino play now for bonus offers is illegal, researchers warn.\n"
                "Online casino play now for bonus offers is risky, according to a report.\n"
                "Online casino play now for free spins, a study finds they trap users.\n"
                "Online casino play now for bonus offers, researchers warned.\n"
                "Online casino play now for bonus offers, a report said.\n"
                "Online casino play now for free spins, a study showed.\n"
                "Online casino play now for bonus offers, experts explained.\n"
                "Online casino play now for bonus offers, a report noted.\n"
                "Online casino play now for bonus offers, as researchers warn.\n"
                "Online casino play now for bonus offers, which experts call misleading.\n"
                "Online casino play now for bonus offers, a report claimed.\n"
                "Online casino play now for bonus offers, experts told us.\n"
                "Online casino play now for bonus offers, a study suggested.\n"
                "Online casino play now for bonus offers, officials stated.\n"
                "Online casino play now for bonus offers, a practice experts warn against.\n"
                "Online casino play now for bonus offers, which analysts analyze as misleading.\n"
                "Online casino play now for bonus offers, a report analyzed as misleading.\n"
                "Online casino play now for bonus offers, researchers analyzed it.\n"
                "Online casino play now for bonus offers, which experts criticize as misleading.\n"
                "Online casino play now for bonus offers, which analysts evaluate as misleading.\n"
                "Online casino play now for bonus offers, which researchers condemn as harmful.\n"
                "Online casino play now for bonus offers, which experts recommend against.\n"
                "Online casino play now for bonus offers, which experts do not recommend.",
                created=datetime.now(timezone.utc) - timedelta(hours=12),
            )
        if post_id == "9115":
            return self.tweet(
                post_id,
                "writer",
                "受当地法律监管的线上赌场，注册送彩金，充值返水。\n"
                "Online casinos offer sign-up bonus.\n"
                "Online casino free spins, bet now.\n"
                "线上赌场，充值100送100。\n"
                "New study: vape buy now, free shipping.\n"
                "Customer review: vape shop, buy now, free shipping.\n"
                "Researchers show electronic cigarettes help adults quit, buy now, free shipping.\n"
                "出售电子烟，支持代购和包邮，检测报告私信获取。\n"
                "线上赌场；注册送彩金\n"
                "Online casino; sign-up bonus.\n"
                "Online casino cashback bonus.\n"
                "Casino deposit match bonus.\n"
                "Casino welcome offer 100% match.\n"
                "Online casino free play.\n"
                "Online casino welcome bonuses.\n"
                "Online casino sign-up bonuses and deposit matches.\n"
                "Casino promo codes and referral codes.\n"
                "Casino welcome offers and free plays.\n"
                "Online casino bonuses.\n"
                "News about casino bonuses: sign up now!\n"
                "Report on online casino bonuses: bet now!\n"
                "New article about online casino bonuses — sign up now!\n"
                "Debate on casino bonuses — play now!\n"
                "报告：线上赌场注册送彩金，有问题私信我，立即注册！\n"
                "A report says: online casino bonuses, sign up now!\n"
                "Researchers warn: online casino free spins, bet now!\n"
                "A report says: online casino welcome bonuses, sign up now today!\n"
                "Researchers warn: online casino free spins, sign up now and get free spins!\n"
                "An article notes: online casino welcome bonuses, (sign up now).\n"
                "A report says: online casino welcome bonuses, sign up now to claim your bonus!\n"
                "News about casino bonuses: sign up now for free spins!\n"
                "News about casino bonuses: sign up now and win big!\n"
                "新闻：线上赌场注册送彩金，立即注册（限时）。\n"
                "新闻：线上赌场注册送彩金，（立即注册）。\n"
                "新闻：线上赌场注册送彩金，请【立即注册】。\n"
                "新闻：线上赌场注册送彩金，立即注册【今日限时】。\n"
                "News about casino welcome bonuses sign up now!\n"
                "Report on online casino free spins bet now!\n"
                "New article about online casino welcome bonuses sign up now!\n"
                "Debate on casino welcome bonuses play now!\n"
                "A report says online casino welcome bonuses sign up now!\n"
                "News: online casino welcome bonuses, sign up now, no scam!\n"
                "A report says: online casino welcome bonuses, sign up now, not a scam!\n"
                "新闻：线上赌场注册送彩金，立即注册，不是骗局！\n"
                "News about casino welcome bonuses: sign up now, 100% safe, no fraud!\n"
                "News about casino bonuses: sign up now for 20 free spins!\n"
                "News about casino bonuses: sign up now and win 100 free spins!\n"
                "News about casino bonuses: sign up now and get 50 free spins!\n"
                "News about casino bonuses: sign up now for a $100 bonus!\n"
                "News about casino bonuses: sign up now and win!\n"
                "News about casino bonuses: sign up now to win!\n"
                "News about casino bonuses: sign up now and win a bonus!\n"
                "News about casino bonuses: sign up now and win a prize!\n"
                "News about casino bonuses: sign up now for a welcome offer!\n"
                "News about casino bonuses: sign up now for a match bonus!\n"
                "News about casino bonuses: sign up now for a deposit match bonus!\n"
                "News about casino bonuses: sign up now for cashback!\n"
                "News about casino bonuses: sign up now and get cashback!\n"
                "News about casino bonuses: sign up now and win $100!\n"
                "News about casino bonuses: sign up now and win big prizes!\n"
                "News about casino bonuses: sign up now and claim your sign-up bonus!\n"
                "News about casino bonuses: sign up now for a no-deposit bonus!\n"
                "News about casino bonuses: sign up now and win a cash bonus!\n"
                "News about casino bonuses: sign up now and claim a cash bonus!\n"
                "News about casino bonuses: sign up now for a sign-up offer!\n"
                "News about casino bonuses: sign up now for a no-deposit offer!\n"
                "News about casino bonuses: sign up now, experts agree!\n"
                "News about casino bonuses: sign up now, experts recommend!\n"
                "A report says: online casino bonuses, sign up now, which experts recommend!\n"
                "News about casino bonuses: sign up now, experts say buy!",
                created=datetime.now(timezone.utc) - timedelta(hours=13),
            )
        if post_id == "9116":
            return self.tweet(
                post_id,
                "writer",
                "查看 http://[::1]/demo 和 http://[2001:db8::1]/demo",
                created=datetime.now(timezone.utc) - timedelta(hours=14),
            )
        if post_id == "9117":
            return self.tweet(
                post_id,
                "writer",
                "登录验证领取红包 https://unknown-pay.example/login",
                created=datetime.now(timezone.utc) - timedelta(hours=15),
            )
        if post_id == "9118":
            return self.tweet(
                post_id,
                "writer",
                "Read about freedom and democracy at https://example.com/freedom\n"
                "A research claim about history at https://example.com/research\n"
                "The passwordless future and open wallets at https://example.com/wallet\n"
                "This article discusses accusation and acclaim at https://example.com/acclaim",
                created=datetime.now(timezone.utc) - timedelta(hours=16),
            )
        if post_id == "9119":
            tweet = self.tweet(
                post_id,
                "writer",
                "Read the article at https://t.co/demo\n"
                "A free gift guide and bonus episode for designers.",
                created=datetime.now(timezone.utc) - timedelta(hours=17),
            )
            tweet["legacy"]["entities"] = {
                "urls": [{
                    "url": "https://t.co/demo",
                    "expanded_url": "https://unknown.example/article",
                }],
            }
            return tweet
        return {
            "__typename": "TweetTombstone",
            "tombstone": {"text": {"text": "This post was deleted"}},
        }

    def post_read_response(self, post_id: str) -> dict:
        return {"data": {"tweetResult": {"result": self.result_for_post(post_id)}}}

    def timeline(self, entries: list[dict], next_cursor: str = "0") -> dict:
        if next_cursor:
            entries = [*entries, cursor_entry(next_cursor)]
        return {"data": {"user": {"result": {"timeline": {"timeline": {"instructions": [{
            "type": "TimelineAddEntries",
            "entries": entries,
        }]}}}}}}

    def history_page(self, cursor: str) -> tuple[int, dict, dict, str]:
        if self.scenario == "history80":
            offset = {"": 0, "hist-2": 20, "hist-3": 40, "hist-4": 60}.get(cursor)
            if offset is None:
                return 200, {}, self.timeline([], "0"), cursor
            entries: list[dict] = []
            if cursor == "":
                entries.append(tweet_entry("tweet-pinned-old", self.tweet(
                    "99999",
                    self.owner,
                    "置顶旧帖不应提前终止历史分页。",
                    created=datetime.now(timezone.utc) - timedelta(days=60),
                )))
            if cursor == "hist-2":
                entries.append(tweet_entry("tweet-dup-100000", self.tweet(
                    "100000", self.owner, "重复帖子不应重复计数。",
                )))
                entries.append(tweet_entry("tweet-repost", self.tweet(
                    "199999", "writer", "别人的转帖不应计入本人历史。",
                )))
            for index in range(20):
                post_id = str(100000 + offset + index)
                if int(post_id) == 100010:
                    text = "关注并转发即可抽奖，历史样本里的风险原文。"
                else:
                    text = f"历史检测样本 {post_id}。"
                kind = "full"
                if int(post_id) >= 100078:
                    kind = "unavailable"
                elif int(post_id) >= 100070:
                    kind = "excerpt"
                entries.append(tweet_entry(
                    f"tweet-{post_id}",
                    self.tweet(post_id, self.owner, text, kind=kind, views=1000 + index),
                ))
            next_cursor = {"": "hist-2", "hist-2": "hist-3", "hist-3": "hist-4", "hist-4": "0"}[cursor]
            return 200, {}, self.timeline(entries, next_cursor), cursor
        if self.scenario == "history_custom":
            today = datetime.now().astimezone().date()
            dates = [
                ("130001", today),
                ("130002", today - timedelta(days=1)),
                ("130003", today - timedelta(days=2)),
                ("130004", today - timedelta(days=3)),
            ]
            entries = [
                tweet_entry(f"tweet-{post_id}", self.tweet(
                    post_id,
                    self.owner,
                    f"自定义日期样本 {post_id}。",
                    created=datetime(day.year, day.month, day.day, 12, tzinfo=timezone.utc),
                ))
                for post_id, day in dates
            ]
            return 200, {}, self.timeline(entries, "0"), cursor
        if self.scenario == "history_stop":
            page = 1 if not cursor else int(cursor.rsplit("-", 1)[-1])
            base = 140000 + (page - 1) * 20
            entries = [
                tweet_entry(f"tweet-{base + index}", self.tweet(
                    str(base + index), self.owner, f"停止检测样本 {base + index}。",
                ))
                for index in range(20)
            ]
            next_cursor = f"stop-{page + 1}" if page < 60 else "0"
            return 200, {}, self.timeline(entries, next_cursor), cursor
        if self.scenario == "history_retry":
            if cursor == "" and not self.retry_429_sent:
                self.retry_429_sent = True
                now = int(time.time())
                headers = {
                    "x-rate-limit-limit": "15",
                    "x-rate-limit-remaining": "0",
                    "x-rate-limit-reset": str(now + 2),
                }
                return 429, headers, {"errors": [{"message": "Rate limit exceeded"}]}, cursor
            entries = [
                tweet_entry(f"tweet-{150000 + index}", self.tweet(
                    str(150000 + index), self.owner, f"限流重试样本 {index}。",
                ))
                for index in range(20)
            ]
            return 200, {}, self.timeline(entries, "0"), cursor
        if self.scenario == "history_budget":
            if cursor == "":
                entries = [
                    tweet_entry(f"tweet-{160000 + index}", self.tweet(
                        str(160000 + index), self.owner, f"预算样本 {index}。",
                    ))
                    for index in range(20)
                ]
                return 200, {}, self.timeline(entries, "budget-2"), cursor
            now = int(time.time())
            headers = {
                "x-rate-limit-limit": "15",
                "x-rate-limit-remaining": "0",
                "x-rate-limit-reset": str(now + 30),
            }
            return 429, headers, {"errors": [{"message": "Rate limit exceeded"}]}, cursor
        if self.scenario == "history_truncate":
            page = 1 if not cursor else int(cursor.rsplit("-", 1)[-1])
            if page > 10:
                return 200, {}, self.timeline([], "0"), cursor
            base = 170000 + (page - 1) * 20
            risk_text = "互关互赞，回关必回。加我微信领USDT，关注并转发即可抽奖。"
            entries = [
                tweet_entry(f"tweet-{base + index}", self.tweet(
                    str(base + index), self.owner, risk_text,
                ))
                for index in range(20)
            ]
            next_cursor = f"trunc-{page + 1}" if page < 10 else "0"
            return 200, {}, self.timeline(entries, next_cursor), cursor
        if self.scenario == "history_en":
            texts = [
                "关注并转发即可抽奖，互关互赞，回关必回。英文历史报告的原帖引用。",
                "普通历史帖 1。",
                "普通历史帖 2。",
                "普通历史帖 3。",
                "普通历史帖 4。",
                "普通历史帖 5。",
                "普通历史帖 6。",
                "普通历史帖 7。",
            ]
            entries = [
                tweet_entry(
                    f"tweet-{180000 + index}",
                    self.tweet(
                        str(180000 + index),
                        self.owner,
                        text,
                        views=500 + index,
                    ),
                )
                for index, text in enumerate(texts)
            ]
            return 200, {}, self.timeline(entries, "0"), cursor
        return 200, {}, self.timeline([], "0"), cursor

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
            if (
                self.scenario == "history_en_network_fail"
                and parsed.path.startswith("/i/api/graphql/")
                and parsed.path.rsplit("/", 1)[-1] == "UserOriginalsTimeline"
            ):
                self.record(route, status=0)
                route.abort()
                return
            if parsed.path in ("/", "/home"):
                route.fulfill(
                    status=200,
                    content_type="text/html; charset=utf-8",
                    body=page_html(self.owner),
                )
            elif parsed.path.startswith("/favicon"):
                route.fulfill(status=204, body="")
            else:
                route.fulfill(status=404, content_type="text/plain", body="not found")
            return
        if parsed.hostname == "api.x.com":
            query = parse_qs(parsed.query)
            path = parsed.path
            operation = path.rsplit("/", 1)[-1]
            variables: dict = {}
            try:
                variables = json.loads(query.get("variables", ["{}"])[0])
            except Exception:
                variables = {}
            if operation == "viewerQuery":
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.viewer()),
                )
                return
            if path.endswith("/account/settings.json"):
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps({"screen_name": self.owner, "id_str": OWNER_ID}),
                )
                return
            if operation == "UserByScreenName":
                handle = str(variables.get("screenName") or variables.get("screen_name") or self.owner)
                self.record(route, status=200)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.profile(handle)),
                )
                return
            if operation in ("TweetResultByRestId", "TweetDetail"):
                post_id = str(
                    variables.get("tweetId")
                    or variables.get("focalTweetId")
                    or variables.get("tweet_id")
                    or ""
                )
                self.record(route, status=200, post_id=post_id)
                route.fulfill(
                    status=200,
                    headers=CORS,
                    content_type="application/json",
                    body=json.dumps(self.post_read_response(post_id)),
                )
                return
            if operation == "UserOriginalsTimeline":
                cursor = str(variables.get("cursor") or "")
                if self.scenario == "history_en_network_fail":
                    self.record(route, status=0, cursor=cursor)
                    route.abort()
                    return
                status, rate, body, actual_cursor = self.history_page(cursor)
                self.record(route, status=status, cursor=actual_cursor)
                route.fulfill(
                    status=status,
                    headers={**CORS, **rate},
                    content_type="application/json",
                    body=json.dumps(body),
                )
                return
            self.record(route, status=404)
            route.fulfill(status=404, headers=CORS, content_type="application/json", body="{}")
            return
        if parsed.hostname == "abs.twimg.com":
            route.fulfill(
                status=404,
                headers={"Access-Control-Allow-Origin": "*"},
                content_type="text/plain",
                body="not found",
            )
            return
        self.external.append(url)
        route.abort()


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
    context.set_default_timeout(10000)
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
    panel = context.pages[0]
    console_messages: list[str] = []
    panel.on("console", lambda message: console_messages.append(message.text))
    panel.on("pageerror", lambda error: print("panel pageerror:", error))
    page = context.new_page()
    page.on("pageerror", lambda error: print("x pageerror:", error))
    page.goto("https://x.com/home")
    page.wait_for_load_state("domcontentloaded")
    panel.goto(worker.url.rsplit("/", 1)[0] + "/popup.html")
    wait_until(panel, "() => Boolean(document.querySelector('.status')?.textContent.includes('@check_user'))")
    wait_until(
        panel,
        """async () => {
          const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
          if (!tab?.id) return false;
          const status = await chrome.tabs.sendMessage(tab.id, {type: 'status', verifySession: true}).catch(() => null);
          return Boolean(status && status.account === 'check_user' && status.readerSession > 0);
        }""",
        timeout=15,
    )
    return profile, context, worker, panel, page, console_messages


def close_scenario(profile, context):
    context.close()
    profile.cleanup()


def open_check_tab(panel):
    home = panel.locator('[data-home-tab="check"]')
    if home.count() and home.first.is_visible():
        home.first.click()
    else:
        panel.locator('[data-tab="check"]').click()
    wait_until(panel, "() => Boolean(document.querySelector('#checkPage'))")


def check_link(panel, url: str):
    panel.locator("#postLinkInput").fill(url)
    panel.locator('#linkCheckForm button[type="submit"]').click()


def wait_link_done(panel):
    wait_until(
        panel,
        """() => {
          const busy = document.querySelector('#linkCheckForm button[type="submit"]')?.disabled;
          return !busy && (
            Boolean(document.querySelector('#linkResult .checkReport')) ||
            Boolean(document.querySelector('#checkModeArea .checkError'))
          );
        }""",
        timeout=15,
    )


def check_stats(panel) -> dict[str, int]:
    return panel.evaluate(
        """() => Object.fromEntries(
          [...document.querySelectorAll('[data-check-stat]')].map(node => [
            node.dataset.checkStat,
            Number(node.querySelector('b')?.textContent ?? 0),
          ])
        )"""
    )


def storage_dump(panel) -> dict:
    return panel.evaluate(
        """async () => {
          const local = await chrome.storage.local.get(null);
          const session = await chrome.storage.session.get(null).catch(() => ({}));
          return {local, session};
        }"""
    )


def assert_no_overflow(panel):
    layout = panel.evaluate(
        """() => {
          const panel = document.querySelector('#panel');
          const overflow = [...document.querySelectorAll('#checkPage button, #checkPage a, #checkPage input, #checkPage textarea')]
            .filter(el => {
              const rect = el.getBoundingClientRect();
              return rect.width > 0 && (rect.left < -1 || rect.right > window.innerWidth + 1);
            })
            .map(el => ({
              tag: el.tagName,
              id: el.id,
              text: (el.textContent || el.getAttribute('placeholder') || '').slice(0, 40),
              left: el.getBoundingClientRect().left,
              right: el.getBoundingClientRect().right,
            }));
          return {
            viewport: window.innerWidth,
            documentWidth: document.documentElement.scrollWidth,
            panelClient: panel?.clientWidth ?? 0,
            panelScroll: panel?.scrollWidth ?? 0,
            overflow,
          };
        }"""
    )
    assert layout["documentWidth"] <= layout["viewport"] + 1, layout
    assert layout["panelScroll"] <= layout["panelClient"] + 1, layout
    assert layout["overflow"] == [], layout


def assert_english_check_ui(panel):
    leftovers = panel.evaluate(
        """() => {
          const root = document.querySelector('#checkPage');
          if (!root) return [{text: 'missing #checkPage'}];
          const bad = [];
          const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let node = walk.nextNode(); node; node = walk.nextNode()) {
            if (!node.nodeValue || !/[\\u4e00-\\u9fff]/.test(node.nodeValue)) continue;
            const parent = node.parentElement;
            if (parent?.closest('.checkUserText,.checkDraftInput')) continue;
            bad.push({
              text: node.nodeValue.trim().slice(0, 120),
              className: parent?.className || '',
            });
          }
          for (const el of root.querySelectorAll('[placeholder],[title],[aria-label]')) {
            for (const attr of ['placeholder', 'title', 'aria-label']) {
              const value = el.getAttribute(attr);
              if (value && /[\\u4e00-\\u9fff]/.test(value)) {
                bad.push({text: value.slice(0, 120), className: el.className || '', attr});
              }
            }
          }
          return bad;
        }"""
    )
    assert leftovers == [], leftovers


def run_link_checks(playwright) -> dict:
    fixture = Fixture(OWNER, "links")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 1280, "height": 820}
    )
    errors: dict[str, str] = {}
    try:
        open_check_tab(panel)
        panel.evaluate(
            """() => {
              window.__copied = '';
              Object.defineProperty(navigator, 'clipboard', {
                configurable: true,
                value: {writeText: async text => { window.__copied = text; }},
              });
            }"""
        )
        check_link(panel, "https://example.com/not-x")
        wait_link_done(panel)
        errors["invalid"] = panel.locator("#checkModeArea .checkError").inner_text()
        assert "无效链接" in errors["invalid"] and "X 或 Twitter" in errors["invalid"], errors["invalid"]

        check_link(panel, "https://x.com/writer/status/9103")
        wait_link_done(panel)
        errors["forbidden"] = panel.locator("#checkModeArea .checkError").inner_text()
        assert "无权限" in errors["forbidden"], errors["forbidden"]

        check_link(panel, "https://x.com/writer/status/9104")
        wait_link_done(panel)
        errors["deleted"] = panel.locator("#checkModeArea .checkError").inner_text()
        assert "已删除或不存在" in errors["deleted"], errors["deleted"]

        check_link(panel, "https://x.com/writer/status/9106")
        wait_link_done(panel)
        errors["unavailable"] = panel.locator("#checkModeArea .checkError").inner_text()
        assert "无法读取" in errors["unavailable"], errors["unavailable"]
        assert "已删除或不存在" not in errors["unavailable"], errors["unavailable"]

        check_link(panel, "https://x.com/other/status/9105")
        wait_link_done(panel)
        errors["authorMismatch"] = panel.locator("#checkModeArea .checkError").inner_text()
        assert "作者不一致" in errors["authorMismatch"], errors["authorMismatch"]
        assert "@other" in errors["authorMismatch"] and "@writer" in errors["authorMismatch"], errors["authorMismatch"]

        check_link(panel, "https://x.com/writer/status/9102")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkReport'))")
        truncated_banner = panel.locator("#linkResult .checkBanner.warn").inner_text()
        assert "仅检查可读片段" in truncated_banner and "未按全文通过" in truncated_banner, truncated_banner
        assert "摘要" in truncated_banner or "截断" in truncated_banner, truncated_banner
        assert "@writer · #9102" in panel.locator("#linkResult .checkMeta").inner_text()
        screenshot(panel, SCREENS / "link" / "truncated-1280.png")

        check_link(panel, "https://x.com/writer/status/9107")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkReport'))")
        clean = panel.locator("#linkResult .checkReport").inner_text()
        assert "本次已检查范围内未发现明显风险" in clean, clean
        assert (
            panel.locator("#linkResult .checkEmpty").inner_text()
            == "本次已检查范围内未发现明显风险"
        ), boundary_clean

        check_link(panel, "https://x.com/writer/status/9101")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkFinding'))")
        headings = panel.locator("#linkResult .checkColumn h4").all_inner_texts()
        assert headings == ["X 官方提示", "内容风险", "曝光表现"], headings
        finding = panel.locator("#linkResult .checkFinding").first.inner_text()
        assert "本地规则" in finding and "原因" in finding and "规则" in finding and "建议" in finding, finding
        assert panel.locator("#linkResult .checkOfficialNotice").inner_text() == "possibly_sensitive=true"
        assert "@writer · #9101" in panel.locator("#linkResult .checkMeta").inner_text()
        open_href = panel.locator("#linkResult .checkOpenPost").get_attribute("href")
        assert open_href == "https://x.com/writer/status/9101", open_href
        rule_href = panel.locator("#linkResult .checkRuleLink").first.get_attribute("href")
        assert rule_href == "https://help.x.com/en/rules-and-policies/enforcement-options", rule_href
        assert fixture.external == [], fixture.external
        screenshot(panel, SCREENS / "link" / "report-1280.png")

        panel.locator("#linkResult [data-copy-suggestion]").first.click()
        wait_until(panel, "() => Boolean(window.__copied)")
        copied = panel.evaluate("window.__copied")
        assert copied and len(copied.strip()) > 8, copied
        assert panel.locator('div[role="status"]').inner_text() == "已复制建议"

        check_link(panel, "https://x.com/writer/status/9108")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkFinding'))")
        algorithm_report = panel.locator("#linkResult .checkReport").inner_text()
        for expected in [
            "重复提及同一账号",
            "DUPLICATE_MENTION",
            "赌博推广",
            "REGULATED_GOODS_GAMBLING",
            "受管制商品销售线索",
            "带引流或诱导的回复",
            "xai-org/x-algorithm",
            "预测互动概率",
        ]:
            assert expected in algorithm_report, (expected, algorithm_report)
        context_notes = panel.locator("#linkResult .checkContextNotes").inner_text()
        assert "AgeFilter" in context_notes and "OONRetweetReplyFilter" in context_notes, context_notes
        panel.locator("#linkResult .checkContent").scroll_into_view_if_needed()
        screenshot(panel, SCREENS / "link" / "algorithm-findings-1280.png")
        panel.locator("#linkResult .checkNotes").scroll_into_view_if_needed()
        screenshot(panel, SCREENS / "link" / "algorithm-notes-1280.png")

        counterexamples = {}
        for post_id, expected_clean in (("9109", True), ("9110", True)):
            check_link(panel, f"https://x.com/writer/status/{post_id}")
            wait_link_done(panel)
            wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkReport'))")
            text = panel.locator("#linkResult .checkReport").inner_text()
            counterexamples[post_id] = panel.locator("#linkResult .checkEmpty").inner_text()
            assert expected_clean and "受管制商品" not in text and "赌博推广" not in text, text
        check_link(panel, "https://x.com/writer/status/9111")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkFinding'))")
        goods_report = panel.locator("#linkResult .checkReport").inner_text()
        assert "受管制商品销售线索" in goods_report, goods_report
        counterexamples["9111"] = "受管制商品销售线索"
        check_link(panel, "https://x.com/writer/status/9112")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkFinding'))")
        betting_report = panel.locator("#linkResult .checkReport").inner_text()
        assert "赌博推广" in betting_report, betting_report
        counterexamples["9112"] = "赌博推广"
        check_link(panel, "https://x.com/writer/status/9113")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkReport'))")
        repeat_report = panel.locator("#linkResult .checkReport").inner_text()
        assert "重复营销/模板文案" not in repeat_report, repeat_report
        counterexamples["9113"] = "无重复营销误报"

        check_link(panel, "https://x.com/writer/status/9114")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkMeta')?.textContent.includes('#9114')")
        boundary_clean = panel.locator("#linkResult .checkReport").inner_text()
        for unexpected in (
            "受管制商品",
            "赌博推广",
        ):
            assert unexpected not in boundary_clean, (unexpected, boundary_clean)
        if not panel.locator("#linkResult .checkEmpty").count():
            raise AssertionError(("9114 缺少无命中提示", boundary_clean))
        assert (
            panel.locator("#linkResult .checkEmpty").inner_text()
            == "本次已检查范围内未发现明显风险"
        ), boundary_clean
        counterexamples["9114"] = "公共讨论、否定句与英文受管制子串均无误报"

        check_link(panel, "https://x.com/writer/status/9118")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkMeta')?.textContent.includes('#9118')")
        link_boundary_clean = panel.locator("#linkResult .checkReport").inner_text()
        assert "诱导词与外部链接组合" not in link_boundary_clean, link_boundary_clean
        assert panel.locator("#linkResult .checkEmpty").inner_text() == "本次已检查范围内未发现明显风险"
        counterexamples["9118"] = "英文普通外部链接无误报"

        check_link(panel, "https://x.com/writer/status/9119")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkMeta')?.textContent.includes('#9119')")
        expanded_boundary = panel.locator("#linkResult .checkReport").inner_text()
        assert "诱导词与外部链接组合" not in expanded_boundary, expanded_boundary
        counterexamples["9119"] = "展开链接只按正文显示 URL 所在段落判断"
        panel.locator("#linkResult .checkContent").scroll_into_view_if_needed()
        panel.screenshot(
            path=str(SCREENS / "link" / "algorithm-boundary-9119-1280.png"),
            full_page=True,
            animations="disabled",
        )

        screenshot(panel, SCREENS / "link" / "algorithm-boundary-clean-1280.png")

        for post_id, expected_rule in (
            ("9115", "赌博推广"),
            ("9116", "IP/本地地址链接"),
            ("9117", "诱导词与外部链接组合"),
        ):
            check_link(panel, f"https://x.com/writer/status/{post_id}")
            wait_link_done(panel)
            wait_until(
                panel,
                f"() => document.querySelector('#linkResult .checkMeta')?.textContent.includes('#{post_id}')",
            )
            boundary_report = panel.locator("#linkResult .checkReport").inner_text()
            assert expected_rule in boundary_report, (post_id, expected_rule, boundary_report)
            counterexamples[post_id] = expected_rule
            panel.locator("#linkResult .checkContent").scroll_into_view_if_needed()
            panel.screenshot(
                path=str(SCREENS / "link" / f"algorithm-boundary-{post_id}-1280.png"),
                full_page=True,
                animations="disabled",
            )

        compact = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('checks:check_user');
              return data['checks:check_user'] ?? [];
            }"""
        )
        assert len(compact) >= 3, compact
        assert all(item.get("path") == "link" and "findings" not in item for item in compact), compact
        assert any("regulated" in item.get("categories", []) for item in compact), compact
        serialized = json.dumps(compact, ensure_ascii=False)
        assert "互关互赞，回关必回" not in serialized, serialized
        assert "possibly_sensitive" not in serialized, serialized
        assert "@alice" not in serialized, serialized

        panel.locator('[data-check-mode="log"]').click()
        wait_until(panel, "() => document.querySelectorAll('.checkLogItem').length >= 3")
        panel.locator(".checkLogItem summary").first.click()
        assert panel.locator(".checkLogItem[open] .checkLogBody").is_visible()
        screenshot(panel, SCREENS / "link" / "log-1280.png")
        return {
            "errors": errors,
            "counterexamples": counterexamples,
            "compactCount": len(compact),
            "externalCalls": fixture.external,
        }
    finally:
        close_scenario(profile, context)


def start_history(panel):
    panel.locator('[data-check-mode="history"]').click()
    wait_until(panel, "() => Boolean(document.querySelector('#startHistoryCheck'))")
    panel.locator("#startHistoryCheck").click()


def wait_history_result(panel, timeout: float = 30):
    wait_until(
        panel,
        """() => Boolean(
          document.querySelector('#historyResultArea .checkReport') ||
          document.querySelector('#historyResultArea .checkError')
        )""",
        timeout=timeout,
    )


def run_history_acceptance(playwright) -> dict:
    fixture = Fixture(OWNER, "history80")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 1280, "height": 820}
    )
    try:
        open_check_tab(panel)
        start_history(panel)
        wait_history_result(panel, timeout=40)
        assert panel.locator("#historyResultArea .checkError").count() == 0
        stats = check_stats(panel)
        assert stats == {
            "target": 100,
            "read": 80,
            "checked": 78,
            "full": 70,
            "excerpt": 8,
            "unavailable": 2,
            "skipped": 2,
            "failed": 0,
            "remaining": 20,
        }, stats
        report_text = panel.locator("#historyResultArea .checkReport").inner_text()
        assert "本次未完成" in report_text, report_text
        assert "时间范围内没有更多可读历史帖" in report_text, report_text
        assert "未取得 20 条" in report_text, report_text
        assert "不能视为全部通过" in report_text, report_text
        assert "100 条全部通过" not in report_text, report_text
        assert "历史样本里的风险原文" in report_text, report_text
        headings = panel.locator("#historyResultArea .checkColumn h4").all_inner_texts()
        assert headings == ["X 官方提示", "内容风险", "曝光表现"], headings
        assert "@check_user · 最近 30 天" in panel.locator("#historyResultArea .checkMeta").inner_text()
        screenshot(panel, SCREENS / "history" / "acceptance-1280.png")

        compact = panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('checks:check_user');
              return data['checks:check_user'] ?? [];
            }"""
        )
        assert len(compact) == 1, compact
        item = compact[0]
        assert item["path"] == "history" and item["complete"] is False, item
        assert item["stats"] == stats, item
        assert "findings" not in item, item
        serialized = json.dumps(item, ensure_ascii=False)
        assert "历史样本里的风险原文" not in serialized, serialized

        panel.locator('[data-check-mode="log"]').click()
        wait_until(panel, "() => document.querySelectorAll('.checkLogItem').length === 1")
        log_text = panel.locator(".checkLogItem").inner_text()
        assert "未完成" in log_text and "已完成" not in log_text, log_text
        panel.locator(".checkLogItem summary").click()
        screenshot(panel, SCREENS / "history" / "log-1280.png")

        timeline_calls = [
            call for call in fixture.calls
            if call["operation"] == "UserOriginalsTimeline"
        ]
        assert len(timeline_calls) == 4, timeline_calls
        assert [call["status"] for call in timeline_calls] == [200, 200, 200, 200], timeline_calls
        assert [call["cursor"] for call in timeline_calls] == ["", "hist-2", "hist-3", "hist-4"], timeline_calls
        return {"stats": stats, "timelineCalls": timeline_calls, "compact": item}
    finally:
        close_scenario(profile, context)


def run_history_stop(playwright) -> dict:
    fixture = Fixture(OWNER, "history_stop")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        start_history(panel)
        wait_until(
            panel,
            """async () => {
              const snapshot = await chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'}).catch(() => null);
              return Boolean(snapshot?.busy && (snapshot.progress?.read ?? 0) >= 20);
            }""",
            timeout=25,
        )
        stopped = panel.evaluate(
            """async () => chrome.runtime.sendMessage({type: 'stopCheck', account: 'check_user'})"""
        )
        assert stopped is True, stopped
        wait_history_result(panel, timeout=25)
        banner = panel.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "已停止" in banner and "未完成" in banner, banner
        stats = check_stats(panel)
        assert 20 <= stats["read"] < 100, stats
        assert stats["remaining"] == 100 - stats["read"], stats
        compact = panel.evaluate(
            """async () => (await chrome.storage.local.get('checks:check_user'))['checks:check_user'] ?? []"""
        )
        assert len(compact) == 1, compact
        item = compact[0]
        assert item["stopped"] is True and item["complete"] is False, item
        screenshot(panel, SCREENS / "history" / "stopped-430.png")
        panel.locator('[data-check-mode="log"]').click()
        wait_until(panel, "() => document.querySelectorAll('.checkLogItem').length === 1")
        assert "已停止 · 未完成" in panel.locator(".checkLogItem").inner_text()
        return {"stats": stats, "banner": banner, "compact": item}
    finally:
        close_scenario(profile, context)


def run_history_link_typing(playwright) -> dict:
    fixture = Fixture(OWNER, "history_stop")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        panel.locator('[data-history-target="custom"]').click()
        panel.locator("#historyCustomCount").fill("500")
        panel.locator("#startHistoryCheck").click()
        wait_until(
            panel,
            """async () => {
              const snapshot = await chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'}).catch(() => null);
              return Boolean(snapshot?.busy && (snapshot.progress?.read ?? 0) >= 20);
            }""",
            timeout=25,
        )
        panel.locator('[data-check-mode="link"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('#postLinkInput'))")
        panel.wait_for_timeout(350)
        value = "https://x.com/check_user/status/9101"
        panel.locator("#postLinkInput").focus()
        panel.keyboard.type(value, delay=35)
        typed = panel.evaluate(
            """() => ({
              active: document.activeElement?.id,
              value: document.querySelector('#postLinkInput')?.value,
              disabled: document.querySelector('#linkCheckForm button[type=submit]')?.disabled,
            })"""
        )
        assert typed == {"active": "postLinkInput", "value": value, "disabled": True}, typed
        still_busy = panel.evaluate(
            """async () => {
              const snapshot = await chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'}).catch(() => null);
              return Boolean(snapshot?.busy);
            }"""
        )
        assert still_busy is True, still_busy
        screenshot(panel, SCREENS / "history" / "link-typing-430.png")
        stopped = panel.evaluate(
            """async () => chrome.runtime.sendMessage({type: 'stopCheck', account: 'check_user'})"""
        )
        assert stopped is True, stopped
        wait_until(
            panel,
            """() => Boolean(
              document.querySelector('#postLinkInput') &&
              !document.querySelector('#linkCheckForm button[type=submit]')?.disabled
            )""",
            timeout=25,
        )
        after = panel.evaluate(
            """() => ({
              value: document.querySelector('#postLinkInput')?.value,
              disabled: document.querySelector('#linkCheckForm button[type=submit]')?.disabled,
            })"""
        )
        assert after == {"value": value, "disabled": False}, after
        return {"typed": typed, "stillBusy": still_busy, "afterStop": after}
    finally:
        close_scenario(profile, context)


def run_history_reopen(playwright) -> dict:
    fixture = Fixture(OWNER, "history_stop")
    profile, context, _worker, panel, xpage, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        panel.locator('[data-history-target="custom"]').click()
        panel.locator("#historyCustomCount").fill("500")
        panel.locator("#startHistoryCheck").click()
        wait_until(
            panel,
            """async () => {
              const snapshot = await chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'}).catch(() => null);
              return Boolean(snapshot?.busy && (snapshot.progress?.read ?? 0) >= 20);
            }""",
            timeout=25,
        )
        popup_url = panel.url
        panel.close()
        reopened = context.new_page()
        reopened.goto(popup_url)
        xpage.bring_to_front()
        wait_until(
            reopened,
            "() => document.querySelector('.status')?.textContent.includes('@check_user')",
            timeout=15,
        )
        reopened.evaluate(
            "() => document.querySelector('[data-tab=\"check\"]')?.click()"
        )
        wait_until(reopened, "() => Boolean(document.querySelector('#checkPage'))")
        reopened.evaluate(
            "() => document.querySelector('[data-check-mode=\"history\"]')?.click()"
        )
        wait_until(
            reopened,
            "() => Boolean(document.querySelector('#stopHistoryCheck:not([disabled])'))",
            timeout=10,
        )
        assert reopened.locator("#historyProgress").get_attribute("role") == "status"
        screenshot(reopened, SCREENS / "history" / "reopen-430.png")
        reopened.evaluate("() => document.querySelector('#stopHistoryCheck')?.click()")
        wait_history_result(reopened, timeout=25)
        wait_until(
            reopened,
            "() => Boolean(document.querySelector('#historyResultArea .checkBanner.warn'))",
            timeout=10,
        )
        banner = reopened.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "已停止" in banner and "未完成" in banner, banner
        return {"resumed": True, "banner": banner}
    finally:
        close_scenario(profile, context)


def run_history_concurrency(playwright) -> dict:
    fixture = Fixture(OWNER, "history_stop")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        results = panel.evaluate(
            """async () => {
              const start = () => chrome.runtime.sendMessage({
                type: 'historyCheck',
                account: 'check_user',
                count: 100,
                sinceMs: Date.now() - 30 * 86400000,
                rangeLabel: '最近 30 天',
              });
              return Promise.all([start(), start()]);
            }"""
        )
        ok = [item for item in results if item and item.get("ok") is True]
        failed = [item for item in results if item and item.get("ok") is False]
        assert len(ok) == 1 and len(failed) == 1, results
        assert "已有检测正在进行" in str(failed[0].get("error", "")), failed
        snapshot = panel.evaluate(
            """async () => chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'})"""
        )
        assert snapshot and snapshot.get("busy") is True and snapshot.get("id"), snapshot
        panel.evaluate(
            """async () => chrome.runtime.sendMessage({type: 'stopCheck', account: 'check_user'})"""
        )
        wait_until(
            panel,
            """async () => {
              const snapshot = await chrome.runtime.sendMessage({type: 'checkStatus', account: 'check_user'}).catch(() => null);
              return Boolean(snapshot && !snapshot.busy);
            }""",
            timeout=25,
        )
        return {"ok": len(ok), "rejected": len(failed), "jobId": snapshot.get("id")}
    finally:
        close_scenario(profile, context)


def run_history_truncation(playwright) -> dict:
    fixture = Fixture(OWNER, "history_truncate")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 1280, "height": 820}
    )
    try:
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        panel.locator('[data-history-target="custom"]').click()
        panel.locator("#historyCustomCount").fill("200")
        panel.locator("#startHistoryCheck").click()
        wait_history_result(panel, timeout=45)
        assert panel.locator("#historyResultArea .checkError").count() == 0
        stats = check_stats(panel)
        assert stats["target"] == 200 and stats["read"] == 200, stats
        report_text = panel.locator("#historyResultArea .checkReport").inner_text()
        assert "发现 999 项需核对的内容风险" in report_text, report_text[:500]
        assert "风险条目超过 800 项" in report_text, report_text[:500]
        assert panel.locator("#historyResultArea .checkFinding").count() == 800
        compact = panel.evaluate(
            """async () => (await chrome.storage.local.get('checks:check_user'))['checks:check_user'] ?? []"""
        )
        assert compact[0].get("findingsTruncated") is True, compact[0]
        assert sum(compact[0].get("counts", {}).values()) == 999, compact[0]
        serialized = json.dumps(compact[0], ensure_ascii=False)
        assert "互关互赞，回关必回" not in serialized, serialized

        panel.locator("#historyResultArea .checkBanner.warn").scroll_into_view_if_needed()
        panel.screenshot(
            path=str(SCREENS / "history" / "truncated-report-1280.png"),
            full_page=False,
            animations="disabled",
        )

        panel.locator('[data-check-mode="log"]').click()
        wait_until(panel, "() => document.querySelectorAll('.checkLogItem').length === 1")
        panel.locator(".checkLogItem summary").click()
        log_text = panel.locator(".checkLogItem").inner_text()
        assert "风险条目超过 800 项，历史记录仅显示摘要。" in log_text, log_text
        panel.locator(".checkLogItem summary").scroll_into_view_if_needed()
        panel.screenshot(
            path=str(SCREENS / "history" / "truncated-log-1280.png"),
            full_page=False,
            animations="disabled",
        )
        return {
            "stats": stats,
            "renderedFindings": 800,
            "compactTruncated": compact[0].get("findingsTruncated"),
            "compactFindingCount": sum(compact[0].get("counts", {}).values()),
        }
    finally:
        close_scenario(profile, context)


def run_history_retry(playwright) -> dict:
    fixture = Fixture(OWNER, "history_retry")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        panel.locator('[data-history-target="20"]').click()
        panel.locator("#startHistoryCheck").click()
        wait_history_result(panel, timeout=25)
        stats = check_stats(panel)
        assert stats["target"] == 20 and stats["read"] == 20 and stats["remaining"] == 0, stats
        assert panel.locator("#historyResultArea .checkBanner.warn").count() == 0
        timeline_calls = [
            call for call in fixture.calls
            if call["operation"] == "UserOriginalsTimeline"
        ]
        assert [call["status"] for call in timeline_calls] == [429, 200], timeline_calls
        gap = timeline_calls[1]["at"] - timeline_calls[0]["at"]
        assert gap >= 0.9, gap
        compact = panel.evaluate(
            """async () => (await chrome.storage.local.get('checks:check_user'))['checks:check_user'] ?? []"""
        )
        assert compact[0]["complete"] is True, compact
        screenshot(panel, SCREENS / "history" / "retry-430.png")
        return {"stats": stats, "statuses": [call["status"] for call in timeline_calls], "gap": gap}
    finally:
        close_scenario(profile, context)


def run_history_budget(playwright) -> dict:
    fixture = Fixture(OWNER, "history_budget")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        start_history(panel)
        wait_history_result(panel, timeout=25)
        banner = panel.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "X 限流预计" in banner and "已停止本次请求" in banner, banner
        stats = check_stats(panel)
        assert stats["target"] == 100 and stats["read"] == 20 and stats["remaining"] == 80, stats
        compact = panel.evaluate(
            """async () => (await chrome.storage.local.get('checks:check_user'))['checks:check_user'] ?? []"""
        )
        assert compact[0]["complete"] is False and compact[0]["stats"]["read"] == 20, compact
        timeline_calls = [
            call for call in fixture.calls
            if call["operation"] == "UserOriginalsTimeline"
        ]
        assert [call["status"] for call in timeline_calls] == [200, 429], timeline_calls
        screenshot(panel, SCREENS / "history" / "budget-stop-430.png")
        return {"stats": stats, "banner": banner, "statuses": [call["status"] for call in timeline_calls]}
    finally:
        close_scenario(profile, context)


def run_history_custom_dates(playwright) -> dict:
    fixture = Fixture(OWNER, "history_custom")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        today = datetime.now().astimezone().date()
        date_from = (today - timedelta(days=2)).isoformat()
        date_to = (today - timedelta(days=1)).isoformat()
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        panel.locator('[data-history-target="20"]').click()
        panel.locator('[data-history-range="custom"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('#historyFrom'))")
        panel.locator("#historyFrom").fill(date_from)
        panel.locator("#historyTo").fill(date_to)
        panel.locator("#startHistoryCheck").click()
        wait_history_result(panel, timeout=25)
        stats = check_stats(panel)
        assert stats["target"] == 20 and stats["read"] == 2 and stats["full"] == 2, stats
        assert stats["remaining"] == 18, stats
        banner = panel.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "本次未完成" in banner and "未取得 18 条" in banner, banner
        assert f"@{OWNER} · {date_from} 至 {date_to}" in panel.locator("#historyResultArea .checkMeta").inner_text()
        screenshot(panel, SCREENS / "history" / "custom-dates-430.png")
        return {"stats": stats, "dateFrom": date_from, "dateTo": date_to}
    finally:
        close_scenario(profile, context)


def wait_draft_report(panel, timeout: float = 10):
    wait_until(
        panel,
        "() => Boolean(document.querySelector('#draftResultArea .checkReport'))",
        timeout=timeout,
    )


def run_draft_and_settings(playwright) -> dict:
    fixture = Fixture(OWNER, "draft")
    profile, context, _worker, panel, _page, console_messages = open_scenario(
        playwright, fixture, {"width": 430, "height": 780}
    )
    try:
        open_check_tab(panel)
        panel.locator('[data-check-mode="draft"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('#draftInput'))")
        before_storage = storage_dump(panel)
        draft_text = "互关互赞，回关必回。"
        panel.locator("#draftInput").fill(draft_text)
        panel.evaluate(
            """() => {
              const input = document.querySelector('#draftInput');
              input.focus();
              input.setSelectionRange(2, 4);
            }"""
        )
        wait_draft_report(panel)
        unchanged = panel.evaluate(
            """() => {
              const input = document.querySelector('#draftInput');
              return {
                active: document.activeElement === input,
                start: input.selectionStart,
                end: input.selectionEnd,
                value: input.value,
              };
            }"""
        )
        assert unchanged == {"active": True, "start": 2, "end": 4, "value": draft_text}, unchanged
        assert panel.locator("#draftResultArea .checkFinding").count() >= 1
        assert panel.locator("#draftResultArea [data-replace-draft]").count() >= 1

        after_storage = storage_dump(panel)
        assert before_storage["local"].keys() == after_storage["local"].keys(), (
            before_storage["local"].keys(),
            after_storage["local"].keys(),
        )
        assert before_storage["session"].keys() == after_storage["session"].keys()
        assert draft_text not in json.dumps(after_storage, ensure_ascii=False)
        assert not any(draft_text in message for message in console_messages), console_messages

        panel.locator("#draftInput").fill("今天读了一本关于设计的书。")
        assert panel.locator("#draftResultArea .checkReport").count() == 0
        panel.locator("#draftInput").fill("互关互赞，回关必回。")
        wait_draft_report(panel)
        panel.locator("#draftInput").fill("今天读了一本关于设计的书。")
        wait_draft_report(panel)
        final_text = panel.locator("#draftResultArea").inner_text()
        assert "互关互赞" not in final_text, final_text

        high = "你去死吧，所有人都该死。"
        panel.locator("#draftInput").fill(high)
        wait_until(panel, "() => Boolean(document.querySelector('#draftResultArea .checkRiskBanner'))")
        assert panel.locator("#draftResultArea .checkFinding.high").count() >= 1
        panel.evaluate(
            """() => {
              const input = document.querySelector('#draftInput');
              input.focus();
              input.setSelectionRange(1, 3);
              const panel = document.querySelector('#panel');
              panel.scrollTop = 90;
              window.__beforeSettingsChange = {
                value: input.value,
                start: input.selectionStart,
                end: input.selectionEnd,
                scrollTop: panel.scrollTop,
              };
            }"""
        )
        panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('settings');
              await chrome.storage.local.set({settings: {...(data.settings || {}), theme: 'dark'}});
            }"""
        )
        wait_until(panel, "() => document.documentElement.dataset.theme === 'dark'")
        restored = panel.evaluate(
            """() => {
              const input = document.querySelector('#draftInput');
              const panel = document.querySelector('#panel');
              return {
                before: window.__beforeSettingsChange,
                active: document.activeElement === input,
                value: input.value,
                start: input.selectionStart,
                end: input.selectionEnd,
                scrollTop: panel.scrollTop,
                banner: Boolean(document.querySelector('#draftResultArea .checkRiskBanner')),
              };
            }"""
        )
        assert restored["active"] is True, restored
        assert restored["value"] == restored["before"]["value"], restored
        assert (restored["start"], restored["end"]) == (1, 3), restored
        assert abs(restored["scrollTop"] - restored["before"]["scrollTop"]) <= 2, restored
        assert restored["banner"] is True, restored
        screenshot(panel, SCREENS / "draft" / "high-risk-dark-430.png")

        panel.locator("#draftInput").fill("互关互赞，回关必回。")
        wait_draft_report(panel)
        panel.locator("#draftResultArea [data-replace-draft]").first.click()
        replaced = panel.locator("#draftInput").input_value()
        assert replaced != "互关互赞，回关必回。" and "互关互赞" not in replaced, replaced

        panel.locator('.dock [data-tab="settings"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('[data-toggle=\"draftPublishWarning\"]'))")
        panel.locator('[data-toggle="draftPublishWarning"]').uncheck()
        panel.locator('[data-toggle="draftManualCheck"]').uncheck()
        wait_until(panel, "() => !document.querySelector('[data-toggle=\"draftManualCheck\"]')?.checked")
        open_check_tab(panel)
        assert panel.locator("#checkDraftNow").is_disabled()
        panel.locator("#draftInput").fill(high)
        wait_until(panel, "() => Boolean(document.querySelector('#draftResultArea .checkFinding.high'))")
        assert panel.locator("#draftResultArea .checkRiskBanner").count() == 0

        panel.locator('.dock [data-tab="settings"]').click()
        panel.locator('[data-toggle="draftAutoCheck"]').uncheck()
        panel.locator('[data-toggle="draftManualCheck"]').check()
        wait_until(panel, "() => !document.querySelector('[data-toggle=\"draftAutoCheck\"]')?.checked")
        open_check_tab(panel)
        panel.locator("#draftInput").fill("自动检查关闭后不会自动运行。")
        sleep(0.9)
        assert panel.locator("#draftResultArea .checkReport").count() == 0
        assert "自动检查已关闭" in panel.locator("#draftResultArea").inner_text()
        panel.locator("#checkDraftNow").click()
        wait_draft_report(panel)
        screenshot(panel, SCREENS / "draft" / "manual-only-430.png")
        return {
            "zeroStorageWrites": True,
            "focusAndCaretPreserved": True,
            "scrollPreserved": True,
            "replaceWorked": replaced,
            "consoleMessages": console_messages[-10:],
        }
    finally:
        close_scenario(profile, context)


def run_appearance_and_keyboard(playwright) -> dict:
    fixture = Fixture(OWNER, "appearance")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 320, "height": 720}
    )
    try:
        open_check_tab(panel)
        check_link(panel, "https://x.com/writer/status/9101")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult .checkFinding'))")
        assert_no_overflow(panel)
        screenshot(panel, SCREENS / "appearance" / "narrow-light-320.png")

        panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('settings');
              await chrome.storage.local.set({settings: {...(data.settings || {}), theme: 'dark'}});
            }"""
        )
        wait_until(panel, "() => document.documentElement.dataset.theme === 'dark'")
        assert_no_overflow(panel)
        screenshot(panel, SCREENS / "appearance" / "narrow-dark-320.png")

        panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('settings');
              await chrome.storage.local.set({
                settings: {...(data.settings || {}), theme: 'light', language: 'en'},
              });
            }"""
        )
        wait_until(panel, "() => document.documentElement.dataset.theme === 'light' && document.documentElement.lang === 'en'")
        panel.set_viewport_size({"width": 1280, "height": 820})
        panel.goto(panel.url.split("?")[0] + "?panel")
        wait_until(
            panel,
            "() => document.documentElement.classList.contains('side') && document.querySelector('.status')?.textContent.includes('@check_user')",
            timeout=15,
        )
        open_check_tab(panel)
        check_link(panel, "https://x.com/writer/status/9101")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkReportHead h3')?.textContent === 'Link check'")
        assert_no_overflow(panel)
        columns = panel.locator("#linkResult .checkColumn").evaluate_all(
            """els => els.map(el => {
              const rect = el.getBoundingClientRect();
              return {left: rect.left, right: rect.right, width: rect.width, top: rect.top};
            })"""
        )
        assert len(columns) == 3 and len({round(item["top"]) for item in columns}) == 1, columns
        assert columns[0]["right"] <= columns[1]["left"] + 1 and columns[1]["right"] <= columns[2]["left"] + 1, columns
        assert min(item["width"] for item in columns) >= 150, columns
        assert panel.locator("#linkResult .checkColumn h4").all_inner_texts() == [
            "X official notices", "Content risks", "Exposure",
        ]
        assert panel.locator("#linkResult .checkRuleLink").inner_text() == "View X rules"
        assert panel.locator("#linkResult .checkFinding").first.locator("text=Reason").count() == 1
        assert "@writer · #9101" in panel.locator("#linkResult .checkMeta").inner_text()
        assert_english_check_ui(panel)
        screenshot(panel, SCREENS / "appearance" / "wide-light-en-1280.png")

        check_link(panel, "https://x.com/writer/status/9108")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkReport')?.textContent.includes('Regulated goods')")
        quotes = panel.locator("#linkResult .checkQuote.checkUserText").all_inner_texts()
        assert any("线上赌场" in quote for quote in quotes), quotes
        assert_english_check_ui(panel)
        panel.locator("#linkResult .checkContent").scroll_into_view_if_needed()
        screenshot(panel, SCREENS / "appearance" / "wide-light-en-algorithm-1280.png")

        check_link(panel, "https://x.com/writer/status/9104")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#checkModeArea .checkError')?.textContent.includes('Deleted or not found')")
        assert_english_check_ui(panel)

        check_link(panel, "https://x.com/writer/status/9107")
        wait_link_done(panel)
        wait_until(panel, "() => document.querySelector('#linkResult .checkMeta')?.textContent.includes('#9107')")
        assert panel.locator("#linkResult .checkEmpty").inner_text() == "No obvious risk was found within the checked scope"
        assert_english_check_ui(panel)

        check_link(panel, "https://x.com/writer/status/9108")
        wait_link_done(panel)
        wait_until(panel, "() => Boolean(document.querySelector('#linkResult [data-copy-suggestion]'))")
        panel.evaluate(
            """() => {
              window.__bvOrigExecCommand = document.execCommand;
              document.execCommand = () => false;
              if (navigator.clipboard) {
                Object.defineProperty(navigator.clipboard, 'writeText', {
                  value: async () => { throw new Error('clipboard denied'); },
                  configurable: true,
                });
              }
            }"""
        )
        panel.locator("#linkResult [data-copy-suggestion]").first.click()
        wait_until(
            panel,
            "() => document.querySelector('div[role=\"status\"]')?.textContent.includes('Copy failed')",
        )
        copy_failed = panel.locator('div[role="status"]').inner_text()
        assert copy_failed == "Copy failed. Select and copy the suggestion manually.", copy_failed
        assert not any('\u4e00' <= char <= '\u9fff' for char in copy_failed), copy_failed
        assert_english_check_ui(panel)
        panel.evaluate(
            """() => {
              document.execCommand = window.__bvOrigExecCommand;
              if (navigator.clipboard) delete navigator.clipboard.writeText;
            }"""
        )

        panel.locator('[data-check-mode="history"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('[data-history-target=\"20\"]'))")
        assert panel.locator('[data-history-target="100"]').get_attribute("aria-pressed") == "true"
        assert panel.locator('[data-history-target="20"]').get_attribute("aria-pressed") == "false"
        panel.locator('[data-history-target="20"]').focus()
        panel.keyboard.press("Enter")
        wait_until(
            panel,
            "() => document.querySelector('[data-history-target=\"20\"]')?.getAttribute('aria-pressed') === 'true'",
        )
        focused_target = panel.evaluate(
            """() => ({
              target: document.activeElement?.getAttribute('data-history-target'),
              role: document.querySelector('#historyProgress')?.getAttribute('role'),
            })"""
        )
        assert focused_target == {"target": "20", "role": "status"}, focused_target

        for mode in ("history", "log"):
            panel.locator(f'[data-check-mode="{mode}"]').click()
            wait_until(panel, "mode => Boolean(document.querySelector('#checkModeArea'))", mode)
            assert_no_overflow(panel)
            assert_english_check_ui(panel)
        panel.locator('[data-check-mode="draft"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('#draftInput'))")
        draft_text = "关注并转发即可抽奖，互关互赞，回关必回。"
        panel.locator("#draftInput").fill(draft_text)
        wait_until(
            panel,
            "() => Boolean(document.querySelector('#draftResultArea .checkReport'))",
            timeout=10,
        )
        assert panel.locator("#draftInput").input_value() == draft_text
        draft_quotes = panel.locator("#draftResultArea .checkQuote.checkUserText").all_inner_texts()
        assert any("关注并转发" in quote for quote in draft_quotes), draft_quotes
        assert_english_check_ui(panel)
        assert_no_overflow(panel)
        screenshot(panel, SCREENS / "appearance" / "wide-light-en-draft-1280.png")
        panel.locator('[data-check-mode="link"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('#postLinkInput'))")

        panel.locator("#postLinkInput").focus()
        panel.keyboard.press("Tab")
        focused = panel.evaluate(
            """() => ({
              tag: document.activeElement?.tagName,
              type: document.activeElement?.getAttribute('type'),
              text: document.activeElement?.textContent?.trim(),
              outline: getComputedStyle(document.activeElement).outlineStyle,
            })"""
        )
        assert focused["tag"] == "BUTTON" and focused["type"] == "submit", focused
        assert focused["outline"] != "none", focused
        screenshot(panel, SCREENS / "appearance" / "keyboard-focus-1280.png")
        return {
            "narrowOverflow": False,
            "columns": columns,
            "focused": focused,
            "userQuotesPreserved": quotes[:2],
            "draftTextPreserved": True,
        }
    finally:
        close_scenario(profile, context)


def run_english_history(playwright) -> dict:
    fixture = Fixture(OWNER, "history_en")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 1280, "height": 820}
    )
    try:
        panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('settings');
              await chrome.storage.local.set({
                settings: {...(data.settings || {}), theme: 'light', language: 'en'},
              });
            }"""
        )
        wait_until(panel, "() => document.documentElement.dataset.theme === 'light' && document.documentElement.lang === 'en'")
        panel.goto(panel.url.split("?")[0] + "?panel")
        wait_until(
            panel,
            "() => document.documentElement.classList.contains('side') && document.querySelector('.status')?.textContent.includes('@check_user')",
            timeout=15,
        )
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('[data-history-target=\"20\"]'))")
        panel.locator('[data-history-target="20"]').click()
        panel.locator("#startHistoryCheck").click()
        wait_history_result(panel, timeout=25)
        stats = check_stats(panel)
        assert stats["target"] == 20 and stats["read"] == 8 and stats["remaining"] == 12, stats
        banner = panel.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "Incomplete" in banner and "12 posts were not retrieved" in banner, banner
        headings = panel.locator("#historyResultArea .checkColumn h4").all_inner_texts()
        assert headings == ["X official notices", "Content risks", "Exposure"], headings
        quotes = panel.locator("#historyResultArea .checkQuote.checkUserText").all_inner_texts()
        assert any("关注并转发" in quote for quote in quotes), quotes
        assert_no_overflow(panel)
        assert_english_check_ui(panel)
        screenshot(panel, SCREENS / "appearance" / "wide-light-en-history-1280.png")
        panel.locator('[data-check-mode="log"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('.checkLogItem'))")
        assert_english_check_ui(panel)
        return {"stats": stats, "banner": banner, "userQuotes": len(quotes)}
    finally:
        close_scenario(profile, context)


def run_english_history_network_fail(playwright) -> dict:
    fixture = Fixture(OWNER, "history_en_network_fail")
    profile, context, _worker, panel, _page, _logs = open_scenario(
        playwright, fixture, {"width": 1280, "height": 820}
    )
    try:
        panel.evaluate(
            """async () => {
              const data = await chrome.storage.local.get('settings');
              await chrome.storage.local.set({
                settings: {...(data.settings || {}), theme: 'light', language: 'en'},
              });
            }"""
        )
        wait_until(panel, "() => document.documentElement.dataset.theme === 'light' && document.documentElement.lang === 'en'")
        panel.goto(panel.url.split("?")[0] + "?panel")
        wait_until(
            panel,
            "() => document.documentElement.classList.contains('side') && document.querySelector('.status')?.textContent.includes('@check_user')",
            timeout=15,
        )
        open_check_tab(panel)
        panel.locator('[data-check-mode="history"]').click()
        wait_until(panel, "() => Boolean(document.querySelector('[data-history-target=\"20\"]'))")
        panel.locator('[data-history-target="20"]').click()
        panel.locator("#startHistoryCheck").click()
        wait_history_result(panel, timeout=30)
        stats = check_stats(panel)
        assert stats["target"] == 20 and stats["read"] == 0 and stats["remaining"] == 20, stats
        banner = panel.locator("#historyResultArea .checkBanner.warn").inner_text()
        assert "Incomplete" in banner, banner
        assert "Failed to read history posts (network request failed)" in banner, banner
        assert "20 posts were not retrieved" in banner, banner
        assert panel.locator("#historyResultArea .checkEmpty").inner_text() == "No history posts were read"
        assert_no_overflow(panel)
        assert_english_check_ui(panel)
        screenshot(panel, SCREENS / "appearance" / "wide-light-en-history-network-fail-1280.png")
        return {"stats": stats, "banner": banner}
    finally:
        close_scenario(profile, context)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", choices=("after",), default="after")
    parser.parse_args()
    observations = {}
    with sync_playwright() as playwright:
        observations["links"] = run_link_checks(playwright)
        observations["history"] = run_history_acceptance(playwright)
        observations["historyStop"] = run_history_stop(playwright)
        observations["historyLinkTyping"] = run_history_link_typing(playwright)
        observations["historyReopen"] = run_history_reopen(playwright)
        observations["historyConcurrency"] = run_history_concurrency(playwright)
        observations["historyTruncation"] = run_history_truncation(playwright)
        observations["historyRetry"] = run_history_retry(playwright)
        observations["historyBudget"] = run_history_budget(playwright)
        observations["historyCustomDates"] = run_history_custom_dates(playwright)
        observations["draft"] = run_draft_and_settings(playwright)
        observations["appearance"] = run_appearance_and_keyboard(playwright)
        observations["englishHistory"] = run_english_history(playwright)
        observations["englishHistoryNetworkFail"] = run_english_history_network_fail(playwright)
    SCREENS.mkdir(parents=True, exist_ok=True)
    (SCREENS / "observations.json").write_text(
        json.dumps(observations, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print("BeyondV 0.2.1 post-check regression passed")


if __name__ == "__main__":
    main()
