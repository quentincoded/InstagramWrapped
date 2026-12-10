/* Instagram "Export your information" (JSON format) -> normalized dataset.
 *
 * Instagram has changed the export layout several times (old flat folders,
 * `your_instagram_activity/...`, `string_map_data` vs. `label_values`). The
 * parser therefore matches files by name and extracts fields defensively,
 * instead of relying on one exact schema.
 */
(function (global) {
  'use strict';

  // ---------- text helpers ----------

  // Instagram writes UTF-8 bytes as \u00XX escapes ("Ã©" instead of "é").
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  function fixText(s) {
    if (typeof s !== 'string' || !/[\u0080-ÿ]/.test(s)) return s;
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c > 255) return s;
      bytes[i] = c;
    }
    try { return utf8.decode(bytes); } catch (e) { return s; }
  }

  function userFromHref(href) {
    if (typeof href !== 'string') return null;
    const m = href.match(/instagram\.com\/(?:_u\/)?([A-Za-z0-9._]+)\/?(?:[?#].*)?$/);
    if (!m) return null;
    const u = m[1];
    if (['p', 'reel', 'reels', 'stories', 'explore', 'tv'].includes(u)) return null;
    return u;
  }

  // ---------- generic field finders ----------

  function topArray(j) {
    if (Array.isArray(j)) return j;
    if (j && typeof j === 'object') {
      for (const v of Object.values(j)) if (Array.isArray(v)) return v;
    }
    return [];
  }

  function findTs(o, depth) {
    depth = depth || 0;
    if (!o || typeof o !== 'object' || depth > 7) return null;
    if (!Array.isArray(o)) {
      for (const k of ['timestamp', 'creation_timestamp', 'timestamp_ms', 'taken_at', 'timestamp_value']) {
        const v = o[k];
        if (typeof v === 'number' && v > 0) return v > 1e11 ? v / 1000 : v;
      }
    }
    for (const v of (Array.isArray(o) ? o : Object.values(o))) {
      if (v && typeof v === 'object') {
        const t = findTs(v, depth + 1);
        if (t) return t;
      }
    }
    return null;
  }

  // Finds {label: L, value: "..."} anywhere inside o (new label_values format).
  function findLabel(o, labels, depth) {
    depth = depth || 0;
    if (!o || typeof o !== 'object' || depth > 8) return null;
    if (!Array.isArray(o) && typeof o.label === 'string' && labels.includes(o.label) &&
        typeof o.value === 'string' && o.value) return o.value;
    for (const v of (Array.isArray(o) ? o : Object.values(o))) {
      if (v && typeof v === 'object') {
        const r = findLabel(v, labels, depth + 1);
        if (r) return r;
      }
    }
    return null;
  }

  function mapValue(item, keys) {
    const smd = item && item.string_map_data;
    if (smd && typeof smd === 'object') {
      for (const k of keys) if (smd[k] && typeof smd[k].value === 'string' && smd[k].value) return smd[k].value;
    }
    return findLabel(item, keys);
  }

  const USER_KEYS = ['Username', 'Author', 'Media Owner', 'Owner', 'Owner username', 'Account', 'Profile'];

  function findUser(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.title === 'string' && item.title.trim()) return item.title.trim();
    const v = mapValue(item, USER_KEYS);
    if (v) return v;
    const sld = item.string_list_data;
    if (Array.isArray(sld)) {
      for (const s of sld) {
        if (s && typeof s.value === 'string' && s.value) return s.value;
        const u = s && userFromHref(s.href);
        if (u) return u;
      }
    }
    const href = findLabel(item, ['URL', 'Profile URL']);
    return userFromHref(href);
  }

  function rec(item, extra) {
    const ts = findTs(item);
    if (!ts) return null;
    const r = { ts };
    if (extra) Object.assign(r, extra);
    return r;
  }

  // ---------- post vs. reel ----------

  // Finds the first instagram.com/p/<code> or /reel/<code> link anywhere in a record.
  const MEDIA_RE = /instagram\.com\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/;
  function findMedia(o, depth) {
    depth = depth || 0;
    if (o == null || depth > 8) return null;
    if (typeof o === 'string') {
      const m = o.match(MEDIA_RE);
      return m ? { kind: m[1] === 'p' ? 'post' : 'reel', code: m[2] } : null;
    }
    if (typeof o !== 'object') return null;
    for (const v of (Array.isArray(o) ? o : Object.values(o))) {
      const r = findMedia(v, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const mediaInfo = (it) => {
    const m = findMedia(it);
    return m ? { kind: m.kind, code: m.code } : { kind: 'unknown' };
  };

  // ---------- per-category extractors ----------

  const simpleUser = (j) => topArray(j).map((it) => rec(it, { user: fixText(findUser(it)) })).filter(Boolean);
  const userAndMedia = (j) => topArray(j).map((it) => rec(it, Object.assign({ user: fixText(findUser(it)) }, mediaInfo(it)))).filter(Boolean);

  const EXTRACT = {
    likes: userAndMedia,
    commentLikes: simpleUser,
    storyLikes: simpleUser,
    saved: userAndMedia,
    followers: simpleUser,
    following: simpleUser,
    unfollowed: simpleUser,
    viewedPosts: simpleUser,
    viewedVideos: simpleUser,
    adsViewed: simpleUser,

    comments: (j, path) => topArray(j).map((it) => rec(it, {
      kind: /reels_comments/i.test(path || '') ? 'reel' : mediaInfo(it).kind,
      user: fixText(mapValue(it, ['Media Owner', 'Owner', 'Author', 'Username']) || findUser(it)),
      text: fixText(mapValue(it, ['Comment', 'Text']) || ''),
    })).filter(Boolean),

    searches: (j) => topArray(j).map((it) => rec(it, {
      term: fixText(mapValue(it, ['Search', 'Query', 'Username', 'Name']) || findUser(it) || ''),
    })).filter((r) => r && r.term),

    posts: (j) => topArray(j).map((it) => {
      const media = Array.isArray(it.media) ? it.media : [];
      return rec(it, {
        caption: fixText(it.title || (media[0] && media[0].title) || ''),
        mediaCount: Math.max(1, media.length),
      });
    }).filter(Boolean),

    stories: (j) => topArray(j).map((it) => rec(it)).filter(Boolean),
    reels: (j) => topArray(j).flatMap((it) => (Array.isArray(it.media) && it.media.length ? it.media : [it]))
      .map((it) => rec(it)).filter(Boolean),

    topics: (j) => topArray(j).map((it) => fixText(
      typeof it === 'string' ? it : mapValue(it, ['Name', 'Topic', 'Interest']) || it.title || ''
    )).filter(Boolean),
    interests: (j) => EXTRACT.topics(j),

    logins: (j) => topArray(j).map((it) => rec(it)).filter(Boolean),

    profile: (j) => {
      const items = topArray(j);
      const it = items[0] || j;
      return {
        username: fixText(mapValue(it, ['Username', 'Benutzername']) || ''),
        name: fixText(mapValue(it, ['Name']) || ''),
      };
    },
  };

  // Order matters: first match wins.
  const RULES = [
    [/messages\/(inbox|message_requests)\/[^/]+\/message_\d+\.json$/, 'messages'],
    [/(^|\/)liked_posts\.json$/, 'likes'],
    [/(^|\/)liked_comments\.json$/, 'commentLikes'],
    [/(^|\/)story_likes\.json$/, 'storyLikes'],
    [/(^|\/)(post_comments(_\d+)?|reels_comments|comments)\.json$/, 'comments'],
    [/(^|\/)saved_posts\.json$/, 'saved'],
    [/(^|\/)posts_\d+\.json$/, 'posts'],
    [/(^|\/)stories\.json$/, 'stories'],
    [/(^|\/)reels\.json$/, 'reels'],
    [/(^|\/)followers(_\d+)?\.json$/, 'followers'],
    [/(^|\/)following\.json$/, 'following'],
    [/(^|\/)recently_unfollowed_(accounts|profiles)\.json$/, 'unfollowed'],
    [/(^|\/)(account|profile|word_or_phrase|tag|keyword)_searches\.json$/, 'searches'],
    [/(^|\/)posts_viewed\.json$/, 'viewedPosts'],
    [/(^|\/)videos_watched\.json$/, 'viewedVideos'],
    [/(^|\/)ads_viewed\.json$/, 'adsViewed'],
    [/(^|\/)(recommended_topics|your_topics)\.json$/, 'topics'],
    [/(^|\/)ads_interests\.json$/, 'interests'],
    [/(^|\/)personal_information\.json$/, 'profile'],
    [/(^|\/)login_activity\.json$/, 'logins'],
  ];

  function categorize(path) {
    const p = path.toLowerCase().replace(/\\/g, '/');
    for (const [re, cat] of RULES) if (re.test(p)) return cat;
    return null;
  }

  // ---------- messages ----------

  const EMOJI_RE = /\p{Extended_Pictographic}/gu;

  function parseMessageFile(j) {
    const participants = (j.participants || []).map((p) => fixText(p.name)).filter(Boolean);
    const messages = (j.messages || []).map((m) => {
      const ts = m.timestamp_ms ? m.timestamp_ms / 1000 : findTs(m);
      if (!ts) return null;
      return {
        ts,
        sender: fixText(m.sender_name || ''),
        text: typeof m.content === 'string' ? fixText(m.content) : '',
        share: !!m.share,
        shareMedia: m.share ? findMedia(m.share) : null,
        media: !!(m.photos || m.videos || m.audio_files || m.gifs),
        call: typeof m.call_duration === 'number' ? m.call_duration : 0,
        reactions: (m.reactions || []).map((r) => ({ actor: fixText(r.actor || ''), reaction: fixText(r.reaction || '') })),
      };
    }).filter(Boolean);
    return { title: fixText(j.title || ''), participants, messages };
  }

  // ---------- main entry ----------

  /**
   * sources: array of { path: string, read: () => Promise<string> }
   * onProgress(done, total)
   */
  async function parseExport(sources, onProgress) {
    const data = {
      profile: { username: '', name: '' },
      likes: [], commentLikes: [], storyLikes: [], comments: [], saved: [],
      posts: [], stories: [], reels: [], followers: [], following: [], unfollowed: [],
      searches: [], viewedPosts: [], viewedVideos: [], adsViewed: [],
      topics: [], interests: [], logins: [],
      threads: [],
      files: [], unknownJson: [], htmlCount: 0, errors: [],
    };

    const htmlCount = sources.filter((s) => /\.html?$/i.test(s.path)).length;
    data.htmlCount = htmlCount;
    const jsonSources = sources.filter((s) => /\.json$/i.test(s.path));
    const threadMap = new Map();
    let done = 0;

    for (const src of jsonSources) {
      const cat = categorize(src.path);
      if (!cat) {
        data.unknownJson.push(src.path);
        done++;
        continue;
      }
      try {
        const j = JSON.parse(await src.read());
        if (cat === 'messages') {
          const t = parseMessageFile(j);
          const key = src.path.replace(/\/message_\d+\.json$/i, '');
          const existing = threadMap.get(key);
          if (existing) {
            existing.messages.push(...t.messages);
            for (const p of t.participants) if (!existing.participants.includes(p)) existing.participants.push(p);
          } else {
            t.request = /message_requests/i.test(src.path);
            threadMap.set(key, t);
          }
          data.files.push({ path: src.path, category: cat, count: t.messages.length });
        } else if (cat === 'profile') {
          const p = EXTRACT.profile(j);
          if (p.username) data.profile.username = p.username;
          if (p.name) data.profile.name = p.name;
          data.files.push({ path: src.path, category: cat, count: p.username ? 1 : 0 });
        } else {
          const rows = EXTRACT[cat](j, src.path);
          data[cat].push(...rows);
          data.files.push({ path: src.path, category: cat, count: rows.length });
        }
      } catch (e) {
        data.errors.push({ path: src.path, message: String(e && e.message || e) });
      }
      done++;
      if (onProgress && done % 10 === 0) onProgress(done, jsonSources.length);
    }
    if (onProgress) onProgress(done, jsonSources.length);

    data.threads = [...threadMap.values()].filter((t) => t.messages.length);
    for (const t of data.threads) t.messages.sort((a, b) => a.ts - b.ts);

    // Who am I in the DMs? The name that appears in the most threads.
    const freq = new Map();
    for (const t of data.threads) for (const p of t.participants) freq.set(p, (freq.get(p) || 0) + 1);
    let me = data.profile.name;
    if (!me || !freq.has(me)) {
      let best = 0;
      for (const [n, c] of freq) if (c > best) { best = c; me = n; }
    }
    data.me = me || '';
    data.jsonCount = jsonSources.length;
    return data;
  }

  global.IGParser = { parseExport, categorize, fixText, findUser, findTs, userFromHref };
})(typeof window !== 'undefined' ? window : globalThis);
