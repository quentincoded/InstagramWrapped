/* Turns the normalized dataset into "Wrapped" numbers for one year (or all time). */
(function (global) {
  'use strict';

  const DAY = 86400;
  const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const yearOf = (ts) => new Date(ts * 1000).getFullYear();
  const dayKey = (ts) => {
    const d = new Date(ts * 1000);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };

  function countBy(rows, keyFn) {
    const m = new Map();
    for (const r of rows) {
      const k = keyFn(r);
      if (k == null || k === '') continue;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }
  const topN = (map, n) => [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));

  /** All years that have any activity created by the user, newest first. */
  function availableYears(data) {
    const ys = new Set();
    const add = (rows) => { for (const r of rows) ys.add(yearOf(r.ts)); };
    ['likes', 'comments', 'storyLikes', 'saved', 'posts', 'stories', 'reels', 'searches', 'following'].forEach((k) => add(data[k]));
    for (const t of data.threads) add(t.messages.filter((m) => m.sender === data.me));
    return [...ys].filter((y) => y > 2009 && y < 2100).sort((a, b) => b - a);
  }

  function compute(data, year, opts) {
    opts = Object.assign({ reelSeconds: 30, likeRatio: 2 }, opts || {});
    const inYear = year === 'all' ? () => true : (r) => yearOf(r.ts) === year;
    const f = (rows) => rows.filter(inYear);

    const likes = f(data.likes);
    const comments = f(data.comments);
    const storyLikes = f(data.storyLikes);
    const commentLikes = f(data.commentLikes);
    const saved = f(data.saved);
    const posts = f(data.posts);
    const stories = f(data.stories);
    const reels = f(data.reels);
    const searches = f(data.searches);
    const newFollowers = f(data.followers);
    const newFollowing = f(data.following);

    // ----- messages -----
    const me = data.me;
    let sent = [], received = [];
    const people = new Map(); // name -> {sent, received}
    let callSeconds = 0, sharesSent = 0, mediaSent = 0, activeChats = 0;
    const reelsSentDM = [], reelsRecvDM = [];
    const emoji = new Map();
    const reactionsGiven = new Map();
    for (const t of data.threads) {
      const msgs = t.messages.filter(inYear);
      if (!msgs.length) continue;
      activeChats++;
      const others = t.participants.filter((p) => p !== me);
      const label = t.participants.length > 2 ? (t.title || others.slice(0, 3).join(', ')) : (others[0] || t.title || 'Unknown');
      const isGroup = t.participants.length > 2;
      const key = (isGroup ? 'g:' : 'p:') + label;
      const entry = people.get(key) || { name: label, group: isGroup, sent: 0, received: 0 };
      for (const m of msgs) {
        if (m.sender === me) {
          sent.push(m); entry.sent++;
          if (m.share) sharesSent++;
          if (m.shareMedia && m.shareMedia.kind === 'reel') reelsSentDM.push({ ts: m.ts, code: m.shareMedia.code });
          if (m.media) mediaSent++;
          if (m.text) for (const e of m.text.match(/\p{Extended_Pictographic}/gu) || []) emoji.set(e, (emoji.get(e) || 0) + 1);
        } else {
          received.push(m); entry.received++;
          if (m.shareMedia && m.shareMedia.kind === 'reel') reelsRecvDM.push({ ts: m.ts, code: m.shareMedia.code });
        }
        if (m.call) callSeconds += m.call;
        for (const r of m.reactions) if (r.actor === me && r.reaction) reactionsGiven.set(r.reaction, (reactionsGiven.get(r.reaction) || 0) + 1);
      }
      people.set(key, entry);
    }
    const chatList = [...people.values()].map((p) => ({ ...p, count: p.sent + p.received })).sort((a, b) => b.count - a.count);
    const topFriends = chatList.filter((c) => !c.group).slice(0, 5);
    const topGroups = chatList.filter((c) => c.group).slice(0, 3);

    // ----- accounts you interact with -----
    const likedBy = countBy(likes, (r) => r.user);
    const commentedOn = countBy(comments, (r) => r.user);
    const storyLiked = countBy(storyLikes, (r) => r.user);
    const savedFrom = countBy(saved, (r) => r.user);
    const affinity = new Map();
    const bump = (m, w) => { for (const [k, v] of m) if (k !== data.profile.username) affinity.set(k, (affinity.get(k) || 0) + v * w); };
    bump(likedBy, 1); bump(commentedOn, 3); bump(storyLiked, 1); bump(savedFrom, 2);

    // ----- when are you active (things YOU did) -----
    const actions = [
      ...likes.map((r) => ({ ts: r.ts, kind: 'Likes' })),
      ...comments.map((r) => ({ ts: r.ts, kind: 'Comments' })),
      ...storyLikes.map((r) => ({ ts: r.ts, kind: 'Story likes' })),
      ...commentLikes.map((r) => ({ ts: r.ts, kind: 'Comment likes' })),
      ...saved.map((r) => ({ ts: r.ts, kind: 'Saves' })),
      ...sent.map((r) => ({ ts: r.ts, kind: 'Messages sent' })),
      ...posts.map((r) => ({ ts: r.ts, kind: 'Posts' })),
      ...stories.map((r) => ({ ts: r.ts, kind: 'Stories' })),
      ...reels.map((r) => ({ ts: r.ts, kind: 'Reels' })),
      ...searches.map((r) => ({ ts: r.ts, kind: 'Searches' })),
    ];

    const heat = Array.from({ length: 7 }, () => new Array(24).fill(0));
    const hours = new Array(24).fill(0);
    const weekdays = new Array(7).fill(0);
    const days = new Map();
    for (const a of actions) {
      const d = new Date(a.ts * 1000);
      const wd = (d.getDay() + 6) % 7;
      heat[wd][d.getHours()]++;
      hours[d.getHours()]++;
      weekdays[wd]++;
      const k = dayKey(a.ts);
      days.set(k, (days.get(k) || 0) + 1);
    }

    // ----- daily calendar: was there any sign of you on Instagram that day? -----
    // Actions count, plus passive signals (posts/videos/ads viewed, logins) that only mark presence.
    const presence = new Map(days);
    const passive = new Map();
    for (const r of [...f(data.viewedPosts), ...f(data.viewedVideos), ...f(data.adsViewed), ...f(data.logins)]) {
      const k = dayKey(r.ts);
      passive.set(k, (passive.get(k) || 0) + 1);
      if (!presence.has(k)) presence.set(k, 0);
    }
    // Period to judge: not before your first trace in the export, not after the export was made.
    let firstTs = Infinity, lastTs = -Infinity;
    const scan = (rows) => { for (const r of rows) { if (r.ts < firstTs) firstTs = r.ts; if (r.ts > lastTs) lastTs = r.ts; } };
    // (follow dates are left out: they go back years further than the activity data does)
    ['likes', 'comments', 'storyLikes', 'commentLikes', 'saved', 'posts', 'stories', 'reels', 'searches',
      'viewedPosts', 'viewedVideos', 'adsViewed', 'logins'].forEach((k) => scan(data[k]));
    for (const t of data.threads) scan(t.messages.filter((m) => m.sender === me));
    const calendar = [];
    let inactive = [], longestBreak = null;
    if (isFinite(firstTs)) {
      const startDay = new Date(firstTs * 1000), endDay = new Date(lastTs * 1000);
      startDay.setHours(12, 0, 0, 0); endDay.setHours(12, 0, 0, 0);
      let from = startDay, to = endDay;
      if (year !== 'all') {
        const y0 = new Date(year, 0, 1, 12), y1 = new Date(year, 11, 31, 12);
        from = y0 > startDay ? y0 : startDay;
        to = y1 < endDay ? y1 : endDay;
      }
      let run = [];
      for (const d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
        const k = dayKey(d.getTime() / 1000);
        const count = days.get(k) || 0;
        const seen = presence.has(k);
        calendar.push({ day: k, count, passive: passive.get(k) || 0, seen });
        if (!seen) {
          inactive.push(k);
          run.push(k);
          if (!longestBreak || run.length > longestBreak.length) longestBreak = { start: run[0], end: k, length: run.length };
        } else run = [];
      }
    }

    // monthly series per kind
    let monthKeys;
    if (year === 'all') {
      const ys = actions.length ? actions.map((a) => yearOf(a.ts)) : [new Date().getFullYear()];
      const y0 = Math.min(...ys), y1 = Math.max(...ys);
      monthKeys = [];
      for (let y = y0; y <= y1; y++) for (let m = 0; m < 12; m++) monthKeys.push(y + '-' + m);
    } else {
      monthKeys = MONTHS.map((_, m) => year + '-' + m);
    }
    const monthly = {};
    const kinds = ['All activity', 'Likes', 'Messages sent', 'Comments', 'Story likes', 'Saves', 'Posts', 'Stories', 'Reels', 'Searches'];
    for (const k of kinds) monthly[k] = new Map(monthKeys.map((mk) => [mk, 0]));
    for (const a of actions) {
      const d = new Date(a.ts * 1000);
      const mk = d.getFullYear() + '-' + d.getMonth();
      for (const k of ['All activity', a.kind]) {
        const m = monthly[k];
        if (m && m.has(mk)) m.set(mk, m.get(mk) + 1);
      }
    }
    const monthLabel = (mk) => {
      const [y, m] = mk.split('-').map(Number);
      return year === 'all' ? MONTHS[m] + ' ' + String(y).slice(2) : MONTHS[m];
    };
    const monthlySeries = {};
    for (const k of kinds) {
      const total = [...monthly[k].values()].reduce((s, v) => s + v, 0);
      if (total > 0 || k === 'All activity') monthlySeries[k] = [...monthly[k].entries()].map(([mk, v]) => ({ label: monthLabel(mk), value: v }));
    }

    // streak
    const sortedDays = [...presence.keys()].sort();
    let longest = 0, cur = 0, prev = null, streakEnd = null;
    for (const k of sortedDays) {
      const t = Date.parse(k + 'T12:00:00') / 1000;
      cur = prev !== null && Math.round((t - prev) / DAY) === 1 ? cur + 1 : 1;
      if (cur > longest) { longest = cur; streakEnd = k; }
      prev = t;
    }
    let busiest = null;
    for (const [k, v] of days) if (!busiest || v > busiest.count) busiest = { day: k, count: v };

    const peakHour = hours.indexOf(Math.max(...hours));
    const peakWeekday = weekdays.indexOf(Math.max(...weekdays));
    const total = actions.length || 1;
    const night = hours.slice(0, 5).reduce((s, v) => s + v, 0) / total;
    const morning = hours.slice(5, 10).reduce((s, v) => s + v, 0) / total;
    let persona;
    if (!actions.length) persona = { title: 'The Mystery', blurb: 'Not much activity found for this period.' };
    else if (night > 0.15 || peakHour >= 23 || peakHour < 4) persona = { title: 'Night Owl', blurb: 'The feed is brightest after midnight.' };
    else if (morning > 0.25 || (peakHour >= 5 && peakHour < 10)) persona = { title: 'Early Bird', blurb: 'Scrolling before the coffee is even done.' };
    else if (peakHour >= 11 && peakHour < 15) persona = { title: 'Lunch-Break Scroller', blurb: 'Midday is your prime time.' };
    else if (peakHour >= 15 && peakHour < 19) persona = { title: 'Afternoon Drifter', blurb: 'The afternoon slump? You fill it with reels.' };
    else persona = { title: 'Evening Regular', blurb: 'Couch, phone, feed. Every evening.' };

    // follower circle (all-time totals, plus new this period)
    const followerSet = new Set(data.followers.map((r) => r.user));
    const followingSet = new Set(data.following.map((r) => r.user));
    let mutuals = 0;
    for (const u of followingSet) if (followerSet.has(u)) mutuals++;

    // cumulative followers over time (all time)
    const fSorted = [...data.followers].sort((a, b) => a.ts - b.ts);
    const followerGrowth = [];
    if (fSorted.length) {
      const byMonth = new Map();
      for (const r of fSorted) {
        const d = new Date(r.ts * 1000);
        const k = d.getFullYear() * 12 + d.getMonth();
        byMonth.set(k, (byMonth.get(k) || 0) + 1);
      }
      const k0 = Math.min(...byMonth.keys()), k1 = Math.max(...byMonth.keys());
      let acc = 0;
      for (let k = k0; k <= k1; k++) {
        acc += byMonth.get(k) || 0;
        followerGrowth.push({ label: MONTHS[k % 12] + ' ' + Math.floor(k / 12), value: acc });
      }
    }

    // ----- reels: what we know you saw, and an estimate of watch time -----
    const reelsLiked = likes.filter((r) => r.kind === 'reel');
    const postsLiked = likes.filter((r) => r.kind === 'post');
    const reelsSaved = saved.filter((r) => r.kind === 'reel');
    const reelsCommented = comments.filter((r) => r.kind === 'reel');
    const known = new Set();
    let anon = 0;
    for (const r of [...reelsLiked, ...reelsSaved, ...reelsCommented, ...reelsSentDM, ...reelsRecvDM]) {
      if (r.code) known.add(r.code); else known.add('#' + anon++);
    }
    const sec = Math.max(1, Number(opts.reelSeconds) || 30);
    const ratio = Math.max(1, Number(opts.likeRatio) || 2);
    const estCount = Math.max(known.size, Math.round(reelsLiked.length * ratio + reelsRecvDM.length));

    // Personal like-ratio from videos_watched.json (Instagram only keeps a short recent window).
    let calibration = null;
    const vw = data.viewedVideos;
    if (vw.length >= 10) {
      let a = Infinity, b = -Infinity;
      for (const r of vw) { if (r.ts < a) a = r.ts; if (r.ts > b) b = r.ts; }
      const likedInWindow = data.likes.filter((r) => r.kind === 'reel' && r.ts >= a && r.ts <= b).length;
      if (likedInWindow >= 3) calibration = { ratio: Math.max(1, Math.round(vw.length / likedInWindow)), watched: vw.length, liked: likedInWindow, from: a, to: b };
    }

    const reelMonthly = monthKeys.map((mk) => ({ mk, label: monthLabel(mk), value: 0 }));
    const rmIndex = new Map(reelMonthly.map((r, i) => [r.mk, i]));
    const addMonth = (ts, n) => {
      const d = new Date(ts * 1000);
      const i = rmIndex.get(d.getFullYear() + '-' + d.getMonth());
      if (i !== undefined) reelMonthly[i].value += n;
    };
    for (const r of reelsLiked) addMonth(r.ts, ratio);
    for (const r of reelsRecvDM) addMonth(r.ts, 1);
    for (const r of reelMonthly) r.value = Math.round((r.value * sec) / 360) / 10; // hours, 1 decimal

    const reelWatch = {
      liked: reelsLiked.length, postsLiked: postsLiked.length, unknownLiked: likes.length - reelsLiked.length - postsLiked.length,
      saved: reelsSaved.length, commented: reelsCommented.length, sentDM: reelsSentDM.length, receivedDM: reelsRecvDM.length,
      known: known.size, estCount, seconds: sec, ratio,
      knownHours: (known.size * sec) / 3600,
      estHours: (estCount * sec) / 3600,
      calibration,
      monthly: reelMonthly.map(({ label, value }) => ({ label, value })),
    };

    const longestComment = comments.reduce((best, c) => (c.text && (!best || c.text.length > best.text.length) ? c : best), null);
    const firstAction = actions.length ? actions.reduce((a, b) => (a.ts < b.ts ? a : b)) : null;

    return {
      year,
      username: data.profile.username || '',
      name: data.profile.name || data.me || '',
      totals: {
        likes: likes.length, comments: comments.length, storyLikes: storyLikes.length,
        commentLikes: commentLikes.length, saved: saved.length,
        posts: posts.length, stories: stories.length, reels: reels.length, searches: searches.length,
        sent: sent.length, received: received.length, activeChats, callMinutes: Math.round(callSeconds / 60),
        sharesSent, mediaSent, actions: actions.length,
        newFollowers: newFollowers.length, newFollowing: newFollowing.length,
        followers: followerSet.size, following: followingSet.size, mutuals,
        activeDays: presence.size,
      },
      topLiked: topN(likedBy, 10),
      topCommented: topN(commentedOn, 10),
      topStoryLiked: topN(storyLiked, 10),
      topSaved: topN(savedFrom, 10),
      topAccounts: topN(affinity, 10),
      topSearches: topN(countBy(searches, (r) => r.term.toLowerCase()), 10),
      topFriends, topGroups, chatList: chatList.slice(0, 10),
      topEmoji: topN(emoji, 5),
      topReactions: topN(reactionsGiven, 5),
      heat, hours, weekdays, weekdayNames: WEEKDAYS,
      peakHour, peakWeekday: WEEKDAYS[peakWeekday], persona,
      nightShare: night,
      busiest, longestStreak: longest, streakEnd,
      calendar, inactiveDays: inactive, longestBreak,
      monthlySeries, followerGrowth,
      longestComment, firstAction, reelWatch,
      topics: [...new Set(data.topics.length ? data.topics : data.interests)].slice(0, 12),
    };
  }

  global.IGStats = { compute, availableYears };
})(typeof window !== 'undefined' ? window : globalThis);
