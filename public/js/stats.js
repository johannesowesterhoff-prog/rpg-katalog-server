// Statistik-Seite: aggregierte Kennzahlen über die veröffentlichte Sammlung
// (Verteilungen, Skalen-Durchschnitte, Spielabend-Auswertung).
import { api } from './api.js';
import { el, esc, emptyState, CAMPAIGN_KIND_LABEL, PLAY_MODE_LABEL, campaignSessionBadges, campaignSessionParts, campaignId, campaignHref, plannedSessionsList, FEEL_SCALES } from './ui.js';

function barSection(title, rows) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return `<section class="section">
    <h2>${esc(title)}</h2>
    ${rows.length ? `<div class="stat-bars">${rows.map((r) => `<div class="stat-bar-row">
      <span class="stat-bar-label">${esc(r.value || '–')}</span>
      <span class="bar"><i style="width:${(r.count / max) * 100}%"></i></span>
      <span class="stat-bar-count">${r.count}</span>
    </div>`).join('')}</div>` : '<p class="muted">Keine Daten.</p>'}
  </section>`;
}

const fmtDateOnly = (v) => (v ? new Date(v).toLocaleDateString('de-DE') : '–');

function wireDotTooltip(section) {
  const wrap = section.querySelector('.scatter-wrap');
  if (!wrap) return;
  const tooltip = wrap.querySelector('.scatter-tooltip');
  const show = (dot, evt) => {
    const rect = wrap.getBoundingClientRect();
    tooltip.innerHTML = `<strong>${esc(dot.dataset.title)}</strong><br>Wert: ${dot.dataset.value}`;
    let x = evt.clientX - rect.left + 12;
    let y = evt.clientY - rect.top + 12;
    tooltip.hidden = false;
    x = Math.min(x, rect.width - tooltip.offsetWidth - 4);
    y = Math.min(y, rect.height - tooltip.offsetHeight - 4);
    tooltip.style.left = `${Math.max(4, x)}px`;
    tooltip.style.top = `${Math.max(4, y)}px`;
  };
  wrap.querySelectorAll('.scatter-dot').forEach((dot) => {
    dot.addEventListener('pointerenter', (evt) => show(dot, evt));
    dot.addEventListener('pointermove', (evt) => show(dot, evt));
    dot.addEventListener('pointerleave', () => { tooltip.hidden = true; });
  });
}

// Ein Punktwolken-Diagramm je Skala (Crunch/Narrativ/Fluff), unabhängig
// voneinander -- keine Verknüpfung zwischen den drei Werten. Je Spielwert
// (1-5 in 0,5er-Schritten) wird ein Turm aus Punkten gestapelt, ein Punkt
// pro Spiel mit genau diesem Wert. 3 ist die Skalenmitte und bekommt eine
// kräftigere Mittellinie.
function dotPlot(label, games, field, hint = '3 ist die Skalenmitte.') {
  const entries = games
    .map((g) => ({ title: g.title, value: g[field] == null ? null : Number(g[field]) }))
    .filter((e) => e.value != null);

  const values = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const buckets = new Map(values.map((v) => [v, []]));
  entries.forEach((e) => { if (buckets.has(e.value)) buckets.get(e.value).push(e.title); });
  const maxCount = Math.max(1, ...[...buckets.values()].map((b) => b.length));

  const W = 340;
  const dotR = 3.5;
  const pitch = Math.min(9, Math.max(dotR * 2 + 1, 120 / maxCount));
  const pad = { l: 18, r: 18, t: 8, b: 26 };
  const plotW = W - pad.l - pad.r;
  const H = pad.t + pad.b + maxCount * pitch + dotR * 2;
  const domain = [0.5, 5.5];
  const sx = (v) => pad.l + ((v - domain[0]) / (domain[1] - domain[0])) * plotW;
  const baseline = H - pad.b;

  const ticks = [1, 2, 3, 4, 5];
  const gridLines = ticks.map((t) => `<line x1="${sx(t)}" y1="${pad.t}" x2="${sx(t)}" y2="${baseline}" class="scatter-grid${t === 3 ? ' origin' : ''}"></line>`).join('');
  const tickLabels = ticks.map((t) => `<text x="${sx(t)}" y="${baseline + 18}" class="scatter-tick" text-anchor="middle">${t}</text>`).join('');

  const dots = values.flatMap((v) => buckets.get(v).map((title, i) => `
    <circle cx="${sx(v).toFixed(1)}" cy="${(baseline - dotR - i * pitch).toFixed(1)}" r="${dotR}" class="scatter-dot"
      data-title="${esc(title)}" data-value="${v}"></circle>`)).join('');

  return `<section class="section">
    <h2>${esc(label)}</h2>
    <p class="muted" style="font-size:var(--text-xs);margin:-.4rem 0 var(--space-3)">Jeder Punkt ein Spiel mit diesem Wert · ${esc(hint)}</p>
    ${entries.length ? `<div class="scatter-wrap">
      <svg viewBox="0 0 ${W} ${H}" class="scatter-svg" role="img" aria-label="Verteilung ${esc(label)}, Punkte pro Skalenwert">
        ${gridLines}
        ${tickLabels}
        ${dots}
      </svg>
      <div class="scatter-tooltip" hidden></div>
    </div>` : '<p class="muted">Keine Daten.</p>'}
  </section>`;
}

// Reiter oben auf der Statistikseite: Übersicht und das Spielabend-Protokoll.
function statsTabs(active) {
  const items = [['#/statistik', 'Übersicht', 'overview'], ['#/statistik/jahr', 'Spieljahr', 'year'], ['#/statistik/spielabende', 'Spielabende', 'sessions'], ['#/statistik/kampagnen', 'Kampagnen', 'campaigns']];
  return `<nav class="admin-tabs" aria-label="Statistik">${items.map(([href, label, key]) =>
    `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}

// Durchschnitt mit einer Nachkommastelle und deutschem Komma, z. B. „3,0“.
const fmtAvg = (v) => (v == null ? '–' : Number(v).toFixed(1).replace('.', ','));

export async function renderStats(root, sub, params, id) {
  if (sub === 'spielabende') return renderSessionLog(root, params);
  if (sub === 'jahr') return renderYear(root, id);
  if (sub === 'kampagnen') return id ? renderCampaign(root, decodeURIComponent(id)) : renderCampaignList(root);
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:220px"></div></div>';
  document.title = 'Statistik – RPG-Katalog';

  let s;
  try {
    s = await api('/api/stats.json');
  } catch (e) {
    root.innerHTML = '';
    root.appendChild(emptyState('Statistik nicht verfügbar', e.message));
    return;
  }

  root.innerHTML = '';
  const head = el(`<section class="catalog-head">
    <h1>Statistik</h1>
    <p class="lede">Zahlen und Verteilungen über die gesamte veröffentlichte Sammlung.</p>
  </section>`);
  root.appendChild(head);
  root.appendChild(el(statsTabs('overview')));

  const tiles = el(`<div class="tiles">
    <div class="card tile"><span class="num">${s.totals.games}</span><span class="lbl">Spiele</span></div>
    <div class="card tile"><span class="num">${s.totals.products}</span><span class="lbl">Produkte</span></div>
    <div class="card tile"><span class="num">${s.totals.publishers}</span><span class="lbl">Verlage</span></div>
    <div class="card tile"><span class="num">${s.totals.sessions}</span><span class="lbl">Spielabende protokolliert</span></div>
  </div>`);
  root.appendChild(tiles);

  // Spielgefühl: alle neun Werte, gegliedert wie auf der Spielseite.
  root.appendChild(el(`<section class="section">
    <h2>Spielgefühl</h2>
    <p class="muted" style="font-size:var(--text-xs);margin:-.4rem 0 0">Durchschnitt und Verteilung der neun Werte, die auch auf den Spielseiten und im Wahlomat stehen.</p>
    <h3 class="scale-group" style="margin-top:var(--space-4)">Regeln und Welt</h3>
  </section>`));
  const scaleTiles = el(`<div class="tiles">
    <div class="card tile"><span class="num">${fmtAvg(s.scales.crunch)}</span><span class="lbl">Ø Crunch</span></div>
    <div class="card tile"><span class="num">${fmtAvg(s.scales.narrativ)}</span><span class="lbl">Ø Narrativ</span></div>
    <div class="card tile"><span class="num">${fmtAvg(s.scales.fluff)}</span><span class="lbl">Ø Fluff</span></div>
  </div>`);
  root.appendChild(scaleTiles);

  const dotPlotGrid = el('<div class="stat-grid"></div>');
  root.appendChild(dotPlotGrid);
  [['Crunch', 'crunch'], ['Narrativ', 'narrative'], ['Fluff', 'fluff']].forEach(([label, field]) => {
    const section = el(dotPlot(label, s.scatter, field));
    dotPlotGrid.appendChild(section);
    wireDotTooltip(section);
  });

  root.appendChild(el(`<section class="section"><h3 class="scale-group">Am Tisch</h3></section>`));
  root.appendChild(el(`<div class="tiles">${FEEL_SCALES.map(([key, label]) =>
    `<div class="card tile"><span class="num">${fmtAvg(s.scales[key])}</span><span class="lbl">Ø ${esc(label)}</span></div>`).join('')}</div>`));
  const feelGrid = el('<div class="stat-grid"></div>');
  root.appendChild(feelGrid);
  FEEL_SCALES.forEach(([key, label, , levels]) => {
    const section = el(dotPlot(label, s.scatter, key, `1 = ${levels[0]} · 5 = ${levels[4]}`));
    feelGrid.appendChild(section);
    wireDotTooltip(section);
  });

  const distGrid = el(`<div class="stat-grid"></div>`);
  distGrid.innerHTML = barSection('Top Genre / Setting', s.genreDist)
    + barSection('Top Tone / Themen', s.toneDist)
    + barSection('Systemfamilie', s.systemDist)
    + barSection('Kampagnenart', s.campaignDist)
    + barSection('Sprache', s.langDist);
  root.appendChild(distGrid);

  const titleLink = (title, slug) => (slug ? `<a href="#/spiele/${esc(slug)}">${esc(title)}</a>` : `${esc(title)} <span class="faint" style="font-size:var(--text-xs)">(extern)</span>`);

  const mostPlayedHtml = s.mostPlayed.length
    ? `<ol class="stat-list">${s.mostPlayed.map((g) => `<li>
        ${titleLink(g.title, g.slug)}
        <span class="muted">${g.sessions}× gespielt, zuletzt ${fmtDateOnly(g.last_played)}</span>
      </li>`).join('')}</ol>`
    : '<p class="muted">Noch keine Spielabende protokolliert.</p>';

  const recentHtml = s.recentSessions.length
    ? `<ol class="stat-list">${s.recentSessions.map((r) => `<li>
        ${titleLink(r.title, r.slug)}
        <span class="muted">${esc(fmtDateOnly(r.played_on))}</span>
      </li>`).join('')}</ol>`
    : '<p class="muted">Noch keine Spielabende protokolliert.</p>';

  const sessionSections = el(`<div class="stat-grid">
    <section class="section"><h2>Meistgespielt</h2>${mostPlayedHtml}</section>
    <section class="section"><h2>Zuletzt gespielt</h2>${recentHtml}</section>
  </div>`);
  root.appendChild(sessionSections);

  const roleMap = Object.fromEntries((s.roleStats || []).map((r) => [r.value, r.count]));
  if (roleMap.spielleiter || roleMap.spieler) {
    const roleTiles = el(`<div class="tiles">
      <div class="card tile"><span class="num">${roleMap.spielleiter || 0}</span><span class="lbl">× Spielleiter:in</span></div>
      <div class="card tile"><span class="num">${roleMap.spieler || 0}</span><span class="lbl">× Spieler:in</span></div>
    </div>`);
    root.appendChild(roleTiles);
  }

  if (s.campaigns?.length) {
    const kindTag = (c) => (CAMPAIGN_KIND_LABEL[c.campaign_kind] ? `, ${CAMPAIGN_KIND_LABEL[c.campaign_kind]}` : '');
    const campaignsHtml = `<ol class="stat-list">${s.campaigns.map((c) => `<li>
        <a href="${campaignHref(c)}" class="campaign-name-link">${esc(c.campaign)}</a> <span class="faint" style="font-size:var(--text-xs)">(${c.campaign_status === 'abgeschlossen' ? 'abgeschlossen' : 'laufend'}${kindTag(c)})</span>
        ${c.campaign_announcement_url ? `<a href="${esc(c.campaign_announcement_url)}" target="_blank" rel="noopener" class="tag tag-link">Aushang ↗</a>` : ''}
        <br>${titleLink(c.title, c.slug)}
        <span class="muted">${c.sessions}× gespielt, zuletzt ${fmtDateOnly(c.last_played)}</span>
      </li>`).join('')}</ol>`;
    root.appendChild(el(`<section class="section"><h2>Kampagnen</h2>${campaignsHtml}</section>`));
  }
}

// ------------------------------------------------------------ Kalender
// Ein Jahreskalender aus zwölf Monatsblättern (Mo–So), Spieltage markiert,
// beim Darüberfahren Spiel und Kampagne. Folgt den Filtern der Liste.
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
function calendarYear(sessions, year) {
  const byDay = new Map();
  sessions.filter((s) => s.played_on.startsWith(`${year}-`)).forEach((s) => {
    if (!byDay.has(s.played_on)) byDay.set(s.played_on, []);
    byDay.get(s.played_on).push(s);
  });
  const today = new Date().toISOString().slice(0, 10);
  const months = MONTHS.map((name, m) => {
    const offset = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7; // Montag = 0
    const days = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
    let cells = '<span class="cal-d is-empty"></span>'.repeat(offset);
    let played = 0;
    for (let d = 1; d <= days; d++) {
      const iso = `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const list = byDay.get(iso) || [];
      const info = list.map((s) => `${s.title}${s.campaign ? ` – ${s.campaign}` : ''}`).join('\n');
      if (list.length) played++;
      cells += `<span class="cal-d${list.length ? ' is-play' : ''}${list.length > 1 ? ' is-multi' : ''}${iso === today ? ' is-today' : ''}" data-date="${iso}" data-info="${esc(info)}"${list.length ? ` tabindex="0" aria-label="${esc(`${fmtDateOnly(iso)}: ${info.replace(/\n/g, ', ')}`)}"` : ''}>${d}</span>`;
    }
    return `<div class="cal-month">
      <div class="cal-month-name">${name}${played ? ` <span class="faint">· ${played}</span>` : ''}</div>
      <div class="cal-days"><span class="cal-wd">Mo</span><span class="cal-wd">Di</span><span class="cal-wd">Mi</span><span class="cal-wd">Do</span><span class="cal-wd">Fr</span><span class="cal-wd">Sa</span><span class="cal-wd">So</span>${cells}</div>
    </div>`;
  }).join('');
  const count = [...byDay.values()].reduce((n, l) => n + l.length, 0);
  return `<div class="cal-year">
    <div class="cal-year-head"><strong>${year}</strong><span class="muted">${count === 1 ? '1 Spielabend' : `${count} Spielabende`}${count !== byDay.size ? ` an ${byDay.size} Tagen` : ''}</span></div>
    <div class="cal-months">${months}</div>
  </div>`;
}

function calendarSection(sessions, years) {
  const section = el(`<section class="section cal-section">
    <div class="section-head-row"><h2>Kalender</h2>
      <span class="cal-legend"><span class="cal-d is-play">1</span> Spieltag</span>
    </div>
    ${years.map((y) => calendarYear(sessions, y)).join('')}
    <div class="cal-tip" hidden></div>
  </section>`);
  const tip = section.querySelector('.cal-tip');
  const show = (cell) => {
    tip.innerHTML = `<strong>${esc(new Date(cell.dataset.date).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }))}</strong><br>${esc(cell.dataset.info).replace(/\n/g, '<br>')}`;
    tip.hidden = false;
    const r = cell.getBoundingClientRect();
    const host = section.getBoundingClientRect();
    tip.style.left = `${Math.max(0, Math.min(r.left - host.left, host.width - tip.offsetWidth - 4))}px`;
    tip.style.top = `${r.bottom - host.top + 6}px`;
  };
  section.querySelectorAll('.cal-months .cal-d.is-play').forEach((cell) => {
    cell.addEventListener('pointerenter', () => show(cell));
    cell.addEventListener('focus', () => show(cell));
    cell.addEventListener('pointerleave', () => { tip.hidden = true; });
    cell.addEventListener('blur', () => { tip.hidden = true; });
  });
  return section;
}

// ------------------------------------------------------------ Spielabende
// Alle protokollierten Spielabende, filterbar nach Jahr, Spiel, Kampagne und
// Freitext (Spiel, Kampagne, Mitspieler:innen; Notizen sind nicht öffentlich). Die Filter stehen in der URL, z. B.
// #/statistik/spielabende?jahr=2026&spiel=forbidden-lands, damit sich eine
// Ansicht teilen lässt. "Meistgespielt" steht bewusst nur auf der Übersicht.
// Die Kampagnen-Badges zählen über alle Abende, damit "Session x/M" auch
// gefiltert stimmt.
async function renderSessionLog(root, params) {
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:220px"></div></div>';
  document.title = 'Spielabende – Statistik – RPG-Katalog';

  let data;
  try {
    data = await api('/api/play-sessions.json');
  } catch (e) {
    root.innerHTML = '';
    root.appendChild(emptyState('Spielabende nicht verfügbar', e.message));
    return;
  }

  const all = data.sessions;
  const yearOf = (s) => Number(s.played_on.slice(0, 4));
  const gameKey = (s) => s.slug || `x:${s.title}`;
  const years = [...new Set(all.map(yearOf))].sort((a, b) => b - a);
  const requestedYear = Number(params?.get('jahr'));
  const state = {
    year: years.includes(requestedYear) ? requestedYear : null,
    game: params?.get('spiel') || '',
    campaign: params?.get('kampagne') || '',
    q: params?.get('q') || '',
    mode: params?.get('spielform') || '',
    role: params?.get('rolle') || '',
  };
  const ROLE_LABEL = { spielleiter: 'Spielleiter:in', spieler: 'Spieler:in' };

  root.innerHTML = '';
  root.appendChild(el(`<section class="catalog-head">
    <h1>Statistik</h1>
    <p class="lede">Alle protokollierten Spielabende.</p>
  </section>`));
  root.appendChild(el(statsTabs('sessions')));
  // Geplante Termine stehen über allem und zählen in keiner Zahl darunter mit.
  if (data.planned?.length) {
    root.appendChild(el(`<section class="section planned-section">
      <h2>Geplant (${data.planned.length})</h2>
      ${plannedSessionsList(data.planned, { others: data.sessions })}
    </section>`));
  }

  const games = [...new Map(all.map((s) => [gameKey(s), s.title])).entries()].sort((a, b) => a[1].localeCompare(b[1], 'de'));
  const campaigns = [...new Set(all.map((s) => s.campaign).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'));
  const filters = el(`<div class="search-row session-filters">
    <div class="search-box">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/></svg>
      <input type="search" id="sl-q" placeholder="Spiel, Kampagne oder Mitspieler:in suchen …" aria-label="Spielabende durchsuchen">
    </div>
    <select id="sl-game" aria-label="Spiel"><option value="">Alle Spiele</option>${games.map(([k, t]) => `<option value="${esc(k)}">${esc(t)}</option>`).join('')}</select>
    <select id="sl-campaign" aria-label="Kampagne"><option value="">Alle Kampagnen</option>${campaigns.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
    <select id="sl-role" aria-label="Rolle"><option value="">Alle Rollen</option>${Object.entries(ROLE_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    <select id="sl-mode" aria-label="Spielform"><option value="">Am Tisch &amp; online</option>${Object.entries(PLAY_MODE_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
    ${years.length ? `<select id="sl-year" aria-label="Jahr"><option value="">Alle Jahre</option>${years.map((y) => `<option value="${y}">${y}</option>`).join('')}</select>` : ''}
    <button type="button" class="btn btn-sm" id="sl-reset" hidden>Filter zurücksetzen</button>
  </div>`);
  root.appendChild(filters);
  const qInput = filters.querySelector('#sl-q');
  const gameSel = filters.querySelector('#sl-game');
  const campSel = filters.querySelector('#sl-campaign');
  const yearSel = filters.querySelector('#sl-year');
  const modeSel = filters.querySelector('#sl-mode');
  const roleSel = filters.querySelector('#sl-role');
  qInput.value = state.q;
  gameSel.value = state.game;
  campSel.value = state.campaign;
  modeSel.value = PLAY_MODE_LABEL[state.mode] ? state.mode : '';
  roleSel.value = ROLE_LABEL[state.role] ? state.role : '';
  if (yearSel) yearSel.value = state.year ? String(state.year) : '';

  const content = el('<div></div>');
  root.appendChild(content);

  const titleLink = (title, slug) => (slug ? `<a href="#/spiele/${esc(slug)}">${esc(title)}</a>` : `${esc(title)} <span class="faint" style="font-size:var(--text-xs)">(extern)</span>`);

  // Spaltensortierung wie im Adminbereich: Klick sortiert, erneuter Klick dreht
  // die Richtung. Standard ist Datum, neueste zuerst; am selben Tag entscheidet
  // die Session-Nummer. Leere Werte stehen immer unten, bei Gleichstand gilt
  // das Datum (neueste zuerst).
  let sort = { key: 'played_on', dir: 'desc' };
  const SORT_VALUE = { game: (s) => s.title, campaign: (s) => s.campaign, play_mode: (s) => PLAY_MODE_LABEL[s.play_mode], participants: (s) => s.participants, role: (s) => ROLE_LABEL[s.role], summary: (s) => (s.summary_url ? 'a' : '') };
  const chrono = (a, b) => a.played_on.localeCompare(b.played_on) || ((a.session_number ?? 0) - (b.session_number ?? 0));
  function sortSessions(list) {
    const sign = sort.dir === 'asc' ? 1 : -1;
    if (sort.key === 'played_on') return [...list].sort((a, b) => sign * chrono(a, b));
    const get = SORT_VALUE[sort.key];
    return [...list].sort((a, b) => {
      const va = get(a) || '', vb = get(b) || '';
      if (!va !== !vb) return va ? -1 : 1;
      return sign * va.localeCompare(vb, 'de', { sensitivity: 'base', numeric: true }) || chrono(b, a);
    });
  }
  const sortHead = (key, label) => {
    const active = sort.key === key;
    return `<th data-sort="${key}" aria-sort="${active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sort-btn">${label}${active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}</button></th>`;
  };

  function syncUrl() {
    const qs = new URLSearchParams();
    if (state.year) qs.set('jahr', state.year);
    if (state.game) qs.set('spiel', state.game);
    if (state.campaign) qs.set('kampagne', state.campaign);
    if (state.q) qs.set('q', state.q);
    if (state.mode) qs.set('spielform', state.mode);
    if (state.role) qs.set('rolle', state.role);
    const hash = `#/statistik/spielabende${qs.toString() ? `?${qs}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function renderContent() {
    const needle = state.q.trim().toLowerCase();
    const sessions = sortSessions(all.filter((s) => (!state.year || yearOf(s) === state.year)
      && (!state.game || gameKey(s) === state.game)
      && (!state.campaign || s.campaign === state.campaign)
      && (!state.mode || s.play_mode === state.mode)
      && (!state.role || s.role === state.role)
      && (!needle || [s.title, s.campaign, s.participants].some((v) => v && v.toLowerCase().includes(needle)))));
    const narrowed = state.game || state.campaign || state.mode || state.role || needle;
    filters.querySelector('#sl-reset').hidden = !(narrowed || state.year);


    content.innerHTML = '';
    content.appendChild(el(`<div class="tiles">
      <div class="card tile"><span class="num">${sessions.length}</span><span class="lbl">Spielabende</span></div>
      <div class="card tile"><span class="num">${new Set(sessions.map(gameKey)).size}</span><span class="lbl">verschiedene Spiele</span></div>
      <div class="card tile"><span class="num">${sessions.filter((s) => s.play_mode === 'am-tisch').length}</span><span class="lbl">× am Tisch</span></div>
      <div class="card tile"><span class="num">${sessions.filter((s) => s.play_mode === 'online').length}</span><span class="lbl">× online</span></div>
      <div class="card tile"><span class="num">${sessions.filter((s) => s.role === 'spielleiter').length}</span><span class="lbl">× Spielleiter:in</span></div>
      <div class="card tile"><span class="num">${sessions.filter((s) => s.role === 'spieler').length}</span><span class="lbl">× Spieler:in</span></div>
    </div>`));

    const calYears = state.year ? [state.year] : [...new Set(sessions.map(yearOf))].sort((a, b) => b - a);
    if (sessions.length) content.appendChild(calendarSection(sessions, calYears));

    const list = el(`<section class="section">
      <h2>Spielabende (${sessions.length})</h2>
      ${sessions.length ? `<div class="scroll-x"><table class="cards-on-mobile">
        <thead><tr>${sortHead('played_on', 'Datum')}${sortHead('game', 'Spiel')}${sortHead('campaign', 'Kampagne')}${sortHead('participants', 'Mitspieler:innen')}${sortHead('play_mode', 'Spielform')}${sortHead('role', 'Rolle')}${sortHead('summary', 'Zusammenfassung')}</tr></thead>
        <tbody>${sessions.map((s) => `<tr>
          <td data-label="Datum" class="card-title-cell">${esc(fmtDateOnly(s.played_on))}</td>
          <td data-label="Spiel">${titleLink(s.title, s.slug)}</td>
          <td data-label="Kampagne" class="session-campaign-cell">–</td>
          <td data-label="Mitspieler:innen">${esc(s.participants || '–')}</td>
          <td data-label="Spielform">${esc(PLAY_MODE_LABEL[s.play_mode] || '–')}</td>
          <td data-label="Rolle">${esc(ROLE_LABEL[s.role] || '–')}</td>
          <td data-label="Zusammenfassung">${s.summary_url ? `<a href="${esc(s.summary_url)}" target="_blank" rel="noopener" class="tag tag-link">Zusammenfassung ↗</a>` : '–'}</td>
        </tr>`).join('')}</tbody></table></div>`
      : `<p class="muted">${all.length ? 'Keine Spielabende für diese Filter.' : 'Noch keine Spielabende protokolliert.'}</p>`}
    </section>`);
    list.querySelectorAll('.session-campaign-cell').forEach((cell, i) => {
      const s = sessions[i];
      const group = all.filter((x) => x.campaign && x.campaign === s.campaign && gameKey(x) === gameKey(s));
      const badges = campaignSessionBadges(s, group, { href: campaignHref(s) });
      if (badges) { cell.textContent = ''; cell.appendChild(badges); }
    });
    list.querySelectorAll('th[data-sort] button').forEach((btn) => btn.addEventListener('click', () => {
      const key = btn.parentElement.dataset.sort;
      sort = sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'played_on' ? 'desc' : 'asc' };
      renderContent();
    }));
    content.appendChild(list);
  }

  function update() { syncUrl(); renderContent(); }
  qInput.addEventListener('input', () => { state.q = qInput.value; update(); });
  gameSel.addEventListener('change', () => { state.game = gameSel.value; update(); });
  campSel.addEventListener('change', () => { state.campaign = campSel.value; update(); });
  modeSel.addEventListener('change', () => { state.mode = modeSel.value; update(); });
  roleSel.addEventListener('change', () => { state.role = roleSel.value; update(); });
  if (yearSel) yearSel.addEventListener('change', () => { state.year = yearSel.value ? Number(yearSel.value) : null; update(); });
  filters.querySelector('#sl-reset').addEventListener('click', () => {
    Object.assign(state, { year: null, game: '', campaign: '', q: '', mode: '', role: '' });
    qInput.value = ''; gameSel.value = ''; campSel.value = ''; modeSel.value = ''; roleSel.value = '';
    if (yearSel) yearSel.value = '';
    update();
  });
  renderContent();
}

// ------------------------------------------------------------ Spieljahr
// Jahresauswertung: alle gespielten Abende eines Kalenderjahres auf einer
// Seite (#/statistik/jahr/2026). Ohne Jahr in der Adresse gilt das neueste
// Jahr mit Spielabenden. Geplante Termine zählen nicht mit.
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const countBy = (list, keyFn) => {
  const m = new Map();
  list.forEach((x) => { const k = keyFn(x); if (k) m.set(k, (m.get(k) || 0) + 1); });
  return m;
};

async function renderYear(root, id) {
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:220px"></div></div>';
  let data;
  try {
    data = await api('/api/play-sessions.json');
  } catch (e) {
    root.innerHTML = '';
    root.appendChild(emptyState('Spieljahr nicht verfügbar', e.message));
    return;
  }
  const all = data.sessions;
  const yearOf = (s) => Number(s.played_on.slice(0, 4));
  const gameKey = (s) => s.slug || `x:${s.title}`;
  const years = [...new Set(all.map(yearOf))].sort((a, b) => b - a);
  const year = years.includes(Number(id)) ? Number(id) : years[0];

  root.innerHTML = '';
  root.appendChild(el(`<section class="catalog-head">
    <h1>Statistik</h1>
    <p class="lede">Die Auswertung für ein Spieljahr.</p>
  </section>`));
  root.appendChild(el(statsTabs('year')));
  if (!year) {
    document.title = 'Spieljahr – Statistik – RPG-Katalog';
    root.appendChild(emptyState('Noch keine Spielabende', 'Sobald ein Spielabend protokolliert ist, erscheint hier die Jahresauswertung.'));
    return;
  }
  document.title = `Spieljahr ${year} – Statistik – RPG-Katalog`;
  if (id && Number(id) !== year) history.replaceState(null, '', `#/statistik/jahr/${year}`);

  const sessions = all.filter((s) => yearOf(s) === year);
  const earlier = all.filter((s) => yearOf(s) < year);
  const planned = (data.planned || []).filter((s) => yearOf(s) === year);
  const days = new Set(sessions.map((s) => s.played_on)).size;
  const gameCounts = countBy(sessions, gameKey);
  const campaigns = buildCampaigns(sessions);
  const allCampaigns = new Map(buildCampaigns(all).map((c) => [c.id, c]));
  const titleOf = new Map(sessions.map((s) => [gameKey(s), s]));
  const titleLink = (s) => (s.slug ? `<a href="#/spiele/${esc(s.slug)}">${esc(s.title)}</a>` : `${esc(s.title)} <span class="faint" style="font-size:var(--text-xs)">(extern)</span>`);
  const times = (n) => (n === 1 ? '1 Abend' : `${n} Abende`);

  root.appendChild(el(`<nav class="year-chips" aria-label="Jahr">${years.map((y) =>
    `<a class="tm-chip" href="#/statistik/jahr/${y}"${y === year ? ' aria-current="page"' : ''}>${y}</a>`).join('')}</nav>`));

  root.appendChild(el(`<div class="tiles">
    <div class="card tile"><span class="num">${sessions.length}</span><span class="lbl">Spielabende</span></div>
    ${days !== sessions.length ? `<div class="card tile"><span class="num">${days}</span><span class="lbl">Spieltage</span></div>` : ''}
    <div class="card tile"><span class="num">${gameCounts.size}</span><span class="lbl">verschiedene Spiele</span></div>
    <div class="card tile"><span class="num">${campaigns.length}</span><span class="lbl">Kampagnen</span></div>
    <div class="card tile"><span class="num">${sessions.filter((s) => s.play_mode === 'am-tisch').length}</span><span class="lbl">× am Tisch</span></div>
    <div class="card tile"><span class="num">${sessions.filter((s) => s.play_mode === 'online').length}</span><span class="lbl">× online</span></div>
    <div class="card tile"><span class="num">${sessions.filter((s) => s.role === 'spielleiter').length}</span><span class="lbl">× Spielleiter:in</span></div>
    <div class="card tile"><span class="num">${sessions.filter((s) => s.role === 'spieler').length}</span><span class="lbl">× Spieler:in</span></div>
  </div>`));
  if (planned.length) {
    root.appendChild(el(`<p class="muted" style="margin:-1rem 0 var(--space-6)">Dazu ${planned.length === 1 ? 'ist noch 1 Termin' : `sind noch ${planned.length} Termine`} in ${year} geplant (zählen hier nicht mit).</p>`));
  }

  // Meistgespielt und Kampagnen dieses Jahres.
  const top = [...gameCounts.entries()].sort((a, b) => b[1] - a[1] || titleOf.get(a[0]).title.localeCompare(titleOf.get(b[0]).title, 'de'));
  const lastOf = (k) => sessions.filter((s) => gameKey(s) === k).map((s) => s.played_on).sort().at(-1);
  campaigns.sort((a, b) => b.sessions.length - a.sessions.length || b.last.localeCompare(a.last));
  const campaignHtml = campaigns.length ? `<ol class="stat-list">${campaigns.map((c) => {
    const whole = allCampaigns.get(c.id);
    const status = whole?.closed ? 'abgeschlossen' : 'laufend';
    return `<li>
      <a href="#/statistik/kampagnen/${esc(c.id)}" class="campaign-name-link">${esc(c.name)}</a> <span class="faint" style="font-size:var(--text-xs)">(${status}${c.kindLabel ? `, ${esc(c.kindLabel)}` : ''})</span>
      <br>${gameLink(c.title, c.slug)}
      <span class="muted">${times(c.sessions.length)} in ${year}${whole && whole.sessions.length !== c.sessions.length ? `, insgesamt ${whole.sessions.length}` : ''} · ${esc(dateRange(c))}</span>
    </li>`;
  }).join('')}</ol>` : '<p class="muted">Keine Kampagnenabende in diesem Jahr.</p>';
  root.appendChild(el(`<div class="stat-grid">
    <section class="section"><h2>Meistgespielt ${year}</h2><ol class="stat-list">${top.map(([k, n]) => `<li>
      ${titleLink(titleOf.get(k))}
      <span class="muted">${n}× gespielt, zuletzt ${fmtDateOnly(lastOf(k))}</span>
    </li>`).join('')}</ol></section>
    <section class="section"><h2>Kampagnen ${year}</h2>${campaignHtml}</section>
  </div>`));

  // Verteilungen: Monate, Wochentage, Mitspieler:innen.
  const months = MONTHS.map((name, m) => ({ value: name, count: sessions.filter((s) => Number(s.played_on.slice(5, 7)) === m + 1).length }));
  const weekdayCounts = countBy(sessions, (s) => WEEKDAYS[(new Date(`${s.played_on}T12:00:00Z`).getUTCDay() + 6) % 7]);
  const weekdays = WEEKDAYS.map((d) => ({ value: d, count: weekdayCounts.get(d) || 0 })).filter((r) => r.count);
  const people = new Map();
  sessions.forEach((s) => splitPeople(s.participants).forEach((n) => people.set(n, (people.get(n) || 0) + 1)));
  const peopleRows = [...people.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')).slice(0, 15).map(([value, count]) => ({ value, count }));
  root.appendChild(el(`<div class="stat-grid">
    ${barSection('Spielabende pro Monat', months)}
    ${barSection('Wochentage', weekdays)}
    ${peopleRows.length ? barSection('Häufigste Mitspieler:innen', peopleRows) : ''}
  </div>`));

  // Erstmals gespielt: nur sinnvoll, wenn es frühere Jahre gibt.
  if (earlier.length) {
    const known = new Set(earlier.map(gameKey));
    const fresh = [...gameCounts.keys()].filter((k) => !known.has(k)).map((k) => titleOf.get(k)).sort((a, b) => a.title.localeCompare(b.title, 'de'));
    root.appendChild(el(`<section class="section"><h2>Neu auf dem Tisch ${year}</h2>
      ${fresh.length ? `<p>${fresh.map(titleLink).join(' · ')}</p>` : '<p class="muted">Nur Spiele, die schon in früheren Jahren auf dem Tisch lagen.</p>'}
    </section>`));
  }

  root.appendChild(calendarSection(sessions, [year]));
  root.appendChild(el(`<p><a class="btn btn-sm" href="#/statistik/spielabende?jahr=${year}">Alle Spielabende ${year} als Liste →</a></p>`));
}

// ------------------------------------------------------------ Kampagnen
// Eine Seite je Kampagne mit allen Abenden, Zusammenfassungen und dem
// Aushang an einem Ort. Kampagnen werden wie im Spielabend-Protokoll über
// Name + Spiel gebildet; die Adresse ist #/statistik/kampagnen/<name>--<spiel>.
const ROLE_LABEL = { spielleiter: 'Spielleiter:in', spieler: 'Spieler:in' };
const gameLink = (title, slug) => (slug ? `<a href="#/spiele/${esc(slug)}">${esc(title)}</a>` : esc(title));

// Mitspieler:innen stehen als Freitext ("Anna, Ben und Cem") im Abend;
// Klammern wie "(Dennis)" zählen als dieselbe Person.
function splitPeople(v) {
  return String(v || '').split(/\s*(?:,|;|\/|&|\bund\b|\+)\s*/i).map((x) => x.replace(/[()]/g, '').trim()).filter(Boolean);
}

function buildCampaigns(sessions) {
  const map = new Map();
  sessions.filter((s) => s.campaign).forEach((s) => {
    const id = campaignId(s);
    if (!map.has(id)) map.set(id, { id, sessions: [] });
    map.get(id).sessions.push(s);
  });
  return [...map.values()].map((c) => {
    const list = c.sessions.sort((a, b) => a.played_on.localeCompare(b.played_on) || ((a.session_number ?? 0) - (b.session_number ?? 0)));
    const newest = list.at(-1);
    const parts = campaignSessionParts(newest, list);
    const people = new Map();
    list.forEach((s) => splitPeople(s.participants).forEach((n) => people.set(n, (people.get(n) || 0) + 1)));
    return {
      ...c,
      name: newest.campaign,
      title: newest.title,
      slug: newest.slug,
      kindLabel: parts.kindLabel,
      closed: parts.statusLabel === 'abgeschlossen',
      total: parts.total,
      first: list[0].played_on,
      last: newest.played_on,
      announcementUrl: [...list].reverse().find((s) => s.campaign_announcement_url)?.campaign_announcement_url || null,
      people: [...people.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de')),
      summaries: list.filter((s) => s.summary_url).length,
    };
  });
}

async function loadCampaigns(root, title) {
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:220px"></div></div>';
  document.title = title;
  try {
    const data = await api('/api/play-sessions.json');
    return buildCampaigns(data.sessions);
  } catch (e) {
    root.innerHTML = '';
    root.appendChild(emptyState('Kampagnen nicht verfügbar', e.message));
    return null;
  }
}

const sessionsWord = (n) => (n === 1 ? '1 Session' : `${n} Sessions`);
const dateRange = (c) => (c.first === c.last ? fmtDateOnly(c.first) : `${fmtDateOnly(c.first)} – ${fmtDateOnly(c.last)}`);

async function renderCampaignList(root) {
  const campaigns = await loadCampaigns(root, 'Kampagnen – Statistik – RPG-Katalog');
  if (!campaigns) return;
  // Laufende zuerst, innerhalb davon zuletzt gespielte oben.
  campaigns.sort((a, b) => (a.closed - b.closed) || b.last.localeCompare(a.last));
  const running = campaigns.filter((c) => !c.closed).length;

  root.innerHTML = '';
  root.appendChild(el(`<section class="catalog-head">
    <h1>Statistik</h1>
    <p class="lede">Alle Kampagnen mit ihren Spielabenden, Zusammenfassungen und Aushängen.</p>
  </section>`));
  root.appendChild(el(statsTabs('campaigns')));
  if (!campaigns.length) { root.appendChild(emptyState('Noch keine Kampagnen', 'Sobald ein Spielabend einer Kampagne zugeordnet ist, erscheint sie hier.')); return; }
  root.appendChild(el(`<div class="tiles">
    <div class="card tile"><span class="num">${campaigns.length}</span><span class="lbl">Kampagnen</span></div>
    <div class="card tile"><span class="num">${running}</span><span class="lbl">laufend</span></div>
    <div class="card tile"><span class="num">${campaigns.length - running}</span><span class="lbl">abgeschlossen</span></div>
  </div>`));
  root.appendChild(el(`<div class="campaign-grid">${campaigns.map((c) => `<article class="card campaign-card">
    <div class="campaign-card-head">
      <h3><a href="#/statistik/kampagnen/${esc(c.id)}">${esc(c.name)}</a></h3>
      <div class="muted" style="font-size:var(--text-xs)">${gameLink(c.title, c.slug)}</div>
    </div>
    <div class="tag-row">
      ${c.kindLabel ? `<span class="tag">${esc(c.kindLabel)}</span>` : ''}
      <span class="tag ${c.closed ? '' : 'tag-live'}">${c.closed ? 'abgeschlossen' : 'laufend'}</span>
      ${c.announcementUrl ? `<a href="${esc(c.announcementUrl)}" target="_blank" rel="noopener" class="tag tag-link">Aushang ↗</a>` : ''}
    </div>
    <p class="campaign-card-meta">${sessionsWord(c.total)} · ${esc(dateRange(c))}${c.summaries ? ` · ${c.summaries === 1 ? '1 Zusammenfassung' : `${c.summaries} Zusammenfassungen`}` : ''}</p>
    <a class="campaign-card-more" href="#/statistik/kampagnen/${esc(c.id)}">Zur Kampagne →</a>
  </article>`).join('')}</div>`));
}

async function renderCampaign(root, id) {
  const campaigns = await loadCampaigns(root, 'Kampagne – RPG-Katalog');
  if (!campaigns) return;
  const c = campaigns.find((x) => x.id === id);
  root.innerHTML = '';
  if (!c) {
    root.appendChild(emptyState('Kampagne nicht gefunden', 'Diese Kampagne gibt es nicht (mehr) – vielleicht wurde sie umbenannt.', '<p><a class="btn btn-sm" href="#/statistik/kampagnen">Alle Kampagnen</a></p>'));
    return;
  }
  document.title = `${c.name} – Kampagne – RPG-Katalog`;
  const logged = c.sessions.length;
  root.appendChild(el(`<section class="catalog-head">
    <p class="campaign-back"><a href="#/statistik/kampagnen">← Alle Kampagnen</a></p>
    <p class="eyebrow">Kampagne · ${gameLink(c.title, c.slug)}</p>
    <h1>${esc(c.name)}</h1>
    <div class="tag-row" style="margin-top:var(--space-3)">
      ${c.kindLabel ? `<span class="tag">${esc(c.kindLabel)}</span>` : ''}
      <span class="tag ${c.closed ? '' : 'tag-live'}">${c.closed ? 'abgeschlossen' : 'laufend'}</span>
      ${c.announcementUrl ? `<a href="${esc(c.announcementUrl)}" target="_blank" rel="noopener" class="tag tag-link">Aushang ↗</a>` : ''}
    </div>
  </section>`));
  root.appendChild(el(`<div class="tiles">
    <div class="card tile"><span class="num">${c.total}</span><span class="lbl">Sessions${c.total > logged ? ` · ${logged} protokolliert` : ''}</span></div>
    <div class="card tile"><span class="num" style="font-size:1.2rem">${esc(dateRange(c))}</span><span class="lbl">${c.first === c.last ? 'gespielt am' : 'Zeitraum'}</span></div>
    <div class="card tile"><span class="num">${c.people.length}</span><span class="lbl">Mitspieler:innen</span></div>
    <div class="card tile"><span class="num">${c.summaries}</span><span class="lbl">Zusammenfassungen</span></div>
  </div>`));

  if (c.people.length) {
    root.appendChild(el(`<section class="section"><h2>Am Tisch</h2>
      <div class="tag-row">${c.people.map(([n, k]) => `<span class="tag">${esc(n)} <span class="faint">· ${k}×</span></span>`).join('')}</div>
    </section>`));
  }

  const section = el(`<section class="section">
    <div class="section-head-row"><h2>Verlauf</h2><button type="button" class="btn btn-sm" id="cp-order"></button></div>
    <ol class="campaign-timeline"></ol>
  </section>`);
  const listEl = section.querySelector('.campaign-timeline');
  const orderBtn = section.querySelector('#cp-order');
  // Laufende Kampagnen: Neuestes oben, abgeschlossene lesen sich chronologisch.
  let newestFirst = !c.closed;
  const renderTimeline = () => {
    orderBtn.textContent = newestFirst ? 'Älteste zuerst' : 'Neueste zuerst';
    const ordered = newestFirst ? [...c.sessions].reverse() : c.sessions;
    listEl.innerHTML = ordered.map((s) => {
      const label = campaignSessionParts(s, c.sessions).sessionLabel.split('/')[0];
      const meta = [s.participants, PLAY_MODE_LABEL[s.play_mode], ROLE_LABEL[s.role] && `als ${ROLE_LABEL[s.role]}`].filter(Boolean).map(esc).join(' · ');
      return `<li class="campaign-entry">
        <div class="campaign-entry-head"><strong>${esc(label)}</strong><span class="muted">${esc(fmtDateOnly(s.played_on))}</span></div>
        ${meta ? `<div class="muted campaign-entry-meta">${meta}</div>` : ''}
        ${s.summary_url ? `<a href="${esc(s.summary_url)}" target="_blank" rel="noopener" class="tag tag-link">Zusammenfassung ↗</a>` : ''}
      </li>`;
    }).join('');
  };
  orderBtn.addEventListener('click', () => { newestFirst = !newestFirst; renderTimeline(); });
  renderTimeline();
  root.appendChild(section);
}
