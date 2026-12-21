'use strict';
// Генератор статических страниц сайта: node site/build.js
// Общие шапка, подвал и форма заявки собираются здесь; крупные блоки лежат в site/partials/.
// Результат — готовые HTML-файлы в public/ (их и раздаёт server.js). После правок запустите сборку заново.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const SITE = 'https://digitalsub.ru';
const P = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/pricing.json'), 'utf8'));
const PR = JSON.parse(fs.readFileSync(path.join(PUB, 'assets/projects.json'), 'utf8'));
const SERVICES = require('./services');
const { writeChatPrompt } = require('./chat-prompt');
const part = (n) => fs.readFileSync(path.join(__dirname, 'partials', n + '.html'), 'utf8').replace(/\s+$/, '');
const LASTMOD = new Date().toISOString().slice(0, 10);
// Версия статики по содержимому: /assets/styles.css?v=<хеш> кэшируется браузером надолго (immutable), новый билд меняет адрес
const ASSET_V = require('node:crypto').createHash('sha256').update(['styles.css', 'main.js', 'legacy-hash.js', 'chat.css', 'chat.js', 'clarity.js'].map((f) => fs.readFileSync(path.join(PUB, 'assets', f))).join('\n')).digest('hex').slice(0, 10);

const nb = (n) => new Intl.NumberFormat('ru-RU').format(n).replace(/\s/g, '\u00a0');
const rub = (n) => `${nb(n)}\u00a0₽`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = (s) => String(s).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const metaDesc = (s, max = 155) => {
  const t = strip(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const i = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf(', '), cut.lastIndexOf(' '));
  return (i > 80 ? cut.slice(0, i) : cut).replace(/[ ,;:—\-]+$/, '') + '…';
};
const baseById = (id) => { const b = P.bases.find((x) => x.id === id); if (!b) throw new Error('base ' + id); return b; };
const TG_URL = 'https://t.me/DigitalSubInfo';
const TG_A = `<a href="${TG_URL}" target="_blank" rel="noopener">Telegram</a>`;
const TG_ICON = `<svg class="tg-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="1.05em" height="1.05em" fill="currentColor" aria-hidden="true" focusable="false"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>`;
function withTgIcons(html) {
  return html.replace(/<a([^>]*href="https:\/\/t\.me\/DigitalSubInfo"[^>]*)>([\s\S]*?)<\/a>/g, (m, attrs, inner) => {
    if (inner.includes('tg-icon') || inner.includes('<svg')) return m;
    let a = attrs;
    if (/\bclass="/i.test(a)) a = a.replace(/\bclass="/i, 'class="tg-link ');
    else a = ` class="tg-link"${a}`;
    return `<a${a}>${TG_ICON}${inner}</a>`;
  });
}
const mskYmd = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
let NOPROMO = false; // true — считать так, будто акции уже закончились (для второго варианта текста)
const promoOf = (b, now) => (!NOPROMO && b && b.promo && b.promo.price && b.promo.until && mskYmd(now) <= b.promo.until) ? b.promo : null;
// Текст с акцией: в сборке после даты окончания остаётся только обычный вариант; пока акция идёт — в HTML оба,
// а main.js по дате (Europe/Moscow) убирает .promo-on и показывает .promo-off. Цены в обоих вариантах — из pricing.json.
const PROMO_UNTIL = () => { const b = P.bases.find((x) => promoOf(x)); return b ? b.promo.until : null; };
const promoWrap = (on, off) => { const u = PROMO_UNTIL(); return !u || on === off ? on : `<span class="promo-on" data-promo-until="${u}">${on}</span><span class="promo-off" data-promo-until="${u}" hidden>${off}</span>`; };
function dual(f) { const on = f(); NOPROMO = true; let off; try { off = f(); } finally { NOPROMO = false; } return promoWrap(on, off); }
const plainPromo = (f) => f(); // для title/description/JSON-LD — вариант на дату сборки
// Подстановки в текстах services.js / niches.js: {{promo:текст при акции||текст без акции}}, внутри — {{promoPrice:id}} {{price:id}} {{until:id}}
function promoize(str, { html = true } = {}) {
  if (typeof str !== 'string' || !str.includes('{{')) return str;
  const fill = (t) => t.replace(/\{\{(promoPrice|price|until):([a-z]+)\}\}/g, (_, k, id) => { const b = baseById(id); return k === 'until' ? (b.promo ? untilRu(b.promo.until) : '') : rub(k === 'price' ? b.price : (b.promo ? b.promo.price : b.price)); });
  return fill(str).replace(/\{\{promo:([\s\S]*?)\|\|([\s\S]*?)\}\}/g, (_, on, off) => {
    const u = PROMO_UNTIL();
    if (!u) return off;
    return html ? promoWrap(on, off) : on;
  });
}
const basePrice = (b, now) => promoOf(b, now) ? b.promo.price : b.price;
const untilRu = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
const editsWord = (n) => n === 1 ? '1 нефункциональная правка в месяц' : `${n} нефункциональные правки в месяц`;
const EDITS_DEF = 'Нефункциональная правка — изменение текстов, фото, цен или цветов без добавления новых функций. Новые функции и прочие доработки оплачиваются отдельно: пакетом часов или по оценке. Неиспользованные правки на следующий месяц не переносятся.';
function priceHtml(b, { cls = 'plan__price', prefix = 'от' } = {}) {
  const now = basePrice(b);
  const promo = promoOf(b);
  const badge = promo ? `<span class="plan__badge plan__badge--sale">${esc(promo.label || 'Акция')}</span>` : '';
  const until = promo ? `<small class="plan__until">по акции до ${untilRu(promo.until)}</small>` : '';
  const was = promo ? `<span class="plan__was">${nb(b.price)}&nbsp;₽</span> ` : '';
  return `${badge}<p class="${cls}" data-base-price="${b.id}"${promo ? ` data-regular-price="${b.price}" data-promo-price="${promo.price}" data-promo-until="${promo.until}"` : ''}>${was}<span>${prefix}</span> <span class="plan__now">${nb(now)}&nbsp;₽<small>/мес</small></span>${until}</p>`;
}
function offerPrice(b) {
  const price = basePrice(b);
  const promo = promoOf(b);
  const o = { '@type': 'Offer', priceCurrency: 'RUB', price, priceSpecification: { '@type': 'UnitPriceSpecification', price, priceCurrency: 'RUB', unitText: 'месяц', unitCode: 'MON' } };
  if (promo) o.priceValidUntil = promo.until;
  return o;
}

const modById = (id) => { const m = P.modules.find((x) => x.id === id); if (!m) throw new Error('module ' + id); return m; };
const unit1 = (u) => (Array.isArray(u) ? u[0] : u);
const modPrice = (m) => `${m.once ? '' : '+'}${m.from ? 'от ' : ''}${rub(m.price)}${m.once ? ' разово' : '/мес'}${m.qty ? ` за ${m.qty.short || unit1(m.qty.unit)}` : ''}`;
const minPrice = Math.min(...P.bases.map((b) => basePrice(b)));
const disc = P.terms.filter((t) => t.discount);
const pct = (v) => Math.round(v * 100) + '%';
// «при договоре на 24 месяца скидка 10%, на 36 месяцев — 20%»
const discText = disc.map((t, i) => (i === 0 ? `при договоре на ${t.months} месяц${t.months % 10 >= 2 && t.months % 10 <= 4 ? 'а' : 'ев'} скидка ${pct(t.discount)}` : `на ${t.months} месяц${t.months % 10 >= 2 && t.months % 10 <= 4 ? 'а' : 'ев'} — ${pct(t.discount)}`)).join(', ');
const ld = (o) => `  <script type="application/ld+json">${JSON.stringify(o)}</script>`;
const svg = (inner) => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;

/* ---------- Общие блоки ---------- */
const NAV = [
  ['/', 'Главная', 'home'], ['/services/avtomatizaciya', 'Автоматизация', 'svc-avtomatizaciya'], ['/prices', 'Цены', 'prices'], ['/solutions', 'Готовые решения', 'solutions'], ['/buyout', 'Выкуп', 'buyout'],
];
function header(active) {
  const a = (href, text, key, extra = '') => `<a href="${href}"${key === active ? ' class="is-active" aria-current="page"' : ''}${extra}>${text}</a>`;
  const svc = SERVICES.map((s) => `<a href="/services/${s.slug}"${active === 'svc-' + s.slug ? ' class="is-active" aria-current="page"' : ''}>${s.short}</a>`).join('');
  const svcActive = active === 'services' || String(active).startsWith('svc-');
  return `  <a class="skip" href="#main">Перейти к содержанию</a>
  <header class="header" id="top">
    <div class="container header__inner">
      <a class="logo" href="/" aria-label="DigitalSub — на главную"><img src="/favicon.svg" alt="" width="32" height="32"><span>Digital<b>Sub</b></span></a>
      <nav class="nav" id="nav" aria-label="Основная навигация">
        ${a('/', 'Главная', 'home')}
        <div class="nav__drop">
          <a class="nav__droplink${svcActive ? ' is-active' : ''}" href="/services"${active === 'services' ? ' aria-current="page"' : ''}>Услуги</a>
          <div class="nav__menu">${svc}</div>
        </div>
        ${NAV.slice(1).map(([h, t, k]) => a(h, t, k)).join('\n        ')}
        <a class="header__tg header__tg--nav" href="https://t.me/DigitalSubInfo" target="_blank" rel="noopener">Telegram</a>
        <a class="btn nav__cta" href="#lead">Оставить заявку</a>
      </nav>
      <a class="header__tg" href="https://t.me/DigitalSubInfo" target="_blank" rel="noopener">Telegram</a>
      <a class="btn btn--sm header__cta" href="#lead">Оставить заявку</a>
      <button class="burger" id="burger" type="button" aria-label="Открыть меню" aria-expanded="false" aria-controls="nav"><span></span><span></span><span></span></button>
    </div>
  </header>`;
}
const FOOTER = `  <footer class="footer">
    <div class="container footer__inner">
      <div>
        <a class="logo" href="/"><img src="/favicon.svg" alt="" width="28" height="28"><span>Digital<b>Sub</b></span></a>
        <p class="footer__tag">Сайты и приложения под ключ с помесячной оплатой и правом выкупа.</p>
      </div>
      <nav class="footer__nav" aria-label="Услуги">
        <p class="footer__title">Услуги</p>
        ${SERVICES.map((s) => `<a href="/services/${s.slug}">${s.short}</a>`).join('')}
      </nav>
      <nav class="footer__nav" aria-label="Разделы сайта">
        <p class="footer__title">Разделы</p>
        <a href="/prices">Цены и калькулятор</a><a href="/dlya-biznesa">Для бизнеса по отраслям</a><a href="/keysy">Кейсы</a><a href="/solutions">Готовые решения</a><a href="/buyout">Выкуп и переуступка</a><a href="/prototip">Бесплатный прототип</a><a href="/faq">Вопросы</a><a href="/blog">Блог</a><a href="/#lead">Оставить заявку</a>
      </nav>
      <nav class="footer__nav" aria-label="Информация">
        <p class="footer__title">Информация</p>
        <a href="/kontakty">Контакты</a><a href="/rekvizity">Реквизиты</a><a href="/privacy">Политика конфиденциальности</a><a href="/soglasie">Согласие на обработку данных</a><a href="mailto:info@digitalsub.ru">info@digitalsub.ru</a><a href="https://t.me/DigitalSubInfo" target="_blank" rel="noopener">Telegram</a>
      </nav>
      <p class="footer__copy">© <span id="year">2026</span> DigitalSub · ИНН 781450861386 · <a href="mailto:info@digitalsub.ru">info@digitalsub.ru</a> · <a href="https://t.me/DigitalSubInfo" target="_blank" rel="noopener">Telegram</a> · работаем удалённо по всей России</p>
    </div>
  </footer>`;

function lead({ product, title, text, niche } = {}) {
  let h = part('lead');
  if (product) {
    if (!h.includes(`<option value="${product}">`)) throw new Error('no option ' + product);
    h = h.replace(`<option value="${product}">`, `<option value="${product}" selected>`);
  }
  if (NDA) h = h.replace('+9&nbsp;900&nbsp;₽', '+' + rub(NDA.price));
  if (niche) h = h.replace(/(<textarea id="f-message"[^>]*>)(<\/textarea>)/, `$1Сфера: ${esc(niche)}. $2`);
  if (title) h = h.replace('<h2>Расскажите о задаче</h2>', `<h2>${title}</h2>`);
  if (text) h = h.replace(/(<h2>[^<]*<\/h2>\s*<p>)[^<]*(<\/p>)/, `$1${text}$2`);
  return h;
}

function crumbs(list) {
  const items = [['/', 'Главная'], ...list];
  const html = `<nav class="crumbs" aria-label="Навигационная цепочка"><ol>${items.map(([h, t], i) => i === items.length - 1 ? `<li aria-current="page">${t}</li>` : `<li><a href="${h}">${t}</a></li>`).join('')}</ol></nav>`;
  const json = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([h, t], i) => ({ '@type': 'ListItem', position: i + 1, name: t, item: { '@type': 'WebPage', '@id': SITE + h, name: t, url: SITE + h } })) };
  return { html, json };
}

// Абзац под H1: на телефоне (до 640px) показываем короткую версию, полный текст остаётся в HTML и на десктопе
const splitLead = (full, short) => short ? `<p class="lead lead--split"><span class="lead__full">${full}</span><span class="lead__short">${short}</span></p>` : `<p class="lead">${full}</p>`;
function pageHead({ crumbsHtml, eyebrow, h1, lead: leadText, leadShort, points, actions, badge }) {
  return `    <section class="page-head">
      <div class="hero__glow" aria-hidden="true"></div>
      <div class="container page-head__inner">
        ${crumbsHtml}
        ${badge || ''}
        <p class="eyebrow">${eyebrow}</p>
        <h1>${h1}</h1>
        ${leadText ? splitLead(leadText, leadShort) : ''}
        ${points ? `<ul class="hero__points${leadShort ? ' hero__points--m' : ''}">${points.map((p) => `<li>${p}</li>`).join('')}</ul>` : ''}
        ${actions ? `<div class="hero__actions">${actions}</div>` : ''}
      </div>
    </section>`;
}

// Чередование фона секций: первая после шапки — обычная, дальше через одну
function sections(list) {
  return list.map((h, i) => h.replace(/class="section( section--alt)?"/, `class="section${i % 2 ? ' section--alt' : ''}"`)).join('\n\n');
}
const dropHead = (h) => h.replace(/\s*<div class="section__head">[\s\S]*?<\/div>\n/, '\n');

function faqItems(html) {
  return [...html.matchAll(/<details[^>]*><summary>([\s\S]*?)<\/summary><p>([\s\S]*?)<\/p><\/details>/g)].map((m) => [m[1], m[2]]);
}
function faqLd(items) {
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: strip(q), acceptedAnswer: { '@type': 'Answer', text: strip(String(a).replace(/<span class="promo-off"[^>]*>[\s\S]*?<\/span>/g, '')) } })) };
}
function faqBlock(items, { id = 'faq', eyebrow = 'Вопросы', title = 'Частые вопросы' } = {}) {
  const half = Math.ceil(items.length / 2);
  const col = (arr) => `            <div class="faq__col">\n${arr.map(([q, a]) => `              <details><summary>${q}</summary><p>${a}</p></details>`).join('\n')}\n            </div>`;
  return `    <section class="section" id="${id}">
      <div class="container">
        <div class="section__head"><p class="eyebrow">${eyebrow}</p><h2>${title}</h2></div>
        <div class="faq">
${col(items.slice(0, half))}
${col(items.slice(half))}
          </div>
      </div>
    </section>`;
}

const ORG = { '@type': 'Organization', name: 'DigitalSub', url: SITE + '/', email: 'info@digitalsub.ru', sameAs: [TG_URL] };

// Яндекс Метрика (сниппет Глеба без изменений): скрипт — в <head>, <noscript> — в начале <body>.
// Хеши встроенного скрипта и style-атрибута пишутся в lib/csp.json для CSP-заголовка server.js.
// Google Tag Manager (официальная установка): скрипт — в <head>, <noscript>-iframe — сразу после <body>.
const splitNs = (t) => [t.slice(0, t.indexOf('<noscript>')).replace(/\s+$/, ''), t.slice(t.indexOf('<noscript>')).replace(/\s+$/, '')];
const [gtmHead, gtmBody] = splitNs(fs.readFileSync(path.join(__dirname, 'partials', 'gtm.html'), 'utf8'));
const [ymHead0, ymBody0] = splitNs(fs.readFileSync(path.join(__dirname, 'partials', 'metrika.html'), 'utf8'));
const ymHead = gtmHead + '\n' + ymHead0;
const ymBody = gtmBody + '\n' + ymBody0;
{
  const crypto = require('node:crypto');
  const h = (t) => 'sha256-' + crypto.createHash('sha256').update(t, 'utf8').digest('base64');
  const scripts = [...ymHead.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].filter((m) => m[1].trim()).map((m) => h(m[1]));
  const styles = [...ymBody.matchAll(/style="([^"]*)"/g)].map((m) => h(m[1]));
  fs.writeFileSync(path.join(__dirname, '..', 'lib', 'csp.json'), JSON.stringify({ _comment: 'Генерируется site/build.js из site/partials/gtm.html и metrika.html', scriptHashes: scripts, styleAttrHashes: styles }, null, 2) + '\n');
}

function layout({ url, title, desc, active, body, jsonld = [], head = '', ogTitle, ogDesc, robots = 'index, follow', image = '/assets/og-image.png' }) {
  const canon = SITE + url;
  const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <link rel="canonical" href="${canon}">
  <meta name="theme-color" content="#ffffff">
  <meta name="robots" content="${robots}">
  <meta property="og:type" content="website">
  <meta property="og:locale" content="ru_RU">
  <meta property="og:site_name" content="DigitalSub">
  <meta property="og:url" content="${canon}">
  <meta property="og:title" content="${esc(ogTitle || title)}">
  <meta property="og:description" content="${esc(ogDesc || desc)}">
  <meta property="og:image" content="${SITE}${image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
${head.replace('/assets/legacy-hash.js"', `/assets/legacy-hash.js?v=${ASSET_V}"`)}  <link rel="stylesheet" href="/assets/styles.css?v=${ASSET_V}">
${ymHead}
${jsonld.map(ld).join('\n')}
</head>
<body>
${ymBody}
${header(active)}

  <main id="main">
${body}
  </main>

  <nav class="mob-cta" aria-label="Быстрые действия">
    <a class="btn btn--sm" href="#lead">Оставить заявку</a>
    <a class="btn btn--ghost btn--sm" href="${TG_URL}" target="_blank" rel="noopener">Telegram</a>
  </nav>
${FOOTER}
  <script src="/assets/main.js?v=${ASSET_V}" defer></script>
  <script src="/assets/clarity.js?v=${ASSET_V}" defer></script>
</body>
</html>
`;
  return withTgIcons(html);
}

/* ---------- Карточки ---------- */
function featurePriceFoot(b) {
  const promo = promoOf(b);
  const attrs = promo ? ` data-regular-price="${b.price}" data-promo-price="${promo.price}" data-promo-until="${promo.until}"` : '';
  const was = promo ? `<s class="price-was">${nb(b.price)}&nbsp;₽</s> ` : '';
  const badge = promo ? `<span class="plan__badge plan__badge--sale">Акция</span>` : '';
  return `${badge}<div class="feature__foot"><span class="feature__price${promo ? ' feature__price--promo' : ''}">${was}от <b data-base-price="${b.id}"${attrs}>${rub(basePrice(b))}</b>/мес</span><span class="feature__more" aria-hidden="true">Подробнее →</span></div>`;
}


function productCards() {
  return `<div class="grid grid--3 products">
${SERVICES.map((s) => { const b = baseById(s.base); const proto = SITE_BASES.has(s.base); return `          <article class="card feature${promoOf(b) ? ' feature--sale' : ''}${proto ? ' feature--proto' : ''}">
            ${proto ? protoBadge() : ''}
            <div class="feature__icon">${svg(s.icon)}</div>
            <h3><a class="feature__link" href="/services/${s.slug}">${s.short}</a></h3>
            <p>${s.card}</p>
            ${featurePriceFoot(b)}
          </article>`; }).join('\n')}
        </div>`;
}

const PROJ = require('./projects');
const CASES = require('./cases');
const projects = PR.projects.map((p) => {
  const d = PROJ[p.id]; if (!d) throw new Error('no text for project ' + p.id);
  // Картинки, которых ещё нет в public/assets/projects, пропускаются; если нет ни одной — берётся fallback
  const have = d.images.filter(([f]) => fs.existsSync(path.join(PUB, 'assets/projects', f)));
  const images = have.length ? have : (d.fallback || []);
  if (!images.length) throw new Error('no images for project ' + p.id);
  return { ...p, ...d, images };
});
const imgDims = (p) => (p.portrait ? 'width="540" height="1170"' : 'width="960" height="600"');
const NDA = P.modules.find((x) => x.id === 'nda');
const projPrice = (p) => (typeof p.price === 'number' ? (p.priceFrom ? 'от ' : '') + rub(p.price) : 'Цена по запросу');
const imgSrc = (f) => `/assets/projects/${f}`;

function solutionHref(id) {
  const p = (PR.projects || []).find((x) => x.id === id);
  return p && p.slug ? `/solutions/${esc(p.slug)}` : '/solutions';
}
function workCard(ex, { compact = false, service = null } = {}) {
  const ext = `<a href="${esc(ex.url)}" target="_blank" rel="noopener">${esc(ex.urlLabel || ex.url)}</a>`;
  const sol = ex.solution ? `<a href="${solutionHref(ex.solution)}">Страница решения</a>` : '';
  const svc = compact && service ? `<a href="/services/${service.slug}">К услуге →</a>` : '';
  const imgW = ex.phone ? 400 : 960, imgH = ex.phone ? 400 : 600;
  const shot = ex.image ? `<a class="work__shot${ex.phone ? ' work__shot--phone' : ''}" href="${esc(ex.url)}" target="_blank" rel="noopener"><img src="${imgSrc(ex.image)}" alt="${esc(ex.alt || ex.name)}" width="${imgW}" height="${imgH}" loading="lazy" decoding="async"></a>` : '';
  return `          <article class="card work${compact ? ' work--compact' : ''}">
            ${shot}
            <div class="work__body">
              <p class="work__kind">${esc(ex.kind)}</p>
              <h3>${esc(ex.name)}</h3>
              <p>${ex.text}</p>
              <p class="work__links">${ext}${sol}${svc}</p>
            </div>
          </article>`;
}
function relatedServices(current) {
  const links = SERVICES.filter((x) => x.slug !== current.slug).map((x) => `<a href="/services/${x.slug}">${x.short}</a>`);
  return `    <section class="section" id="related-services">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Ещё услуги</p><h2>Что ещё можно заказать</h2><p class="section__sub">Все основы с ценой, сроками и составом — на своей странице. В том числе <a href="/services/desktop">десктоп-приложение для Windows</a>.</p></div>
        <div class="svc-related">${links.join('')}</div>
      </div>
    </section>`;
}
function worksSection(items, { id = 'works', title = 'Реальные проекты', sub = '', compact = false } = {}) {
  if (!items || !items.length) return '';
  const grid = compact ? 'grid grid--4 work-grid' : `grid work-grid${items.length === 1 ? ' work-grid--one' : items.length === 2 ? ' grid--2' : ' grid--3'}`;
  const cnt = {}; items.forEach((it) => { const n = (it.ex || it).name; cnt[n] = (cnt[n] || 0) + 1; });
  // Один проект в нескольких видах (например, сайт и приложение Alias) — уточняем заголовок, чтобы не было двух одинаковых
  const cards = items.map((it) => { const ex = it.ex || it; return workCard(cnt[ex.name] > 1 ? { ...ex, name: `${ex.name} — ${/^.[a-zа-яё]/.test(ex.kind) ? ex.kind[0].toLowerCase() + ex.kind.slice(1) : ex.kind}` } : ex, { compact, service: it.service || null }); }).join('\n');
  return `    <section class="section" id="${id}">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Примеры работ</p><h2>${title}</h2>${sub ? `<p class="section__sub">${sub}</p>` : ''}</div>
        <div class="${grid}">
${cards}
        </div>
      </div>
    </section>`;
}

// Кнопки готового решения: подставляют проект в форму заявки на этой же странице (см. attachProject в main.js)
function projectButtons(p) {
  const btn = (cls, mode, text, line, label) => `<button class="btn${cls} btn--block project__btn" type="button" data-project-action="${mode}" data-id="${p.id}" data-name="${esc(p.name)}" data-line="${esc(line)}" data-label="${esc(label)}">${text}</button>`;
  return p.kind === 'service'
    ? btn('', 'order', 'Заказать', 'Хочу заказать', 'Заказ') + '\n' + btn(' btn--ghost', 'sub', 'Хочу с помесячным обслуживанием', 'Хочу с помесячным обслуживанием', 'Заказ с помесячным обслуживанием')
    : btn('', 'buy', 'Купить проект целиком', `Хочу купить проект целиком (исходный код${p.host ? ' и домен' : ''})`, 'Покупка проекта') + '\n' + btn(' btn--ghost', 'copy', 'Хочу такой же помесячно', 'Хочу такой же продукт под свой бренд с помесячной оплатой', 'Копия проекта с помесячной оплатой');
}
function projectCard(p) {
  const url = `/solutions/${p.slug}`;
  const [img, alt] = p.images[0];
  return `          <article class="card project" data-project="${p.id}">
            <a class="project__shot${p.portrait ? ' project__shot--phone' : ''}" href="${url}" tabindex="-1" aria-hidden="true"><img src="${imgSrc(img)}" alt="${esc(alt)}" ${imgDims(p)} loading="lazy" decoding="async"></a>
            <div class="project__body">
              <p class="project__niche">${p.niche}</p>
              <h3><a class="project__title" href="${url}">${p.name}</a>${p.host ? ` <span class="project__host">${p.host}</span>` : ''}</h3>
              <p>${p.short}</p>
              <ul class="ticks">${p.cardFeatures.map((x) => `<li>${x}</li>`).join('')}</ul>
              ${p.stack ? `<p class="project__stack">${p.stack}</p>` : ''}
              <div class="project__foot">
                <div class="project__row"><a class="project__link" href="${url}">Подробнее →</a><span class="project__price" data-price="${p.id}">${projPrice(p)}</span></div>
                ${projectButtons(p).replace(/\n/g, '\n                ')}
              </div>
            </div>
          </article>`;
}

// Тексты услуг и отраслей: title/description — вариант на дату сборки, остальное — HTML с обоими вариантами; faqPlain — для JSON-LD
function promoizeEntry(o) {
  const walk = (v, plain) => typeof v === 'string' ? promoize(v, { html: !plain }) : Array.isArray(v) ? v.map((x) => walk(x, plain)) : (v && typeof v === 'object' && v.constructor === Object) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, plain)])) : v;
  const out = {};
  for (const [k, v] of Object.entries(o)) out[k] = walk(v, ['title', 'desc', 'query', 'name', 'serviceType', 'short', 'product', 'niche'].includes(k));
  if (o.faq) out.faqPlain = walk(o.faq, true);
  return out;
}

/* ---------- Расчёты помесячной оплаты (та же логика, что в калькуляторе main.js) ---------- */
const rnd = (n) => Math.round(n / (P.roundTo || 1)) * (P.roundTo || 1);
// Цены основ в pricing.json — для срока P.priceTerm (36 мес.); «без скидки» — цена при 12 мес. Модули — фиксированная цена, скидка за срок на них не действует.
const REF = P.terms.find((x) => x.months === P.priceTerm) || P.terms[0];
const toFull = (sum) => rnd(sum / (1 - (REF.discount || 0)));
function subCalc(baseId, months = REF.months) {
  const ref = basePrice(baseById(baseId));
  const price = toFull(ref);
  const t = P.terms.find((x) => x.months === months) || P.terms[0];
  const monthly = t === REF ? ref : rnd(price * (1 - (t.discount || 0)));
  const total = monthly * t.months;
  const buyout = rnd(Math.max(P.buyout.multiplier * price - P.buyout.creditShare * total, P.buyout.minMonths * price));
  return { monthly, total, buyout, start: monthly * P.startPayment.months, own: total + buyout };
}
const NICHE_HELPERS = {
  p: (id) => promoOf(baseById(id)) ? `{{promo:${rub(basePrice(baseById(id)))}||${rub(baseById(id).price)}}}` : rub(basePrice(baseById(id))),
  m: (id) => modPrice(modById(id)),
  buyout12: (id) => rub(subCalc(id, 12).buyout),
  start: (id) => rub(subCalc(id).start),
};
const NICHES = require('./niches')(NICHE_HELPERS).map(promoizeEntry);
const NICHES_LIST = NICHES;
const ICON_NICHE = '<path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/>';

/* ---------- Страницы ---------- */
const SITE_BASES = new Set(['landing', 'site', 'shop']);
SERVICES.forEach((s, i) => { SERVICES[i] = promoizeEntry(s); });

const DOMAIN_STAR = 'Бесплатный домен*';
const domainNote = () => `<p class="note note--star">* домен стоимостью до 200 ₽ в год</p>`;

function protoBadge(cls = 'plan__badge plan__badge--proto') {
  return `<a class="${cls}" href="/prototip">Бесплатный прототип</a>`;
}
function protoBlock() {
  return `    <aside class="proto" role="note">
      <p class="proto__badge">Для сайтов — бесплатно</p>
      <p>Прототип лендинга, многостраничного сайта или интернет-магазина делаем <b>до оплаты и до подписания договора</b>. Это ни к чему не обязывает: вы смотрите, как будет выглядеть сайт, и только потом решаете, заключать договор или нет. Для приложений прототип на этом этапе не делается. <a href="/prototip">Как устроен бесплатный прототип →</a></p>
    </aside>`;
}

/* ---------- Таблицы цен для посадочных (все цифры — из pricing.json) ---------- */
const termWord = (n) => `${n} месяц${n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'а' : 'ев'}`;
// Цена основы с модулями при разных сроках: скидка за срок — только на основу, модули — фиксированно
function pkgCalc(baseId, modIds = [], months = REF.months) {
  const c = subCalc(baseId, months);
  const mods = modIds.reduce((s, id) => { const m = modById(id); return s + (m.once ? 0 : m.price); }, 0);
  const monthly = c.monthly + mods;
  return { monthly, start: monthly * P.startPayment.months, total: monthly * months };
}
function termTable(baseId, { modIds = [], caption = '' } = {}) {
  const rows = [...P.terms].sort((a, b) => b.months - a.months).map((t) => {
    const c = pkgCalc(baseId, modIds, t.months);
    return `              <tr><th scope="row">${termWord(t.months)}${t.discount ? ` <small>(−${pct(t.discount)} на основу)</small>` : ''}</th><td class="compare__us">${rub(c.monthly)}/мес</td><td>${rub(c.start)}</td></tr>`;
  }).join('\n');
  return `        <div class="table-wrap">
          <table class="compare price-terms">
            ${caption ? `<caption>${caption}</caption>` : ''}
            <thead><tr><th scope="col">Срок договора</th><th scope="col" class="compare__us">Платёж в месяц</th><th scope="col">На старте: первый и последний месяц</th></tr></thead>
            <tbody>
${rows}
            </tbody>
          </table>
        </div>`;
}
// Обзор цен по всем основам: от какой суммы, при 12 мес., старт, срок первой версии
function priceOverview() { return dual(priceOverview0); }
function priceOverview0() {
  const rows = SERVICES.map((s) => {
    const b = baseById(s.base);
    const promo = promoOf(b);
    const c36 = subCalc(b.id), c12 = subCalc(b.id, 12);
    return `              <tr><th scope="row"><a href="/services/${s.slug}">${s.short}</a>${promo ? ` <small>по акции до ${untilRu(promo.until)}</small>` : ''}</th><td class="compare__us">от ${rub(c36.monthly)}/мес</td><td>от ${rub(c12.monthly)}/мес</td><td>от ${rub(c36.start)}</td><td>${s.time}</td></tr>`;
  }).join('\n');
  return `        <div class="table-wrap">
          <table class="compare price-terms price-terms--wide">
            <thead><tr><th scope="col">Что нужно</th><th scope="col" class="compare__us">При ${REF.months} месяцах</th><th scope="col">При 12 месяцах</th><th scope="col">На старте (при ${REF.months} мес.)</th><th scope="col">Первая версия</th></tr></thead>
            <tbody>
${rows}
            </tbody>
          </table>
        </div>`;
}
const protoCta = (second = '') => `<div class="teaser__actions"><a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a>${second}</div>`;

/* ---------- Компактные посадочные: основной поток (4–5 экранов) + свёрнутые подробности в <details> ---------- */
// Превращает готовую секцию в пункт «Подробнее»: заголовок h2 → summary, подзаголовок и содержимое → тело
function moreItemFromSection(h, { title = '', id = '' } = {}) {
  const m = h.match(/<section[^>]*>\s*<div class="container([^"]*)">([\s\S]*)<\/div>\s*<\/section>\s*$/);
  if (!m) throw new Error('moreItemFromSection: ожидалась секция');
  let inner = m[2];
  let t = title, sub = '';
  const head = inner.match(/<div class="section__head">([\s\S]*?)<\/div>/);
  if (head) {
    const h2 = head[1].match(/<h2>([\s\S]*?)<\/h2>/);
    if (!t && h2) t = h2[1];
    const sp = head[1].match(/<p class="section__sub">([\s\S]*?)<\/p>/);
    if (sp) sub = `<p class="more__sub">${sp[1]}</p>`;
    inner = inner.replace(head[0], '');
  }
  if (!t) {
    const h2 = inner.match(/<h2>([\s\S]*?)<\/h2>/);
    if (h2) { t = h2[1]; inner = inner.replace(h2[0], ''); }
  }
  const cls = m[1].trim();
  return [t, sub + (cls ? `<div class="${cls}">${inner}</div>` : inner), id];
}
function moreSection(items, { title, sub = '', faq = null, faqTitle = 'Частые вопросы' } = {}) {
  const det = items.filter(Boolean).map(([t, body, id]) => `          <details class="more__item"${id ? ` id="${id}"` : ''}><summary><h3 class="more__h">${t}</h3></summary><div class="more__body">${body}</div></details>`);
  if (faq) det.push(`          <details class="more__item" id="faq"><summary><h3 class="more__h">${faqTitle}</h3></summary><div class="more__body"><div class="faq">
${faq.map(([q, a]) => `              <details><summary>${q}</summary><p>${a}</p></details>`).join('\n')}
            </div></div></details>`);
  return `    <section class="section" id="podrobnee">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Подробнее</p><h2>${title}</h2>${sub ? `<p class="section__sub">${sub}</p>` : ''}</div>
        <div class="more">
${det.join('\n')}
        </div>
      </div>
    </section>`;
}
// «Как работаем» в 3 шага
function steps3(title, items) {
  return `    <section class="section" id="kak-rabotaem">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Как работаем</p><h2>${title}</h2></div>
        <ol class="steps steps--3">
${items.map(([t, x], i) => `          <li class="card step"><span class="step__num">${String(i + 1).padStart(2, '0')}</span><h3>${t}</h3><p>${x}</p></li>`).join('\n')}
        </ol>
      </div>
    </section>`;
}
const STEPS3 = (time = '3–7 дней') => [
  ['Бесплатный прототип', 'Оставляете заявку — показываем структуру и вид будущего сайта до оплаты и договора. Не подошёл — ничего не платите.'],
  ['Договор и старт', 'Фиксируем тариф, срок и цену выкупа в договоре. Оплачиваются первый и последний месяц, минимальный срок — 12 месяцев.'],
  [`Запуск за ${time}`, 'Собираем первую версию, вносим правки и запускаем на вашем домене. Дальше — хостинг, обновления и правки в рамках тарифа.'],
];
const lpWrap = (h) => `    <div class="lp">\n${h}\n    </div>`;
// 3 шага для приложений: бесплатного прототипа нет, работу начинаем после договора и оплаты
const APP_STEPS = (time) => [
  ['Обсуждаем задачу', 'Оставляете заявку — уточняем, что должно уметь приложение, и предлагаем состав первой версии и тариф.'],
  ['Договор и старт', 'Фиксируем тариф, срок и цену выкупа в договоре. Оплачиваются первый и последний месяц, минимальный срок — 12 месяцев.'],
  [`Первая версия — ${time}`, 'Собираем первую версию, вносим правки и запускаем. Дальше — сервер, обновления и правки в рамках тарифа.'],
];
// Ссылки на статьи о цене, условиях оплаты и опыте через свой проект (для /faq, главной и /prices)
const BLOG_LINKS = [
  ['/blog/skolko-stoit-sajt-2026', 'Сколько стоит сайт в 2026 году', 'Ориентиры цен на лендинг, корпоративный сайт и магазин и расходы после запуска.'],
  ['/blog/sajt-po-podpiske-ili-razovaya-oplata', 'Ежемесячный платёж или разовая оплата: что выгоднее', 'Сравнение моделей по стоимости владения: когда выгоднее помесячная оплата, а когда — разовый платёж.'],
  ['/blog/kak-stat-biznes-analitikom-cherez-svoj-proekt', 'Как стать бизнес-аналитиком через свой проект', 'Как набрать практику аналитика на своём сайте или приложении без крупного бюджета на старте.'],
];
const blogLinksList = () => `<ul class="post-list">${BLOG_LINKS.map(([h, t, d]) => `<li><a href="${h}">${t}</a><p>${d}</p></li>`).join('')}</ul>`;
const BLOG_LINKS_SEC = (title) => `    <section class="section" id="stati">
      <div class="container container--narrow">
        <div class="section__head"><p class="eyebrow">Блог</p><h2>${title}</h2></div>
        ${blogLinksList()}
      </div>
    </section>`;
// Короткие абзацы под H1 для телефона (полный абзац остаётся в HTML и на десктопе)
const LEAD_SHORT = {
  '/services': 'Сайты, магазины и приложения под ключ с помесячной оплатой. Для сайтов — бесплатный прототип.',
  '/prices': 'Цена в месяц: разработка, хостинг, домен и правки включены.',
  '/prototip': 'Покажем прототип сайта до оплаты и договора. Не подойдёт — ничего не платите.',
  '/services/website': 'Сайт компании на 5 страниц. Бесплатный прототип, оплата — помесячно.',
  '/services/shop': 'Каталог, корзина и заказ. Бесплатный прототип, оплата — помесячно.',
  '/services/web-app': 'Веб-приложение для бизнеса. Первая версия за 3–7 дней, оплата — помесячно.',
  '/services/android': 'Android-приложение для клиентов. Первая версия до 30 дней, оплата — помесячно.',
  '/services/desktop': 'Программа для Windows. Первая версия до 30 дней, оплата — помесячно.',
  '/dlya-biznesa/stomatologiya': 'Сайт клиники: услуги, врачи, запись. Бесплатный прототип, оплата — помесячно.',
  '/dlya-biznesa/remont-i-stroitelstvo': 'Сайт с портфолио и заявкой на замер. Бесплатный прототип, оплата — помесячно.',
  '/dlya-biznesa/restoran-i-dostavka': 'Меню, корзина и доставка на своём сайте. Бесплатный прототип, оплата — помесячно.',
  '/dlya-biznesa/internet-magazin-v-rassrochku': 'Магазин без оплаты разработки. Бесплатный прототип, оплата — помесячно.',
  '/dlya-biznesa/mobilnoe-prilozhenie': 'Android-приложение для клиентов. Первая версия до 30 дней, оплата — помесячно.',
};
// Чипс «от N ₽/мес» с подстановкой цены из pricing.json (акция снимается на клиенте по дате)
const fromChip = (b) => `<b>от <span data-base-price="${b.id}"${promoOf(b) ? ` data-regular-price="${b.price}" data-promo-price="${promoOf(b).price}" data-promo-until="${promoOf(b).until}"` : ''}>${rub(basePrice(b))}</span>/мес</b>`;
// Таблица основ: при 36 / при 12 / старт (все цифры — из pricing.json, акционные — в двух вариантах)
function basesTable(ids, { label = 'Тариф', names = {} } = {}) {
  return dual(() => `        <div class="table-wrap">
          <table class="compare price-terms">
            <thead><tr><th scope="col">${label}</th><th scope="col" class="compare__us">При ${REF.months} месяцах</th><th scope="col">При 12 месяцах</th><th scope="col">На старте (при ${REF.months} мес.)</th></tr></thead>
            <tbody>
${ids.map((id) => { const b = baseById(id); const c36 = subCalc(id), c12 = subCalc(id, 12); const promo = promoOf(b); return `              <tr><th scope="row">${names[id] || b.name}${promo ? ` <small>по акции до ${untilRu(promo.until)}</small>` : ''}</th><td class="compare__us">от ${rub(c36.monthly)}/мес</td><td>от ${rub(c12.monthly)}/мес</td><td>от ${rub(c36.start)}</td></tr>`; }).join('\n')}
            </tbody>
          </table>
        </div>`);
}

const pages = [];
const add = (file, url, html, prio, freq = 'monthly') => pages.push({ file, url, html, prio, freq });

// Главная — посадочная «сайт под ключ / цена / сколько стоит сделать сайт»
{
  const L = baseById('landing');
  const l36 = subCalc('landing'), l24 = subCalc('landing', 24), l12 = subCalc('landing', 12);
  const shopB = baseById('shop'), shopPromo = promoOf(shopB);
  const fromP = (id) => rub(basePrice(baseById(id)));
  const hero = `    <section class="hero">
      <div class="hero__glow" aria-hidden="true"></div>
      <div class="container hero__inner">
        <div class="hero__text">
          <p class="eyebrow">Сайт под ключ · понятная цена в месяц</p>
          <h1>Сайт под ключ <span class="grad">от ${rub(basePrice(L))} в&nbsp;месяц</span></h1>
          ${splitLead('Делаем лендинги, многостраничные сайты и интернет-магазины под ключ: структура, дизайн, вёрстка под телефоны, формы заявок и запуск на вашем домене. Отдельного счёта за разработку нет — она входит в ежемесячный платёж вместе с хостингом, доменом, обновлениями и правками. Сначала вы смотрите <a href="/prototip">бесплатный прототип</a>, договор — только если он вам подошёл.', 'Лендинги, сайты и магазины под ключ. Бесплатный прототип, оплата — помесячно.')}
          <ul class="hero__points hero__points--m">
            <li><b>от ${rub(basePrice(L))}/мес</b></li>
            <li>На старте — <b>первый и последний месяц</b></li>
            <li>Минимальный срок — <b>12 месяцев</b></li>
            <li>Запуск сайта — <b>3–7 дней</b></li>
          </ul>
          <div class="hero__actions">
            <a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a>
            <a class="hero__link" href="/prices#calc">Посчитать цену своего сайта →</a>
          </div>
        </div>
        <div class="hero__card">
          <div class="mock">
            <div class="mock__bar"><i></i><i></i><i></i><span>Сайт под ключ — сколько стоит</span></div>
            <div class="mock__body">
              <div class="mock__row"><span class="mock__label">Лендинг</span><span class="mock__val">от ${fromP('landing')}/мес</span></div>
              <div class="mock__row"><span class="mock__label">Многостраничный сайт</span><span class="mock__val">от ${fromP('site')}/мес</span></div>
              ${dual(() => `<div class="mock__row"><span class="mock__label">Интернет-магазин${promoOf(shopB) ? ` <small>по акции до ${untilRu(promoOf(shopB).until)}</small>` : ''}</span><span class="mock__val">от ${fromP('shop')}/мес</span></div>`)}
              <div class="mock__row"><span class="mock__label">Веб-приложение</span><span class="mock__val">от ${fromP('webapp')}/мес</span></div>
              <div class="mock__row"><span class="mock__label">Android-приложение</span><span class="mock__val">от ${fromP('android')}/мес</span></div>
              <div class="mock__row"><span class="mock__label">Хостинг, домен, правки</span><span class="pill">Включены</span></div>
              <div class="mock__row"><span class="mock__label">Прототип до договора</span><span class="pill pill--ok">Бесплатно</span></div>
              <a class="mock__btn" href="#lead">Получить бесплатный прототип</a>
            </div>
          </div>
        </div>
      </div>
    </section>`;

  const prices = `    <section class="section" id="ceny">
      <div class="container">
        <div class="section__head">
          <p class="eyebrow">Цены</p>
          <h2>Сколько стоит сделать сайт под ключ</h2>
          <p class="section__sub">Цена — это ежемесячный платёж за готовый работающий сайт. В него уже входят разработка, хостинг, SSL, домен стоимостью до 200&nbsp;₽ в год, резервные копии, обновления и нефункциональные правки. По сути это сайт в лизинг: фиксированный платёж в месяц без крупного аванса, а после срока сайт можно выкупить. Цены «от» — за основу без дополнительных модулей.</p>
        </div>
${priceOverview()}
        <p class="note">Цены «от» — при договоре на ${REF.months} месяцев, за основу без модулей. На старте оплачиваются первый и последний месяц, минимальный срок — 12 месяцев.</p>
        ${protoCta('<a class="btn btn--ghost btn--lg" href="/prices#calc">Открыть калькулятор</a>')}
      </div>
    </section>`;

  const costParts = `    <section class="section" id="iz-chego-cena">
      <div class="container">
        <div class="section__head"><h2>Из чего складывается цена сайта</h2></div>
        <div class="grid grid--3 svc-info">
          <div class="card"><h3>От чего зависит цена</h3><ul class="ticks">
            <li>Тип сайта: лендинг, сайт на 5 страниц, магазин или приложение</li>
            <li>Модули: онлайн-запись ${modPrice(modById('booking'))}, админка ${modPrice(modById('cms'))}, уведомления в Telegram ${modPrice(modById('tgleads'))}</li>
            <li>Срок договора: ${discText} — скидка действует на основу</li>
          </ul></div>
          <div class="card"><h3>Что оплачивается на старте</h3><p>Первый и последний месяц. Для лендинга это ${rub(l36.start)} при договоре на 36 месяцев и ${rub(l12.start)} при 12 месяцах. Дальше — ежемесячно, минимальный срок — 12 месяцев. Прототип делаем до оплаты.</p></div>
          <div class="card"><h3>Что оплачивается отдельно</h3><p>Новые функции сверх тарифа — пакетом часов или по оценке, которую называем заранее. Рекламный бюджет в Яндекс Директе или VK — напрямую площадке. Тексты для блога и продвижение в поиске — модулями, если они нужны.</p></div>
        </div>
      </div>
    </section>`;
  const turnkey = `    <section class="section" id="pod-klyuch">
      <div class="container">
        <div class="section__head">
          <p class="eyebrow">Под ключ</p>
          <h2>Что входит в сайт под ключ</h2>
          <p class="section__sub">«Под ключ» — значит, вам не нужно искать отдельно дизайнера, верстальщика, хостинг и человека для правок. Мы делаем сайт, запускаем его и дальше обслуживаем.</p>
        </div>
        <div class="grid grid--2">
          <div class="card"><h3>Что делаем мы</h3><ul class="ticks">
            <li>Структуру страниц и бесплатный прототип — до договора</li>
            <li>Дизайн и адаптивную вёрстку под телефоны и компьютеры</li>
            <li>Формы заявок, кнопки звонка и мессенджеров</li>
            <li>Подключение домена (оформляется на вас) и SSL-сертификата</li>
            <li>Хостинг, обновления, защиту и резервные копии раз в 3 дня</li>
            <li>Нефункциональные правки каждый месяц: 1 для лендинга, 2 для сайта и магазина</li>
            <li>Ответ на обращения в течение рабочего дня</li>
          </ul></div>
          <div class="card"><h3>Что понадобится от вас</h3><ul class="ticks">
            <li>Рассказать о бизнесе: услуги или товары, цены, чем вы отличаетесь</li>
            <li>Фото работ, товаров или команды — если есть</li>
            <li>Логотип и фирменные цвета — если есть</li>
            <li>Контакты, адрес и часы работы</li>
            <li>Посмотреть прототип и сказать, что поправить</li>
          </ul><p>Встречаться не нужно: обсуждаем по телефону, видео или в ${TG_A}, договор подписывается онлайн.</p></div>
        </div>
      </div>
    </section>`;

  const compare = `    <section class="section" id="sravnenie">
      <div class="container">
        <div class="section__head">
          <p class="eyebrow">Сравнение</p>
          <h2>Ежемесячный платёж или разовая разработка сайта</h2>
          <p class="section__sub">Оба способа нормальные — они подходят под разные задачи. Цена разовой разработки сильно зависит от подрядчика, поэтому сравниваем по сути, без выдуманных сумм. Подробный разбор с расчётами — в статье <a href="/blog/sajt-po-podpiske-ili-razovaya-oplata">«Ежемесячный платёж или разовая оплата: что выгоднее»</a>.</p>
        </div>
        <div class="table-wrap">
          <table class="compare">
            <thead><tr><th scope="col"></th><th scope="col">Разовая разработка</th><th scope="col" class="compare__us">DigitalSub (под ключ, помесячно)</th></tr></thead>
            <tbody>
              <tr><th scope="row">Как платите за разработку</th><td>Всю сумму проекта, часто с предоплатой до начала работ</td><td class="compare__us">Отдельного счёта нет: разработка входит в ежемесячный платёж</td></tr>
              <tr><th scope="row">Что видите до оплаты</th><td>Зависит от подрядчика</td><td class="compare__us">Бесплатный прототип сайта до оплаты и договора</td></tr>
              <tr><th scope="row">Хостинг, домен, обновления</th><td>Обычно отдельно: самостоятельно или по договору поддержки</td><td class="compare__us">Входят в платёж</td></tr>
              <tr><th scope="row">Правки после запуска</th><td>Оплачиваются отдельно</td><td class="compare__us">1–2 нефункциональные правки в месяц входят в тариф</td></tr>
              <tr><th scope="row">Код и права</th><td>Ваши сразу после оплаты проекта</td><td class="compare__us">Ваши после выкупа; ${Math.round(P.buyout.creditShare * 100)}% оплаченных платежей засчитывается в цену</td></tr>
              <tr><th scope="row">Кому подходит</th><td>Есть бюджет на проект и тот, кто будет поддерживать сайт после запуска</td><td class="compare__us">Нужно быстро запуститься без крупного платежа и не заниматься хостингом и поддержкой</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>`;

  const homeWorks = worksSection(SERVICES.flatMap((s) => (s.examples || []).map((ex) => ({ ex, service: s }))), {
    id: 'works', title: 'Сайты и приложения, которые уже работают',
    sub: 'Живые проекты, которые можно открыть и посмотреть. Подробный разбор — на <a href="/keysy">странице кейсов</a>.',
    compact: true,
  });

  const trust = `    <section class="section" id="doverie">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Доверие</p><h2>С кем вы работаете</h2></div>
        <div class="grid grid--4">
          <div class="card"><h3>Официально</h3><p>Исполнитель — самозанятый, ИНН 781450861386. Закрывающие документы — за каждый месяц. <a href="/rekvizity">Реквизиты</a></p></div>
          <div class="card"><h3>По договору</h3><p>Тариф, срок и цена выкупа фиксируются в договоре до первой оплаты. Подписание — кодом из SMS, юрлицам — через ЭДО.</p></div>
          <div class="card"><h3>Сначала прототип</h3><p>Вы видите, как будет выглядеть сайт, до оплаты и договора. Не подошёл — ничего не платите. <a href="/prototip">Как это устроено</a></p></div>
          <div class="card"><h3>Живые проекты</h3><p>Наши работы открываются по ссылкам: <a href="https://aliasgame.pro" target="_blank" rel="noopener">aliasgame.pro</a>, <a href="https://simpleab.ru" target="_blank" rel="noopener">simpleab.ru</a>, <a href="https://l2start.ru" target="_blank" rel="noopener">l2start.ru</a>. <a href="/keysy">Кейсы</a></p></div>
        </div>
      </div>
    </section>`;

  const bo = `    <section class="section" id="buyout-teaser">
      <div class="container buyout">
        <div class="buyout__text">
          <p class="eyebrow">Выкуп</p>
          <h2>Сайт можно выкупить</h2>
          <p>Когда сайт начнёт окупаться, выкупите исходный код и права и развивайте его сами. Если сайт стал не нужен — его можно передать другому владельцу или продать через наш каталог.</p>
          <ul class="ticks ticks--lg">
            <li><b>Цена выкупа фиксируется в договоре</b> заранее.</li>
            <li><b>${Math.round(P.buyout.creditShare * 100)}% оплаченных платежей засчитывается</b> в цену выкупа.</li>
            <li><b>Проект можно переуступить или продать</b>, он не пропадёт.</li>
          </ul>
          <a class="btn btn--ghost btn--lg" href="/buyout">Как работает выкуп</a>
        </div>
        <div class="card buyout__calc">
          <p class="buyout__calc-title">Коротко об условиях</p>
          <div class="calc-row"><span>Базовая цена выкупа</span><b id="b-base">${P.buyout.multiplier} × платёж без скидки</b></div>
          <div class="calc-row"><span>Зачёт оплаченных платежей</span><b id="b-credit">−${Math.round(P.buyout.creditShare * 100)}% оплаченного</b></div>
          <div class="calc-row"><span>Минимальная цена выкупа</span><b id="b-min">${P.buyout.minMonths} × платёж</b></div>
          <div class="calc-row"><span>Лендинг после 36 месяцев</span><b>около ${rub(l36.buyout)}</b></div>
          <p class="buyout__hint">Подробнее — на странице <a href="/buyout">«Выкуп и переуступка»</a>.</p>
        </div>
      </div>
    </section>`;

  const homeFaq = [
    ['Сколько стоит сделать сайт под ключ?', `Лендинг — от ${rub(l36.monthly)} в месяц при договоре на 36 месяцев, ${rub(l24.monthly)} при 24 месяцах и ${rub(l12.monthly)} при 12. Многостраничный сайт — от ${fromP('site')}/мес, интернет-магазин — ${dual(() => `от ${fromP('shop')}/мес${promoOf(shopB) ? ` по акции до ${untilRu(promoOf(shopB).until)}` : ''}`)}. Точную сумму с нужными функциями покажет <a href="/prices#calc">калькулятор</a>.`],
    ['Что нужно оплатить на старте?', `Первый и последний месяц — для лендинга при 36 месяцах это ${rub(l36.start)}. Бесплатен только прототип: его делаем до оплаты и договора. Минимальный срок договора — 12 месяцев.`],
    ['Почему нет отдельной оплаты за разработку?', 'Разработка распределена по ежемесячным платежам вместе с хостингом, доменом, обновлениями и правками. Поэтому на старте не нужна крупная сумма, а сайт после запуска не остаётся без обслуживания.'],
    ['Сколько времени занимает создание сайта?', 'Прототип показываем до договора. После согласования первая версия лендинга, сайта или магазина — за 3–7 дней. Веб-приложение — 3–7 дней, Android и программы для Windows — до 30 дней.'],
    ['Что будет, если прототип не понравится?', 'Ничего: прототип ни к чему не обязывает. Вы ничего не платите и договор не подписываете. Если нужно — поправим прототип по вашим замечаниям.'],
    ['Чей будет сайт и домен?', `Домен оформляется на вас. Исходный код и права переходят к вам после выкупа: базовая цена — ${P.buyout.multiplier} платежей без скидки, из неё вычитается ${Math.round(P.buyout.creditShare * 100)}% оплаченного.`],
  ];

  const how = part('how');
  const more = moreSection([
    moreItemFromSection(costParts),
    moreItemFromSection(how, { id: 'how' }),
    moreItemFromSection(compare, { id: 'sravnenie' }),
    moreItemFromSection(homeWorks, { id: 'works' }),
    moreItemFromSection(trust, { id: 'doverie' }),
    moreItemFromSection(bo, { id: 'buyout-teaser' }),
    moreItemFromSection(part('remote'), { id: 'remote' }),
    ['Статьи о ценах и условиях', blogLinksList(), 'stati'],
  ], { title: 'Подробно о сайте под ключ', faq: homeFaq, faqTitle: 'Вопросы о цене и запуске сайта' });
  const body = hero + '\n\n' + lpWrap(sections([turnkey, prices, steps3('Три шага до работающего сайта', STEPS3()), more, lead({ title: 'Получите бесплатный прототип', text: 'Расскажите, какой сайт нужен — ответим в течение рабочего дня, уточним детали и подготовим прототип. Это бесплатно и ни к чему не обязывает.' })]));
  add('index.html', '/', layout({
    url: '/', active: 'home',
    title: `Сайт под ключ от ${nb(basePrice(L))} ₽/мес — цена и бесплатный прототип | DigitalSub`,
    desc: `Сколько стоит сайт под ключ: лендинг ${nb(l12.monthly)}/${nb(l24.monthly)}/${nb(l36.monthly)} ₽/мес на 12/24/36 мес, магазин от ${nb(basePrice(shopB))} ₽/мес. Бесплатный прототип до договора, запуск за 3–7 дней.`,
    ogTitle: `Сайт под ключ от ${rub(basePrice(L))}/мес — DigitalSub`,
    ogDesc: 'Разработка входит в ежемесячный платёж вместе с хостингом, доменом и правками. Сначала бесплатный прототип, запуск за 3–7 дней.',
    head: '  <meta name="yandex-verification" content="57df291596b35bf1" />\n  <meta name="keywords" content="сайт под ключ, сколько стоит сайт, цена сайта под ключ, разработка сайта под ключ, создание сайта под ключ, лендинг под ключ, бесплатный прототип сайта">\n  <script src="/assets/legacy-hash.js"></script>\n',
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'ProfessionalService', name: 'DigitalSub', url: SITE + '/', image: SITE + '/assets/og-image.png', description: 'Разработка сайтов под ключ, интернет-магазинов, веб-, мобильных и десктоп-приложений с ежемесячной оплатой и правом выкупа.', email: 'info@digitalsub.ru', founder: { '@type': 'Person', name: 'Стасюк Глеб Юрьевич' }, sameAs: [TG_URL], contactPoint: { '@type': 'ContactPoint', contactType: 'customer service', email: 'info@digitalsub.ru', url: TG_URL, areaServed: 'RU', availableLanguage: 'ru' }, areaServed: 'RU', priceRange: `от ${nb(minPrice)} ₽/мес` },
      { '@context': 'https://schema.org', '@type': 'WebSite', name: 'DigitalSub', url: SITE + '/', inLanguage: 'ru' },
      faqLd(homeFaq),
    ],
    body,
  }), '1.0', 'weekly');
}

// Цены
{
  const c = crumbs([['/prices', 'Цены']]);
  // Длинное пояснение к тарифам уходит в «Подробнее», в блоке тарифов — короткая строка
  const pricingFull = part('pricing');
  const subRe = /<p class="section__sub">([\s\S]*?)<\/p>/;
  const pricingSub = pricingFull.match(subRe)[1];
  const notesRe = /(<p class="note note--star">[\s\S]*?<\/p>)\s*(<p class="note"><b>Нефункциональная правка<\/b>[\s\S]*?<\/p>)/;
  const [, starNote, editsNote] = pricingFull.match(notesRe);
  const shopB = baseById('shop');
  const pricing = pricingFull
    // карточка магазина: цена и бейдж акции — из pricing.json на дату сборки (после окончания акции — обычная цена)
    .replace(/<article class="card plan plan--sale">\s*<span class="plan__badge plan__badge--sale">Акция<\/span>\s*(<h3>Интернет-магазин<\/h3><p class="plan__desc">[^<]*<\/p>)\s*<p class="plan__price" data-base-price="shop"[\s\S]*?<\/p>/,
      (_, h) => `<article class="card plan${promoOf(shopB) ? ' plan--sale' : ''}">\n            ${h}\n            ${priceHtml(shopB)}`)
    .replace(subRe, `<p class="section__sub">Цены — при договоре на ${REF.months} месяцев, за основу без модулей. Как считается итог — ниже, в разделе «Подробнее».</p>`)
    .replace(/\s*<aside class="proto" role="note">[\s\S]*?<\/aside>/, '')
    .replace(notesRe, starNote);
  const nichesSec = `    <section class="section" id="niches">
      <div class="container">
        <div class="section__head">
          <p class="eyebrow">Цены по отраслям</p>
          <h2>Сколько стоит решение для вашей сферы</h2>
          <p class="section__sub">Готовые сценарии с примерным расчётом ежемесячного платежа и выкупа. Подробно о ценах на рынке — в статьях <a href="/blog/skolko-stoit-sajt-2026">«Сколько стоит сайт в 2026 году»</a> и <a href="/blog/sajt-po-podpiske-ili-razovaya-oplata">«Ежемесячный платёж или разовая оплата: что выгоднее»</a>.</p>
        </div>
        <ul class="niche-links">${NICHES_LIST.map((n) => `<li><a href="/dlya-biznesa/${n.slug}">${n.h1} ${n.h1grad}</a></li>`).join('')}</ul>
      </div>
    </section>`;
  const body = pageHead({ crumbsHtml: c.html, badge: protoBadge('proto-page-badge'), eyebrow: 'Цены', h1: 'Цены на сайты и приложения под ключ',
    lead: `Фиксированный ежемесячный платёж от ${rub(minPrice)}: разработка, хостинг, домен, обновления и поддержка включены. Выберите основу, добавьте модули и узнайте точную цену в калькуляторе.`,
    leadShort: LEAD_SHORT['/prices'],
    points: [fromChip(baseById('landing')), '<b>первый и последний месяц</b> на старте', '<b>минимум 12 месяцев</b>'],
    actions: '<a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a><a class="btn btn--ghost btn--lg" href="#calc">Открыть калькулятор</a>' })
    + '\n\n' + lpWrap(sections([pricing, part('calc'), steps3('Три шага до запуска', STEPS3()), moreSection([
      ['Как считается цена', `<p>${pricingSub}</p><p>По сути это сайт в лизинг: фиксированный платёж в месяц без крупного аванса, а после срока сайт можно выкупить.</p>${editsNote}`, 'kak-schitaetsya'],
      ['Бесплатный прототип — для сайтов', protoBlock(), 'prototip'],
      moreItemFromSection(nichesSec, { id: 'niches' }),
      moreItemFromSection(part('remote'), { id: 'remote' }),
      ['Статьи о ценах и условиях', blogLinksList(), 'stati'],
    ], { title: 'Подробно о ценах' }), lead({ title: 'Получите бесплатный прототип', text: 'Отправьте расчёт из калькулятора или опишите задачу — ответим в течение рабочего дня, уточним детали и зафиксируем цену в договоре. Для сайтов подготовим прототип до оплаты.' })]));
  const offers = { '@context': 'https://schema.org', '@type': 'OfferCatalog', name: 'Тарифы DigitalSub', url: SITE + '/prices', itemListElement: SERVICES.map((s) => { const b = baseById(s.base); return { ...offerPrice(b), name: b.name, url: `${SITE}/services/${s.slug}` }; }) };
  add('prices.html', '/prices', layout({ url: '/prices', active: 'prices',
    title: 'Цены на сайты и приложения под ключ и калькулятор | DigitalSub',
    desc: `Сколько стоит сайт под ключ с помесячной оплатой: лендинг от ${rub(basePrice(baseById('landing')))}/мес, магазин от ${rub(basePrice(baseById('shop')))}/мес. Калькулятор, без разовой оплаты разработки, право выкупа.`.replace(/\u00a0/g, ' '),
    head: '  <link rel="preload" href="/assets/pricing.json" as="fetch" crossorigin>\n',
    jsonld: [c.json, offers], body }), '0.9', 'weekly');
}

// Готовые решения: каталог
{
  const c = crumbs([['/solutions', 'Готовые решения']]);
  const list = `    <section class="section" id="solutions">
      <div class="container">
        <div class="grid projects projects--catalog">
${projects.map(projectCard).join('\n')}
        </div>
      </div>
    </section>`;
  const sell = `    <section class="section" id="sell">
      <div class="container buyout">
        <div class="buyout__text">
          <p class="eyebrow">Продать свой проект</p>
          <h2>Разместим ваш проект в каталоге</h2>
          <p>Если продукт, сделанный по договору с помесячной оплатой, стал не нужен или вы хотите на нём заработать, выставим его на продажу в этом разделе, покажем покупателям и проведём передачу. Если покупатель уже есть, переоформим проект на него.</p>
          <a class="btn btn--lg" href="/buyout#transfer">Условия продажи и переуступки</a>
        </div>
        <div class="card buyout__calc">
          <p class="buyout__calc-title">Условия</p>
          <div class="calc-row"><span>Продажа через каталог</span><b><span data-sale-commission>${Math.round(PR.saleCommission * 100)}%</span> от суммы продажи</b></div>
          <div class="calc-row"><span>Переуступка своему покупателю</span><b><span data-transfer-share>${Math.round(PR.transfer.share * 100)}%</span> от остаточной стоимости</b></div>
          <div class="calc-row"><span>Минимальная комиссия переуступки</span><b data-transfer-min>${rub(PR.transfer.min)}</b></div>
          <p class="buyout__hint">Комиссия за продажу через каталог берётся, только если проект продан.</p>
        </div>
      </div>
    </section>`;
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Готовые решения', h1: 'Готовые сайты и приложения: <span class="grad">купить или повторить</span>',
    lead: 'Каждый проект можно купить целиком — с исходным кодом и доменом — или заказать такой же под свой бренд с помесячной оплатой: на готовой основе это быстрее и дешевле, чем с нуля.' })
    + '\n\n' + sections([list, sell, lead({ product: 'Готовое решение', title: 'Интересует проект?', text: 'Нажмите кнопку в карточке — проект добавится в заявку. Ответим в течение рабочего дня.' })]);
  const items = projects.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/solutions/${p.slug}`, name: p.name }));
  add('solutions.html', '/solutions', layout({ url: '/solutions', active: 'solutions',
    title: 'Готовые сайты и приложения на продажу | DigitalSub',
    desc: 'Готовые проекты: VPN от 30 000 ₽, SimpleAB, Alias и L2Start. Можно купить целиком или заказать такой же продукт с помесячной оплатой.',
    jsonld: [c.json, { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Готовые решения DigitalSub', itemListElement: items }], body }), '0.8');
}

// Готовые решения: страницы проектов
for (const p of projects) {
  const url = `/solutions/${p.slug}`;
  const c = crumbs([['/solutions', 'Готовые решения'], [url, p.name]]);
  const svc = p.kind === 'service';
  const [main, mainAlt] = p.images[0];
  const gallery = `<div class="gallery${p.portrait ? ' gallery--phone' : ''}">
          <div class="gallery__main card"><img id="gallery-main" src="${imgSrc(main)}" alt="${esc(p.name + ': ' + mainAlt)}" ${imgDims(p)} decoding="async"></div>
          ${p.images.length > 1 ? `<div class="gallery__thumbs" role="group" aria-label="Скриншоты">${p.images.map(([f, alt], i) => `<button class="gallery__thumb" type="button" data-src="${imgSrc(f)}" data-alt="${esc(p.name + ': ' + alt)}" aria-label="${esc(alt)}"${i === 0 ? ' aria-current="true"' : ''}><img src="${imgSrc(f)}" alt="" ${p.portrait ? 'width="108" height="234"' : 'width="160" height="100"'} loading="lazy" decoding="async"></button>`).join('')}</div>` : ''}
        </div>`;
  const included = p.included || (svc
    ? ['Развёртывание и настройка сервера на вашем VPS', 'Подключение ваших устройств и инструкции', 'Передача всех доступов', 'Обслуживание — с помесячной оплатой, если нужно']
    : [`Исходный код${p.host ? ` и домен ${p.host}` : ''}`, 'Доступы к проекту и инструкции', 'Помощь с переносом на ваш сервер', 'Или копия под ваш бренд с помесячной оплатой']);
  const top = `    <section class="page-head product-page">
      <div class="hero__glow" aria-hidden="true"></div>
      <div class="container page-head__inner">
        ${c.html}
        <div class="product">
        ${gallery}
        <div class="product__info">
          <p class="eyebrow">${p.niche}</p>
          <h1>${p.name}</h1>
          ${p.url ? `<p class="product__host"><a href="${p.url}" target="_blank" rel="noopener">${p.host} ↗</a></p>` : `<p class="product__host product__host--off">${svc ? 'Разворачиваем на вашем сервере' : 'Демо по запросу'}</p>`}
          <p class="lead">${p.short}</p>
          <div class="card product__buy">
            <p class="product__price-label">${svc ? 'Стоимость' : 'Цена проекта целиком'}</p>
            <p class="product__price" data-price="${p.id}">${projPrice(p)}</p>
            <div class="product__btns">
              ${projectButtons(p).replace(/\n/g, '\n              ')}
            </div>
            <p class="product__inc-title">${svc ? 'Что входит' : 'В покупку входит'}</p>
            <ul class="ticks">${included.map((x) => `<li>${x}</li>`).join('')}</ul>
            ${NDA ? `<p class="product__nda">${svc ? 'Можно подписать' : 'При покупке можно подписать'} <a href="/faq#nda">соглашение о неконкуренции и неразглашении</a> — ${rub(NDA.price)}. Отметьте этот пункт в заявке.</p>` : ''}
          </div>
        </div>
        </div>
      </div>
    </section>`;
  const others = projects.filter((x) => x.id !== p.id);
  const details = `    <section class="section" id="features">
      <div class="container product-details">
        <div>
          <p class="eyebrow">${svc ? 'Что вы получаете' : 'Возможности'}</p>
          <h2>${svc ? 'Как устроен личный VPN' : 'Что умеет ' + p.name}</h2>
          <p class="product__about">${p.about}</p>
          <ul class="ticks ticks--lg">${p.features.map((x) => `<li>${x}</li>`).join('')}</ul>
        </div>
        <aside class="card product-side">
          ${p.stack ? `<p class="product-side__title">Технологии</p><p>${p.stack}</p>` : ''}
          <p class="product-side__title">${svc ? 'Как заказать' : 'Купить или повторить'}</p>
          <p>${svc ? 'Нажмите «Заказать» — уточним задачу, количество устройств и пользователей и назовём стоимость.' : 'Проект можно купить целиком или заказать такой же продукт под ваш бренд с помесячной оплатой — на готовой основе это быстрее и дешевле, чем с нуля.'}</p>
          <p class="product-side__title">Другие решения</p>
          <ul class="product-side__list">${others.map((o) => `<li><a href="/solutions/${o.slug}">${o.name}</a> <span>${o.niche}</span></li>`).join('')}</ul>
          <a class="btn btn--ghost btn--block" href="/solutions">Все готовые решения</a>
        </aside>
      </div>
    </section>`;
  const body = top + '\n\n' + sections([details, lead({ product: 'Готовое решение', title: svc ? 'Заказать личный VPN' : `Интересует ${p.name}?`, text: 'Нажмите кнопку выше или опишите задачу — ответим в течение рабочего дня.' })]);
  const product = { '@context': 'https://schema.org', '@type': 'Product', name: p.name, description: strip(p.about), url: SITE + url, image: p.images.filter(([f]) => !f.endsWith('.svg')).map(([f]) => SITE + imgSrc(f)), brand: { '@type': 'Brand', name: 'DigitalSub' } };
  if (p.schemaType) product.additionalType = p.schemaType;
  if (!product.image.length) delete product.image;
  // Числовая цена — только если задана в projects.json; иначе Offer без суммы («цена по запросу»), без выдуманной цифры
  product.offers = typeof p.price === 'number'
    ? { '@type': 'Offer', price: p.price, priceCurrency: 'RUB', availability: 'https://schema.org/InStock', url: SITE + url, seller: ORG }
    : { '@type': 'Offer', priceCurrency: 'RUB', availability: 'https://schema.org/InStock', url: SITE + url, seller: ORG, description: 'Цена по запросу' };
  add(`solutions/${p.slug}.html`, url, layout({ url, active: 'solutions',
    title: p.title || (svc ? 'Личный VPN на вашем сервере — развёртывание и настройка | DigitalSub' : `${p.name} — купить готовый проект: ${p.niche.split(' · ')[0].toLowerCase()} | DigitalSub`),
    desc: p.desc || metaDesc(p.short), jsonld: [c.json, product], body }), '0.7');
}

// Выкуп
{
  const c = crumbs([['/buyout', 'Выкуп и переуступка']]);
  const buyout = part('buyout');
  const compare = part('compare');
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Выкуп и переуступка', h1: 'Выкуп, переуступка <span class="grad">и продажа проекта</span>',
    lead: 'Продукт с помесячной оплатой можно выкупить в собственность с зачётом оплаченных месяцев, передать другому владельцу или продать через наш каталог. Все условия фиксируются в договоре заранее.',
    actions: '<a class="btn btn--lg" href="/prices#calc">Посчитать выкуп</a><a class="btn btn--ghost btn--lg" href="#lead">Задать вопрос</a>' })
    + '\n\n' + sections([buyout, compare, lead()]);
  add('buyout.html', '/buyout', layout({ url: '/buyout', active: 'buyout',
    title: 'Выкуп сайта и переуступка проекта | DigitalSub',
    desc: 'Как выкупить сайт или приложение с помесячной оплатой: 12 платежей минус 30% оплаченного, минимум 3 платежа. Переуступка от 30 000 ₽, продажа через каталог — 10%.',
    jsonld: [c.json], body }), '0.8');
}

// FAQ
{
  const c = crumbs([['/faq', 'Вопросы']]);
  const faq = part('faq');
  const items = faqItems(faq);
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Вопросы', h1: 'Частые вопросы',
    lead: 'Как устроена помесячная оплата, сроки, что входит в тариф, выкуп, домен, правки и продвижение. Не нашли ответ — спросите в заявке внизу страницы.' })
    + '\n\n' + sections([dropHead(faq), BLOG_LINKS_SEC('Статьи по теме'), lead({ title: 'Остались вопросы?' })]);
  add('faq.html', '/faq', layout({ url: '/faq', active: 'faq',
    title: 'Частые вопросы о разработке сайтов | DigitalSub',
    desc: 'Как устроена разработка сайта под ключ с помесячной оплатой: сроки, состав тарифа, выкуп, домен, правки и готовые решения. Не нашли ответ — напишите в заявке.',
    jsonld: [c.json, faqLd(items)], body }), '0.7');
}

// Бесплатный прототип
{
  const c = crumbs([['/prototip', 'Бесплатный прототип']]);
  const svcCard = (slug, text) => { const sv = SERVICES.find((x) => x.slug === slug); return `          <article class="card"><h3><a href="/services/${slug}">${sv.short}</a></h3><p>${text(sv, baseById(sv.base))}</p></article>`; };
  const forWhat = `    <section class="section" id="services">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Для каких услуг</p><h2>Прототип — для сайтов</h2><p class="section__sub">Бесплатный прототип до договора делаем для лендинга, многостраничного сайта и интернет-магазина.</p></div>
        <div class="grid grid--3">
${svcCard('landing', (sv, b) => `Есть бесплатный прототип до договора. Первая версия — за ${sv.time}, ${dual(() => `от ${rub(basePrice(b))}/мес`)} при ${REF.months} месяцах.`)}
${svcCard('website', (sv, b) => `Есть бесплатный прототип до договора. Первая версия — за ${sv.time}, ${dual(() => `от ${rub(basePrice(b))}/мес`)} при ${REF.months} месяцах.`)}
${svcCard('shop', (sv, b) => `Есть бесплатный прототип до договора. Первая версия — за ${sv.time}, ${dual(() => `от ${rub(basePrice(b))}/мес${promoOf(b) ? ` по акции до ${untilRu(promoOf(b).until)}` : ''}`)} при ${REF.months} месяцах.`)}
        </div>
      </div>
    </section>`;
  const apps = `    <section class="section" id="apps">
      <div class="container">
        <div class="section__head"><h2>Для приложений прототипа нет</h2><p class="section__sub">Для веб-приложений, Android-приложений и программ для Windows бесплатного прототипа на этом этапе нет: работу начинаем после договора и оплаты.</p></div>
        <div class="grid grid--3">
${svcCard('web-app', (sv) => `Первая версия — ${sv.time === '3–7 дней' ? 'за 3–7 дней' : sv.time}.`)}
${svcCard('android', (sv) => `Первая версия — ${sv.time}.`)}
${svcCard('desktop', (sv) => `Первая версия — ${sv.time}.`)}
        </div>
      </div>
    </section>`;
  const paid = `    <section class="section" id="paid">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Что платно и когда</p><h2>После прототипа — ежемесячный платёж, не крупный разовый счёт</h2></div>
        <ol class="steps">
          <li class="card step"><span class="step__num">01</span><h3>Прототип — бесплатно</h3><p>До оплаты и договора. Если не продолжаете, платить ничего не нужно.</p></li>
          <li class="card step"><span class="step__num">02</span><h3>Договор и старт</h3><p>Если решаете заказать сайт, подписываем договор. На старте оплачиваются первый и последний месяц.</p></li>
          <li class="card step"><span class="step__num">03</span><h3>Запуск за 3–7 дней</h3><p>Первая версия сайта или магазина выходит за 3–7 дней после согласования и старта работ.</p></li>
          <li class="card step"><span class="step__num">04</span><h3>Помесячно</h3><p>Дальше — ежемесячный платёж. Минимальный срок договора — 12 месяцев. Цены «от ${rub(basePrice(baseById('landing')))}/мес» указаны при сроке ${REF.months} месяцев и относятся к лендингу, не к магазину.</p></li>
          <li class="card step"><span class="step__num">05</span><h3>Выкуп или прекращение</h3><p>Позже можно <a href="/buyout">выкупить</a> продукт со скидкой за оплаченные месяцы или прекратить работу. Условия расторжения фиксируются в договоре до начала работ и до оплаты.</p></li>
        </ol>
        <p class="section__sub stack-28">Точную сумму посчитайте в <a href="/prices#calc">калькуляторе</a> или оставьте заявку — ответим в течение рабочего дня.</p>
      </div>
    </section>`;
  const body = pageHead({
    crumbsHtml: c.html,
    eyebrow: 'Бесплатный прототип сайта',
    h1: 'Сначала бесплатный прототип. <span class="grad">Потом решаете о договоре</span>',
    lead: 'Для лендинга, многостраничного сайта и интернет-магазина готовим прототип до оплаты и до подписания договора. Это ни к чему не обязывает: вы смотрите, как будет выглядеть сайт, и только потом решаете, заключать договор или нет.',
    leadShort: LEAD_SHORT['/prototip'],
    points: [`<b>сайт от ${rub(basePrice(baseById('landing')))}/мес</b>`, '<b>прототип</b> до оплаты и договора', '<b>3–7 дней</b> до первой версии'],
    actions: '<a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a><a class="hero__link" href="/prices#calc">Рассчитать стоимость →</a>'
  })
    + '\n\n' + lpWrap(sections([`    <section class="section" id="what">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Что вы получаете</p><h2>Что входит в бесплатный прототип</h2><p class="section__sub">Прототип нужен, чтобы увидеть вид и состав будущего сайта до любых платежей. Мы не обещаем бесплатный готовый сайт и не берём оплату «за разработку» отдельно: разработка входит в ежемесячный платёж, если вы решите продолжить.</p></div>
        <ul class="ticks ticks--lg">
          <li>Показываем, как будет выглядеть лендинг, сайт или магазин, и согласовываем вид и состав.</li>
          <li>Готовим прототип <b>до оплаты и до подписания договора</b> — это ни к чему не обязывает.</li>
          <li>Если прототип не подойдёт, вы ни за что не платите и можете отказаться без договора.</li>
          <li>Подробности заявки можно описать в форме ниже или написать в <a href="https://t.me/DigitalSubInfo" target="_blank" rel="noopener">Telegram</a>.</li>
        </ul>
      </div>
    </section>`, forWhat, steps3('Три шага до сайта', STEPS3()), moreSection([
      moreItemFromSection(paid, { id: 'paid' }),
      moreItemFromSection(apps, { id: 'apps' }),
    ], { title: 'Подробно о прототипе' }), lead({ title: 'Получить бесплатный прототип', text: 'Расскажите о задаче — для лендинга, сайта или магазина подготовим прототип до оплаты и договора. Это ни к чему не обязывает.' })]));
  add('prototip.html', '/prototip', layout({ url: '/prototip', active: '',
    title: 'Бесплатный прототип сайта до договора | DigitalSub',
    desc: 'Бесплатный прототип лендинга, сайта или интернет-магазина — до оплаты и договора, ни к чему не обязывает. Для приложений прототип на этом этапе не делается.',
    jsonld: [c.json], body }), '0.9');
}

// Услуги: список
{
  const c = crumbs([['/services', 'Услуги']]);
  const nichesSec = `    <section class="section" id="niches">
      <div class="container">
        <div class="section__head"><p class="eyebrow">По отраслям</p><h2>Решения для вашей сферы</h2><p class="section__sub">Типовые наборы функций и тарифы для конкретных видов бизнеса.</p></div>
        <ul class="niche-links">${NICHES_LIST.map((n) => `<li><a href="/dlya-biznesa/${n.slug}">${n.h1} ${n.h1grad}</a></li>`).join('')}</ul>
        <div class="teaser__actions"><a class="btn btn--ghost btn--lg" href="/dlya-biznesa">Все отрасли</a></div>
      </div>
    </section>`;
  const appsNote = `<p>Есть и <a href="/services/web-app">веб-</a>, <a href="/services/android">Android-</a> и <a href="/services/desktop">десктоп-приложения</a>: для них прототип на этом этапе не готовим, работу начинаем после договора и оплаты. На странице каждой услуги — что входит, сроки, цена и модули.</p>`;
  const body = pageHead({ crumbsHtml: c.html, badge: protoBadge('proto-page-badge'), eyebrow: 'Услуги', h1: 'Сначала бесплатный прототип. <span class="grad">Сайт без отдельной оплаты разработки</span>',
    lead: `Закажите лендинг, многостраничный сайт или интернет-магазин: сначала <a href="/prototip">бесплатный прототип</a> до оплаты и договора, затем запуск за 3–7 дней. От ${rub(basePrice(baseById('landing')))}/мес при ${REF.months} месяцах, на старте — первый и последний месяц, минимум 12 месяцев.`,
    leadShort: LEAD_SHORT['/services'],
    points: [fromChip(baseById('landing')), '<b>3–7 дней</b> до первой версии сайта', '<b>прототип бесплатно</b> до оплаты и договора'],
    actions: '<a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a><a class="hero__link" href="/prices">Все цены и калькулятор →</a>' })
    + '\n\n' + lpWrap(sections([`    <section class="section" id="what">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Что можно заказать</p><h2>Сайты, приложения и автоматизация бизнеса</h2><p class="section__sub">Цены «от» — при договоре на ${REF.months} месяцев, за основу без модулей. Хостинг, домен, обновления и правки — в платеже.</p></div>
        ${productCards()}
      </div>
    </section>`, steps3('Три шага до запуска', STEPS3()), moreSection([
      ['Цены по срокам договора', priceOverview(), 'ceny'],
      ['Приложения: веб, Android и Windows', appsNote, 'prilozheniya'],
      moreItemFromSection(worksSection(SERVICES.flatMap((s) => (s.examples || []).map((ex) => ({ ex, service: s }))), { id: 'works', title: 'Сайты и приложения, которые уже работают', sub: 'Откройте живой проект или страницу услуги.', compact: true }), { id: 'works' }),
      moreItemFromSection(nichesSec, { id: 'niches' }),
      moreItemFromSection(part('how'), { id: 'how' }),
      ['Статьи о ценах и условиях', blogLinksList(), 'stati'],
    ], { title: 'Подробно об услугах' }), lead({ title: 'Получите бесплатный прототип', text: 'Расскажите, что нужно, — ответим в течение рабочего дня. Для лендинга, сайта или магазина подготовим прототип до оплаты и договора.' })]));
  add('services.html', '/services', layout({ url: '/services', active: 'services',
    title: 'Заказать сайт или магазин: услуги DigitalSub',
    desc: `Заказать сайт, лендинг или магазин под ключ: бесплатный прототип до договора, без отдельной оплаты разработки, запуск за 3–7 дней, от ${rub(basePrice(baseById('landing')))}/мес.`.replace(/\u00a0/g, ' '),
    jsonld: [c.json, { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Услуги DigitalSub', itemListElement: SERVICES.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/services/${s.slug}`, name: s.name })) }], body }), '0.9');
}

function landingPageSections(s, b, LP) {
  const price = `    <section class="section" id="cena">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Цена</p><h2>${LP.priceTitle}</h2><p class="section__sub">${LP.priceSub}</p></div>
${termTable(b.id)}
        <p class="note">Цена — за основу без дополнительных модулей. Скидка за срок действует только на основу, модули стоят одинаково при любом сроке. Минимальный срок договора — 12 месяцев, срок отсчитывается с запуска первой версии.</p>
        ${protoCta(`<a class="btn btn--ghost btn--lg" href="/prices?base=${b.id}#calc">Посчитать с модулями</a>`)}
      </div>
    </section>`;
  const structure = `    <section class="section" id="sostav">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Состав</p><h2>${LP.structureTitle}</h2><p class="section__sub">${LP.structureSub}</p></div>
        <div class="grid grid--4">
${LP.structure.map(([t, x]) => `          <div class="card"><h3>${t}</h3><p>${x}</p></div>`).join('\n')}
        </div>
      </div>
    </section>`;
  const process = `    <section class="section" id="etapy">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Этапы</p><h2>${LP.processTitle}</h2></div>
        <ol class="steps">
${LP.process.map(([t, x], i) => `          <li class="card step"><span class="step__num">${String(i + 1).padStart(2, '0')}</span><h3>${t}</h3><p>${x}</p></li>`).join('\n')}
        </ol>
      </div>
    </section>`;
  return [price, structure, process];
}

// Услуги: страницы
for (const s of SERVICES) {
  const b = baseById(s.base);
  const allowed = new Set(b.modules);
  s.modules.forEach((id) => { if (!allowed.has(id)) throw new Error(`module ${id} not allowed for ${b.id}`); });
  const url = `/services/${s.slug}`;
  const c = crumbs([['/services', 'Услуги'], [url, s.short]]);
  const buyoutEx = subCalc(b.id).buyout;
  const LP = s.landingPage || null; // расширенная посадочная под рекламу: цены по срокам, состав, этапы
  const isSite = SITE_BASES.has(s.base);
  const hasProto = isSite || Boolean(LP && LP.proto);
  const head = pageHead({ crumbsHtml: c.html, badge: hasProto ? protoBadge('proto-page-badge') : '', eyebrow: LP ? LP.eyebrow : s.short + ' · под ключ', h1: `${s.h1} <span class="grad">${s.h1grad}</span>`, lead: s.lead, leadShort: LP ? LP.leadShort : LEAD_SHORT[url],
    points: LP ? LP.points(subCalc) : [fromChip(b), `<b>${s.time}</b> до первой версии`, hasProto ? '<b>прототип бесплатно</b> до оплаты и договора' : '<b>первый и последний месяц</b> на старте', '<b>право выкупа</b>'],
    actions: `<a class="btn btn--lg" href="#lead">${hasProto ? 'Получить бесплатный прототип' : 'Обсудить проект'}</a><a class="hero__link" href="/prices?base=${b.id}#calc">Рассчитать стоимость →</a>` });
  const inc = `    <section class="section" id="included">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Что входит</p><h2>${LP ? LP.incTitle : `${s.name}: что вы получаете`}</h2></div>
        <div class="card"><h3>Что входит в платёж</h3><ul class="ticks ticks--cols">${s.included.map((x) => `<li>${x}</li>`).join('')}</ul></div>
        ${s.included.some((x) => x.includes('*')) ? domainNote() : ''}
        ${s.related ? `<p class="note"><b>Готовое решение:</b> <a href="${solutionHref(s.related.id)}">${s.related.name}</a> — ${s.related.text} Его можно купить целиком или заказать такой же с помесячной оплатой.</p>` : ''}
      </div>
    </section>`;
  const whomSec = `    <section class="section" id="komu">
      <div class="container">
        <div class="section__head"><h2>Кому подходит</h2></div>
        <div class="card"><p>${s.forWhom}</p><ul class="ticks">${s.forList.map((x) => `<li>${x}</li>`).join('')}</ul></div>
      </div>
    </section>`;
  // Сроки, оплата и выкуп — подробности, в основном потоке их заменяет таблица цен
  const termsSec = `    <section class="section" id="sroki">
      <div class="container">
        <div class="section__head"><h2>Сроки, оплата и выкуп</h2></div>
          <div class="card"><ul class="ticks">
            <li>Первая версия — ${s.time}</li>
            <li>${dual(() => `от ${promoOf(b) ? `<s class="price-was">${rub(b.price)}</s> ` : ''}${rub(basePrice(b))}/мес при договоре на ${REF.months} месяцев${promoOf(b) ? ` (по акции до ${untilRu(promoOf(b).until)})` : ''}`)}</li>
            <li>Минимальный срок 12 месяцев, ${discText}</li>
            <li>На старте — первый и последний месяц</li>
            <li>${dual(() => `Выкуп: ${P.buyout.multiplier} платежей без скидки минус ${Math.round(P.buyout.creditShare * 100)}% оплаченного; после ${REF.months} месяцев на базовом тарифе — около ${rub(subCalc(b.id).buyout)}`)}</li>
          </ul></div>
      </div>
    </section>`;
  const mods = `    <section class="section" id="modules">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Модули</p><h2>Что можно добавить</h2><p class="section__sub">Модули подключаются к основе в любой момент и увеличивают ежемесячный платёж. Полный список и точный расчёт — в калькуляторе.</p></div>
        <div class="grid svc-mods">
${s.modules.map((id) => { const m = modById(id); return `          <div class="card svc-mod"><h3>${m.name}</h3>${m.note ? `<p>${m.note}</p>` : ''}<p class="svc-mod__price" data-mod-price="${m.id}">${modPrice(m)}</p></div>`; }).join('\n')}
        </div>
        ${s.base === 'android' || s.modules.some((id) => modById(id).adBudget) || s.modules.some((id) => ['direct', 'appads', 'vkads'].includes(id)) ? '<p class="note">Рекламный бюджет оплачивается отдельно, напрямую рекламной площадке.</p>' : ''}
        <div class="teaser__actions"><a class="btn btn--lg" href="/prices?base=${b.id}#calc">Рассчитать в калькуляторе</a><a class="btn btn--ghost btn--lg" href="/prices">Все тарифы</a></div>
      </div>
    </section>`;
  const works = (s.examples && s.examples.length) || !LP
    ? worksSection(s.examples, { title: 'Живой проект по этой услуге', sub: 'Можно открыть в новой вкладке и посмотреть, как это работает.' })
    : worksSection(SERVICES.flatMap((x) => (x.examples || []).map((ex) => ({ ex, service: x }))), { id: 'works', title: LP.worksTitle, sub: LP.worksSub, compact: true });
  const faq = faqBlock(s.faq, { id: 'faq', title: LP ? LP.faqTitle : `Вопросы: ${s.short.toLowerCase()}` });
  const lpSecs = LP ? landingPageSections(s, b, LP) : [];
  const solutionsSec = LP && LP.solutions ? `    <section class="section" id="resheniya">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Решения</p><h2>${LP.solutionsTitle}</h2><p class="section__sub">${LP.solutionsSub}</p></div>
        <div class="grid grid--3">
${LP.solutions.map(([t, x]) => `          <div class="card"><h3>${t}</h3><p>${x}</p></div>`).join('\n')}
        </div>
      </div>
    </section>` : null;
  const leadBox = LP || hasProto
    ? lead({ product: s.product, title: 'Получите бесплатный прототип', text: `Расскажите о задаче — ответим в течение рабочего дня и подготовим прототип до оплаты и договора. В заявке уже выбрано: «${s.short}».` })
    : lead({ product: s.product, title: 'Обсудим ваш проект', text: `Расскажите о задаче — ответим в течение рабочего дня, предложим решение и зафиксируем цену. В заявке уже выбрано: «${s.short}».` });
  const body = LP
    ? head + '\n\n' + lpWrap(sections([solutionsSec || inc, lpSecs[0], steps3(LP.stepsTitle, STEPS3(s.time)), moreSection([
        solutionsSec ? moreItemFromSection(inc, { id: 'included' }) : null,
        ['Как устроен бесплатный прототип', protoBlock(), 'prototip'],
        moreItemFromSection(whomSec, { id: 'komu' }),
        moreItemFromSection(termsSec, { id: 'sroki' }),
        moreItemFromSection(lpSecs[1], { id: 'sostav' }),
        moreItemFromSection(lpSecs[2], { id: 'etapy' }),
        works ? moreItemFromSection(works, { id: 'works' }) : null,
        moreItemFromSection(mods, { id: 'modules' }),
        moreItemFromSection(relatedServices(s), { id: 'related-services' }),
      ], { title: LP.moreTitle, faq: s.faq, faqTitle: LP.faqTitle }), leadBox]))
    : head + '\n\n' + lpWrap(sections([inc, `    <section class="section" id="cena">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Цены</p><h2>Сколько стоит: ${s.short.toLowerCase()}</h2><p class="section__sub">Платёж зависит от срока договора. Скидка за срок — только на основу; модули подключаются отдельно и увеличивают платёж.</p></div>
${dual(() => termTable(b.id))}
        <p class="note">На старте оплачиваются первый и последний месяц, минимальный срок договора — 12 месяцев. Хостинг, обновления и ${editsWord(b.edits)} — в платеже.</p>
        <div class="teaser__actions"><a class="btn btn--lg" href="#lead">${isSite ? 'Получить бесплатный прототип' : 'Обсудить проект'}</a><a class="btn btn--ghost btn--lg" href="/prices?base=${b.id}#calc">Рассчитать с модулями</a></div>
      </div>
    </section>`, steps3(isSite ? 'Три шага до запуска' : 'Три шага до первой версии', isSite ? STEPS3(s.time) : APP_STEPS(s.time)), moreSection([
        isSite ? ['Как устроен бесплатный прототип', protoBlock(), 'prototip'] : null,
        moreItemFromSection(whomSec, { id: 'komu' }),
        moreItemFromSection(termsSec, { id: 'sroki' }),
        works ? moreItemFromSection(works, { id: 'works' }) : null,
        moreItemFromSection(mods, { id: 'modules' }),
        moreItemFromSection(relatedServices(s), { id: 'related-services' }),
      ], { title: `Подробно: ${s.short.toLowerCase()}`, faq: s.faq, faqTitle: `Вопросы: ${s.short.toLowerCase()}` }), leadBox]));
  const service = { '@context': 'https://schema.org', '@type': 'Service', name: s.name, serviceType: s.serviceType, description: s.desc, url: SITE + url, areaServed: 'RU', provider: ORG,
    offers: { ...offerPrice(b), url: SITE + url } };
  add(`services/${s.slug}.html`, url, layout({ url, active: 'svc-' + s.slug, title: s.title, desc: s.desc, jsonld: [c.json, service, faqLd(s.faqPlain || s.faq)], body }), '0.9');
}

// Отрасли: хаб
{
  const c = crumbs([['/dlya-biznesa', 'Для бизнеса']]);
  const cards = `<div class="grid grid--3 products">
${NICHES.map((n) => { const b = baseById(n.base); return `          <article class="card feature${promoOf(b) ? ' feature--sale' : ''}">
            <div class="feature__icon">${svg(ICON_NICHE)}</div>
            <h3><a class="feature__link" href="/dlya-biznesa/${n.slug}">${n.short}</a></h3>
            <p>${n.card}</p>
            ${featurePriceFoot(b)}
          </article>`; }).join('\n')}
        </div>`;
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Для бизнеса', h1: 'Сайты и приложения <span class="grad">для вашей отрасли</span>',
    lead: 'Готовые наборы функций для типовых задач: онлайн-запись для салонов, услуги и врачи для клиник, портфолио и замер для ремонта, меню и доставка для кафе. Всё — под ключ с помесячной оплатой, без крупного аванса и с правом выкупа.' })
    + '\n\n' + sections([`    <section class="section" id="niches">
      <div class="container">
        ${cards}
        <p class="note">Не нашли свою сферу? Это не значит, что мы её не делаем: <a href="/services">посмотрите все услуги</a> или опишите задачу в заявке.</p>
      </div>
    </section>`, lead()]);
  add('dlya-biznesa.html', '/dlya-biznesa', layout({ url: '/dlya-biznesa', active: 'niches',
    title: 'Сайты для бизнеса по отраслям под ключ | DigitalSub',
    desc: 'Сайт для салона, клиники, ремонта, кафе или магазина под ключ с помесячной оплатой: без крупного аванса, хостинг в платеже, право выкупа.',
    jsonld: [c.json, { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Решения DigitalSub по отраслям', itemListElement: NICHES.map((n, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/dlya-biznesa/${n.slug}`, name: n.h1 + ' ' + n.h1grad })) }], body }), '0.8');
}

function nicheLpSections(n, LP) {
  const cards = (arr, cls = 'grid grid--3') => `<div class="${cls}">
${arr.map(([t, x]) => `          <div class="card"><h3>${t}</h3><p>${x}</p></div>`).join('\n')}
        </div>`;
  const pagesSec = `    <section class="section" id="stranicy">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Структура</p><h2>${LP.pagesTitle}</h2><p class="section__sub">${LP.pagesSub}</p></div>
        ${cards(LP.pages)}
      </div>
    </section>`;
  const scenSec = `    <section class="section" id="scenarii">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Сценарии</p><h2>${LP.scenariosTitle}</h2><p class="section__sub">${LP.scenariosSub}</p></div>
        ${cards(LP.scenarios, 'grid grid--4')}
      </div>
    </section>`;
  const rows = LP.packages.map((k) => {
    const c36 = pkgCalc(k.base, k.mods), c12 = pkgCalc(k.base, k.mods, 12);
    return `              <tr><th scope="row">${k.name}<small>${k.text}</small></th><td class="compare__us">${rub(c36.monthly)}/мес</td><td>${rub(c12.monthly)}/мес</td><td>${rub(c36.start)}</td></tr>`;
  }).join('\n');
  const pkgSec = `    <section class="section" id="ceny">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Цены</p><h2>${LP.packagesTitle}</h2><p class="section__sub">${LP.packagesSub}</p></div>
        <div class="table-wrap">
          <table class="compare price-terms price-terms--wide">
            <thead><tr><th scope="col">Набор</th><th scope="col" class="compare__us">При ${REF.months} месяцах</th><th scope="col">При 12 месяцах</th><th scope="col">На старте (при ${REF.months} мес.)</th></tr></thead>
            <tbody>
${rows}
            </tbody>
          </table>
        </div>
        <p class="note">${LP.packagesNote} На старте оплачиваются первый и последний месяц, минимальный срок договора — 12 месяцев.</p>
        ${protoCta(`<a class="btn btn--ghost btn--lg" href="/prices?base=${n.base}#calc">Посчитать свой набор</a>`)}
      </div>
    </section>`;
  const prepSec = `    <section class="section" id="podgotovka">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Подготовка</p><h2>${LP.prepTitle}</h2></div>
        <div class="grid grid--2">
          <div class="card"><ul class="ticks">${LP.prep.map((x) => `<li>${x}</li>`).join('')}</ul></div>
          <div class="card"><p>${LP.prepText}</p><p>Встречаться не нужно: обсуждаем по телефону, видео или в ${TG_A}, договор подписывается онлайн.</p></div>
        </div>
      </div>
    </section>`;
  return [pagesSec, scenSec, pkgSec, prepSec];
}

// Отрасли: страницы
for (const n of NICHES) {
  const b = baseById(n.base);
  const allowed = new Set(b.modules);
  n.modules.forEach((id) => { if (!allowed.has(id)) throw new Error(`niche ${n.slug}: module ${id} not allowed for ${b.id}`); });
  const url = `/dlya-biznesa/${n.slug}`;
  const c = crumbs([['/dlya-biznesa', 'Для бизнеса'], [url, n.short]]);
  const svc = SERVICES.find((s) => s.base === n.base);
  const sc = subCalc(n.base);
  const LP = n.landingPage || null; // расширенная посадочная под рекламу
  const isSite = SITE_BASES.has(n.base);
  const time = svc ? svc.time : '3–7 дней';
  const fromB = baseById(n.fromBase || n.base); // с какой основы считаем «от N ₽/мес» на первом экране
  const ctaText = isSite ? 'Получить бесплатный прототип' : 'Обсудить проект';
  const head = pageHead({ crumbsHtml: c.html, badge: isSite ? protoBadge('proto-page-badge') : '', eyebrow: LP ? LP.eyebrow : `${n.short} · под ключ`, h1: `${n.h1} <span class="grad">${n.h1grad}</span>`, lead: n.lead, leadShort: LP ? LP.leadShort : LEAD_SHORT[url],
    points: LP ? LP.points : [fromChip(fromB), `<b>${time}</b> до первой версии`, isSite ? '<b>прототип бесплатно</b> до оплаты и договора' : '<b>первый и последний месяц</b> на старте', '<b>право выкупа</b>'],
    actions: `<a class="btn btn--lg" href="#lead">${ctaText}</a><a class="hero__link" href="/prices?base=${b.id}#calc">Рассчитать стоимость →</a>` });
  const pains = `    <section class="section" id="tasks">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Задачи</p><h2>С чем приходят: ${n.niche}</h2></div>
        <div class="grid grid--2 niche-pains">
${n.pains.map(([t, x]) => `          <div class="card"><h3>${t}</h3><p>${x}</p></div>`).join('\n')}
        </div>
      </div>
    </section>`;
  const plan = `    <section class="section" id="included">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Решение</p><h2>${LP ? 'Что сделаем и как устроена оплата' : 'Что будет на сайте и сколько это стоит'}</h2></div>
        ${SITE_BASES.has(n.base) ? protoBlock() : ''}
        <div class="grid grid--3 svc-info">
          <div class="card"><h3>Что сделаем</h3><ul class="ticks">${n.solution.map((x) => `<li>${x}</li>`).join('')}</ul></div>
          <div class="card"><h3>Какой тариф подходит</h3><p>${n.planText}</p><p><a href="/services/${svc ? svc.slug : ''}">Подробнее о тарифе «${svc ? svc.short : b.name}» →</a></p></div>
          <div class="card"><h3>Оплата и выкуп</h3><ul class="ticks">
            <li>Хостинг, база данных, SSL, выделенный IP, резервные копии и ${editsWord(b.edits)} — в платеже</li>
            <li>${DOMAIN_STAR}, оформляется на вас</li>
            <li>На старте — ${rub(sc.start)}: первый и последний месяц</li>
            <li>Минимальный срок 12 месяцев, ${discText}</li>
            <li>Выкуп: ${P.buyout.multiplier} платежей без скидки минус ${Math.round(P.buyout.creditShare * 100)}% оплаченного; после ${REF.months} месяцев на базовом тарифе — около ${rub(sc.buyout)}</li>
          </ul><p><a href="/buyout">Как устроен выкуп →</a></p></div>
        </div>
        ${domainNote()}
      </div>
    </section>`;
  const mods = `    <section class="section" id="modules">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Модули</p><h2>Что пригодится в вашей сфере</h2><p class="section__sub">Модули подключаются в любой момент — начните с необходимого. Полный список и точный расчёт — в калькуляторе.</p></div>
        <div class="grid svc-mods">
${n.modules.map((id) => { const m = modById(id); return `          <div class="card svc-mod"><h3>${m.name}</h3>${m.note ? `<p>${m.note}</p>` : ''}<p class="svc-mod__price" data-mod-price="${m.id}">${modPrice(m)}</p></div>`; }).join('\n')}
        </div>
        <div class="teaser__actions"><a class="btn btn--lg" href="/prices?base=${b.id}#calc">Рассчитать в калькуляторе</a><a class="btn btn--ghost btn--lg" href="/dlya-biznesa">Другие отрасли</a></div>
      </div>
    </section>`;
  const rel = n.related ? projects.find((p) => p.id === n.related) : null;
  const related = rel ? `    <section class="section" id="example">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Пример</p><h2>Готовое решение, на основе которого можно начать</h2><p class="section__sub">Его можно купить целиком или заказать такой же под ваш бренд с помесячной оплатой — на готовой основе это быстрее, чем с нуля.</p></div>
        <div class="grid grid--3 projects">
${projectCard(rel)}
        </div>
      </div>
    </section>` : '';
  const faq = faqBlock(n.faq, { id: 'faq', title: LP ? LP.faqTitle : `Вопросы: ${n.short.toLowerCase()}` });
  const leadBox = LP
    ? lead({ product: n.product, niche: n.niche, title: 'Получите бесплатный прототип', text: `Расскажите о салоне — ответим в течение рабочего дня и подготовим прототип сайта до оплаты и договора. Сфера «${n.niche}» уже указана в заявке.` })
    : isSite
    ? lead({ product: n.product, niche: n.niche, title: 'Получите бесплатный прототип', text: `Расскажите о задаче — ответим в течение рабочего дня и подготовим прототип сайта до оплаты и договора. Сфера «${n.niche}» уже указана в заявке.` })
    : lead({ product: n.product, niche: n.niche, title: 'Обсудим ваш проект', text: `Расскажите о задаче — ответим в течение рабочего дня, предложим решение и зафиксируем цену. Сфера «${n.niche}» уже указана в заявке.` });
  let body;
  if (LP) {
    const [pagesSec, scenSec, pkgSec, prepSec] = nicheLpSections(n, LP);
    body = head + '\n\n' + lpWrap(sections([pagesSec, pkgSec, steps3(LP.stepsTitle, STEPS3()), moreSection([
      moreItemFromSection(pains, { id: 'tasks' }),
      moreItemFromSection(scenSec, { id: 'scenarii' }),
      moreItemFromSection(plan, { id: 'included' }),
      moreItemFromSection(prepSec, { id: 'podgotovka' }),
      moreItemFromSection(mods, { id: 'modules' }),
      related ? moreItemFromSection(related, { id: 'example' }) : null,
    ], { title: LP.moreTitle, faq: n.faq, faqTitle: LP.faqTitle }), leadBox]));
  } else {
    // Компактная отраслевая страница (как салон): что входит → цены → 3 шага → подробности в details → заявка
    const incSec = `    <section class="section" id="chto-vhodit">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Что входит</p><h2>Что сделаем: ${n.short.toLowerCase()}</h2></div>
        <div class="card"><ul class="ticks ticks--cols">${n.solution.map((x) => `<li>${x}</li>`).join('')}</ul></div>
      </div>
    </section>`;
    const tariffSec = `    <section class="section" id="tarif">
      <div class="container">
        <div class="section__head"><h2>Какой тариф подходит</h2></div>
        <div class="card"><p>${n.planText}</p><p><a href="/services/${svc ? svc.slug : ''}">Подробнее о тарифе «${svc ? svc.short : b.name}» →</a></p></div>
      </div>
    </section>`;
    const priceIds = n.priceBases || [n.base];
    const priceSec = `    <section class="section" id="ceny">
      <div class="container">
        <div class="section__head"><p class="eyebrow">Цены</p><h2>Сколько стоит: ${n.short.toLowerCase()}</h2><p class="section__sub">Цены основ без модулей. Модули (запись, оплата, интеграции и другие) подключаются отдельно и увеличивают ежемесячный платёж — список ниже, в подробностях.</p></div>
${basesTable(priceIds, { label: 'Основа' })}
        <p class="note">На старте оплачиваются первый и последний месяц, минимальный срок договора — 12 месяцев. При 24 месяцах — скидка ${pct((P.terms.find((t) => t.months === 24) || {}).discount || 0)} на основу.</p>
        <div class="teaser__actions"><a class="btn btn--lg" href="#lead">${ctaText}</a><a class="btn btn--ghost btn--lg" href="/prices?base=${n.base}#calc">Посчитать с модулями</a></div>
      </div>
    </section>`;
    const paySec = `    <section class="section" id="oplata">
      <div class="container">
        <div class="section__head"><h2>Оплата, выкуп и прототип</h2></div>
        ${isSite ? protoBlock() : ''}
        <div class="card"><ul class="ticks">
            <li>Хостинг, база данных, SSL, выделенный IP, резервные копии и ${editsWord(b.edits)} — в платеже</li>
            <li>${DOMAIN_STAR}, оформляется на вас</li>
            <li>${dual(() => `На старте — ${rub(subCalc(n.base).start)}: первый и последний месяц`)}</li>
            <li>Минимальный срок 12 месяцев, ${discText}</li>
            <li>${dual(() => `Выкуп: ${P.buyout.multiplier} платежей без скидки минус ${Math.round(P.buyout.creditShare * 100)}% оплаченного; после ${REF.months} месяцев на базовом тарифе — около ${rub(subCalc(n.base).buyout)}`)}</li>
          </ul><p><a href="/buyout">Как устроен выкуп →</a></p></div>
        ${domainNote()}
      </div>
    </section>`;
    body = head + '\n\n' + lpWrap(sections([incSec, priceSec, steps3(isSite ? 'Три шага до запуска' : 'Три шага до первой версии', isSite ? STEPS3(time) : APP_STEPS(time)), moreSection([
      moreItemFromSection(pains, { id: 'tasks' }),
      moreItemFromSection(tariffSec, { id: 'tarif' }),
      moreItemFromSection(paySec, { id: 'included' }),
      moreItemFromSection(mods, { id: 'modules' }),
      related ? moreItemFromSection(related, { id: 'example' }) : null,
    ], { title: `Подробно: ${n.short.toLowerCase()}`, faq: n.faq, faqTitle: `Вопросы: ${n.short.toLowerCase()}` }), leadBox]));
  }
  const service = { '@context': 'https://schema.org', '@type': 'Service', name: strip(`${n.h1} ${n.h1grad}`), serviceType: n.query, description: n.desc, url: SITE + url, areaServed: 'RU', provider: ORG,
    offers: { ...offerPrice(b), url: SITE + url } };
  add(`dlya-biznesa/${n.slug}.html`, url, layout({ url, active: 'niches', title: n.title, desc: n.desc, jsonld: [c.json, service, faqLd(n.faqPlain || n.faq)], body }), '0.8');
}

/* ---------- Блог: статьи — файлы site/blog/<slug>.html с метаданными в комментарии <!--meta {...} --> ---------- */
// В тексте статьи можно использовать подстановки из pricing.json: {{p:landing}}, {{start:site}}, {{total12:shop}},
// {{buyout12:landing}}, {{own12:landing}}, {{m24:landing}}, {{start24:...}}, {{total24:...}}, {{buyout24:...}}, {{own24:...}}, {{disc}}, {{bo_mult}}, {{bo_credit}}, {{bo_min}}.
function blogSubst(html) {
  return html.replace(/\{\{(\w+)(?::([\w-]+))?\}\}/g, (all, k, id) => {
    if (k === 'p') return rub(basePrice(baseById(id)));
    if (k === 'disc') return discText;
    if (k === 'bo_mult') return String(P.buyout.multiplier);
    if (k === 'bo_credit') return Math.round(P.buyout.creditShare * 100) + '%';
    if (k === 'bo_min') return String(P.buyout.minMonths);
    if (k === 'mod') return rub(modById(id).price);
    if (k === 'tr_share') return Math.round(PR.transfer.share * 100) + '%';
    if (k === 'tr_min') return rub(PR.transfer.min);
    if (k === 'sale_comm') return Math.round(PR.saleCommission * 100) + '%';
    if (k === 'proj') { const pr = projects.find((x) => x.id === id); return pr ? projPrice(pr) : (() => { throw new Error('blog: нет проекта ' + id); })(); }
    const mm = /^(start|total|buyout|own)(12|24|36)?$|^m(12|24|36)$/.exec(k);
    if (mm) { const months = Number(mm[2] || mm[3] || REF.months); const c = subCalc(id, months); return rub(mm[3] ? c.monthly : c[mm[1]]); }
    throw new Error('blog: неизвестная подстановка ' + all);
  });
}
const BLOG_DIR = path.join(__dirname, 'blog');
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const ruDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${MONTHS[m - 1]} ${y}`; };
// Иллюстрация для статьи о выкупе: цена выкупа лендинга по месяцам при договоре на 36 месяцев (считается из pricing.json)
{
  const id = 'landing', L = toFull(basePrice(baseById(id))), mon = subCalc(id, 36).monthly;
  const pts = [0, 6, 12, 18, 24, 30, 36].map((n) => [n, rnd(Math.max(P.buyout.multiplier * L - P.buyout.creditShare * mon * n, P.buyout.minMonths * L))]);
  const max = pts[0][1], W = 1200, H = 640, x0 = 90, base = 540, bw = 110, gap = (W - 2 * x0 - pts.length * bw) / (pts.length - 1);
  const txt = (x, y, t, size, fill, w = 400, a = 'middle') => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}" text-anchor="${a}">${t}</text>`;
  const bars = pts.map(([n, v], i) => { const x = x0 + i * (bw + gap), h = Math.round((v / max) * 360); return `<rect x="${x}" y="${base - h}" width="${bw}" height="${h}" rx="12" fill="#5b4ae8" opacity="${1 - i * 0.08}"/>` + txt(x + bw / 2, base - h - 14, nb(v).replace(/\u00a0/g, ' ') + ' ₽', 20, '#1a2233', 700) + txt(x + bw / 2, base + 34, n ? `${n} мес.` : 'старт', 20, '#566075'); }).join('\n');
  const svgOut = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Цена выкупа лендинга по месяцам договора на 36 месяцев" font-family="system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif">
<rect width="${W}" height="${H}" rx="24" fill="#f6f7f9"/>
${txt(60, 76, 'Цена выкупа лендинга при договоре на 36 месяцев', 32, '#1a2233', 700, 'start')}
${txt(60, 112, `Без учёта аванса за последний месяц. Минимум — ${P.buyout.minMonths} платежа без скидки (${nb(P.buyout.minMonths * L).replace(/\u00a0/g, ' ')} ₽)`, 20, '#566075', 400, 'start')}
<line x1="60" y1="${base}" x2="${W - 60}" y2="${base}" stroke="#d6dae2" stroke-width="2"/>
${bars}
</svg>
`;
  fs.mkdirSync(path.join(PUB, 'assets/blog'), { recursive: true });
  fs.writeFileSync(path.join(PUB, 'assets/blog/vykup-grafik.svg'), svgOut);
}

// Статьи: второстепенные разделы сворачиваются в <details> (текст остаётся в HTML), длинные абзацы делятся по предложениям,
// в конце — кнопка бесплатного прототипа. Абзацы <p data-dual> с акционными ценами собираются в двух вариантах (см. dual()).
const BLOG_COLLAPSE = {
  'kak-stat-biznes-analitikom-cherez-svoj-proekt': ['Какую работу аналитика вы реально делаете', 'Какие артефакты собрать в портфолио', 'Как честно описать это в резюме и на собеседовании', 'Частые вопросы'],
  'sajt-po-podpiske-ili-razovaya-oplata': ['Считаем не смету, а стоимость владения', 'А если это интернет-магазин', 'Три распространённых заблуждения', 'Что проверить в договоре', 'Как это устроено у DigitalSub'],
  'skolko-stoit-sajt-2026': ['Почему у «сайта» нет одной цены', 'Ориентиры цен: что говорят рейтинг и сами подрядчики', 'Расходы после запуска, о которых забывают', 'Как не переплатить: чек-лист перед заказом'],
};
const BLOG_CTA = new Set(Object.keys(BLOG_COLLAPSE));
const BLOG_SPLIT = new Set([...Object.keys(BLOG_COLLAPSE), 'zarabotaj-na-svoej-idee']);
function blogCollapse(html, titles) {
  const parts = html.split(/(?=<h2>)/);
  let out = '', open = false;
  for (const ch of parts) {
    const m = /^<h2>([\s\S]*?)<\/h2>\s*([\s\S]*)$/.exec(ch);
    if (m && titles.includes(strip(m[1]))) {
      if (!open) { out += '<div class="more post__more">\n'; open = true; }
      out += `<details class="more__item"><summary><h2 class="more__h">${m[1]}</h2></summary><div class="more__body">\n${m[2].trim()}\n</div></details>\n`;
    } else {
      if (open) { out += '</div>\n\n'; open = false; }
      out += ch;
    }
  }
  if (open) out += '</div>\n';
  titles.forEach((t) => { if (!out.includes(`<h2 class="more__h">${t}</h2>`)) throw new Error('blog: не найден раздел ' + t); });
  return out;
}
// Делит абзац длиннее max слов по границе предложения ближе к середине (только вне тегов)
function splitLongP(html, max = 60) {
  const balanced = (t) => { const o = (t.match(/<(a|b|i|em|strong|span|small|s|q|code)\b[^>]*>/g) || []).length; const c = (t.match(/<\/(a|b|i|em|strong|span|small|s|q|code)>/g) || []).length; return o === c; };
  const one = (inner) => {
    if (strip(inner).split(' ').length <= max) return [inner];
    const cuts = []; const re = /([.!?])\s+(?=[А-ЯЁA-Z«(])/g; let m;
    while ((m = re.exec(inner))) { const at = m.index + 1; if (balanced(inner.slice(0, at))) cuts.push(at); }
    if (!cuts.length) return [inner];
    const mid = inner.length / 2; const at = cuts.reduce((a, b) => Math.abs(b - mid) < Math.abs(a - mid) ? b : a);
    return [...one(inner.slice(0, at).trim()), ...one(inner.slice(at).trim())];
  };
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (all, inner) => /<(p|ul|ol|div|table)\b/.test(inner) ? all : one(inner).map((x) => `<p>${x}</p>`).join('\n'));
}
const posts = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith('.html')).map((f) => {
  const raw = fs.readFileSync(path.join(BLOG_DIR, f), 'utf8');
  const mt = /^<!--meta\s*([\s\S]*?)-->\s*/.exec(raw); if (!mt) throw new Error('blog: нет метаданных в ' + f);
  const meta = JSON.parse(mt[1]);
  const slug = meta.slug || f.replace(/\.html$/, '');
  let html = raw.slice(mt[0].length).replace(/<p data-dual>([\s\S]*?)<\/p>/g, (_, inner) => `<p>${dual(() => blogSubst(promoize(inner, { html: false })))}</p>`);
  html = blogSubst(html).trim();
  const words = strip(html).split(' ').length;
  if (BLOG_SPLIT.has(slug)) html = splitLongP(html);
  if (BLOG_COLLAPSE[slug]) html = blogCollapse(html, BLOG_COLLAPSE[slug]);
  if (BLOG_CTA.has(slug)) html += `\n\n<div class="post__cta card"><p><b>Нужен сайт, лендинг или магазин?</b> Сначала покажем бесплатный прототип — до оплаты и договора. Разработка входит в ежемесячный платёж.</p><a class="btn btn--lg" href="#lead">Получить бесплатный прототип</a></div>`;
  const cover = fs.existsSync(path.join(PUB, 'assets/blog', slug + '.webp')) ? { webp: `/assets/blog/${slug}.webp`, og: `/assets/blog/${slug}.jpg`, alt: meta.coverAlt || meta.h1 } : null;
  return { ...meta, slug, html, cover, minutes: Math.max(1, Math.round(words / 180)) };
}).sort((a, b) => b.date.localeCompare(a.date));

// Кейсы
{
  const c = crumbs([['/keysy', 'Кейсы']]);
  const caseHtml = (k) => `          <article class="card case" id="${k.id}">
            <div class="case__shot${k.portrait ? ' case__shot--phone' : ''}"><img src="/assets/projects/${k.img}" alt="${esc(k.name)}" ${k.portrait ? 'width="540" height="1170"' : 'width="960" height="600"'} loading="lazy" decoding="async"></div>
            <div class="case__body">
              <p class="project__niche">${k.niche}</p>
              <h2 class="case__title">${k.name}</h2>
              <h3>Задача</h3><p>${k.task}</p>
              <h3>Что сделано</h3><ul class="ticks">${k.done.map((d) => `<li>${d}</li>`).join('')}</ul>
              <h3>Стек</h3><p class="project__stack">${k.stack}</p>
              <h3>Результат</h3><p>${k.result}</p>
              <p class="case__links">${k.links.map(([h, t]) => `<a href="${h}" target="_blank" rel="noopener">${t}</a>`).join(' · ')}${k.links.length ? ' · ' : ''}<a href="/solutions/${k.solution}">Купить проект или заказать такой же →</a></p>
            </div>
          </article>`;
  const list = `    <section class="section" id="cases">
      <div class="container cases">
${CASES.map(caseHtml).join('\n')}
      </div>
    </section>`;
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Кейсы', h1: 'Кейсы: <span class="grad">что мы сделали</span>',
    lead: 'Игровой проект с собственным сервером и лаунчером, веб-сервис для аналитиков, интернет-магазин и мобильная игра. Задача, решение, стек и результат по каждому проекту.' })
    + '\n\n' + sections([list, lead({ title: 'Нужен похожий проект?', text: 'Расскажите о задаче — ответим в течение рабочего дня и предложим формат: разработка под ключ с помесячной оплатой или покупка готового решения.' })]);
  add('keysy.html', '/keysy', layout({ url: '/keysy', active: 'cases', title: 'Кейсы: Alias, SimpleAB, L2Start и ARM Game | DigitalSub',
    desc: 'Реальные проекты DigitalSub: сайт и игра Alias, калькулятор SimpleAB, магазин ARM Game, сервер и лаунчер L2Start. Задача, стек и результат.',
    jsonld: [c.json, { '@context': 'https://schema.org', '@type': 'ItemList', name: 'Кейсы DigitalSub', itemListElement: CASES.map((k, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/keysy#${k.id}`, name: k.name })) }], body }), '0.7');
}

// Блог: статьи
for (const a of posts) {
  const url = `/blog/${a.slug}`;
  const c = crumbs([['/blog', 'Блог'], [url, a.h1]]);
  const RELATED = {
    'sajt-po-podpiske-ili-razovaya-oplata': [['/buyout', 'Выкуп и переуступка проекта', 'Как считается цена выкупа и что происходит с проектом после окончания договора.'], ['/dlya-biznesa/internet-magazin-v-rassrochku', 'Интернет-магазин без оплаты разработки', 'Магазин с помесячной оплатой: что входит, сколько стоит и как выкупить.']],
    'skolko-stoit-sajt-2026': [['/prices', 'Цены и калькулятор', 'Тарифы DigitalSub и расчёт стоимости вашего проекта с выкупом.'], ['/dlya-biznesa/salon-krasoty', 'Сайт для салона красоты с онлайн-записью', 'Отраслевой пример: состав сайта, ежемесячный платёж и сроки запуска.']],
  };
  const others = [...posts.filter((x) => x !== a).map((o) => [`/blog/${o.slug}`, o.h1, o.desc]), ...(RELATED[a.slug] || [['/prices', 'Цены и калькулятор', 'Тарифы и расчёт стоимости проекта.'], ['/dlya-biznesa', 'Решения по отраслям', 'Готовые сценарии для вашей сферы.']])].slice(0, 3);
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Блог', h1: a.h1, lead: a.lead })
    .replace('<p class="lead">', `<p class="post__meta"><time datetime="${a.date}">${ruDate(a.date)}</time>${a.updated && a.updated !== a.date ? ` · обновлено <time datetime="${a.updated}">${ruDate(a.updated)}</time>` : ''} · ${a.minutes} мин чтения</p>\n        <p class="lead">`)
    + (a.cover ? `\n\n    <div class="container container--narrow post__cover"><img src="${a.cover.webp}" alt="${esc(a.cover.alt)}" width="1200" height="630" fetchpriority="high" decoding="async"></div>` : '')
    + `\n\n    <article class="section post">
      <div class="container container--narrow prose">
${a.html.split('\n').map((l) => '        ' + l).join('\n')}
      </div>
    </article>`
    + (others.length ? `\n\n    <section class="section section--alt">
      <div class="container container--narrow">
        <div class="section__head"><p class="eyebrow">Читать дальше</p><h2>Читайте также</h2></div>
        <ul class="post-list">${others.map(([href, t, d]) => `<li><a href="${href}">${t}</a><p>${d}</p></li>`).join('')}</ul>
      </div>
    </section>` : '')
    + '\n\n' + lead({ title: 'Посчитаем ваш проект', text: 'Расскажите о задаче — ответим в течение рабочего дня, предложим формат и зафиксируем цену.' }).replace(/class="section( section--alt)?"/, 'class="section"');
  const article = { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: a.h1, description: a.desc, datePublished: a.date, dateModified: a.updated || a.date, inLanguage: 'ru',
    mainEntityOfPage: { '@type': 'WebPage', '@id': SITE + url }, url: SITE + url, image: SITE + (a.cover ? a.cover.og : '/assets/og-image.png'), author: ORG, publisher: { ...ORG, logo: { '@type': 'ImageObject', url: SITE + '/apple-touch-icon.png' } } };
  add(`blog/${a.slug}.html`, url, layout({ url, active: 'blog', title: a.title, desc: a.desc, ogTitle: a.h1, jsonld: [c.json, article], body, image: a.cover ? a.cover.og : undefined,
    head: `  <meta property="article:published_time" content="${a.date}">\n  <meta property="article:modified_time" content="${a.updated || a.date}">\n` }), '0.7');
}

// Блог: список статей
{
  const c = crumbs([['/blog', 'Блог']]);
  const body = pageHead({ crumbsHtml: c.html, eyebrow: 'Блог', h1: 'Блог DigitalSub', lead: 'Разбираем, сколько стоят сайты и приложения, как выбрать формат и подрядчика и как устроена разработка под ключ с помесячной оплатой. Без воды и выдуманных кейсов.' })
    + `\n\n    <section class="section">
      <div class="container">
        <div class="grid grid--2 posts">
${posts.map((a) => `          <article class="card feature post-card">
            ${a.cover ? `<img class="post-card__img" src="${a.cover.webp}" alt="${esc(a.cover.alt || a.h1)}" width="1200" height="630" loading="lazy" decoding="async">` : ''}
            <p class="post__meta"><time datetime="${a.date}">${ruDate(a.date)}</time> · ${a.minutes} мин чтения</p>
            <h2 class="post-card__title"><a class="feature__link" href="/blog/${a.slug}">${a.h1}</a></h2>
            <p>${a.desc}</p>
            <div class="feature__foot"><span></span><span class="feature__more" aria-hidden="true">Читать →</span></div>
          </article>`).join('\n')}
        </div>
      </div>
    </section>`;
  add('blog.html', '/blog', layout({ url: '/blog', active: 'blog', title: 'Блог: цены на сайты, разработка под ключ и выбор подрядчика', desc: 'Статьи о стоимости сайта, разработке под ключ с помесячной оплатой и правом выкупа и о том, как выбрать подрядчика для малого бизнеса.',
    jsonld: [c.json, { '@context': 'https://schema.org', '@type': 'Blog', name: 'Блог DigitalSub', url: SITE + '/blog', inLanguage: 'ru', publisher: ORG,
      blogPost: posts.map((a) => ({ '@type': 'BlogPosting', headline: a.h1, url: `${SITE}/blog/${a.slug}`, datePublished: a.date, ...(a.cover ? { image: SITE + a.cover.og } : {}) })) }], body }), '0.7', 'weekly');
}

// Политика
{
  const c = crumbs([['/privacy', 'Политика конфиденциальности']]);
  const body = part('privacy').replace('<main class="legal">', '<div class="legal">').replace('</main>', '</div>').replace('<div class="container container--narrow">', `<div class="container container--narrow">\n      ${c.html}`);
  add('privacy.html', '/privacy', layout({ url: '/privacy', active: '', title: 'Политика конфиденциальности — DigitalSub', desc: 'Политика обработки персональных данных сайта digitalsub.ru: какие данные собираем, зачем они нужны и как долго хранятся.', jsonld: [c.json], body }), '0.2', 'yearly');
}

// Контакты, реквизиты, согласие на обработку ПДн
{
  const legalPage = (slug, name, title, desc, extra = '') => {
    const c = crumbs([[`/${slug}`, name]]);
    const body = part(slug).replace('<main class="legal">', '<div class="legal">').replace('</main>', '</div>').replace('<div class="container container--narrow">', `<div class="container container--narrow">\n      ${c.html}`) + extra;
    add(`${slug}.html`, `/${slug}`, layout({ url: `/${slug}`, active: '', title, desc, jsonld: [c.json], body }), slug === 'kontakty' ? '0.5' : '0.2', 'yearly');
  };
  legalPage('kontakty', 'Контакты', 'Контакты DigitalSub — работаем удалённо по России', 'Связаться с DigitalSub: info@digitalsub.ru, Telegram @DigitalSubInfo или заявка на сайте. Работаем удалённо, договор и документы — онлайн.', '\n\n' + lead({ title: 'Напишите нам' }));
  legalPage('rekvizity', 'Реквизиты', 'Реквизиты и ИНН исполнителя — DigitalSub', 'Реквизиты исполнителя DigitalSub: самозанятый Стасюк Глеб Юрьевич, ИНН 781450861386, email info@digitalsub.ru.');
  legalPage('soglasie', 'Согласие на обработку данных', 'Согласие на обработку персональных данных — DigitalSub', 'Согласие на обработку персональных данных, которое вы даёте при отправке заявки на сайте digitalsub.ru (152-ФЗ).');
}

// Файлы подтверждения прав (Яндекс Вебмастер, Google Search Console) копируются как есть, без изменений
for (const f of fs.readdirSync(path.join(__dirname, 'verification'))) fs.copyFileSync(path.join(__dirname, 'verification', f), path.join(PUB, f));

// 404
fs.writeFileSync(path.join(PUB, '404.html'), layout({ url: '/404', active: '', robots: 'noindex', title: 'Страница не найдена — DigitalSub', desc: 'Такой страницы нет на digitalsub.ru',
  body: `    <div class="legal"><div class="container container--narrow"><p class="eyebrow">Ошибка 404</p><h1>Такой страницы нет</h1><p>Возможно, ссылка устарела. Вот основные разделы сайта:</p>
      <div class="hero__actions"><a class="btn" href="/">На главную</a><a class="btn btn--ghost" href="/services">Услуги</a><a class="btn btn--ghost" href="/prices">Цены</a><a class="btn btn--ghost" href="/faq">Вопросы</a></div></div></div>` })
  .replace(/\s*<link rel="canonical"[^>]+>/, '').replace(/\s*<meta property="og:url"[^>]+>/, '')
  .replace(/\s*<a class="btn btn--sm header__cta" href="#lead">[^<]+<\/a>/, '\n      <a class="btn btn--sm header__cta" href="/#lead">Оставить заявку</a>').replace('class="btn nav__cta" href="#lead"', 'class="btn nav__cta" href="/#lead"'));

for (const p of pages) {
  const f = path.join(PUB, p.file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  // На страницах без формы заявки (политика, реквизиты, согласие) кнопки «Оставить заявку» ведут на форму главной
  let html = p.html.includes('id="lead"') ? p.html : p.html.replace(/href="#lead"/g, 'href="/#lead"');
  // Акцентный цвет в заголовках — только у цены: .grad с «₽» получает grad--price, остальные выделения в H1 — обычным цветом текста
  html = html.replace(/class="grad">([^<]*₽[^<]*)</g, 'class="grad grad--price">$1<');
  fs.writeFileSync(f, html);
}
fs.writeFileSync(path.join(PUB, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map((p) => `  <url><loc>${SITE}${p.url}</loc><lastmod>${LASTMOD}</lastmod><changefreq>${p.freq}</changefreq><priority>${p.prio}</priority></url>`).join('\n')}
</urlset>
`);
console.log(`Собрано страниц: ${pages.length}\n` + pages.map((p) => `  ${p.url} -> public/${p.file}`).join('\n'));

const noPromoOff = (x) => typeof x === 'string' ? x.replace(/<span class="promo-off"[^>]*>[\s\S]*?<\/span>/g, '') : x;
writeChatPrompt({ pricing: P, services: SERVICES.map((s) => ({ ...s, faq: s.faqPlain || s.faq, lead: noPromoOff(s.lead), card: noPromoOff(s.card) })), projects, faqHtml: part('faq'), outPath: path.join(__dirname, '..', 'lib', 'chat-prompt.txt'), tgUrl: TG_URL });
