// Shared by every page: dialogs, sending forms, the "Talk to Michael" widget, header and toast.
// Settings (email, phone, form endpoint) come from window.VEMIAN, written into each page by source/build.mjs.
(() => {
  const C = window.VEMIAN;
  const html = document.documentElement;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // ---------- analytics hook: Tag Manager (when installed) reads these events ----------
  window.dataLayer = window.dataLayer || [];
  const track = (event, params = {}) => window.dataLayer.push({ event, ...params });

  // ---------- dates and money ----------
  const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  function avail(iso) {
    const today = todayISO();
    if (!iso || iso === 'now' || iso <= today) return { now: true, label: 'Available now', short: 'Now', sort: today };
    const [y, m, d] = iso.split('-').map(Number);
    const md = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const short = y === Number(today.slice(0, 4)) ? md : `${md}, ${y}`;
    return { now: false, label: `Available ${short}`, short, sort: iso };
  }
  const money = (n) => '$' + Number(n).toLocaleString('en-CA');

  // ---------- dialogs ----------
  let locks = 0;
  function openDlg(d) {
    if (!d || d.open) return;
    d.showModal();
    locks++;
    html.classList.add('no-scroll');
  }
  function closeDlg(d) {
    if (!d || !d.open || d.classList.contains('closing')) return Promise.resolve();
    return new Promise((resolve) => {
      const finish = () => { d.classList.remove('closing'); d.close(); resolve(); };
      if (reduceMotion.matches) return finish();
      d.classList.add('closing');
      setTimeout(finish, 190);
    });
  }
  // 'close' doesn't bubble, so listen in the capture phase.
  document.addEventListener('close', (e) => {
    if (e.target.tagName !== 'DIALOG') return;
    locks = Math.max(0, locks - 1);
    if (!locks) html.classList.remove('no-scroll');
  }, true);
  $$('dialog').forEach((d) => {
    d.addEventListener('cancel', (e) => { e.preventDefault(); closeDlg(d); });
    let downOnBackdrop = false;
    d.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === d; });
    d.addEventListener('click', (e) => { if (e.target === d && downOnBackdrop) closeDlg(d); });
    $$('[data-close]', d).forEach((b) => b.addEventListener('click', () => closeDlg(d)));
  });

  // ---------- toast ----------
  let toastTimer;
  function toast(msg) {
    let t = $('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- sending ----------
  // Posts JSON as text/plain (no CORS preflight, which Google Apps Script can't answer).
  // Without an endpoint, opens the visitor's email app with the message filled in.
  // The script's answer stays in send.reply (an application's co-applicant code, for one).
  async function send(payload) {
    const body = { ...payload, page: location.href, sentAt: new Date().toISOString() };
    send.reply = null;
    if (!C.endpoint) { mailto(body); return 'mail'; }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120000);
    try {
      const res = await fetch(C.endpoint, { method: 'POST', body: JSON.stringify(body), signal: ctrl.signal });
      let data = {};
      try { data = await res.json(); } catch { /* non-JSON answer */ }
      // Only the script's own "ok: true" counts as sent. Google answers some failures with an HTML page and status
      // 200 (a broken deployment, a missing permission): that must show the error, not "Thank you".
      if (!res.ok || data.ok !== true) throw new Error(data.error || `HTTP ${res.status}${data.ok === undefined ? ', not the forms script' : ''}`);
      send.reply = data;
      return 'sent';
    } finally { clearTimeout(timer); }
  }
  function mailto(body) {
    const lines = [];
    (body.sections || []).forEach((s) => {
      lines.push(`— ${s.title} —`);
      s.rows.forEach(([k, v]) => { if (v) lines.push(`${k}: ${v}`); });
      lines.push('');
    });
    if (body.files?.length) lines.push('(Please attach your documents to this email.)');
    const url = `mailto:${C.email}?subject=${encodeURIComponent(body.subject || 'Message from vemianpm.com')}&body=${encodeURIComponent(lines.join('\n'))}`;
    location.href = url.length > 7800 ? url.slice(0, 7800) : url;
  }

  // ---------- presence ----------
  function isActive() {
    if (C.alwaysActive) return true;
    const h = C.hours;
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: h.tz, weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(new Date());
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday').value);
    const hr = parseInt(parts.find((p) => p.type === 'hour').value, 10) % 24;
    return h.days.includes(wd) && hr >= h.start && hr < h.end;
  }

  // ---------- header ----------
  const header = $('.site-header');
  if (header) {
    const onScroll = () => header.classList.toggle('scrolled', scrollY > 8);
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- privacy ----------
  $$('[data-open="privacy"]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); openDlg($('#privacy')); }));

  // ---------- Talk to Michael ----------
  const talk = $('.talk');
  const talkApi = { open() {}, ask() {} };
  if (talk) {
    const panel = $('.talk-panel', talk);
    const btn = $('.talk-btn', talk);
    const body = $('.talk-body', talk);
    const form = $('.talk-form', talk);
    const ta = $('textarea', form);
    const badge = $('.talk-badge', talk);
    let greeted = false;
    // active = "Active now" (live chat, once tawk.to has answered; the settings until then); unread = Michael's replies
    // waiting in a minimized live chat
    const state = { active: isActive(), unread: 0 };
    const paint = () => {
      talk.classList.toggle('active', state.active);
      const label = state.unread ? (state.unread > 1 ? `${state.unread} new messages` : 'New message') : state.active ? 'Active now' : 'Leave a message';
      $$('[data-status]', talk).forEach((el) => { el.textContent = label; });
      if (badge) { badge.hidden = !state.unread; badge.textContent = state.unread > 9 ? '9+' : String(state.unread); }
    };
    paint();

    // ---------- live chat (tawk.to) ----------
    // When Michael is online in the tawk.to app or dashboard, this button opens a real-time chat with him; when he
    // isn't (or tawk.to can't load: an ad blocker, no connection), it opens the panel as before (message form, Text,
    // Email). tawk.to's own chat button stays hidden: this one is the way in, with a badge when he has written back.
    // data-live (build.mjs): 'auto' starts tawk.to after the first scroll or tap, or 4 s after the page loads (like
    // Tag Manager, so it never slows the page); 'open' only once the visitor opens the panel or already has a chat
    // going (the application); 'off' never.
    // (search engines' crawlers never get it: nothing to chat with, and it shouldn't touch what they index)
    const liveMode = C.tawk && !/bot|crawl|spider|slurp/i.test(navigator.userAgent) ? talk.dataset.live || 'off' : 'off';
    const liveBtn = $('[data-live-open]', talk);
    const live = { started: false, ready: false, status: '', count: null };
    let sentPage = '';
    const liveOn = () => live.ready && (live.status === 'online' || !!window.Tawk_API.isChatOngoing?.());
    const syncLive = () => {
      state.active = live.status === 'online';
      paint();
      if (liveBtn) liveBtn.hidden = !liveOn();
    };
    // tawk.to's unread count: the last one it reported, or, until it reports one, the number on its own (hidden)
    // chat button. A page load brings back replies Michael sent while the visitor was away or on another page
    // without reporting the count again (tested 3 Dec 2026).
    const tawkUnread = () => {
      if (live.count !== null) return live.count;
      try {
        for (const f of document.querySelectorAll('iframe[title="Chat widget"]')) {
          const b = f.contentDocument?.querySelector('.tawk-min-badge');
          if (b) return parseInt(b.textContent, 10) || 0;
        }
      } catch { /* tawk.to changed its frames: no badge until it reports a count */ }
      return 0;
    };
    // tawk.to counts its welcome greeting as an unread message for every visitor: only a chat that has really
    // started counts (and nothing while its window is open)
    const syncUnread = () => {
      state.unread = !talk.classList.contains('live-open') && window.Tawk_API.isChatOngoing?.() ? tawkUnread() : 0;
      paint();
    };
    const going = () => { try { return sessionStorage.getItem('vm-live') === '1'; } catch { return false; } };
    const remember = (on) => { try { on ? sessionStorage.setItem('vm-live', '1') : sessionStorage.removeItem('vm-live'); } catch { /* storage off */ } };
    function startLive() {
      if (live.started || liveMode === 'off') return;
      live.started = true;
      const api = (window.Tawk_API = window.Tawk_API || {});
      window.Tawk_LoadStart = new Date();
      const hide = () => { try { api.hideWidget(); } catch { /* not ready yet */ } };
      api.onBeforeLoad = hide;
      api.onLoad = () => {
        live.ready = true;
        // a chat left open on the previous page stays open; otherwise tawk.to's own button stays out of sight
        if (api.isChatMaximized?.()) talk.classList.add('live-open'); else hide();
        live.status = api.getStatus?.() || '';
        syncLive();
        syncUnread();
      };
      api.onStatusChange = (s) => { live.status = s; syncLive(); };
      api.onChatMaximized = () => { talk.classList.add('live-open'); state.unread = 0; paint(); };
      api.onChatMinimized = () => { talk.classList.remove('live-open'); hide(); };
      // tawk.to also calls this on every page load while a chat is going: count only the chats that are new
      api.onChatStarted = () => { const known = going(); remember(true); syncLive(); if (!known) track('talk_live_started'); };
      api.onChatEnded = () => { remember(false); syncLive(); };
      api.onUnreadCountChanged = (n) => { live.count = Number(n) || 0; syncUnread(); };
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://embed.tawk.to/${C.tawk.property}/${C.tawk.widget}`;
      s.charset = 'UTF-8';
      s.setAttribute('crossorigin', '*');
      document.head.append(s);
    }
    function openLive() {
      const api = window.Tawk_API;
      const page = location.pathname + location.search;
      // tells Michael which page (or home: /?home=…) the visitor is looking at, once per page
      if (page !== sentPage) { sentPage = page; try { api.addEvent?.('chat-opened', { page: page.slice(0, 200) }); } catch { /* optional */ } }
      talk.classList.add('live-open');
      state.unread = 0;
      paint();
      api.showWidget();
      api.maximize();
      track('talk_open', { method: 'live' });
    }
    if (liveMode === 'auto') {
      ['scroll', 'pointerdown', 'keydown', 'touchstart'].forEach((ev) => addEventListener(ev, startLive, { once: true, passive: true }));
      const later = () => setTimeout(startLive, 4000);
      if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
    } else if (liveMode === 'open' && going()) {
      startLive();   // a chat already going on another page carries on here
    }

    // On phones the panel fills the part of the screen that's visible above the keyboard, so the form and its
    // Send button never end up hidden behind it (visualViewport shrinks when the keyboard opens).
    const phone = matchMedia('(max-width: 560px)');
    const fit = () => {
      const vv = window.visualViewport;
      if (!vv || !phone.matches || panel.hidden) { panel.style.removeProperty('--vv-h'); panel.style.removeProperty('--vv-top'); return; }
      panel.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
      panel.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
    };
    window.visualViewport?.addEventListener('resize', fit);
    window.visualViewport?.addEventListener('scroll', fit);
    phone.addEventListener('change', () => { fit(); html.classList.toggle('talk-lock', phone.matches && !panel.hidden); });

    const show = (el) => { body.append(el); el.scrollIntoView({ block: 'nearest' }); };
    const bubble = (text, mine) => {
      const p = document.createElement('p');
      p.className = 'talk-msg' + (mine ? ' mine' : '');
      p.textContent = text;
      show(p);
    };
    const typingThen = (text, ms = 900) => {
      const t = document.createElement('div');
      t.className = 'talk-typing';
      t.setAttribute('aria-label', `${C.person} is typing`);
      t.innerHTML = '<span></span><span></span><span></span>';
      show(t);
      setTimeout(() => { t.remove(); bubble(text); }, reduceMotion.matches ? 0 : ms);
    };
    const open = (prefill) => {
      panel.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      talk.classList.add('open');
      html.classList.toggle('talk-lock', phone.matches);
      fit();
      if (!greeted) {
        greeted = true;
        typingThen(state.active
          ? `Hi, I’m ${C.person}. Looking for a home? Ask me anything about these homes, or I can set up a viewing for you.`
          : `Hi, I’m ${C.person}. I’m away right now; leave a message and I’ll get back to you first thing.`);
      }
      if (prefill) { ta.value = prefill; }
      // on phones, wait for a tap before raising the keyboard (it would cover the greeting and shortcuts)
      if (!phone.matches || prefill) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 60);
      // the application starts live chat only now; "Live chat" shows up here if Michael turns out to be online
      if (liveMode === 'open') startLive();
      track('talk_open');
    };
    const close = () => {
      panel.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
      talk.classList.remove('open');
      html.classList.remove('talk-lock');
      fit();
      btn.focus();
    };
    // Michael online (or a live chat already going): straight into the live chat; otherwise the panel
    const start = (prefill) => (liveOn() ? openLive() : open(prefill));
    talkApi.open = start;
    talkApi.ask = (text) => start(text);
    // on phones, shrink to the photo while scrolling down; show the label again on the way up
    let lastY = scrollY;
    addEventListener('scroll', () => {
      const y = scrollY;
      if (Math.abs(y - lastY) < 12) return;
      talk.classList.toggle('mini', y > lastY && y > 240);
      lastY = y;
    }, { passive: true });
    // on phones, step aside while someone types in a form on the page (CSS hides .typing up to 700px wide)
    const isField = (el) => !!el?.matches?.('input, textarea, select') && !el.closest('.talk');
    document.addEventListener('focusin', (e) => { if (isField(e.target)) talk.classList.add('typing'); });
    document.addEventListener('focusout', (e) => {
      if (isField(e.target)) setTimeout(() => { if (!isField(document.activeElement)) talk.classList.remove('typing'); }, 150);
    });
    btn.addEventListener('click', () => (panel.hidden ? start() : close()));
    $('.talk-x', talk).addEventListener('click', close);
    liveBtn?.addEventListener('click', () => { close(); openLive(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden && !$('dialog[open]')) close(); });
    $$('[data-talk]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); start(el.dataset.talk || ''); }));
    $$('.talk-chips button', talk).forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.action === 'viewing' && window.V.openContact) { close(); window.V.openContact({ mode: 'viewing' }); return; }
      if (b.dataset.href) { location.href = b.dataset.href; return; }
      ta.value = b.dataset.say || b.textContent;
      ta.focus();
    }));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      if (!f.message.trim() || !f.name.trim() || !f.contact.trim()) {
        form.classList.add('tried');
        $(':invalid', form)?.focus();
        return;
      }
      if (f.company) return; // honeypot
      bubble(f.message, true);
      const sendBtn = $('button[type=submit]', form);
      sendBtn.disabled = true;
      try {
        const how = await send({
          type: 'message',
          subject: `Message from ${f.name.trim()} (vemianpm.com)`,
          name: f.name.trim(), email: /@/.test(f.contact) ? f.contact.trim() : '', phone: /@/.test(f.contact) ? '' : f.contact.trim(),
          replyTo: /@/.test(f.contact) ? f.contact.trim() : '',
          message: f.message.trim(),
          sections: [{ title: 'Message', rows: [['Name', f.name.trim()], ['Email or phone', f.contact.trim()], ['Message', f.message.trim()]] }],
        });
        // clear the boxes only once the message has really arrived (the email-app fallback can't confirm that)
        if (how === 'sent') form.reset();
        form.classList.remove('tried');
        const first = f.name.trim().split(' ')[0];
        typingThen(how === 'sent'
          ? `Thanks, ${first}! Got it. I’ll reply by text or email shortly.`
          : `Thanks, ${first}! Your email app should have opened with your message: press send there. If nothing opened, text me at ${C.phoneLabel}.`);
        track('talk_message_sent', { method: how });
      } catch {
        typingThen(`Sorry, that didn’t go through. Please text me at ${C.phoneLabel}.`, 500);
      } finally { sendBtn.disabled = false; }
    });
  }

  // ---------- share a link ----------
  async function share(url, title) {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title, url }); return; }
      await navigator.clipboard.writeText(url);
      toast('Link copied');
    } catch { /* user cancelled */ }
  }

  // ---------- copy a reference or a key ----------
  async function copyText(text, what = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // older browsers, or no clipboard permission: copy through a hidden text box
      const t = document.createElement('textarea');
      t.value = text;
      t.setAttribute('readonly', '');
      t.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.append(t);
      t.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* not allowed */ }
      t.remove();
      if (!ok) { toast('Couldn’t copy. Select it and copy it by hand.'); return false; }
    }
    toast(what);
    return true;
  }

  window.V = { $, $$, esc, track, avail, money, todayISO, openDlg, closeDlg, send, toast, share, copyText, talk: talkApi, config: C };
})();
