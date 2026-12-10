#!/usr/bin/env python3
"""Generate a fake Instagram export ZIP (JSON format) for testing the dashboard.

Mimics the real export layout and its quirks:
  * text stored as UTF-8 bytes escaped as \\u00XX (mojibake)
  * old `string_list_data` / `string_map_data` records and the newer `label_values` records
  * message threads split over message_1.json, message_2.json
  * media files inside the ZIP that the dashboard must skip

Usage: python3 tools/make_sample_export.py out.zip
"""
import json
import random
import sys
import time
import zipfile
from datetime import datetime

random.seed(7)
ME = "Alex Sample"
USERNAME = "alex.sample"
ACCOUNTS = ["natgeo", "sara.bakes", "jonas_climbs", "mia.art", "bestfriend.lea", "memes.daily",
            "zurich.food", "techtips", "paul.photo", "cafe_ödön", "nike", "travelgram"]
FRIENDS = ["Léa Müller", "Jonas Keller", "Sara Ahmed", "Tom Brunner", "Nina 🌸"]
WEIGHTS = [12, 3, 5, 8, 15, 10, 4, 2, 6, 3, 2, 4]


def moji(s):
    """Encode text the way Instagram does (UTF-8 bytes as latin-1 code points)."""
    return s.encode("utf-8").decode("latin-1")


# A phone-free holiday in the sample data (tests the "days off" detection)
VACATION = (datetime(2026, 8, 3), datetime(2026, 8, 13))


def ts_between(y0, y1):
    while True:
        t = _ts_between(y0, y1)
        if not (VACATION[0].timestamp() <= t < VACATION[1].timestamp()):
            return t


def _ts_between(y0, y1):
    a = datetime(y0, 1, 1).timestamp()
    b = min(datetime(y1, 12, 31).timestamp(), time.time())
    t = random.uniform(a, b)
    # bias towards evenings / late night
    d = datetime.fromtimestamp(t)
    hour = random.choices(range(24), weights=[5, 4, 3, 1, 1, 1, 1, 2, 3, 3, 3, 4, 6, 4, 4, 4, 5, 6, 7, 8, 9, 10, 9, 7])[0]
    return int(d.replace(hour=hour, minute=random.randint(0, 59)).timestamp())


def pick():
    return random.choices(ACCOUNTS, weights=WEIGHTS)[0]


def dump(z, path, obj):
    z.writestr(path, json.dumps(obj, indent=2, ensure_ascii=True))


def main(out):
    root = "instagram-alexsample-2026-12-10-abc123/"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        act = root + "your_instagram_activity/"

        # likes: old format for 2024/2025, new label_values format for 2026
        old = [{"title": u, "string_list_data": [{"href": f"https://www.instagram.com/p/x{i}/", "value": "ð\u009f\u0091\u008d", "timestamp": ts_between(2024, 2025)}]}
               for i, u in enumerate(pick() for _ in range(900))]
        new = []
        for i in range(1400):
            u = pick()
            new.append({"timestamp": ts_between(2026, 2026), "media": [], "label_values": [
                {"label": "URL", "value": f"https://www.instagram.com/reel/y{i}/", "href": f"https://www.instagram.com/reel/y{i}/"},
                {"title": "Owner", "dict": [{"dict": [
                    {"label": "URL", "value": f"https://www.instagram.com/{u}"},
                    {"label": "Name", "value": moji(u.title())},
                    {"label": "Username", "value": moji(u)}], "title": ""}]}], "fbid": str(i)})
        dump(z, act + "likes/liked_posts.json", new + old)  # newer exports: top-level list
        dump(z, act + "likes/liked_comments.json", {"likes_comment_likes": [
            {"title": pick(), "string_list_data": [{"href": "https://www.instagram.com/p/c/", "value": "👍", "timestamp": ts_between(2025, 2026)}]} for _ in range(60)]})

        dump(z, act + "story_interactions/story_likes.json", {"story_activities_story_likes": [
            {"title": pick(), "string_list_data": [{"timestamp": ts_between(2025, 2026)}]} for _ in range(500)]})

        comments_text = ["So good!! 😍", "Wow 🔥", "Need this recipe asap", "Où est-ce? Trop beau 😮", "haha 😂😂", "Congrats!!! 🎉 You totally deserve this, what an incredible journey it has been to watch from the sidelines."]
        dump(z, act + "comments/post_comments_1.json", [
            {"media_list_data": [{"uri": ""}], "string_map_data": {
                "Comment": {"value": moji(random.choice(comments_text))},
                "Media Owner": {"value": pick()},
                "Time": {"timestamp": ts_between(2025, 2026)}}} for _ in range(140)])
        dump(z, act + "comments/reels_comments.json", {"comments_reels_comments": [
            {"string_map_data": {"Comment": {"value": moji("lol 😂")}, "Media Owner": {"value": "memes.daily"}, "Time": {"timestamp": ts_between(2026, 2026)}}} for _ in range(25)]})

        dump(z, act + "saved/saved_posts.json", {"saved_saved_media": [
            {"title": pick(), "string_map_data": {"Saved on": {"href": random.choice(["https://www.instagram.com/p/s1/", "https://www.instagram.com/reel/r1/"]), "timestamp": ts_between(2025, 2026)}}} for _ in range(120)]})

        posts = []
        for i in range(14):
            t = ts_between(2025, 2026)
            n = random.randint(1, 4)
            media = [{"uri": f"media/posts/2026/p{i}_{k}.jpg", "creation_timestamp": t, "title": ""} for k in range(n)]
            if n == 1:
                media[0]["title"] = moji("Sunset in Zürich 🌅")
                posts.append({"media": media})
            else:
                posts.append({"media": media, "title": moji("Weekend dump ✨"), "creation_timestamp": t})
        dump(z, act + "content/posts_1.json", posts)
        dump(z, act + "content/stories.json", {"ig_stories": [{"uri": "media/stories/x.jpg", "creation_timestamp": ts_between(2025, 2026), "title": ""} for _ in range(85)]})
        dump(z, act + "content/reels.json", {"ig_reels_media": [{"media": [{"uri": "media/reels/r.mp4", "creation_timestamp": ts_between(2026, 2026), "title": ""}]} for _ in range(4)]})
        z.writestr(act + "media/posts/2026/p0_0.jpg", b"\xff\xd8\xff" + bytes(5000))

        # messages
        lines = ["hahaha 😂", "omg yes", "are you coming tonight?", "❤️", "see you at 8", "did you see this 👀", "Grüezi!", "😂😂😂", "ok", "good night 🌙"]
        for fi, friend in enumerate(FRIENDS + ["Climbing Crew"]):
            group = friend == "Climbing Crew"
            parts = [ME] + (FRIENDS[:3] if group else [friend])
            n = [1800, 900, 500, 300, 150, 400][fi]
            msgs = []
            for _ in range(n):
                sender = random.choice(parts)
                m = {"sender_name": moji(sender), "timestamp_ms": ts_between(2025, 2026) * 1000 + random.randint(0, 999), "is_geoblocked_for_viewer": False}
                r = random.random()
                if r < 0.08:
                    m["share"] = {"link": "https://www.instagram.com/reel/abc/", "original_content_owner": pick()}
                elif r < 0.11:
                    m["photos"] = [{"uri": "x.jpg", "creation_timestamp": 0}]
                elif r < 0.115:
                    m["call_duration"] = random.randint(60, 1800)
                    m["content"] = "Audio call ended"
                else:
                    m["content"] = moji(random.choice(lines))
                if random.random() < 0.05:
                    m["reactions"] = [{"reaction": moji("❤"), "actor": moji(ME)}]
                msgs.append(m)
            msgs.sort(key=lambda m: -m["timestamp_ms"])
            folder = act + f"messages/inbox/{'climbingcrew' if group else 'friend' + str(fi)}_{1000 + fi}/"
            half = len(msgs) // 2
            for k, chunk in enumerate([msgs[:half], msgs[half:]], 1):
                dump(z, folder + f"message_{k}.json", {
                    "participants": [{"name": moji(p)} for p in parts], "messages": chunk,
                    "title": moji(friend), "is_still_participant": True, "thread_path": f"inbox/{folder}", "magic_words": []})

        # connections: followers (new format: title empty, value in string_list_data)
        con = root + "connections/followers_and_following/"
        dump(z, con + "followers_1.json", [
            {"title": "", "media_list_data": [], "string_list_data": [{"href": f"https://www.instagram.com/fan{i}", "value": f"fan{i}", "timestamp": ts_between(2019, 2026)}]} for i in range(420)])
        dump(z, con + "following.json", {"relationships_following": [
            {"title": f"fan{i}" if i < 250 else f"brand{i}", "string_list_data": [{"href": f"https://www.instagram.com/_u/fan{i}", "timestamp": ts_between(2019, 2026)}]} for i in range(380)]})

        logged = root + "logged_information/recent_searches/"
        dump(z, logged + "account_searches.json", {"searches_user": [
            {"title": "", "string_map_data": {"Search": {"value": random.choice(["sara.bakes", "mia.art", "zurich.food", "pizza"])}, "Time": {"timestamp": ts_between(2026, 2026)}}} for _ in range(40)]})
        dump(z, logged + "word_or_phrase_searches.json", {"searches_keyword": [
            {"string_map_data": {"Search": {"value": moji(random.choice(["hiking zürich", "pasta recipe", "bouldering"]))}, "Time": {"timestamp": ts_between(2026, 2026)}}} for _ in range(20)]})

        dump(z, root + "preferences/your_topics/recommended_topics.json", {"topics_your_topics": [
            {"string_map_data": {"Name": {"value": t}}} for t in ["Climbing", "Baking", "Travel", "Photography", "Memes", "Street food"]]})
        dump(z, root + "personal_information/personal_information/personal_information.json", {"profile_user": [
            {"media_map_data": {}, "string_map_data": {"Username": {"value": USERNAME}, "Name": {"value": moji(ME)}, "Email": {"value": "x@example.com"}}}]})
        dump(z, root + "ads_information/ads_and_topics/posts_viewed.json", {"impressions_history_posts_seen": [
            {"string_map_data": {"Author": {"value": pick()}, "Time": {"timestamp": ts_between(2026, 2026)}}} for _ in range(30)]})
        # videos watched: Instagram only keeps a recent window (here: the last ~10 days)
        now = int(time.time())
        dump(z, root + "ads_information/ads_and_topics/videos_watched.json", {"impressions_history_videos_watched": [
            {"string_map_data": {"Author": {"value": pick()}, "Time": {"timestamp": now - random.randint(0, 10 * 86400)}}} for _ in range(600)]})
        dump(z, root + "apps_and_websites_off_of_instagram/apps_and_websites/your_activity_off_meta_technologies.json", {"apps_and_websites_off_meta_activity": []})
        z.writestr(root + "start_here.html", "<html></html>")
    print("wrote", out)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "sample_instagram_export.zip")
