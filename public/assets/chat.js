'use strict';
/* Консультант DigitalSub: поток с /api/chat, безопасный markdown, заявка через форму сайта. */
(() => {
  if (window.__dsChat || /^\/admin/.test(location.pathname)) return;
  window.__dsChat = true;

  const TG = 'https://t.me/DigitalSubInfo';
  const MAX_MSG = 1000;
  const STARTERS = [
    'Сколько стоит лендинг на 36 месяцев?',
    'Что входит в ежемесячный платёж?',
    'Как считается выкуп?',
    'Есть ли бесплатный прототип?',
  ];

  const goal = (name) => {
    try { if (typeof ym === 'function') ym(114405591, 'reachGoal', name); } catch (e) { /* нет Метрики */ }
    try { (window.dataLayer = window.dataLayer || []).push({ event: name }); } catch (e) { /* нет dataLayer */ }
    try { if (typeof gtag === 'function') gtag('event', name); } catch (e) { /* нет gtag */ }
  };

  const sid = (() => {
    try {
      let s = sessionStorage.getItem('ds_chat_sid');
      if (!s) { s = (crypto.randomUUID && crypto.randomUUID()) || (Date.now() + '-' + Math.random().toString(16).slice(2)); sessionStorage.setItem('ds_chat_sid', s); }
      return s;
    } catch { return (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()); }
  })();

  const history = [];

  const safeUrl = (u) => {
    if (!u) return false;
    if (u.startsWith('/') && !u.startsWith('//')) return true;
    try {
      const x = new URL(u, location.origin);
      if (x.protocol !== 'https:' && x.protocol !== 'http:') return false;
      if (x.origin === location.origin) return true;
      if (x.hostname === 'digitalsub.ru' || x.hostname === 'www.digitalsub.ru') return true;
      if (x.hostname === 't.me' && /^\/DigitalSubInfo\/?$/i.test(x.pathname)) return true;
      return false;
    } catch { return false; }
  };

  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function renderMd(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let list = null;
    const flush = () => { if (list) { out.push(list.type === 'ol' ? '<ol>' + list.items + '</ol>' : '<ul>' + list.items + '</ul>'); list = null; } };
    const inline = (t) => {
      let s = esc(t);
      s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, url) => safeUrl(url) ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + text + '</a>' : text);
      return s;
    };
    for (const line of lines) {
      const ul = /^[-*]\s+(.+)/.exec(line);
      const ol = /^\d+\.\s+(.+)/.exec(line);
      if (ul || ol) {
        const type = ul ? 'ul' : 'ol';
        if (!list || list.type !== type) { flush(); list = { type, items: '' }; }
        list.items += '<li>' + inline((ul || ol)[1]) + '</li>';
        continue;
      }
      flush();
      if (!line.trim()) continue;
      out.push('<p>' + inline(line) + '</p>');
    }
    flush();
    return out.join('') || '<p></p>';
  }

  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (v != null) e.setAttribute(k, v);
    }
    kids.flat().forEach((k) => k != null && e.append(k));
    return e;
  };

  const root = el('div', { class: 'ds-chat', id: 'ds-chat' });
  const toggle = el('button', { class: 'ds-chat__toggle', type: 'button', 'aria-label': 'Открыть ИИ-консультанта', 'aria-expanded': 'false', 'aria-controls': 'ds-chat-panel' });
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 5v2h10V9H7zm0 4v2h7v-2H7z"/></svg><span class="ds-chat__badge">ИИ</span>';
  const panel = el('div', { class: 'ds-chat__panel', id: 'ds-chat-panel', role: 'dialog', 'aria-label': 'ИИ-консультант DigitalSub', hidden: 'hidden' });
  const closeBtn = el('button', { class: 'ds-chat__close', type: 'button', 'aria-label': 'Закрыть' }, '×');
  const head = el('div', { class: 'ds-chat__head' },
    el('div', {}, el('h2', {}, 'ИИ-консультант DigitalSub'), el('p', {}, 'Ответит по услугам и ценам')),
    closeBtn);
  const noticeLead = el('button', { type: 'button' }, 'Оставить заявку');
  noticeLead.addEventListener('click', () => {
    if (typeof window.dsOpenLead === 'function') window.dsOpenLead({ message: 'Уточнение у менеджера из чата', source: 'chat' });
    else {
      try { sessionStorage.setItem('ds_lead_prefill', JSON.stringify({ message: 'Уточнение у менеджера из чата', source: 'chat', at: Date.now() })); } catch (e) { /* ignore */ }
      location.href = '/#lead';
    }
    setOpen(false);
  });
  const notice = el('div', { class: 'ds-chat__notice' },
    el('p', {}, 'ИИ-консультант пока учится — подробности уточняйте у менеджера.'),
    el('div', { class: 'ds-chat__notice-links' },
      el('a', { href: TG, target: '_blank', rel: 'noopener' }, 'Telegram'),
      noticeLead));
  const log = el('div', { class: 'ds-chat__log', 'aria-live': 'polite' });
  const input = el('textarea', { rows: '1', maxlength: String(MAX_MSG), placeholder: 'Ваш вопрос…', 'aria-label': 'Сообщение консультанту' });
  const sendBtn = el('button', { type: 'submit', 'aria-label': 'Отправить' }, '→');
  const form = el('form', { class: 'ds-chat__form' }, input, sendBtn);
  panel.append(head, notice, log, form);
  root.append(toggle, panel);
  document.body.append(root);

  const hello = el('div', { class: 'ds-chat__hello' });
  hello.append(el('p', {}, 'Помогу сориентироваться в услугах и ценах DigitalSub. Контакты в чат писать не нужно — для заявки есть отдельная кнопка.'));
  const sugg = el('div', { class: 'ds-chat__suggestions' });
  STARTERS.forEach((q) => {
    sugg.append(el('button', { type: 'button', onclick: () => send(q) }, q));
  });
  hello.append(sugg);
  log.append(hello);

  function place() {
    const cookie = document.querySelector('.cookie');
    const cta = window.matchMedia('(max-width:980px)').matches ? document.querySelector('.mob-cta') : null;
    const vh = window.innerHeight;
    let bottom = 20;
    const gap = (el) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const fromBottom = vh - r.top;
      if (fromBottom > 0) bottom = Math.max(bottom, fromBottom + 12);
    };
    // Телефон (до 640px): кнопка чата — над нижней панелью «Оставить заявку / Telegram» или над cookie-баннером
    const phone = window.matchMedia('(max-width:640px)').matches;
    const cookieOpen = !!(cookie && cookie.getBoundingClientRect().height > 0);
    // компактный баннер (до 80px) не мешает — кнопка встаёт над ним; высокий баннер — прячем кнопку, пока он открыт
    const hide = phone && cookieOpen && cookie.getBoundingClientRect().height > 80 && !root.classList.contains('is-open');
    root.classList.toggle('is-behind-cookie', hide);
    gap(cta);
    if (!phone || !hide) gap(cookie);
    root.style.bottom = bottom + 'px';
  }
  place();
  window.addEventListener('resize', place);
  document.addEventListener('ds-cookie-change', place);
  window.addEventListener('ds-cookie-change', place);
  const mo = new MutationObserver(place);
  mo.observe(document.body, { childList: true, subtree: true });

  let open = false;
  function setOpen(v) {
    open = v;
    root.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { panel.removeAttribute('hidden'); toggle.setAttribute('aria-label', 'Закрыть ИИ-консультанта'); input.focus(); goal('chat_open'); }
    else { panel.setAttribute('hidden', ''); toggle.setAttribute('aria-label', 'Открыть ИИ-консультанта'); }
    place();
  }
  toggle.addEventListener('click', () => setOpen(!open));
  closeBtn.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) setOpen(false); });

  function addUser(text) {
    log.append(el('div', { class: 'ds-chat__msg ds-chat__msg--user' }, text));
    log.scrollTop = log.scrollHeight;
  }
  function addBot() {
    const box = el('div', { class: 'ds-chat__msg ds-chat__msg--bot' });
    const md = el('div', { class: 'ds-md' });
    box.append(md);
    log.append(box);
    return { box, md, leadShown: false };
  }
  function showLead(box, topic) {
    if (box.querySelector('.ds-chat__lead')) return;
    const b = el('button', { class: 'btn btn--sm', type: 'button' }, 'Оставить заявку');
    b.addEventListener('click', () => {
      goal('chat_lead');
      const summary = topic || (history.filter((m) => m.role === 'user').slice(-3).map((m) => m.content).join('\n') || '');
      if (typeof window.dsOpenLead === 'function') window.dsOpenLead({ message: summary, source: 'chat' });
      else {
        try { sessionStorage.setItem('ds_lead_prefill', JSON.stringify({ message: summary, source: 'chat', at: Date.now() })); } catch (e) { /* ignore */ }
        location.href = '/#lead';
      }
      setOpen(false);
    });
    box.append(el('div', { class: 'ds-chat__lead' }, b));
  }
  function fallback(box, text) {
    box.classList.add('ds-chat__msg--err');
    box.querySelector('.ds-md').innerHTML = renderMd(text || 'Не получилось ответить. Напишите в Telegram: ' + TG);
    const a = el('a', { class: 'btn btn--sm btn--ghost', href: TG, target: '_blank', rel: 'noopener' }, 'Открыть Telegram');
    box.append(el('div', { class: 'ds-chat__lead' }, a));
  }

  let busy = false;
  async function send(text) {
    const q = String(text || input.value || '').trim();
    if (!q || busy) return;
    if (q.length > MAX_MSG) { input.setCustomValidity('Короче 1000 символов'); input.reportValidity(); return; }
    input.value = '';
    input.style.height = 'auto';
    sugg.remove();
    addUser(q);
    history.push({ role: 'user', content: q });
    while (history.length > 20) history.shift();
    busy = true; sendBtn.disabled = true;
    goal('chat_message');
    const slot = addBot();
    slot.md.innerHTML = '<span class="ds-chat__typing">Печатает…</span>';
    log.scrollTop = log.scrollHeight;
    let acc = '';
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sid, page: location.pathname + location.search, messages: history.slice(-20) }),
      });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('text/event-stream')) {
        const j = await r.json().catch(() => ({}));
        fallback(slot.box, (j && j.error) || 'Не получилось ответить. Напишите в Telegram: ' + TG);
        return;
      }
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let donePayload = null;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const parts = buf.split('\n');
        buf = parts.pop() || '';
        for (const line of parts) {
          const t = line.trim();
          if (!t.startsWith('data:')) continue;
          let j; try { j = JSON.parse(t.slice(5).trim()); } catch { continue; }
          if (j.delta) {
            acc += j.delta;
            const vis = acc.replace(/\n?\s*\[\[LEAD\]\]\s*/g, '\n').trim();
            slot.md.innerHTML = renderMd(vis);
            log.scrollTop = log.scrollHeight;
          }
          if (j.error) fallback(slot.box, j.error);
          if (j.done) donePayload = j;
        }
      }
      const finalText = (donePayload && donePayload.text) || acc.replace(/\n?\s*\[\[LEAD\]\]\s*/g, '\n').trim();
      if (finalText) {
        slot.md.innerHTML = renderMd(finalText);
        history.push({ role: 'assistant', content: finalText });
      } else if (!slot.box.classList.contains('ds-chat__msg--err')) {
        fallback(slot.box);
      }
      if (donePayload && donePayload.lead) showLead(slot.box, q);
    } catch (e) {
      fallback(slot.box);
    } finally {
      busy = false; sendBtn.disabled = false; input.focus(); log.scrollTop = log.scrollHeight;
    }
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); send(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 120) + 'px';
  });
})();
