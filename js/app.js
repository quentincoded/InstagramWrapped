(function () {
  'use strict';
  const { esc, fmt } = Charts;
  const $ = (sel) => document.querySelector(sel);

  let DATA = null;
  let STATS = null;
  let YEAR = null;
  const REEL_KEY = 'reelOpts.v2';
  const REEL_OPTS = Object.assign({ reelSeconds: 30, likeRatio: 2 }, JSON.parse(localStorage.getItem(REEL_KEY) || '{}'));

  // ------------------------------------------------------------------ loading

  async function sourcesFromFiles(files) {
    const sources = [];
    for (const f of files) {
      const path = f.webkitRelativePath || f.relPath || f.name;
      if (/\.zip$/i.test(f.name)) {
        setStatus('Reading ' + f.name + ' …');
        const entries = await MiniZip.listEntries(f);
        for (const e of entries) {
          if (/\.(json|html?)$/i.test(e.name)) sources.push({ path: e.name, read: () => MiniZip.readText(e) });
        }
      } else if (/\.(json|html?)$/i.test(f.name)) {
        sources.push({ path, read: () => f.text() });
      }
    }
    return sources;
  }

  // Recursively collect files from a drag & drop (supports dropped folders).
  async function filesFromDrop(dt) {
    const out = [];
    const items = [...(dt.items || [])].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!items.length) return [...dt.files];
    async function walk(entry, prefix) {
      if (entry.isFile) {
        await new Promise((res) => entry.file((f) => { f.relPath = prefix + f.name; out.push(f); res(); }, res));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        let batch;
        do {
          batch = await new Promise((res) => reader.readEntries(res, () => res([])));
          for (const e of batch) await walk(e, prefix + entry.name + '/');
        } while (batch.length);
      }
    }
    for (const e of items) await walk(e, '');
    return out;
  }

  function setStatus(msg, isError) {
    const s = $('#status');
    s.textContent = msg;
    s.className = 'status' + (isError ? ' error' : '');
    s.hidden = !msg;
  }

  async function load(files) {
    try {
      if (!('DecompressionStream' in window)) throw new Error('This browser is too old to unzip files. Please use a current Chrome, Edge, Firefox or Safari.');
      setStatus('Opening your export …');
      const sources = await sourcesFromFiles(files);
      if (!sources.length) throw new Error('No JSON files found. Select the ZIP file(s) you downloaded from Instagram, or the unzipped folder.');
      const data = await IGParser.parseExport(sources, (d, t) => setStatus(`Analysing files … ${d} / ${t}`));
      const recognized = data.files.length;
      if (!recognized) {
        if (data.htmlCount) throw new Error('This export is in HTML format. Request a new export and choose "JSON" as the format (see the steps below).');
        throw new Error('None of the files look like an Instagram export. Did you pick the right ZIP?');
      }
      DATA = data;
      setStatus('');
      startApp();
    } catch (e) {
      console.error(e);
      setStatus(e.message || String(e), true);
    }
  }

  // ------------------------------------------------------------------ app shell

  function startApp() {
    const years = IGStats.availableYears(DATA);
    const sel = $('#year');
    sel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join('') + '<option value="all">All time</option>';
    YEAR = years.length ? years[0] : 'all';
    sel.value = String(YEAR);
    sel.onchange = () => { YEAR = sel.value === 'all' ? 'all' : Number(sel.value); refresh(); };
    $('#landing').hidden = true;
    $('#app').hidden = false;
    refresh();
    showTab('wrapped');
  }

  function refresh() {
    STATS = IGStats.compute(DATA, YEAR, REEL_OPTS);
    buildSlides();
    renderDashboard();
    renderDataCheck();
  }

  function showTab(name) {
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === name);
    for (const p of document.querySelectorAll('.panel')) p.hidden = p.id !== 'panel-' + name;
    Charts.hideTip();
    if (name === 'dashboard') renderDashboard();
    if (name === 'wrapped') goSlide(0);
  }

  // ------------------------------------------------------------------ wrapped slides

  let slides = [];
  let slideIdx = 0;

  const yearLabel = () => (YEAR === 'all' ? 'all time' : String(YEAR));
  const big = (n) => `<div class="big" data-count="${n}">0</div>`;
  const handle = (u) => (u && !/\s/.test(u) ? '@' + esc(u) : esc(u || ''));
  const hourLabel = (h) => {
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(h).padStart(2, '0')}:00 <small>(${h12} ${ampm})</small>`;
  };
  const prettyDay = (k) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  function duration(hours) {
    if (hours < 1) return Math.round(hours * 60) + ' min';
    if (hours < 10) return hours.toFixed(1) + ' h';
    return fmt(Math.round(hours)) + ' h';
  }

  function daysInPeriod() {
    if (YEAR === 'all') return Math.max(1, STATS.totals.activeDays);
    const now = new Date();
    if (YEAR === now.getFullYear()) return Math.max(1, Math.ceil((now - new Date(YEAR, 0, 1)) / 864e5));
    return (YEAR % 4 === 0 && (YEAR % 100 !== 0 || YEAR % 400 === 0)) ? 366 : 365;
  }

  function list(rows, unit, isHandle, start) {
    return `<ol class="slide-list" style="counter-reset: r ${(start || 1) - 1}">` + rows.map((r) =>
      `<li><span class="sl-name">${isHandle ? handle(r.name) : esc(r.name)}</span><span class="sl-v">${fmt(r.count)} ${unit}</span></li>`
    ).join('') + '</ol>';
  }

  function buildSlides() {
    const s = STATS, t = s.totals;
    const out = [];
    const who = s.username ? '@' + esc(s.username) : esc(s.name || 'you');

    out.push({ bg: 'g1', html: `
      <p class="kicker">${who}</p>
      <h1 class="headline">Your ${esc(yearLabel())} on Instagram,<br><em>wrapped.</em></h1>
      <p class="hint">Tap or press → to continue</p>` });

    if (t.likes) {
      const per = t.likes / daysInPeriod();
      const fav = s.topLiked[0];
      out.push({ bg: 'g2', html: `
        <p class="kicker">You double-tapped</p>${big(t.likes)}<p class="sub">posts and reels</p>
        <p class="line">That's about <b>${per >= 10 ? Math.round(per) : per.toFixed(1)}</b> likes a day.</p>
        ${fav ? `<p class="line">Your favourite account to like: <b>${handle(fav.name)}</b> (${fmt(fav.count)}×)</p>` : ''}` });
    }

    const rw = s.reelWatch;
    if (rw.known > 0) {
      const h = rw.estHours;
      const bigVal = h >= 10 ? `${big(Math.round(h))}<p class="sub">hours of reels</p>` : `${big(Math.round(h * 60))}<p class="sub">minutes of reels</p>`;
      out.push({ bg: 'g8', html: `
        <p class="kicker">Reels time, estimated</p>${bigVal}
        ${h >= 24 ? `<p class="line">That's <b>${(h / 24).toFixed(1)} full days</b> of nonstop scrolling.</p>` : ''}
        <p class="line">About <b>${fmt(rw.estCount)}</b> reels at ~${rw.seconds}s each.</p>
        <p class="line">You liked <b>${fmt(rw.liked)}</b> reels${rw.postsLiked ? ` (vs. ${fmt(rw.postsLiked)} photo posts)` : ''}${rw.receivedDM ? ` and friends sent you <b>${fmt(rw.receivedDM)}</b>` : ''}.</p>
        <p class="fine">Estimate: you like ~1 in ${rw.ratio} reels you watch. Bare minimum from reels you liked, saved, commented on or got in DMs: ${duration(rw.knownHours)}. Change the assumptions in the dashboard.</p>` });
    }

    if (s.topAccounts.length >= 3) {
      out.push({ bg: 'g3', html: `
        <p class="kicker">Your top accounts</p>
        <h2 class="title">The ones you couldn't stop engaging with</h2>
        ${list(s.topAccounts.slice(0, 5), 'pts', true)}
        <p class="fine">Points: like = 1, story like = 1, save = 2, comment = 3</p>` });
    }

    if (t.sent) {
      out.push({ bg: 'g4', html: `
        <p class="kicker">In the DMs you sent</p>${big(t.sent)}<p class="sub">messages</p>
        <p class="line">and received <b>${fmt(t.received)}</b>, across <b>${fmt(t.activeChats)}</b> chats.</p>
        ${t.sharesSent ? `<p class="line">You forwarded <b>${fmt(t.sharesSent)}</b> posts &amp; reels to friends.</p>` : ''}
        ${t.callMinutes ? `<p class="line">Plus <b>${fmt(t.callMinutes)}</b> minutes on calls.</p>` : ''}` });
    }

    if (s.topFriends.length) {
      const f = s.topFriends[0];
      out.push({ bg: 'g5', html: `
        <p class="kicker">Your #1 chat</p>
        <h2 class="title huge-name">${esc(f.name)}</h2>
        <p class="line"><b>${fmt(f.count)}</b> messages between you (${fmt(f.sent)} from you, ${fmt(f.received)} from them).</p>
        ${s.topFriends.length > 1 ? '<p class="kicker small">The rest of your inner circle</p>' + list(s.topFriends.slice(1, 5).map((x) => ({ name: x.name, count: x.count })), 'msgs', false, 2) : ''}` });
    }

    if (s.topEmoji.length) {
      const e = s.topEmoji[0];
      out.push({ bg: 'g6', html: `
        <p class="kicker">Your signature emoji</p>
        <div class="emoji">${esc(e.name)}</div>
        <p class="line">used <b>${fmt(e.count)}</b> times in your messages</p>
        ${s.topEmoji.length > 1 ? `<p class="line runners">${s.topEmoji.slice(1).map((x) => `${esc(x.name)} <small>${fmt(x.count)}</small>`).join('&nbsp;&nbsp; ')}</p>` : ''}` });
    }

    if (t.actions) {
      out.push({ bg: 'g7', html: `
        <p class="kicker">Your Instagram personality</p>
        <h2 class="title huge-name">${esc(s.persona.title)}</h2>
        <p class="line">${esc(s.persona.blurb)}</p>
        <p class="line">Power hour: <b>${hourLabel(s.peakHour)}</b></p>
        <p class="line">Busiest weekday: <b>${esc(s.peakWeekday)}</b></p>
        <div class="clock">${s.hours.map((v, h) => `<span style="height:${Math.max(4, (v / Math.max(...s.hours)) * 100)}%" title="${h}:00"></span>`).join('')}</div>
        <p class="fine">Your activity per hour of the day, 0–23h</p>` });
    }

    if (s.busiest) {
      out.push({ bg: 'g8', html: `
        <p class="kicker">Your biggest day</p>
        <h2 class="title">${esc(prettyDay(s.busiest.day))}</h2>
        <p class="line"><b>${fmt(s.busiest.count)}</b> likes, messages, comments &amp; more in one day.</p>
        <div class="stat-pair">
          <div><div class="mid" data-count="${t.activeDays}">0</div><span>days active</span></div>
          <div><div class="mid" data-count="${s.longestStreak}">0</div><span>day longest streak</span></div>
        </div>` });
    }

    if (s.calendar.length > 7) {
      const off = s.inactiveDays, lb = s.longestBreak, total = s.calendar.length;
      const pad = (new Date(s.calendar[0].day + 'T12:00:00').getDay() + 6) % 7;
      const mini = `<div class="mini-cal">${'<i class="pad"></i>'.repeat(pad)}${s.calendar.map((d) => `<i class="${d.seen ? (d.count ? 'on' : 'pass') : 'off'}"></i>`).join('')}</div>`;
      out.push({ bg: 'g7', html: off.length ? `
        <p class="kicker">Days off Instagram</p>${big(off.length)}<p class="sub">day${off.length === 1 ? '' : 's'} without a trace</p>
        <p class="line">You showed up on <b>${fmt(total - off.length)}</b> of ${fmt(total)} days.</p>
        ${lb && lb.length > 1 ? `<p class="line">Longest break: <b>${fmt(lb.length)} days</b>, ${esc(new Date(lb.start + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))} – ${esc(new Date(lb.end + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}.</p>` : ''}
        ${mini}<p class="fine">Each square is a day. Dark = no likes, messages, comments or views recorded.</p>` : `
        <p class="kicker">Days off Instagram</p>${big(0)}<p class="sub">Not a single one.</p>
        <p class="line">Every one of the <b>${fmt(total)}</b> days has activity in your export.</p>
        ${mini}<p class="fine">Each square is a day.</p>` });
    }

    if (t.posts + t.stories + t.reels > 0) {
      out.push({ bg: 'g2', html: `
        <p class="kicker">You, the creator</p>
        <div class="stat-stack">
          ${t.posts ? `<div><div class="mid" data-count="${t.posts}">0</div><span>posts</span></div>` : ''}
          ${t.stories ? `<div><div class="mid" data-count="${t.stories}">0</div><span>stories</span></div>` : ''}
          ${t.reels ? `<div><div class="mid" data-count="${t.reels}">0</div><span>reels</span></div>` : ''}
        </div>` });
    }

    if (t.comments) {
      const lc = s.longestComment;
      const text = lc ? (lc.text.length > 160 ? lc.text.slice(0, 157) + '…' : lc.text) : '';
      out.push({ bg: 'g3', html: `
        <p class="kicker">You left</p>${big(t.comments)}<p class="sub">comments</p>
        ${s.topCommented[0] ? `<p class="line">Mostly under <b>${handle(s.topCommented[0].name)}</b>'s posts (${fmt(s.topCommented[0].count)}).</p>` : ''}
        ${text ? `<blockquote>“${esc(text)}”<cite>your longest comment${lc.user ? ', on ' + handle(lc.user) : ''}</cite></blockquote>` : ''}` });
    }

    if (t.saved || t.searches || t.storyLikes) {
      out.push({ bg: 'g4', html: `
        <p class="kicker">Little habits</p>
        <div class="stat-stack">
          ${t.storyLikes ? `<div><div class="mid" data-count="${t.storyLikes}">0</div><span>stories liked</span></div>` : ''}
          ${t.saved ? `<div><div class="mid" data-count="${t.saved}">0</div><span>posts saved${s.topSaved[0] ? ', most from ' + handle(s.topSaved[0].name) : ''}</span></div>` : ''}
          ${t.searches ? `<div><div class="mid" data-count="${t.searches}">0</div><span>searches${s.topSearches[0] ? ', top: “' + esc(s.topSearches[0].name) + '”' : ''}</span></div>` : ''}
        </div>` });
    }

    if (t.followers || t.following) {
      out.push({ bg: 'g5', html: `
        <p class="kicker">Your circle</p>
        <div class="stat-stack">
          <div><div class="mid">+<span data-count="${t.newFollowers}">0</span></div><span>new followers ${YEAR === 'all' ? '' : 'in ' + YEAR}</span></div>
          <div><div class="mid">+<span data-count="${t.newFollowing}">0</span></div><span>accounts you started following</span></div>
        </div>
        <p class="line">Today: <b>${fmt(t.followers)}</b> followers, <b>${fmt(t.following)}</b> following, <b>${fmt(t.mutuals)}</b> mutuals.</p>` });
    }

    if (s.topics.length) {
      out.push({ bg: 'g6', html: `
        <p class="kicker">Instagram thinks you're into</p>
        <div class="chips">${s.topics.map((x) => `<span>${esc(x)}</span>`).join('')}</div>
        <p class="fine">From the topics Instagram uses to pick your recommendations</p>` });
    }

    // summary card
    const sumRows = summaryStats();
    out.push({ bg: 'g1', summary: true, html: `
      <div class="summary">
        <p class="kicker">${who} · ${esc(yearLabel())}</p>
        <h2 class="title">${esc(s.persona.title)}</h2>
        <div class="sum-grid">
          <div><h3>Top accounts</h3><ol>${s.topAccounts.slice(0, 5).map((a) => `<li>${handle(a.name)}</li>`).join('') || '<li>—</li>'}</ol></div>
          <div><h3>Top chats</h3><ol>${s.topFriends.slice(0, 5).map((a) => `<li>${esc(a.name)}</li>`).join('') || '<li>—</li>'}</ol></div>
        </div>
        <div class="sum-stats">${sumRows.slice(0, 6).map(([k, v]) => `<div><b>${esc(v)}</b><span>${k}</span></div>`).join('')}</div>
      </div>` });

    slides = out;
    const stage = $('#stage');
    stage.innerHTML = `<div class="progress">${slides.map(() => '<span><i></i></span>').join('')}</div>` +
      slides.map((sl, i) => `<section class="slide ${sl.bg}" data-i="${i}"><div class="slide-inner">${sl.html}</div></section>`).join('');
    slideIdx = 0;
    goSlide(0);
  }

  function summaryStats() {
    const t = STATS.totals, rw = STATS.reelWatch;
    const rows = [
      ['Likes', t.likes], ['Messages sent', t.sent], ['Comments', t.comments],
      ['Days active', t.activeDays], ['Stories posted', t.stories], ['Longest streak (days)', STATS.longestStreak],
    ].filter((r) => r[1]).map(([k, v]) => [k, fmt(v)]);
    if (rw.known > 0) rows.splice(3, 0, ['Reels watched (est.)', duration(rw.estHours)]);
    return rows;
  }

  function downloadCard() {
    const s = STATS;
    ShareCard.download({
      who: s.username ? '@' + s.username : (s.name || 'me'),
      period: YEAR === 'all' ? 'All time' : String(YEAR),
      persona: s.persona.title,
      accounts: s.topAccounts.slice(0, 5).map((a) => (/\s/.test(a.name) ? a.name : '@' + a.name)),
      chats: s.topFriends.slice(0, 5).map((f) => f.name),
      stats: summaryStats(),
    }, `instagram-wrapped-${YEAR === 'all' ? 'all-time' : YEAR}.png`);
  }

  function countUp(root) {
    for (const n of root.querySelectorAll('[data-count]')) {
      const target = Number(n.dataset.count);
      const t0 = performance.now(), dur = 900;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        n.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  function goSlide(i) {
    if (!slides.length) return;
    slideIdx = Math.max(0, Math.min(slides.length - 1, i));
    const secs = document.querySelectorAll('#stage .slide');
    secs.forEach((s, k) => s.classList.toggle('on', k === slideIdx));
    document.querySelectorAll('#stage .progress span').forEach((p, k) => p.classList.toggle('done', k <= slideIdx));
    countUp(secs[slideIdx]);
    $('#slide-prev').disabled = slideIdx === 0;
    $('#slide-next').textContent = slideIdx === slides.length - 1 ? 'Open dashboard →' : 'Next →';
    $('#slide-download').hidden = !slides[slideIdx].summary;
  }
  function nextSlide() {
    if (slideIdx === slides.length - 1) showTab('dashboard');
    else goSlide(slideIdx + 1);
  }

  // ------------------------------------------------------------------ dashboard

  function renderDashboard() {
    if (!STATS || $('#panel-dashboard').hidden) return;
    const s = STATS, t = s.totals;
    const kpis = [
      ['Likes given', t.likes], ['Messages sent', t.sent], ['Messages received', t.received], ['Comments', t.comments],
      ['Story likes', t.storyLikes], ['Saves', t.saved], ['Posts · Stories · Reels', `${fmt(t.posts)} · ${fmt(t.stories)} · ${fmt(t.reels)}`],
      ['Active days', t.activeDays], ['New followers', t.newFollowers], ['Followers (now)', t.followers],
    ];
    $('#kpis').innerHTML = kpis.map(([k, v]) => `<div class="kpi"><span>${k}</span><b>${typeof v === 'number' ? fmt(v) : v}</b></div>`).join('');

    // monthly
    const mSel = $('#monthly-metric');
    const keys = Object.keys(s.monthlySeries);
    const prev = mSel.value;
    mSel.innerHTML = keys.map((k) => `<option>${k}</option>`).join('');
    mSel.value = keys.includes(prev) ? prev : keys[0];
    const drawMonthly = () => {
      const rows = s.monthlySeries[mSel.value];
      Charts.bars($('#chart-monthly'), rows, { unit: mSel.value.toLowerCase() });
      Charts.table($('#table-monthly'), ['Month', mSel.value], rows.map((r) => [r.label, r.value]));
    };
    mSel.onchange = drawMonthly;
    drawMonthly();

    renderReels();
    renderCalendar();

    Charts.heatmap($('#chart-heat'), s.heat, s.weekdayNames);
    Charts.table($('#table-heat'), ['Day', ...Array.from({ length: 24 }, (_, h) => String(h))], s.heat.map((r, d) => [s.weekdayNames[d].slice(0, 3), ...r]));
    $('#heat-note').textContent = t.actions ? `Peak: ${s.peakWeekday}s around ${String(s.peakHour).padStart(2, '0')}:00 · ${Math.round(s.nightShare * 100)}% of your activity is between midnight and 5 AM` : '';

    const aSel = $('#accounts-source');
    const sources = { 'Overall (weighted)': [s.topAccounts, 'pts'], 'Likes': [s.topLiked, 'likes'], 'Comments': [s.topCommented, 'comments'], 'Story likes': [s.topStoryLiked, 'story likes'], 'Saved from': [s.topSaved, 'saves'] };
    if (!aSel.options.length) aSel.innerHTML = Object.keys(sources).map((k) => `<option>${k}</option>`).join('');
    const drawAccounts = () => { const [rows, unit] = sources[aSel.value]; Charts.ranked($('#chart-accounts'), rows.map((r) => ({ ...r, name: '@' + r.name })), { unit }); };
    aSel.onchange = drawAccounts;
    drawAccounts();

    Charts.ranked($('#chart-chats'), s.chatList.map((c) => ({ name: c.name + (c.group ? ' 👥' : ''), count: c.count, sub: `${fmt(c.sent)} sent · ${fmt(c.received)} received` })), { unit: 'messages' });

    const fg = s.followerGrowth;
    $('#card-followers').hidden = fg.length < 2;
    if (fg.length >= 2) {
      Charts.line($('#chart-followers'), fg, { unit: 'followers' });
      Charts.table($('#table-followers'), ['Month', 'Followers'], fg.map((r) => [r.label, r.value]));
    }

    Charts.ranked($('#chart-searches'), s.topSearches, { unit: 'searches' });
    $('#topics').innerHTML = s.topics.length ? s.topics.map((x) => `<span>${esc(x)}</span>`).join('') : '<p class="empty">No topics in this export.</p>';
  }

  function renderReels() {
    const rw = STATS.reelWatch;
    $('#reel-seconds').value = REEL_OPTS.reelSeconds;
    $('#reel-ratio').value = REEL_OPTS.likeRatio;
    $('#reel-known').textContent = duration(rw.knownHours);
    $('#reel-known-sub').textContent = `${fmt(rw.known)} reels × ${rw.seconds}s`;
    $('#reel-est').textContent = duration(rw.estHours);
    $('#reel-est-sub').textContent = `≈ ${fmt(rw.estCount)} reels × ${rw.seconds}s` + (rw.estHours >= 24 ? ` · ${(rw.estHours / 24).toFixed(1)} days` : '');
    const cal = $('#reel-calibrate');
    cal.hidden = !rw.calibration || rw.calibration.ratio === REEL_OPTS.likeRatio;
    if (rw.calibration) {
      cal.textContent = `Use my ratio (1 in ${rw.calibration.ratio})`;
      cal.title = `From your watch history: ${rw.calibration.watched} videos watched vs. ${rw.calibration.liked} reels liked in the same period`;
    }
    Charts.table($('#reel-breakdown'), ['What', 'Count'], [
      ['Reels liked', rw.liked], ['Photo posts liked', rw.postsLiked], ...(rw.unknownLiked ? [['Likes (type unknown)', rw.unknownLiked]] : []),
      ['Reels saved', rw.saved], ['Reels commented on', rw.commented], ['Reels you sent in DMs', rw.sentDM], ['Reels sent to you', rw.receivedDM],
    ]);
    Charts.bars($('#chart-reels'), rw.monthly, { unit: 'hours (est.)', height: 200 });
  }

  function renderCalendar() {
    const s = STATS, cal = s.calendar, off = s.inactiveDays;
    Charts.calendar($('#chart-calendar'), cal);
    $('#chart-calendar').classList.toggle('highlight-off', $('#cal-highlight').checked);
    if (!cal.length) { $('#cal-note').textContent = ''; $('#cal-off-details').hidden = true; return; }
    const short = (k) => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
    const lb = s.longestBreak;
    $('#cal-note').innerHTML = `Seen on <b>${fmt(cal.length - off.length)}</b> of ${fmt(cal.length)} days (${short(cal[0].day)} – ${short(cal[cal.length - 1].day)}) · ` +
      (off.length ? `<b>${fmt(off.length)}</b> day${off.length === 1 ? '' : 's'} with no recorded activity` +
        (lb ? ` · longest break: <b>${fmt(lb.length)}</b> day${lb.length === 1 ? '' : 's'}${lb.length > 1 ? ` (${short(lb.start)} – ${short(lb.end)})` : ` (${short(lb.start)})`}` : '')
        : '<b>not a single day off</b>') +
      ` · longest streak: <b>${fmt(s.longestStreak)}</b> days`;
    $('#cal-off-details').hidden = !off.length;
    $('#cal-off-summary').textContent = `Show the ${fmt(off.length)} day${off.length === 1 ? '' : 's'} with no recorded activity`;
    $('#cal-off-list').innerHTML = off.map((k) => `<span>${esc(new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</span>`).join('');
  }

  function setReelOpts(patch) {
    Object.assign(REEL_OPTS, patch);
    localStorage.setItem(REEL_KEY, JSON.stringify(REEL_OPTS));
    refresh();
  }

  // ------------------------------------------------------------------ data check

  const CAT_LABELS = {
    likes: 'Liked posts', commentLikes: 'Liked comments', storyLikes: 'Story likes', comments: 'Your comments', saved: 'Saved posts',
    posts: 'Your posts', stories: 'Your stories', reels: 'Your reels', followers: 'Followers', following: 'Following', unfollowed: 'Recently unfollowed',
    searches: 'Searches', viewedPosts: 'Posts viewed', viewedVideos: 'Videos watched', adsViewed: 'Ads viewed', topics: 'Your topics',
    interests: 'Ad interests', profile: 'Profile info', logins: 'Logins', messages: 'Messages (files)',
  };

  function renderDataCheck() {
    const d = DATA;
    const byCat = new Map();
    for (const f of d.files) {
      const e = byCat.get(f.category) || { files: 0, records: 0 };
      e.files++; e.records += f.count;
      byCat.set(f.category, e);
    }
    const range = (rows) => {
      if (!rows || !rows.length || rows[0].ts === undefined) return '';
      let a = Infinity, b = -Infinity;
      for (const r of rows) { if (r.ts < a) a = r.ts; if (r.ts > b) b = r.ts; }
      const f = (x) => new Date(x * 1000).toLocaleDateString();
      return f(a) + ' – ' + f(b);
    };
    const rows = [...byCat.entries()].map(([cat, e]) => {
      const rr = cat === 'messages' ? d.threads.flatMap((t) => t.messages) : d[cat];
      return [CAT_LABELS[cat] || cat, e.files, cat === 'messages' ? `${fmt(e.records)} messages in ${fmt(d.threads.length)} chats` : fmt(e.records), Array.isArray(rr) ? range(rr) : ''];
    });
    Charts.table($('#check-table'), ['Category', 'Files', 'Records', 'Date range'], rows);

    const warn = [];
    const want = ['likes', 'messages', 'followers', 'following', 'comments'];
    for (const w of want) if (!byCat.has(w)) warn.push(`No <b>${CAT_LABELS[w]}</b> found. If you expected them, make sure you exported <i>All available information</i> for <i>All time</i>.`);
    if (byCat.has('messages') && !d.me) warn.push('Could not work out which chat participant is you.');
    if (d.errors.length) warn.push(`${d.errors.length} file(s) could not be read: ` + d.errors.slice(0, 5).map((e) => `<code>${esc(e.path)}</code> (${esc(e.message)})`).join(', '));
    $('#check-warn').innerHTML = warn.length ? warn.map((w) => `<li>${w}</li>`).join('') : '<li class="ok">Everything important was found. 🎉</li>';
    $('#check-meta').innerHTML = `Read <b>${fmt(d.jsonCount)}</b> JSON files · recognized <b>${fmt(d.files.length)}</b> · you appear in DMs as <b>${esc(d.me || '—')}</b>` +
      (d.profile.username ? ` · username <b>@${esc(d.profile.username)}</b>` : '');
    $('#check-unknown').innerHTML = d.unknownJson.slice(0, 300).map((p) => `<li><code>${esc(p)}</code></li>`).join('');
    $('#check-unknown-count').textContent = d.unknownJson.length;
  }

  // ------------------------------------------------------------------ wiring

  function init() {
    const drop = $('#drop');
    $('#pick-zip').onclick = () => $('#input-zip').click();
    $('#pick-folder').onclick = () => $('#input-folder').click();
    $('#input-zip').onchange = (e) => load([...e.target.files]);
    $('#input-folder').onchange = (e) => load([...e.target.files]);
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', async (e) => load(await filesFromDrop(e.dataTransfer)));

    $('#cal-highlight').onchange = (e) => $('#chart-calendar').classList.toggle('highlight-off', e.target.checked);
    $('#reel-seconds').onchange = (e) => setReelOpts({ reelSeconds: Math.min(180, Math.max(5, Number(e.target.value) || 30)) });
    $('#reel-ratio').onchange = (e) => setReelOpts({ likeRatio: Math.min(200, Math.max(1, Number(e.target.value) || 2)) });
    $('#reel-calibrate').onclick = () => STATS.reelWatch.calibration && setReelOpts({ likeRatio: STATS.reelWatch.calibration.ratio });

    for (const b of document.querySelectorAll('.tab')) b.onclick = () => showTab(b.dataset.tab);
    $('#reset').onclick = () => location.reload();
    $('#slide-prev').onclick = () => goSlide(slideIdx - 1);
    $('#slide-download').onclick = downloadCard;
    $('#download-card').onclick = downloadCard;
    $('#slide-next').onclick = nextSlide;
    $('#stage').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX - r.left < r.width / 3) goSlide(slideIdx - 1); else nextSlide();
    });
    document.addEventListener('keydown', (e) => {
      if ($('#panel-wrapped').hidden || $('#app').hidden) return;
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); nextSlide(); }
      if (e.key === 'ArrowLeft') goSlide(slideIdx - 1);
    });
    for (const b of document.querySelectorAll('[data-toggle-table]')) {
      b.onclick = () => {
        const tbl = document.getElementById(b.dataset.toggleTable);
        tbl.hidden = !tbl.hidden;
        b.textContent = tbl.hidden ? 'Show table' : 'Hide table';
      };
    }
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(renderDashboard, 150); });

    // Testing hook: index.html#demo=<url-of-zip> (only works when served over http://)
    const m = location.hash.match(/^#demo=(.+)$/);
    if (m) {
      fetch(decodeURIComponent(m[1])).then((r) => r.blob()).then((b) => load([new File([b], 'demo.zip')]))
        .then(() => { const tab = new URLSearchParams(location.search).get('tab'); if (tab) showTab(tab); });
    }
  }

  init();
})();
