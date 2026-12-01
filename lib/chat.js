'use strict';
// Консультант DigitalSub: POST /api/chat → DeepSeek (deepseek-flash, без thinking), поток SSE.
// В логах нет текстов сообщений и IP. В диалогах IP только как HMAC, телефоны и email маскируются.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const TG = 'https://t.me/DigitalSubInfo';
const MODEL = 'deepseek-flash';
const API_URL = 'https://api.deepseek.com/chat/completions';
const MAX_MSG = 1000;
const MAX_TURNS = 10;
const MAX_TOKENS = 800;
const TIMEOUT_MS = 25_000;
const MAX_BODY = 24 * 1024;
const BURST = { max: 20, ms: 10 * 60e3, msg: 'Слишком много сообщений подряд. Подождите несколько минут или напишите в Telegram.' };
const DAILY_IP = { max: 60, ms: 24 * 3600e3, msg: 'На сегодня лимит сообщений с вашего адреса исчерпан. Напишите в Telegram или оставьте заявку на сайте.' };
const GLOBAL_DAY = 2000;
const MAX_CHATS = 500;
const FALLBACK = 'Сейчас консультант недоступен. Напишите нам в Telegram: ' + TG + ' — или оставьте заявку на сайте.';

const mskYmd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const mskDateRu = (d = new Date()) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric' }).format(d);

function redact(s) {
  return String(s || '')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[контакт скрыт]')
    .replace(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/[A-Za-z][A-Za-z0-9_]{3,31}/gi, '[контакт скрыт]')
    .replace(/(?<![\w])@[A-Za-z][A-Za-z0-9_]{3,31}/g, '[контакт скрыт]')
    .replace(/[+]?\d[\d\s().-]{8,}\d/g, '[контакт скрыт]');
}

function createChat({ dataDir, clientIp, readBody, promptPath }) {
  const saltFile = path.join(dataDir, 'chat-salt');
  const dbFile = path.join(dataDir, 'chats-db.json');
  const quotaFile = path.join(dataDir, 'chat-quota.json');
  let salt;
  try { salt = fs.readFileSync(saltFile); } catch {
    salt = crypto.randomBytes(32);
    fs.writeFileSync(saltFile, salt);
  }
  const ipHash = (ip) => crypto.createHmac('sha256', salt).update(String(ip || '')).digest('hex').slice(0, 16);

  let db = { chats: [] };
  try { if (fs.existsSync(dbFile)) db = JSON.parse(fs.readFileSync(dbFile, 'utf8')) || db; } catch (e) { console.error('[chat] не прочиталась база диалогов:', e.message); }
  if (!Array.isArray(db.chats)) db.chats = [];

  let chain = Promise.resolve();
  function saveDb() {
    if (db.chats.length > MAX_CHATS) db.chats = db.chats.slice(-MAX_CHATS);
    const snapshot = JSON.stringify(db);
    chain = chain.then(async () => {
      const tmp = dbFile + '.tmp';
      await fsp.writeFile(tmp, snapshot, 'utf8');
      await fsp.rename(tmp, dbFile);
    }).catch((e) => console.error('[chat] не удалось сохранить диалоги:', e.message));
    return chain;
  }

  const hits = new Map(); // ip -> timestamps
  function rateLimit(ip) {
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < DAILY_IP.ms);
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 8000) {
      for (const [k, v] of hits) {
        const keep = v.filter((t) => now - t < DAILY_IP.ms);
        if (keep.length) hits.set(k, keep); else hits.delete(k);
      }
    }
    const burst = list.filter((t) => now - t < BURST.ms).length;
    if (burst > BURST.max) return BURST;
    if (list.length > DAILY_IP.max) return DAILY_IP;
    return null;
  }

  function readQuota() {
    try { return JSON.parse(fs.readFileSync(quotaFile, 'utf8')); } catch { return { day: '', calls: 0, tokensIn: 0, tokensOut: 0 }; }
  }
  function writeQuota(q) {
    try { fs.writeFileSync(quotaFile + '.tmp', JSON.stringify(q)); fs.renameSync(quotaFile + '.tmp', quotaFile); } catch (e) { console.error('[chat] квота:', e.message); }
  }
  function takeQuota() {
    const day = mskYmd();
    const q = readQuota();
    if (q.day !== day) { q.day = day; q.calls = 0; q.tokensIn = 0; q.tokensOut = 0; }
    if (q.calls >= GLOBAL_DAY) return null;
    q.calls += 1;
    writeQuota(q);
    return q;
  }
  function addTokens(prompt, completion) {
    const day = mskYmd();
    const q = readQuota();
    if (q.day !== day) { q.day = day; q.calls = q.calls || 0; q.tokensIn = 0; q.tokensOut = 0; }
    q.tokensIn = (q.tokensIn || 0) + (prompt || 0);
    q.tokensOut = (q.tokensOut || 0) + (completion || 0);
    writeQuota(q);
  }

  function systemPrompt() {
    let text = '';
    try { text = fs.readFileSync(promptPath, 'utf8'); } catch { text = 'Ты консультант DigitalSub. Отвечай по-русски, кратко, не выдумывай цены. Контакты: info@digitalsub.ru, ' + TG + '.'; }
    return text + '\n\nСегодня (Europe/Moscow): ' + mskDateRu() + ' (' + mskYmd() + ').';
  }

  function normalizeMessages(raw) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const m of raw) {
      if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
      const content = String(m.content || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim();
      if (!content) continue;
      out.push({ role: m.role, content: content.slice(0, m.role === 'user' ? MAX_MSG : 4000) });
    }
    // оставляем последние MAX_TURNS пар, но история должна заканчиваться репликой пользователя
    while (out.length > MAX_TURNS * 2) out.shift();
    if (out.length && out[out.length - 1].role !== 'user') out.pop();
    return out;
  }

  function validSid(s) {
    return typeof s === 'string' && /^[a-f0-9-]{8,64}$/i.test(s);
  }

  async function appendChat({ sid, ip, page, messages, answer, usage, lead }) {
    const hid = ipHash(ip);
    let chat = sid && db.chats.find((c) => c.id === sid);
    const now = new Date().toISOString();
    if (!chat) {
      chat = { id: sid || crypto.randomUUID(), createdAt: now, updatedAt: now, ipHash: hid, page: String(page || '').slice(0, 200), messages: [], usage: { prompt: 0, completion: 0 } };
      db.chats.push(chat);
    }
    chat.updatedAt = now;
    chat.page = String(page || chat.page || '').slice(0, 200);
    // дописываем только новые реплики: последний user + ответ
    const lastUser = messages.filter((m) => m.role === 'user').pop();
    if (lastUser) chat.messages.push({ role: 'user', content: redact(lastUser.content), at: now });
    if (answer) chat.messages.push({ role: 'assistant', content: redact(answer).slice(0, 4000), at: now, lead: !!lead });
    if (usage) {
      chat.usage.prompt += usage.prompt_tokens || usage.prompt || 0;
      chat.usage.completion += usage.completion_tokens || usage.completion || 0;
    }
    if (chat.messages.length > MAX_TURNS * 4) chat.messages = chat.messages.slice(-MAX_TURNS * 4);
    await saveDb();
    return chat;
  }

  function list({ q, limit } = {}) {
    const s = String(q || '').toLowerCase().trim();
    let list = [...db.chats].reverse();
    if (s) list = list.filter((c) => (c.messages || []).some((m) => String(m.content || '').toLowerCase().includes(s)) || String(c.page || '').toLowerCase().includes(s));
    const n = Math.min(Math.max(Number(limit) || 100, 1), 300);
    return list.slice(0, n).map((c) => ({
      id: c.id,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
      page: c.page,
      turns: c.messages ? c.messages.filter((m) => m.role === 'user').length : 0,
      preview: (c.messages || []).filter((m) => m.role === 'user').slice(-1)[0]?.content || '',
      messages: c.messages || [],
      usage: c.usage || { prompt: 0, completion: 0 },
    }));
  }

  function sse(res, obj) {
    res.write('data: ' + JSON.stringify(obj) + '\n\n');
  }

  async function handle(req, res) {
    const ip = clientIp(req);
    const origin = req.headers.origin;
    if (origin) {
      try { if (new URL(origin).host !== req.headers.host) return jsonErr(res, 403, 'Forbidden'); } catch { return jsonErr(res, 403, 'Forbidden'); }
    }
    if ((req.headers['content-type'] || '').indexOf('application/json') === -1) return jsonErr(res, 415, 'Нужен JSON');

    const raw = await readBody(req, MAX_BODY);
    if (raw == null) return jsonErr(res, 413, 'Слишком большой запрос');
    let data;
    try { data = JSON.parse(raw || '{}'); } catch { return jsonErr(res, 400, 'Некорректные данные'); }

    const limited = rateLimit(ip);
    if (limited) {
      console.log('[chat] rate_limit');
      return jsonErr(res, 429, limited.msg, { fallback: TG });
    }
    const quota = takeQuota();
    if (!quota) {
      console.log('[chat] global_cap');
      return jsonErr(res, 429, 'Консультант сегодня перегружен. Напишите в Telegram или оставьте заявку.', { fallback: TG });
    }

    const messages = normalizeMessages(data.messages);
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'user' || last.content.length < 1) return jsonErr(res, 422, 'Напишите вопрос');
    if (String(data.messages && data.messages[data.messages.length - 1] && data.messages[data.messages.length - 1].content || '').length > MAX_MSG) {
      return jsonErr(res, 422, 'Сообщение слишком длинное. Сократите до 1000 символов или напишите в Telegram.');
    }

    const key = process.env.DEEPSEEK_API_KEY || '';
    if (!key) {
      console.error('[chat] нет DEEPSEEK_API_KEY');
      return jsonErr(res, 503, FALLBACK, { fallback: TG });
    }

    const sid = validSid(data.sid) ? data.sid : crypto.randomUUID();
    const page = String(data.page || '').slice(0, 200);
    const started = Date.now();

    const body = {
      model: MODEL,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: MAX_TOKENS,
      thinking: { type: 'disabled' },
      messages: [{ role: 'system', content: systemPrompt() }, ...messages],
    };

    let upstream;
    try {
      upstream = await fetch(API_URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      console.error('[chat] upstream_fail', e.name);
      return jsonErr(res, 502, FALLBACK, { fallback: TG });
    }

    if (!upstream.ok || !upstream.body) {
      console.error('[chat] upstream_status', upstream.status);
      return jsonErr(res, 502, FALLBACK, { fallback: TG });
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });

    let answer = '';
    let usage = null;
    let buf = '';
    const decoder = new TextDecoder();
    try {
      for await (const chunk of upstream.body) {
        buf += decoder.decode(chunk, { stream: true });
        const parts = buf.split('\n');
        buf = parts.pop() || '';
        for (const line of parts) {
          const t = line.trim();
          if (!t.startsWith('data:')) continue;
          const payload = t.slice(5).trim();
          if (payload === '[DONE]') continue;
          let j;
          try { j = JSON.parse(payload); } catch { continue; }
          if (j.usage) usage = j.usage;
          const delta = j.choices && j.choices[0] && j.choices[0].delta;
          const piece = delta && typeof delta.content === 'string' ? delta.content : '';
          if (piece) {
            answer += piece;
            sse(res, { delta: piece });
          }
        }
      }
    } catch (e) {
      console.error('[chat] stream_fail', e.name);
      if (!answer) {
        sse(res, { error: FALLBACK, fallback: TG });
        return res.end();
      }
    }

    const lead = /(?:^|\n)\s*\[\[LEAD\]\]\s*$/.test(answer) || /(^|\n)\s*\[\[LEAD\]\]\s*(\n|$)/.test(answer);
    const visible = answer.replace(/\n?\s*\[\[LEAD\]\]\s*/g, '\n').trim();
    if (usage) addTokens(usage.prompt_tokens || 0, usage.completion_tokens || 0);
    try { await appendChat({ sid, ip, page, messages, answer: visible, usage, lead }); } catch (e) { console.error('[chat] save', e.message); }
    console.log('[chat] ok ms=' + (Date.now() - started) + ' tokens=' + ((usage && ((usage.prompt_tokens || 0) + (usage.completion_tokens || 0))) || 0));
    sse(res, { done: true, text: visible, lead, sid, usage: usage ? { prompt: usage.prompt_tokens || 0, completion: usage.completion_tokens || 0 } : null });
    res.end();
  }

  function jsonErr(res, status, error, extra) {
    if (res.headersSent) {
      try { sse(res, { error, fallback: (extra && extra.fallback) || TG }); res.end(); } catch {}
      return;
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify({ ok: false, error, fallback: TG, ...(extra || {}) }));
  }

  return { handle, list, TG, limits: { burst: BURST, dailyIp: DAILY_IP, globalDay: GLOBAL_DAY, maxMsg: MAX_MSG, maxTurns: MAX_TURNS, maxTokens: MAX_TOKENS } };
}

module.exports = { createChat, TG };
