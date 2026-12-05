// Adminbereich: Dashboard, Editor, Import/Export, Stammdaten und
// Änderungsprotokoll.
import { api, setToken } from './api.js';
import { el, esc, toast, fmtScale, fmtDate, gameCard, emptyState, autocomplete, multiSelect, confirmDialog, SCALE_HELP, SCALE_LABELS, STATUS_LABEL, BINDING_LABEL, CAMPAIGN_KIND_LABEL, PLAY_MODE_LABEL, campaignSessionBadges, coverFrame, COVER_FIT_LABEL } from './ui.js';

// Heutiges Datum (lokal) als YYYY-MM-DD; Spielabende danach gelten als geplant.
const todayIso = () => new Date().toLocaleDateString('sv-SE');

const SCALE_STEPS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
// Spielgefühl-Werte (siehe wahlomat.js und detail.js): öffentlich auf der Detailseite,
// die Begründungen bleiben intern.
const WAHLOMAT_FIELDS = [
  ['gefahr', 'Bedrohung & Druck', '1 = entspannt und sicher · 5 = existenziell bedrohlich (im Wahlomat zusammen mit „Folgen des Scheiterns“ als „Wie hart soll es werden?“ abgefragt)'],
  ['letalitaet', 'Folgen des Scheiterns', '1 = Handlung geht immer weiter · 5 = echter Verlust bis Charaktertod (im Wahlomat zusammen mit „Bedrohung“ abgefragt)'],
  ['figurenkompetenz', 'Figurenkompetenz', '1,5 = Alltagsmenschen · 3 = fähige Abenteurer:innen · 5 = große Held:innen'],
  ['handlungsfreiheit', 'Handlungsfreiheit', '1 = klarer Auftrag · 5 = Gruppe setzt Ziele und Richtung (gemeint ist die Wahl der Ziele, nicht der Lösungsweg)'],
  ['simulation', 'Simulation', '1 = abstrakt (Regeln bilden Dramaturgie ab) · 3 = einzelne bodenständige Teilsysteme · 5 = Simulation (Trefferzonen, Einzelwunden, Alltag mit Regeln); unabhängig von der Regelmenge (Crunch)'],
  ['vorbereitung', 'Vorbereitungsaufwand', 'vor dem ersten Abend, von Spielleitung oder Gruppe: 1 = sofort loslegen · 3 = Abenteuer lesen, Szenen vorbereiten · 4 = dichte Welt verinnerlichen ODER Kampagne aufbauen · 5 = beides plus viele Regeln'],
];
let master = null;

async function loadMaster(force = false) {
  if (!master || force) master = await api('/api/master-data');
  return master;
}

function openPasswordDialog() {
  const dlg = el(`<dialog class="panel" style="max-width:26rem;border:none;border-radius:var(--radius-lg)">
    <form>
      <h2 style="font-size:var(--text-md);margin:0 0 var(--space-2)">Passwort ändern</h2>
      <div class="field"><label for="cpw0">Bisheriges Passwort</label><input type="password" id="cpw0" autocomplete="current-password" required></div>
      <div class="field"><label for="cpw1">Neues Passwort</label><input type="password" id="cpw1" autocomplete="new-password" minlength="10" required></div>
      <div class="field"><label for="cpw2">Neues Passwort wiederholen</label><input type="password" id="cpw2" autocomplete="new-password" minlength="10" required></div>
      <div id="cpw-error"></div>
      <div class="row-actions" style="justify-content:flex-end;margin-top:var(--space-3)">
        <button type="button" class="btn btn-ghost" id="cpw-cancel">Abbrechen</button>
        <button type="submit" class="btn btn-primary">Speichern</button>
      </div>
    </form>
  </dialog>`);
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector('#cpw-cancel').addEventListener('click', close);
  dlg.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = dlg.querySelector('#cpw-error');
    errBox.innerHTML = '';
    const p1 = dlg.querySelector('#cpw1').value;
    if (p1 !== dlg.querySelector('#cpw2').value) {
      errBox.appendChild(el('<div class="error-box">Die beiden neuen Passwörter stimmen nicht überein.</div>'));
      return;
    }
    try {
      const r = await api('/api/admin/password', { method: 'POST', body: { current: dlg.querySelector('#cpw0').value, password: p1 } });
      setToken(r.token);
      close();
      toast('Passwort geändert.');
    } catch (err) {
      errBox.appendChild(el(`<div class="error-box">${esc(err.message)}</div>`));
    }
  });
  dlg.showModal();
}

function openArchivePasswordDialog() {
  const dlg = el(`<dialog class="panel" style="max-width:26rem;border:none;border-radius:var(--radius-lg)">
    <form>
      <h2 style="font-size:var(--text-md);margin:0 0 var(--space-2)">Archiv-Passwort setzen</h2>
      <p class="muted" style="font-size:var(--text-sm);margin:0 0 var(--space-3)">Eigenes, vom Admin-Passwort unabhängiges Passwort für den Lesezugriff aufs private „Schwarze Regal“ (Deep-Links auf den Spiel-Detailseiten).</p>
      <div class="field"><label for="apw1">Neues Archiv-Passwort</label><input type="password" id="apw1" autocomplete="new-password" minlength="10" required></div>
      <div class="field"><label for="apw2">Wiederholen</label><input type="password" id="apw2" autocomplete="new-password" minlength="10" required></div>
      <div id="apw-error"></div>
      <div class="row-actions" style="justify-content:flex-end;margin-top:var(--space-3)">
        <button type="button" class="btn btn-ghost" id="apw-cancel">Abbrechen</button>
        <button type="submit" class="btn btn-primary">Speichern</button>
      </div>
    </form>
  </dialog>`);
  document.body.appendChild(dlg);
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.querySelector('#apw-cancel').addEventListener('click', close);
  dlg.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = dlg.querySelector('#apw-error');
    errBox.innerHTML = '';
    const p1 = dlg.querySelector('#apw1').value;
    if (p1 !== dlg.querySelector('#apw2').value) {
      errBox.appendChild(el('<div class="error-box">Die beiden Passwörter stimmen nicht überein.</div>'));
      return;
    }
    try {
      await api('/api/admin/archive-password', { method: 'POST', body: { password: p1 } });
      close();
      toast('Archiv-Passwort gespeichert.');
    } catch (err) {
      errBox.appendChild(el(`<div class="error-box">${esc(err.message)}</div>`));
    }
  });
  dlg.showModal();
}

function tabs(active) {
  const items = [['#/admin', 'Übersicht', 'dashboard'],
    ['#/admin/liste', 'Einträge', 'liste'], ['#/admin/editor', 'Neuer Eintrag', 'editor'],
    ['#/admin/spielabende', 'Spielabende', 'spielabende'],
    ['#/admin/import', 'Import & Export', 'import'], ['#/admin/stammdaten', 'Stammdaten', 'stammdaten'],
    ['#/admin/gruppen', 'Wahlomat-Gruppen', 'gruppen'], ['#/admin/protokoll', 'Protokoll', 'protokoll']];
  return el(`<nav class="admin-tabs" aria-label="Adminbereich">${items.map(([href, label, key]) =>
    `<a href="${href}" ${key === active ? 'aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`);
}

function adminHead(title, subtitle, extraHtml = '') {
  return el(`<div class="admin-head">
    <div><h1>${esc(title)}</h1><p class="muted" style="margin:.3rem 0 0">${esc(subtitle)}</p></div>
    <div class="row-actions">${extraHtml}<button type="button" class="btn btn-sm btn-ghost" id="archive-pw">Archiv-Passwort</button><button type="button" class="btn btn-sm btn-ghost" id="change-pw">Passwort ändern</button><button type="button" class="btn btn-sm btn-ghost" id="logout">Abmelden</button></div>
  </div>`);
}

function mount(root, active, title, subtitle, extraHtml = '') {
  root.innerHTML = '';
  const head = adminHead(title, subtitle, extraHtml);
  head.querySelector('#change-pw').addEventListener('click', () => openPasswordDialog());
  head.querySelector('#archive-pw').addEventListener('click', () => openArchivePasswordDialog());
  head.querySelector('#logout').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    location.hash = '#/admin';
    location.reload();
  });
  root.appendChild(head);
  root.appendChild(tabs(active));
  const body = el('<div></div>');
  root.appendChild(body);
  return body;
}

// ------------------------------------------------- Passwort erstmalig setzen
function renderSetup(root, next) {
  root.innerHTML = '';
  const card = el(`<form class="panel login-card">
    <h1 style="font-size:var(--text-lg);margin-bottom:var(--space-2)">Adminbereich einrichten</h1>
    <p class="muted" style="font-size:var(--text-sm)">Lege jetzt dein Admin-Passwort fest. Nur damit kannst du künftig Einträge anlegen und ändern. Mindestens 10 Zeichen.</p>
    <div class="field"><label for="pw1">Neues Passwort</label><input type="password" id="pw1" autocomplete="new-password" minlength="10" required></div>
    <div class="field"><label for="pw2">Passwort wiederholen</label><input type="password" id="pw2" autocomplete="new-password" minlength="10" required></div>
    <div id="setup-error"></div>
    <button type="submit" class="btn btn-primary" style="width:100%">Passwort festlegen</button>
    <p class="faint" style="font-size:var(--text-xs);margin-top:var(--space-4)">Bewahre das Passwort sicher auf – es lässt sich nicht zurücksetzen, ohne die Datenbank zu bearbeiten. Der Katalog selbst bleibt für alle öffentlich lesbar.</p>
  </form>`);
  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = card.querySelector('#setup-error');
    errBox.innerHTML = '';
    const pw1 = card.querySelector('#pw1').value;
    const pw2 = card.querySelector('#pw2').value;
    if (pw1 !== pw2) {
      errBox.appendChild(el('<div class="error-box">Die beiden Passwörter stimmen nicht überein.</div>'));
      return;
    }
    try {
      const r = await api('/api/admin/setup', { method: 'POST', body: { password: pw1 } });
      setToken(r.token);
      toast('Passwort gesetzt. Du bist angemeldet.');
      next();
    } catch (err) {
      errBox.appendChild(el(`<div class="error-box">${esc(err.message)}</div>`));
    }
  });
  root.appendChild(card);
  setTimeout(() => card.querySelector('#pw1').focus(), 50);
}

// ------------------------------------------------------------------ Login
export async function renderLogin(root, next) {
  root.innerHTML = '';
  try {
    const st = await api('/api/admin/setup-state');
    if (st.needsSetup) return renderSetup(root, next);
  } catch { /* im Zweifel normale Anmeldung zeigen */ }
  const card = el(`<form class="panel login-card">
    <h1 style="font-size:var(--text-lg);margin-bottom:var(--space-2)">Adminbereich</h1>
    <p class="muted" style="font-size:var(--text-sm)">Bitte Passwort eingeben. Nur du kannst hier Einträge ändern.</p>
    <div class="field"><label for="pw">Passwort</label><input type="password" id="pw" autocomplete="current-password" required></div>
    <div id="login-error"></div>
    <button type="submit" class="btn btn-primary" style="width:100%">Anmelden</button>
    <p class="faint" style="font-size:var(--text-xs);margin-top:var(--space-4)">Der Katalog selbst bleibt öffentlich lesbar.</p>
  </form>`);
  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = card.querySelector('#login-error');
    errBox.innerHTML = '';
    try {
      const r = await api('/api/admin/login', { method: 'POST', body: { password: card.querySelector('#pw').value } });
      setToken(r.token);
      toast('Angemeldet.');
      next();
    } catch (err) {
      errBox.appendChild(el(`<div class="error-box">${esc(err.message)}</div>`));
    }
  });
  root.appendChild(card);
  setTimeout(() => card.querySelector('#pw').focus(), 50);
}

// -------------------------------------------------------------- Dashboard
export async function renderDashboard(root) {
  const body = mount(root, 'dashboard', 'Übersicht', 'Stand der Sammlung und letzte Änderungen.');
  body.innerHTML = '<div class="skeleton" style="height:140px"></div>';
  const d = await api('/api/admin/dashboard');
  body.innerHTML = '';
  const c = d.counts;
  const tiles = el(`<div class="tiles">
    <a class="card tile" href="#/admin/liste?status=published"><span class="num">${c.published}</span><span class="lbl">Veröffentlicht</span></a>
    <a class="card tile" href="#/admin/liste?status=draft"><span class="num">${c.draft}</span><span class="lbl">Entwürfe</span></a>
    <a class="card tile" href="#/admin/liste?status=archived"><span class="num">${c.archived}</span><span class="lbl">Archiviert</span></a>
    <div class="card tile"><span class="num">${d.productCount}</span><span class="lbl">Produkte im Bestand</span></div>
  </div>`);
  body.appendChild(tiles);

  const sec = el(`<section class="section"><h2>Letzte Änderungen</h2><div class="panel scroll-x" style="padding:0">
    <table><thead><tr><th>Zeitpunkt</th><th>Aktion</th><th>Eintrag</th><th>Details</th></tr></thead><tbody></tbody></table></div></section>`);
  const tb = sec.querySelector('tbody');
  if (!d.audit.length) tb.appendChild(el('<tr><td colspan="4" class="muted">Noch keine Änderungen protokolliert.</td></tr>'));
  d.audit.forEach((a) => tb.appendChild(auditRow(a)));
  body.appendChild(sec);

  // Offene ISBNs: Produkte ohne ISBN, die nicht als „keine ISBN“ markiert sind.
  const open = d.openIsbn || [];
  const byGame = new Map();
  open.forEach((p) => { const e = byGame.get(p.game_id) || { title: p.game_title, items: [] }; e.items.push(p.title); byGame.set(p.game_id, e); });
  body.appendChild(el(`<section class="section"><h2>Offene ISBNs (${open.length})</h2>
    ${open.length ? `<p class="muted" style="font-size:var(--text-sm)">Produkte ohne ISBN. Hat ein Produkt keine eigene ISBN (Zubehör, Crowdfunding-Extra, Box-Inhalt), im Editor bei „ISBN“ das Häkchen „keine“ setzen.</p>
    <div class="panel scroll-x" style="padding:0"><table><thead><tr><th>Spiel</th><th>Produkte ohne ISBN</th></tr></thead><tbody>
      ${[...byGame.entries()].map(([id, g]) => `<tr><td style="white-space:nowrap"><a href="#/admin/editor/${id}">${esc(g.title)}</a></td><td>${esc(g.items.join(' · '))}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">Alle Produkte haben eine ISBN oder sind als „keine ISBN“ markiert.</p>'}
  </section>`));
}

const ACTION_LABEL = { insert: 'Neu angelegt', update: 'Geändert', delete: 'Gelöscht', import: 'Import', publish: 'Veröffentlicht', archive: 'Archiviert', restore: 'Zurückgeholt' };
const actionLabel = (a) => (a.action === 'restore' && a.entity === 'database' ? 'Backup eingespielt' : ACTION_LABEL[a.action] || a.action);

function auditRow(a) {
  const keys = a.diff ? Object.keys(a.diff) : [];
  const summary = keys.length
    ? keys.slice(0, 4).map((k) => {
      const v = a.diff[k];
      if (v && typeof v === 'object' && 'vorher' in v) return `${k}: ${fmtVal(v.vorher)} → ${fmtVal(v.nachher)}`;
      return `${k}: ${fmtVal(v)}`;
    }).join(' · ') + (keys.length > 4 ? ` … (+${keys.length - 4})` : '')
    : 'keine Feldänderung';
  return el(`<tr><td class="muted" style="white-space:nowrap">${fmtDate(a.created_at)}</td>
    <td>${esc(actionLabel(a))}<div class="faint" style="font-size:var(--text-xs)">${esc(a.actor)}</div></td>
    <td>${a.entity === 'games' && a.entity_id ? `<a href="#/admin/editor/${a.entity_id}">${esc(a.title || 'Eintrag ' + a.entity_id)}</a>` : esc(a.entity)}</td>
    <td class="diff">${esc(summary)}</td></tr>`);
}
const fmtVal = (v) => (v == null ? '–' : Array.isArray(v) ? v.join(', ') : String(v));

// ------------------------------------------------------------ Eintragsliste
export async function renderList(root, params) {
  const status = params.get('status') || 'all';
  const q = params.get('q') || '';
  const body = mount(root, 'liste', 'Einträge', 'Alle Einträge – auch Entwürfe und archivierte.',
    '<a class="btn btn-sm btn-primary" href="#/admin/editor">Neuer Eintrag</a>');
  const bar = el(`<div class="list-toolbar">
    <div class="search-box" style="max-width:320px"><input type="search" id="q" placeholder="Suchen …" value="${esc(q)}"></div>
    <select id="status" style="width:auto">
      <option value="all">Alle Status</option><option value="published">Veröffentlicht</option>
      <option value="draft">Entwurf</option><option value="archived">Archiviert</option>
    </select>
  </div>`);
  bar.querySelector('#status').value = status;
  const go = () => { location.hash = `#/admin/liste?status=${bar.querySelector('#status').value}&q=${encodeURIComponent(bar.querySelector('#q').value)}`; };
  bar.querySelector('#status').addEventListener('change', go);
  bar.querySelector('#q').addEventListener('change', go);
  body.appendChild(bar);

  const holder = el('<div class="panel scroll-x" style="padding:0"></div>');
  body.appendChild(holder);
  holder.innerHTML = '<div class="skeleton" style="height:200px;border:none"></div>';
  const data = await api(`/api/games?status=${status}&pageSize=96&sort=title&q=${encodeURIComponent(q)}`);
  holder.innerHTML = '';
  if (!data.games.length) { holder.appendChild(emptyState('Keine Einträge', 'Für diese Auswahl gibt es keine Einträge.')); return; }
  const table = el(`<table><thead><tr><th>Titel</th><th>Status</th><th>System</th><th>C</th><th>N</th><th>F</th><th>Produkte</th><th></th></tr></thead><tbody></tbody></table>`);
  const tb = table.querySelector('tbody');
  data.games.forEach((g) => {
    const tr = el(`<tr>
      <td><a href="#/admin/editor/${g.id}">${esc(g.title)}</a> <span class="badge badge-lang">${esc(g.language_code)}</span></td>
      <td><span class="badge badge-status ${g.status}">${STATUS_LABEL[g.status]}</span></td>
      <td class="muted">${esc(g.system_family)}</td>
      <td>${fmtScale(g.crunch)}</td><td>${fmtScale(g.narrative)}</td><td>${fmtScale(g.fluff)}</td>
      <td>${g.product_count}</td>
      <td class="row-actions">
        <a class="btn btn-sm" href="#/admin/editor/${g.id}">Bearbeiten</a>
        <a class="btn btn-sm btn-ghost" href="#/spiele/${esc(g.slug)}">Ansehen</a>
      </td></tr>`);
    tb.appendChild(tr);
  });
  holder.appendChild(table);
  body.appendChild(el(`<p class="muted" style="margin-top:var(--space-3)">${data.total} ${data.total === 1 ? 'Eintrag' : 'Einträge'}${data.total > data.games.length ? ` (erste ${data.games.length} angezeigt – Suche nutzen)` : ''}</p>`));
}

// ---------------------------------------------------------------- Editor
export async function renderEditor(root, id) {
  const body = mount(root, id ? 'liste' : 'editor', id ? 'Eintrag bearbeiten' : 'Neuer Eintrag',
    'Geführtes Formular in sechs Abschnitten. Pflichtfelder werden vor dem Speichern geprüft.');
  body.innerHTML = '<div class="skeleton" style="height:260px"></div>';
  const md = await loadMaster();
  let game = {
    title: '', original_title: '', language: 'de', system_family: '', edition: '', release_year: '',
    short_description: '', long_description: '', crunch: null, narrative: null, fluff: null,
    status: 'draft', editorial_note: '', publishers: [], genre_setting_top: [], genre_setting: [], play_focus: [], play_style: [], campaign_type: [], tone_theme_top: [], tone_theme: [], products: [], play_sessions: [],
  };
  if (id) {
    const r = await api('/api/admin/games/' + id);
    game = { ...r.game, publishers: r.game.publishers.map((p) => p.name), language: r.game.language,
      products: r.game.products.map((p) => ({ ...p })),
      play_sessions: r.game.play_sessions.map((s) => ({ ...s })) };
  }
  body.innerHTML = '';

  const state = { ...game };
  const tagsOf = (kind) => md.tags.filter((t) => t.kind === kind).map((t) => t.name);

  let previewBox = null;
  let dupBox = null;
  const layout = el('<div class="editor-layout"><form id="editor-form"></form><aside class="editor-preview"></aside></div>');
  const form = layout.querySelector('form');
  const side = layout.querySelector('.editor-preview');
  body.appendChild(layout);

  // ---- 1. Grunddaten
  const s1 = step(1, 'Grunddaten', `
    <div class="grid-2">
      <div class="field"><label for="f-title">Titel *</label><input type="text" id="f-title" value="${esc(state.title)}" required>
        <div class="hint">So erscheint der Eintrag im Katalog.</div></div>
      <div class="field"><label for="f-orig">Originaltitel</label><input type="text" id="f-orig" value="${esc(state.original_title || '')}"></div>
      <div class="field"><label for="f-lang">Sprache *</label><select id="f-lang">
        ${md.languages.map((l) => `<option value="${l.code}" ${state.language === l.code ? 'selected' : ''}>${esc(l.label_de)}</option>`).join('')}
      </select></div>
      <div class="field"><label for="f-edition">Edition</label><input type="text" id="f-edition" value="${esc(state.edition || '')}">
        <div class="hint">Zum Beispiel „3rd Edition“ – hilft, Dubletten zu unterscheiden.</div></div>
      <div class="field"><label for="f-year">Erscheinungsjahr</label><input type="number" id="f-year" min="1970" max="2100" value="${state.release_year || ''}"></div>
    </div>
    <div class="field"><label for="f-desc">Kurzbeschreibung * <span class="faint">(10–400 Zeichen)</span></label>
      <textarea id="f-desc">${esc(state.short_description)}</textarea></div>
    <div class="field"><label for="f-long">Ausführliche Beschreibung</label><textarea id="f-long">${esc(state.long_description || '')}</textarea></div>
    <fieldset class="field usp-edit"><legend>Das macht das Spiel aus <span class="faint">(bis zu 3 Punkte, der stärkste zuerst)</span></legend>
      <div class="hint">Was hebt das Spiel von allen anderen ab? Je Punkt ein kurzes Stichwort und ein Satz. Lieber zwei echte Besonderheiten als ein dritter Füllpunkt. Der erste Punkt erscheint auch auf der Katalogkarte und im Wahlomat.</div>
      ${[0, 1, 2].map((i) => `<div class="usp-row">
        <input type="text" id="f-usp-k${i}" maxlength="80" placeholder="Stichwort, z. B. „Die Welt geht wirklich unter“" aria-label="Stichwort ${i + 1}" value="${esc((state.usp || [])[i]?.k || '')}">
        <textarea id="f-usp-t${i}" rows="2" maxlength="400" placeholder="Ein Satz dazu" aria-label="Erklärung ${i + 1}">${esc((state.usp || [])[i]?.t || '')}</textarea></div>`).join('')}
      <textarea id="f-usp-src" rows="2" class="wo-note" placeholder="Quellen der Recherche (nur intern), z. B. „rpgbot.net, Verlagsseite“" aria-label="Quellen">${esc(state.usp_source || '')}</textarea>
    </fieldset>
    <div class="field"><label>Coverbild</label><div id="cover-slot"></div></div>`);
  form.appendChild(s1.wrap);

  // Cover wird unabhängig vom Formular sofort gespeichert (eigene Route).
  let cover = null;
  const coverSlot = s1.wrap.querySelector('#cover-slot');
  const toCardCover = (m) => (m && (m.stored || !m.fetch_error)
    ? { v: m.v, w: m.width, h: m.height, fit: m.fit, y: m.focus_y } : null);
  function renderCoverEditor() {
    if (!id) {
      coverSlot.innerHTML = '<div class="hint">Nach dem ersten Speichern kannst du hier ein Coverbild hinterlegen.</div>';
      return;
    }
    const cc = toCardCover(cover);
    coverSlot.innerHTML = '';
    const box = el(`<div class="cover-editor">
      <div class="cover-editor-preview">${coverFrame({ slug: state.slug, title: state.title || 'Ohne Titel', cover: cc })}</div>
      <div class="cover-editor-controls">
        <div class="cover-url-row">
          <input type="url" id="f-cover-url" placeholder="Bildadresse, z. B. https://…/cover.jpg" value="${esc(cover?.source_url || '')}">
          <button type="button" class="btn btn-sm" id="cover-from-url">Übernehmen</button>
        </div>
        <div class="hint">Rechtsklick aufs Bild im Netz → „Bildadresse kopieren“. Das Bild wird verkleinert gespeichert.</div>
        <div class="row-actions">
          <label class="btn btn-sm" for="f-cover-file">Datei hochladen</label>
          <input type="file" id="f-cover-file" accept="image/*" hidden>
          ${cover ? '<button type="button" class="btn btn-sm btn-danger" id="cover-remove">Cover entfernen</button>' : ''}
        </div>
        ${cc ? `<div class="grid-2">
          <div class="field" style="margin:0"><label for="f-cover-fit">Darstellung</label><select id="f-cover-fit">
            ${Object.entries(COVER_FIT_LABEL).map(([v, l]) => `<option value="${v}" ${cover.fit === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>
          <div class="field" style="margin:0"><label for="f-cover-y">Ausschnitt oben ↔ unten</label>
            <input type="range" id="f-cover-y" min="0" max="100" step="1" value="${Number(cover.focus_y ?? 50)}"></div>
        </div>` : ''}
        ${cover?.fetch_error && !cover.stored ? `<div class="warn-box">Bild konnte nicht geladen werden: ${esc(cover.fetch_error)}</div>` : ''}
      </div>
    </div>`);
    coverSlot.appendChild(box);
    const busy = (on) => box.querySelectorAll('button,input,select').forEach((n) => { n.disabled = on; });
    const apply = async (req, okMsg) => {
      busy(true);
      try { cover = (await req()).cover; toast(okMsg); }
      catch (err) { toast(err.message, 'err'); busy(false); return; }
      renderCoverEditor();
      updatePreview();
    };
    box.querySelector('#cover-from-url').addEventListener('click', () => {
      const url = box.querySelector('#f-cover-url').value.trim();
      if (!url) { toast('Bitte eine Bildadresse eintragen.', 'err'); return; }
      apply(() => api(`/api/admin/games/${id}/cover`, { method: 'POST', body: { url } }), 'Cover übernommen.');
    });
    box.querySelector('#f-cover-url').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); box.querySelector('#cover-from-url').click(); }
    });
    box.querySelector('#f-cover-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 12 * 1024 * 1024) { toast('Das Bild ist größer als 12 MB.', 'err'); return; }
      apply(() => api(`/api/admin/games/${id}/cover`, { method: 'PUT', body: file }), 'Cover hochgeladen.');
    });
    box.querySelector('#cover-remove')?.addEventListener('click', () => {
      apply(() => api(`/api/admin/games/${id}/cover`, { method: 'DELETE' }), 'Cover entfernt.');
    });
    const fitSel = box.querySelector('#f-cover-fit');
    const ySlider = box.querySelector('#f-cover-y');
    const frame = () => box.querySelector('.cover-frame');
    fitSel?.addEventListener('change', () => apply(() => api(`/api/admin/games/${id}/cover`, { method: 'PATCH', body: { fit: fitSel.value } }), 'Darstellung gespeichert.'));
    ySlider?.addEventListener('input', () => frame()?.style.setProperty('--focus-y', ySlider.value + '%'));
    ySlider?.addEventListener('change', () => apply(() => api(`/api/admin/games/${id}/cover`, { method: 'PATCH', body: { focus_y: Number(ySlider.value) } }), 'Ausschnitt gespeichert.'));
  }
  if (id) {
    try { cover = (await api(`/api/admin/games/${id}/cover`)).cover; } catch { cover = null; }
  }
  renderCoverEditor();

  // ---- 2. Einordnung
  const s2 = step(2, 'Einordnung', '<div id="slot-einordnung"></div>');
  form.appendChild(s2.wrap);
  const slot2 = s2.wrap.querySelector('#slot-einordnung');
  const sysAc = autocomplete({ value: state.system_family, options: md.systemFamilies.map((s) => s.name), placeholder: 'Systemfamilie suchen oder neu eingeben' });
  slot2.appendChild(fieldWrap('Systemfamilie *', sysAc.wrap, 'Neue Werte werden beim Speichern automatisch angelegt.'));
  const pubMs = multiSelect({ values: state.publishers, options: md.publishers.map((p) => p.name), placeholder: 'Verlag suchen oder neu eingeben' });
  slot2.appendChild(fieldWrap('Verlage * (erster Eintrag = Hauptverlag)', pubMs.wrap));
  const genreTopMs = multiSelect({ values: state.genre_setting_top, options: tagsOf('genre_setting_top'), placeholder: 'Top Genre / Setting' });
  slot2.appendChild(fieldWrap('Top Genre / Setting', genreTopMs.wrap));
  const genreMs = multiSelect({ values: state.genre_setting, options: tagsOf('genre_setting'), placeholder: 'Sub Genre / Setting' });
  slot2.appendChild(fieldWrap('Sub Genre / Setting *', genreMs.wrap));
  const toneTopMs = multiSelect({ values: state.tone_theme_top, options: tagsOf('tone_theme_top'), placeholder: 'Top Tone / Themen' });
  slot2.appendChild(fieldWrap('Top Tone / Themen', toneTopMs.wrap));
  const toneMs = multiSelect({ values: state.tone_theme, options: tagsOf('tone_theme'), placeholder: 'Sub Tone / Themen' });
  slot2.appendChild(fieldWrap('Sub Tone / Themen', toneMs.wrap));
  const focusMs = multiSelect({ values: state.play_focus, options: tagsOf('play_focus'), placeholder: 'Spielfokus' });
  slot2.appendChild(fieldWrap('Spielfokus', focusMs.wrap));
  const styleMs = multiSelect({ values: state.play_style || [], options: tagsOf('play_style'), placeholder: 'Spielweise' });
  slot2.appendChild(fieldWrap('Spielweise', styleMs.wrap, 'Wie das Spiel funktioniert oder für wen es gedacht ist (z. B. Erzählorientiert, Old-School-Spiel, Kinderfreundlich) – nur Katalogfilter, nicht im Wahlomat.'));
  const campMs = multiSelect({ values: state.campaign_type, options: tagsOf('campaign_type'), placeholder: 'Kampagnenart' });
  slot2.appendChild(fieldWrap('Kampagnenart', campMs.wrap));

  // ---- 3. Skalen
  const scaleSelect = (key, label) => `<div class="field"><label for="f-${key}">${label}</label>
    <select id="f-${key}"><option value="">– noch offen –</option>
      ${SCALE_STEPS.map((v) => `<option value="${v}" ${Number(state[key]) === v ? 'selected' : ''}>${String(v).replace('.', ',')}</option>`).join('')}
    </select><div class="hint">${esc(SCALE_HELP[key])}</div></div>`;
  const s3 = step(3, 'Skalen (Crunch, Narrativ, Welttiefe)', `
    <div class="help-box">Die drei Skalen sind gleichwertig und laufen von 1 bis 5 in 0,5er-Schritten.
      Zum Veröffentlichen sind Crunch und Narrativ nötig; Welttiefe darf offen bleiben.</div>
    <div class="grid-2">${scaleSelect('crunch', 'Crunch – Detailgrad der Regeln')}${scaleSelect('narrative', 'Narrativ – Erzählmechanik')}${scaleSelect('fluff', 'Welttiefe – Ausarbeitung der Spielwelt (Lore)')}</div>
    <details><summary class="muted" style="font-size:var(--text-sm);cursor:pointer">Was bedeuten die Stufen?</summary>
      <div class="muted" style="font-size:var(--text-sm);margin-top:var(--space-2)">
        <p><strong>Crunch:</strong> ${SCALE_LABELS.crunch.join(' · ')}</p>
        <p><strong>Narrativ:</strong> ${SCALE_LABELS.narrative.join(' · ')}</p>
        <p><strong>Welttiefe:</strong> ${SCALE_LABELS.fluff.join(' · ')}</p>
      </div></details>
    <details class="wahlomat-internal" style="margin-top:var(--space-3)">
      <summary class="muted" style="font-size:var(--text-sm);cursor:pointer">Spielgefühl-Werte (Werte öffentlich, Begründungen intern)</summary>
      <div class="help-box" style="margin-top:var(--space-2)">Nur für den RPG-Wahlomat, nirgends im Katalog sichtbar.
        Die Werte sollen auf Recherche beruhen (Verlagsseite, Rezensionen, Foren) – unter jedem Wert kurz Begründung und Quelle notieren. Leer gelassene Werte schätzt der Wahlomat nur notdürftig aus den Tags.</div>
      <div class="grid-2">${WAHLOMAT_FIELDS.map(([key, label, hint]) => `<div class="field"><label for="f-wo-${key}">${esc(label)}</label>
        <select id="f-wo-${key}"><option value="">– aus Tags schätzen –</option>
          ${SCALE_STEPS.map((v) => `<option value="${v}" ${Number((state.wahlomat_profile || {})[key]) === v ? 'selected' : ''}>${String(v).replace('.', ',')}</option>`).join('')}
        </select><div class="hint">${esc(hint)}</div>
        <textarea id="f-won-${key}" rows="2" class="wo-note" placeholder="Begründung mit Quelle, z. B. „Rezension: …“ (nur intern)" aria-label="Begründung ${esc(label)}">${esc((state.wahlomat_notes || {})[key] || '')}</textarea></div>`).join('')}</div>
    </details>`);
  form.appendChild(s3.wrap);

  // ---- 4. Produkte
  const s4 = step(4, 'Produkte im Bestand', `
    <div class="help-box">Produkte sind die <strong>physisch vorhandenen Einzelprodukte</strong> – nicht alles, was es zum Spiel gibt.</div>
    <div id="products"></div>
    <button type="button" class="btn btn-sm" id="add-product">+ Weiteres Produkt hinzufügen</button>`);
  form.appendChild(s4.wrap);
  const prodBox = s4.wrap.querySelector('#products');
  const productRows = [];
  const productTypeOptions = md.productTypes.map((p) => p.name);
  function addProduct(p = { title: '', product_type: 'Grundregelwerk', binding: '', edition: '', language: '', isbn: '' }) {
    const row = el(`<div class="product-row">
      <div class="field" style="margin:0"><label>Titel</label><input type="text" class="p-title" value="${esc(p.title || '')}"></div>
      <div class="field" style="margin:0"><label>Typ</label><select class="p-type">
        ${productTypeOptions.map((t) => `<option ${p.product_type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label>Format</label><select class="p-binding">
        <option value="">–</option>
        ${Object.entries(BINDING_LABEL).map(([b, label]) => `<option value="${b}" ${p.binding === b ? 'selected' : ''}>${label}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label>Ausgabe / Anmerkung</label><input type="text" class="p-edition" value="${esc(p.edition || '')}"></div>
      <div class="field" style="margin:0"><label>Sprache</label><select class="p-lang"><option value="">wie Spiel</option>
        ${md.languages.map((l) => `<option value="${l.code}" ${p.language === l.code ? 'selected' : ''}>${l.code.toUpperCase()}</option>`).join('')}</select></div>
      <div class="field" style="margin:0"><label>ISBN <span class="p-noisbn-wrap" title="Für Zubehör, Crowdfunding-Extras oder Box-Inhalte ohne eigene ISBN"><input type="checkbox" class="p-noisbn" ${p.no_isbn && !p.isbn ? 'checked' : ''}> keine</span></label><input type="text" class="p-isbn" inputmode="numeric" placeholder="978-…" value="${esc(p.isbn || '')}" ${p.no_isbn && !p.isbn ? 'disabled' : ''}></div>
      <button type="button" class="btn btn-sm btn-danger" title="Produkt entfernen">Entfernen</button>
    </div>`);
    row.querySelector('button').addEventListener('click', () => { row.remove(); productRows.splice(productRows.indexOf(row), 1); updatePreview(); });
    row.querySelectorAll('input,select').forEach((i) => i.addEventListener('input', updatePreview));
    const noIsbn = row.querySelector('.p-noisbn');
    const isbnInput = row.querySelector('.p-isbn');
    noIsbn.addEventListener('change', () => { isbnInput.disabled = noIsbn.checked; if (noIsbn.checked) isbnInput.value = ''; });
    productRows.push(row);
    prodBox.appendChild(row);
    updatePreview();
  }
  (state.products || []).forEach(addProduct);
  if (!state.products?.length) addProduct();
  s4.wrap.querySelector('#add-product').addEventListener('click', () => addProduct());

  // ---- 5. Spielabende
  const s5sessions = step(5, 'Spielabende', `
    <div class="help-box">Wann und mit wem dieses Spiel gespielt wurde. Ein Datum in der Zukunft gilt als geplanter Spieleabend.</div>
    <div id="sessions"></div>
    <button type="button" class="btn btn-sm" id="add-session">+ Weiteren Spielabend hinzufügen</button>`);
  form.appendChild(s5sessions.wrap);
  const sessionBox = s5sessions.wrap.querySelector('#sessions');
  const sessionRows = [];
  const existingCampaigns = [...new Set((state.play_sessions || []).map((s) => s.campaign).filter(Boolean))];
  function addSession(s = { played_on: '', participants: '', note: '', summary_url: '', campaign: '', campaign_status: '', campaign_kind: '', campaign_announcement_url: '', session_number: '', role: '', play_mode: '' }) {
    const row = el(`<div class="session-entry" style="margin-bottom:var(--space-4);padding-bottom:var(--space-4);border-bottom:1px solid var(--border)">
      <div class="session-row">
        <div class="field narrow" style="margin:0"><label>Datum</label><input type="date" class="s-date" value="${esc(s.played_on ? String(s.played_on).slice(0, 10) : '')}"></div>
        <div class="field" style="margin:0"><label>Mitspieler:innen</label><input type="text" class="s-participants" value="${esc(s.participants || '')}"></div>
        <div class="field" style="margin:0"><label>Kampagne</label><input type="text" class="s-campaign" list="campaign-names" value="${esc(s.campaign || '')}"></div>
        <div class="field narrow" style="margin:0"><label>Session-Nr.</label><input type="number" min="0" title="0 = Session Zero" class="s-session-number" value="${esc(s.session_number ?? '')}"></div>
        <div class="field narrow" style="margin:0"><label>Kampagnenart</label><select class="s-campaign-kind">
          <option value="">–</option>
          ${Object.entries(CAMPAIGN_KIND_LABEL).map(([v, l]) => `<option value="${v}" ${s.campaign_kind === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label>Kampagnenstatus</label><select class="s-campaign-status">
          <option value="">–</option>
          <option value="geplant" ${s.campaign_status === 'geplant' ? 'selected' : ''}>geplant</option>
          <option value="laufend" ${s.campaign_status === 'laufend' ? 'selected' : ''}>laufend</option>
          <option value="abgeschlossen" ${s.campaign_status === 'abgeschlossen' ? 'selected' : ''}>abgeschlossen</option>
        </select></div>
<div class="field narrow" style="margin:0"><label>Spielform</label><select class="s-play-mode">
          <option value="">–</option>
          ${Object.entries(PLAY_MODE_LABEL).map(([v, l]) => `<option value="${v}"${s.play_mode === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label>Rolle</label><select class="s-role">
          <option value="">–</option>
          <option value="spielleiter" ${s.role === 'spielleiter' ? 'selected' : ''}>Spielleiter:in</option>
          <option value="spieler" ${s.role === 'spieler' ? 'selected' : ''}>Spieler:in</option>
        </select></div>
        <div class="field" style="margin:0"><label>Aushang (Link, pro Kampagne)</label><input type="url" class="s-campaign-announcement-url" value="${esc(s.campaign_announcement_url || '')}" placeholder="https://drive.google.com/…"></div>
      </div>
      <div class="field" style="margin:0 0 var(--space-3)"><label>Notiz</label><textarea class="s-note" rows="2" style="resize:vertical;min-height:2.4rem">${esc(s.note || '')}</textarea></div>
      <div class="session-row">
        <div class="field wide" style="margin:0"><label>Zusammenfassung (Link)</label><input type="url" class="s-summary-url" value="${esc(s.summary_url || '')}" placeholder="https://drive.google.com/…"></div>
        <button type="button" class="btn btn-sm btn-danger" title="Spielabend entfernen">Entfernen</button>
      </div>
    </div>`);
    row.querySelector('.btn-danger').addEventListener('click', () => { row.remove(); sessionRows.splice(sessionRows.indexOf(row), 1); });
    sessionRows.push(row);
    sessionBox.appendChild(row);
  }
  if (!sessionBox.querySelector('#campaign-names')) {
    sessionBox.parentElement.appendChild(el(`<datalist id="campaign-names">${existingCampaigns.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`));
  }
  (state.play_sessions || []).forEach(addSession);
  s5sessions.wrap.querySelector('#add-session').addEventListener('click', () => addSession());

  // ---- 6. Prüfen & Veröffentlichen
  const s5 = step(6, 'Prüfen & Veröffentlichen', `
    <div class="field"><label for="f-status">Status</label><select id="f-status">
      <option value="draft" ${state.status === 'draft' ? 'selected' : ''}>Entwurf – nicht öffentlich</option>
      <option value="published" ${state.status === 'published' ? 'selected' : ''}>Veröffentlicht – im Katalog sichtbar</option>
      <option value="archived" ${state.status === 'archived' ? 'selected' : ''}>Archiviert – aus dem Katalog genommen</option>
    </select><div class="hint">Einträge werden archiviert, nicht gelöscht.</div></div>
    <div class="field"><label for="f-note">Redaktioneller Hinweis (nicht öffentlich)</label><textarea id="f-note">${esc(state.editorial_note || '')}</textarea></div>
    <div id="form-messages"></div>
    <div class="row-actions">
      <button type="submit" class="btn btn-primary">${id ? 'Änderungen speichern' : 'Eintrag anlegen'}</button>
      ${id ? '<button type="button" class="btn" id="archive-btn">Archivieren</button>' : ''}
      <a class="btn btn-ghost" href="#/admin/liste">Abbrechen</a>
    </div>`, true);
  form.appendChild(s5.wrap);

  // ---- Live-Vorschau
  side.appendChild(el('<h2 style="font-size:var(--text-sm);text-transform:uppercase;letter-spacing:.07em;color:var(--text-faint);font-family:var(--font-body)">Live-Vorschau der Karte</h2>'));
  previewBox = el('<div></div>');
  side.appendChild(previewBox);
  dupBox = el('<div></div>');
  side.appendChild(dupBox);

  function val(sel) { return form.querySelector(sel)?.value ?? ''; }
  function collect() {
    return {
      title: val('#f-title').trim(),
      original_title: val('#f-orig').trim() || null,
      language: val('#f-lang') || 'de',
      edition: val('#f-edition').trim() || null,
      release_year: val('#f-year') || null,
      short_description: val('#f-desc').trim(),
      long_description: val('#f-long').trim() || null,
      usp: [0, 1, 2].map((i) => ({ k: val(`#f-usp-k${i}`).trim(), t: val(`#f-usp-t${i}`).trim() })).filter((u) => u.k || u.t),
      usp_source: val('#f-usp-src').trim() || null,
      system_family: sysAc.value,
      publishers: pubMs.values,
      genre_setting_top: genreTopMs.values, genre_setting: genreMs.values, play_focus: focusMs.values, play_style: styleMs.values, campaign_type: campMs.values, tone_theme_top: toneTopMs.values, tone_theme: toneMs.values,
      crunch: val('#f-crunch') || null,
      narrative: val('#f-narrative') || null,
      fluff: val('#f-fluff') || null,
      // Werte ohne Formularfeld (z. B. die nicht mehr abgefragte Welt-Fremdheit) bleiben erhalten.
      wahlomat_profile: { ...(state.wahlomat_profile || {}), ...Object.fromEntries(WAHLOMAT_FIELDS.map(([key]) => [key, val(`#f-wo-${key}`) || null])) },
      wahlomat_notes: { ...(state.wahlomat_notes || {}), ...Object.fromEntries(WAHLOMAT_FIELDS.map(([key]) => [key, (form.querySelector(`#f-won-${key}`)?.value || '').trim()])) },
      status: val('#f-status') || state.status || 'draft',
      editorial_note: val('#f-note').trim() || null,
      products: productRows.map((r) => ({
        title: r.querySelector('.p-title').value.trim(),
        product_type: r.querySelector('.p-type').value,
        binding: r.querySelector('.p-binding').value || null,
        edition: r.querySelector('.p-edition').value.trim() || null,
        language: r.querySelector('.p-lang').value || null,
        isbn: r.querySelector('.p-isbn').value.trim() || null,
        no_isbn: r.querySelector('.p-noisbn').checked,
      })).filter((p) => p.title),
      play_sessions: sessionRows.map((r) => ({
        played_on: r.querySelector('.s-date').value || null,
        participants: r.querySelector('.s-participants').value.trim() || null,
        campaign: r.querySelector('.s-campaign').value.trim() || null,
        campaign_status: r.querySelector('.s-campaign-status').value || null,
        campaign_kind: r.querySelector('.s-campaign-kind').value || null,
        campaign_announcement_url: r.querySelector('.s-campaign-announcement-url').value.trim() || null,
        session_number: r.querySelector('.s-session-number').value || null,
        role: r.querySelector('.s-role').value || null,
        play_mode: r.querySelector('.s-play-mode').value || null,
        note: r.querySelector('.s-note').value.trim() || null,
        summary_url: r.querySelector('.s-summary-url').value.trim() || null,
      })).filter((s) => s.played_on),
    };
  }

  function updatePreview() {
    if (!previewBox) return;
    const d = collect();
    previewBox.innerHTML = '';
    previewBox.appendChild(gameCard({
      slug: state.slug || '', title: d.title || 'Ohne Titel', language_code: d.language,
      system_family: d.system_family || 'Systemfamilie offen',
      short_description: d.short_description || 'Noch keine Kurzbeschreibung.',
      genre_setting_top: d.genre_setting_top, genre_setting: d.genre_setting, play_focus: d.play_focus, campaign_type: d.campaign_type, tone_theme_top: d.tone_theme_top, tone_theme: d.tone_theme,
      crunch: d.crunch ? Number(d.crunch) : null, narrative: d.narrative ? Number(d.narrative) : null,
      fluff: d.fluff ? Number(d.fluff) : null, primary_publisher: d.publishers[0] || null,
      product_count: d.products.length, session_count: d.play_sessions.length, status: d.status,
      cover: toCardCover(cover),
    }, { showStatus: true }));
  }
  form.querySelectorAll('input,select,textarea').forEach((i) => i.addEventListener('input', updatePreview));
  [sysAc.input].forEach((i) => i.addEventListener('input', updatePreview));
  form.addEventListener('click', () => setTimeout(updatePreview, 0));
  updatePreview();

  // Dublettenwarnung vor dem Speichern
  let dupTimer;
  const checkDupes = async () => {
    const d = collect();
    if (!dupBox) return;
    if (!d.title) { dupBox.innerHTML = ''; return; }
    try {
      const r = await api(`/api/admin/duplicates?title=${encodeURIComponent(d.title)}&language=${d.language}&edition=${encodeURIComponent(d.edition || '')}${id ? `&excludeId=${id}` : ''}`);
      dupBox.innerHTML = '';
      if (r.duplicates.length) {
        dupBox.appendChild(el(`<div class="warn-box"><strong>Mögliche Dublette:</strong><ul style="margin:.4rem 0 0;padding-left:1.1rem">
          ${r.duplicates.map((x) => `<li>${esc(x.title)}${x.edition ? ' (' + esc(x.edition) + ')' : ''} · ${x.language_code.toUpperCase()} ${x.exact ? '– identischer Titel!' : `– ${Math.round(x.sim * 100)} % Ähnlichkeit`}</li>`).join('')}
        </ul></div>`));
      }
    } catch { /* Hinweis ist optional */ }
  };
  form.querySelector('#f-title').addEventListener('input', () => { clearTimeout(dupTimer); dupTimer = setTimeout(checkDupes, 400); });
  checkDupes();

  if (id) {
    s5.wrap.querySelector('#archive-btn').addEventListener('click', async () => {
      if (!window.confirm('Diesen Eintrag archivieren? Er bleibt erhalten, ist aber nicht mehr öffentlich sichtbar.')) return;
      try { await api(`/api/games/${id}/status`, { method: 'PATCH', body: { status: 'archived' } }); toast('Eintrag archiviert.'); location.hash = '#/admin/liste'; }
      catch (e) { toast(e.message, 'err'); }
    });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = form.querySelector('#form-messages');
    msg.innerHTML = '';
    form.querySelectorAll('.field').forEach((f) => { f.classList.remove('invalid'); f.querySelector('.error')?.remove(); });
    const payload = collect();
    const submit = async (confirmDuplicate = false) => {
      try {
        const r = await api(id ? `/api/games/${id}` : '/api/games', { method: id ? 'PATCH' : 'POST', body: { ...payload, confirmDuplicate } });
        toast(id ? 'Änderungen gespeichert.' : 'Eintrag angelegt.');
        master = null;
        location.hash = '#/admin/liste';
        return r;
      } catch (err) {
        if (err.status === 409 && err.data?.duplicates && !err.data.blocking) {
          const list = err.data.duplicates.map((x) => `${x.title} (${x.language_code.toUpperCase()})`).join(', ');
          if (window.confirm(`${err.message}\n\nÄhnliche Einträge: ${list}\n\nTrotzdem speichern?`)) return submit(true);
          return null;
        }
        msg.appendChild(el(`<div class="error-box"><strong>${esc(err.message)}</strong>
          ${err.data?.errors ? `<ul style="margin:.4rem 0 0;padding-left:1.1rem">${err.data.errors.map((x) => `<li>${esc(x.message)}</li>`).join('')}</ul>` : ''}
          ${err.data?.duplicates ? `<ul style="margin:.4rem 0 0;padding-left:1.1rem">${err.data.duplicates.map((x) => `<li>${esc(x.title)} (${x.language_code.toUpperCase()})</li>`).join('')}</ul>` : ''}
        </div>`));
        (err.data?.errors || []).forEach((x) => {
          const node = form.querySelector('#f-' + ({ short_description: 'desc', system_family: null, publishers: null, genre_setting: null }[x.field] ?? x.field));
          node?.closest('.field')?.classList.add('invalid');
        });
        msg.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return null;
      }
    };
    await submit(false);
  });
}

function step(n, title, innerHtml, open = false) {
  const wrap = el(`<details class="step" ${open || n === 1 ? 'open' : ''}>
    <summary><span class="step-num">${n}</span>${esc(title)}</summary>
    <div class="step-body">${innerHtml}</div>
  </details>`);
  return { wrap };
}
function fieldWrap(label, node, hint = '') {
  const f = el(`<div class="field"><label>${esc(label)}</label></div>`);
  f.appendChild(node);
  if (hint) f.appendChild(el(`<div class="hint">${esc(hint)}</div>`));
  return f;
}

// -------------------------------------------------------- Import / Export
export function renderImport(root) {
  const body = mount(root, 'import', 'Import & Export', 'CSV oder JSON einlesen – erst Vorschau, dann Übernahme. Export der Einträge zum Weiterverarbeiten.');
  body.appendChild(el(`<section class="section">
    <h2>Export</h2>
    <div class="panel">
      <p class="muted">Alle Einträge mit Skalen, Verlagen, Tags und Produkten – zum Weiterverarbeiten, z. B. in Excel. Spielabende, Cover und Protokoll sind nicht enthalten.</p>
      <div class="row-actions">
        <button type="button" class="btn btn-sm btn-primary" id="dl-json">JSON herunterladen</button>
        <button type="button" class="btn btn-sm" id="dl-csv">CSV herunterladen (Altformat + Spalte „fluff“)</button>
      </div>
      <p class="faint" style="font-size:var(--text-xs);margin-top:var(--space-3)">JSON lässt sich hier wieder importieren, CSV eignet sich für Excel. Das vollständige Backup aller Daten läuft automatisch jeden Sonntag verschlüsselt über GitHub (Anleitung: docs/BACKUP.md).</p>
    </div>
  </section>`));

  const dl = async (kind) => {
    try {
      const res = await api(`/api/admin/export.${kind}`, { raw: true });
      if (!res.ok) throw new Error('Export nicht möglich – bitte neu anmelden.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url; a.download = `rpg-katalog-${stamp}.${kind}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Export erstellt.');
    } catch (e) { toast(e.message, 'err'); }
  };
  const trimSec = el(`<section class="section">
    <h2>Cover-Ränder zuschneiden</h2>
    <div class="panel">
      <p class="muted">Schneidet bei allen gespeicherten Covern breite einfarbige Ränder ab (z. B. Buchfoto auf weißer Fläche). Neue Cover werden beim Speichern automatisch so bearbeitet; mehrfaches Ausführen schadet nicht.</p>
      <div class="row-actions"><button type="button" class="btn btn-sm" id="trim-covers">Cover jetzt zuschneiden</button></div>
    </div>
  </section>`);
  body.appendChild(trimSec);
  trimSec.querySelector('#trim-covers').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const r = await api('/api/admin/covers/trim', { method: 'POST' });
      toast(`${r.trimmed} von ${r.checked} Covern zugeschnitten.`);
    } catch (err) { toast(err.message, 'err'); }
    e.target.disabled = false;
  });

  body.querySelector('#dl-json').addEventListener('click', () => dl('json'));
  body.querySelector('#dl-csv').addEventListener('click', () => dl('csv'));

  const sec = el(`<section class="section"><h2>Import</h2>
    <div class="dropzone" id="drop">
      <p><strong>Datei hierher ziehen</strong> oder auswählen – CSV (Semikolon) oder JSON.</p>
      <input type="file" id="file" accept=".csv,.json,text/csv,application/json" style="max-width:320px;margin-inline:auto">
    </div>
    <div id="import-result"></div>
  </section>`);
  body.appendChild(sec);
  const drop = sec.querySelector('#drop');
  const result = sec.querySelector('#import-result');

  const handle = async (file) => {
    if (!file) return;
    const content = await file.text();
    const format = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';
    result.innerHTML = '<div class="skeleton" style="height:120px"></div>';
    try {
      const r = await api('/api/admin/import', { method: 'POST', body: { filename: file.name, format, content } });
      showPreview(result, r);
    } catch (e) {
      result.innerHTML = '';
      result.appendChild(el(`<div class="error-box">${esc(e.message)}</div>`));
    }
  };
  sec.querySelector('#file').addEventListener('change', (e) => handle(e.target.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('hover'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('hover'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('hover'); handle(e.dataTransfer.files[0]); });

  api('/api/admin/dashboard').then((d) => {
    if (!d.imports.length) return;
    const sec2 = el(`<section class="section"><h2>Bisherige Importläufe</h2><div class="panel scroll-x" style="padding:0">
      <table><thead><tr><th>Datei</th><th>Format</th><th>Start</th><th>Zeilen</th><th>OK</th><th>Fehler</th><th>Status</th></tr></thead>
      <tbody>${d.imports.map((i) => `<tr><td>${esc(i.source_name)}</td><td>${esc(i.source_format)}</td><td class="muted">${fmtDate(i.started_at)}</td>
        <td>${i.rows_total}</td><td>${i.rows_ok}</td><td>${i.rows_failed}</td>
        <td>${i.committed ? '<span class="badge badge-status published">übernommen</span>' : '<span class="badge badge-status draft">nur Vorschau</span>'}</td></tr>`).join('')}</tbody></table>
    </div></section>`);
    body.appendChild(sec2);
  }).catch(() => {});
}

function showPreview(container, r) {
  container.innerHTML = '';
  const errors = r.issues.filter((i) => i.severity === 'error');
  const warnings = r.issues.filter((i) => i.severity === 'warning');
  const infos = r.issues.filter((i) => i.severity === 'info');
  container.appendChild(el(`<div class="${errors.length ? 'error-box' : 'help-box'}" style="margin-top:var(--space-4)">
    <strong>Vorschau für „${esc(r.filename)}“:</strong> ${r.rowsTotal} Zeilen gelesen, ${r.rowsOk} übernehmbar,
    ${r.rowsFailed} mit blockierenden Fehlern · ${errors.length} Fehler, ${warnings.length} Warnungen, ${infos.length} Hinweise.
    ${errors.length ? ' Zeilen mit Fehlern werden nicht übernommen.' : ''}
  </div>`));

  if (r.issues.length) {
    const tbl = el(`<div class="panel scroll-x" style="padding:0;margin-bottom:var(--space-4)">
      <table><thead><tr><th>Zeile</th><th>Schwere</th><th>Feld</th><th>Wert</th><th>Hinweis</th></tr></thead>
      <tbody>${[...errors, ...warnings, ...infos].slice(0, 120).map((i) => `<tr>
        <td>${i.row_number ?? '–'}</td><td><span class="sev ${i.severity}">${i.severity === 'error' ? 'Fehler' : i.severity === 'warning' ? 'Warnung' : 'Hinweis'}</span></td>
        <td class="muted">${esc(i.field || '–')}</td><td class="muted">${esc((i.value || '').slice(0, 40))}</td><td>${esc(i.message)}</td></tr>`).join('')}</tbody></table></div>`);
    container.appendChild(tbl);
  }

  const tbl2 = el(`<div class="panel scroll-x" style="padding:0"><table>
    <thead><tr><th>Zeile</th><th>Aktion</th><th>Titel</th><th>Sprache</th><th>System</th><th>C</th><th>N</th><th>F</th><th>Produkte</th></tr></thead>
    <tbody>${r.preview.map((p) => `<tr><td>${p.rowNumber}</td>
      <td>${p.mode === 'insert' ? '<span class="badge badge-status published">neu</span>' : '<span class="badge badge-status draft">aktualisiert</span>'}</td>
      <td>${esc(p.title)}</td><td>${esc(p.language.toUpperCase())}</td><td class="muted">${esc(p.system_family)}</td>
      <td>${fmtScale(p.crunch)}</td><td>${fmtScale(p.narrative)}</td><td>${fmtScale(p.fluff)}</td><td>${p.products}</td></tr>`).join('')}</tbody></table></div>`);
  container.appendChild(tbl2);

  const actions = el(`<div class="row-actions" style="margin-top:var(--space-4)">
    <button type="button" class="btn btn-primary" id="commit">${r.rowsOk} Zeilen jetzt übernehmen</button>
    <button type="button" class="btn btn-ghost" id="cancel">Verwerfen</button>
  </div>`);
  actions.querySelector('#cancel').addEventListener('click', () => { container.innerHTML = '<p class="muted">Import verworfen. Es wurde nichts geändert.</p>'; });
  actions.querySelector('#commit').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Übernehme …';
    try {
      const out = await api(`/api/admin/import/${r.runId}/commit`, { method: 'POST', body: {} });
      container.innerHTML = '';
      container.appendChild(el(`<div class="help-box"><strong>Import übernommen.</strong> ${out.inserted} neu angelegt, ${out.updated} aktualisiert.
        <a href="#/admin">Zur Übersicht</a></div>`));
      toast('Import übernommen.');
    } catch (err) {
      toast(err.message, 'err');
      e.target.disabled = false;
      e.target.textContent = 'Erneut versuchen';
    }
  });
  if (r.rowsOk === 0) actions.querySelector('#commit').disabled = true;
  container.appendChild(actions);
}

// ------------------------------------------------------- Wahlomat-Gruppen
export async function renderWahlomatGroups(root) {
  const body = mount(root, 'gruppen', 'Wahlomat-Gruppen', 'Alle Gruppen und Einzelergebnisse aus dem Wahlomat – auch ohne Gruppenlink. „Ansehen“ öffnet das Ergebnis, ohne dass du dich eintragen musst.');
  body.innerHTML = '<div class="skeleton" style="height:160px"></div>';
  const [{ groups }, { results }] = await Promise.all([api('/api/admin/wahlomat-groups'), api('/api/admin/wahlomat-results')]);
  body.innerHTML = '';
  const fmtDay = (v) => new Date(v).toLocaleDateString('de-DE');
  const dupNames = new Set(groups.map((g) => g.name).filter((n, i, a) => a.indexOf(n) !== i));
  const groupLabel = (g) => `${g.name}${dupNames.has(g.name) ? ` (erstellt ${fmtDay(g.created_at)}, ${g.members.length === 1 ? '1 Person' : `${g.members.length} Personen`})` : ''}`;

  // Ergebnisse ohne Gruppe: ansehen, einer Gruppe zuweisen oder löschen.
  const resSec = el(`<section class="section"><h2>Ergebnisse ohne Gruppe (${results.length})</h2>
    ${results.length ? `<p class="muted" style="font-size:var(--text-sm)">Wer den Wahlomat allein ausfüllt, landet hier. „Zuweisen“ übernimmt die Antworten als neuen Eintrag in die gewählte Gruppe und nimmt sie aus dieser Liste.</p>
    <div class="panel scroll-x" style="padding:0"><table>
      <thead><tr><th>Name</th><th>Ausgefüllt</th><th>Gruppe zuweisen</th><th></th></tr></thead>
      <tbody>${results.map((r) => `<tr data-id="${esc(r.id)}">
        <td><strong>${esc(r.name)}</strong></td>
        <td class="muted" style="white-space:nowrap">${fmtDay(r.updated_at)}</td>
        <td>${groups.length ? `<div style="display:flex;gap:var(--space-2);align-items:center"><select class="res-group" style="width:auto;max-width:18rem" aria-label="Gruppe für ${esc(r.name)}">${groups.map((g) => `<option value="${esc(g.id)}">${esc(groupLabel(g))}</option>`).join('')}</select>
          <button type="button" class="btn btn-sm btn-primary" data-act="assign">Zuweisen</button></div>` : '<span class="faint">noch keine Gruppe</span>'}</td>
        <td style="white-space:nowrap"><a class="btn btn-sm" href="#/wahlomat?p=${encodeURIComponent(r.answers)}">Ansehen</a>
          <button type="button" class="btn btn-sm btn-danger" data-act="del">Löschen</button></td>
      </tr>`).join('')}</tbody></table></div>` : '<p class="muted">Keine – alle Ergebnisse sind in Gruppen oder es hat noch niemand allein ausgefüllt.</p>'}
  </section>`);
  resSec.querySelectorAll('tr[data-id]').forEach((tr) => {
    const id = tr.dataset.id;
    const name = tr.querySelector('strong').textContent;
    tr.querySelector('[data-act=assign]')?.addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      const groupId = tr.querySelector('.res-group').value;
      try {
        await api(`/api/admin/wahlomat-results/${encodeURIComponent(id)}/assign`, { method: 'POST', body: { groupId } });
        toast(`${name} zugewiesen.`); renderWahlomatGroups(root);
      } catch (e) {
        // Name schon vergeben: anderen Namen erfragen.
        if (e.status === 409 && /gibt es in dieser Gruppe schon/.test(e.message)) {
          const other = window.prompt(`${e.message} Unter welchem Namen soll der Eintrag in die Gruppe?`, `${name} 2`);
          if (other && other.trim()) {
            try { await api(`/api/admin/wahlomat-results/${encodeURIComponent(id)}/assign`, { method: 'POST', body: { groupId, name: other.trim() } }); toast(`${other.trim()} zugewiesen.`); renderWahlomatGroups(root); return; } catch (e2) { toast(e2.message, 'err'); }
          }
        } else toast(e.message, 'err');
        ev.target.disabled = false;
      }
    });
    tr.querySelector('[data-act=del]').addEventListener('click', async (ev) => {
      if (!window.confirm(`Ergebnis von „${name}“ endgültig löschen?`)) return;
      ev.target.disabled = true;
      try { await api(`/api/admin/wahlomat-results/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('Ergebnis gelöscht.'); renderWahlomatGroups(root); } catch (e) { toast(e.message, 'err'); ev.target.disabled = false; }
    });
  });
  body.appendChild(resSec);

  if (!groups.length) { body.appendChild(el('<section class="section"><h2>Gruppen</h2><p class="muted">Noch keine Gruppen angelegt.</p></section>')); return; }
  const sec = el(`<section class="section"><h2>Gruppen (${groups.length})</h2><div class="panel scroll-x" style="padding:0"><table>
    <thead><tr><th>Gruppe</th><th>Dabei</th><th>Erstellt</th><th>Zuletzt aktiv</th><th></th></tr></thead>
    <tbody>${groups.map((g) => {
      const path = `#/wahlomat/gruppe/${encodeURIComponent(g.id)}`;
      return `<tr>
        <td><strong>${esc(g.name)}</strong></td>
        <td>${g.members.length ? `${g.members.length}: ${esc(g.members.join(', '))}` : '<span class="faint">noch niemand</span>'}</td>
        <td class="muted" style="white-space:nowrap">${fmtDay(g.created_at)}</td>
        <td class="muted" style="white-space:nowrap" title="Ohne Aktivität wird die Gruppe am ${fmtDay(g.expires_at)} gelöscht.">${fmtDay(g.updated_at)}</td>
        <td style="white-space:nowrap"><a class="btn btn-sm btn-primary" href="${path}?ansehen=1">Ansehen</a>
          <button type="button" class="btn btn-sm" data-copy="${esc(location.origin + '/' + path.slice(2))}" title="Zum Mitmachen: öffnet den Fragebogen">Einladung kopieren</button>
          <button type="button" class="btn btn-sm" data-copy="${esc(location.origin + '/' + path.slice(2) + '?ansehen=1')}" title="Zum Anschauen: öffnet direkt das Gruppenergebnis">Ergebnislink kopieren</button>
          <button type="button" class="btn btn-sm btn-danger" data-del="${esc(g.id)}" data-name="${esc(g.name)}" data-count="${g.members.length}" title="Gruppe mit allen Antworten löschen">Löschen</button></td>
      </tr>`;
    }).join('')}</tbody></table></div>
    <p class="faint" style="font-size:var(--text-xs);margin-top:var(--space-2)">Gruppen ohne Aktivität werden nach einem Jahr gelöscht. „Einladung kopieren“ führt in den Fragebogen (zum Mitmachen), „Ergebnislink kopieren“ direkt zum Gruppenergebnis (zum Anschauen, ohne sich einzutragen).</p>
  </section>`);
  // Eintrag in eine andere Gruppe verschieben (z. B. bei versehentlich doppelt angelegter Gruppe).
  const entries = groups.flatMap((g) => g.members.map((name, i) => ({ id: g.member_ids[i], name, group: g })));
  if (entries.length && groups.length > 1) {
    const label = groupLabel;
    const move = el(`<section class="section"><h2>Eintrag verschieben</h2>
      <p class="muted" style="font-size:var(--text-sm)">Hat jemand versehentlich eine eigene Gruppe angelegt, lässt sich der Eintrag hier in die richtige Gruppe verschieben. Die leere Gruppe danach einfach löschen.</p>
      <div class="panel" style="display:flex;gap:var(--space-2);flex-wrap:wrap;align-items:end">
        <div class="field" style="margin:0"><label for="mv-member">Person</label><select id="mv-member">${entries.map((e) => `<option value="${e.id}" data-group="${esc(e.group.id)}">${esc(e.name)} – aus „${esc(label(e.group))}“</option>`).join('')}</select></div>
        <div class="field" style="margin:0"><label for="mv-target">in Gruppe</label><select id="mv-target">${groups.map((g) => `<option value="${esc(g.id)}">${esc(label(g))}</option>`).join('')}</select></div>
        <button type="button" class="btn btn-sm btn-primary" id="mv-go">Verschieben</button>
      </div></section>`);
    const memberSel = move.querySelector('#mv-member');
    const targetSel = move.querySelector('#mv-target');
    // Zielgruppe: standardmäßig eine andere als die eigene.
    const syncTarget = () => { const from = memberSel.selectedOptions[0]?.dataset.group; if (targetSel.value === from) targetSel.value = [...targetSel.options].find((o) => o.value !== from)?.value || targetSel.value; };
    memberSel.addEventListener('change', syncTarget); syncTarget();
    move.querySelector('#mv-go').addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try {
        await api(`/api/admin/wahlomat-members/${memberSel.value}/move`, { method: 'POST', body: { groupId: targetSel.value } });
        toast('Eintrag verschoben.');
        renderWahlomatGroups(root);
      } catch (e) { toast(e.message, 'err'); ev.target.disabled = false; }
    });
    body.appendChild(move);
  }
  sec.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Link kopiert.'); } catch { window.prompt('Link kopieren:', b.dataset.copy); }
  }));
  sec.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const n = Number(b.dataset.count);
    if (!window.confirm(`Gruppe „${b.dataset.name}“ ${n ? `mit ${n === 1 ? '1 Eintrag' : `${n} Einträgen`} ` : ''}endgültig löschen? Der Gruppenlink funktioniert danach nicht mehr.`)) return;
    b.disabled = true;
    try { await api(`/api/admin/wahlomat-groups/${encodeURIComponent(b.dataset.del)}`, { method: 'DELETE' }); toast('Gruppe gelöscht.'); renderWahlomatGroups(root); } catch (e) { toast(e.message, 'err'); b.disabled = false; }
  }));
  body.appendChild(sec);
}

// ------------------------------------------------------------ Stammdaten
export async function renderMasterData(root) {
  const body = mount(root, 'stammdaten', 'Stammdaten', 'Verlage, Systemfamilien, Schlagworte und Produkttypen. Löschen ist nur möglich, wenn nichts darauf verweist.');
  body.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  const md = await loadMaster(true);
  body.innerHTML = '';
  const groups = [
    ['publishers', 'Verlage', md.publishers, null],
    ['system-families', 'Systemfamilien', md.systemFamilies, null],
    ['product-types', 'Produkttypen', md.productTypes, null],
    ['tags', 'Top Genre / Setting', md.tags.filter((t) => t.kind === 'genre_setting_top'), 'genre_setting_top'],
    ['tags', 'Sub Genre / Setting', md.tags.filter((t) => t.kind === 'genre_setting'), 'genre_setting'],
    ['tags', 'Top Tone / Themen', md.tags.filter((t) => t.kind === 'tone_theme_top'), 'tone_theme_top'],
    ['tags', 'Sub Tone / Themen', md.tags.filter((t) => t.kind === 'tone_theme'), 'tone_theme'],
    ['tags', 'Spielfokus', md.tags.filter((t) => t.kind === 'play_focus'), 'play_focus'],
    ['tags', 'Spielweise', md.tags.filter((t) => t.kind === 'play_style'), 'play_style'],
    ['tags', 'Kampagnenart', md.tags.filter((t) => t.kind === 'campaign_type'), 'campaign_type'],
  ];
  for (const [kind, label, items, tagKind] of groups) {
    const sec = el(`<section class="section"><h2>${esc(label)} (${items.length})</h2>
      <div class="panel" style="padding:0">
        <div style="padding:var(--space-4);border-bottom:1px solid var(--border);display:flex;gap:var(--space-2);flex-wrap:wrap">
          <input type="text" placeholder="Neuen Wert anlegen …" style="max-width:280px">
          <button type="button" class="btn btn-sm">Anlegen</button>
        </div>
        <div class="scroll-x"><table><thead><tr><th>Name</th>${kind === 'publishers' ? '<th>Webseite</th>' : ''}${kind === 'tags' ? '<th>Erklärung</th>' : ''}<th>Verwendet</th><th></th></tr></thead><tbody></tbody></table></div>
      </div></section>`);
    const tb = sec.querySelector('tbody');
    items.forEach((it) => {
      const site = kind === 'publishers'
        ? `<td>${/^https?:\/\//.test(it.website || '') ? `<a href="${esc(it.website)}" target="_blank" rel="noopener">${esc(it.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` : '<span class="faint">–</span>'}</td>`
        : '';
      const desc = kind === 'tags' ? `<td class="tag-desc">${it.description ? esc(it.description) : '<span class="faint">–</span>'}</td>` : '';
      const tr = el(`<tr><td>${esc(it.name)}</td>${site}${desc}<td class="muted">${it.usage_count}×</td>
        <td class="row-actions">${kind === 'publishers' ? '<button type="button" class="btn btn-sm" data-act="website">Webseite</button> ' : ''}${kind === 'tags' ? '<button type="button" class="btn btn-sm" data-act="describe">Erklärung</button> ' : ''}<button type="button" class="btn btn-sm" data-act="rename">Umbenennen</button>
        <button type="button" class="btn btn-sm btn-danger" data-act="del" ${it.usage_count > 0 ? 'disabled title="Wird noch verwendet"' : ''}>Löschen</button></td></tr>`);
      tr.querySelector('[data-act=rename]').addEventListener('click', async () => {
        const name = window.prompt(`Neuen Namen für „${it.name}“ eingeben:`, it.name);
        if (!name || name === it.name) return;
        try { await api(`/api/admin/master-data/${kind}/${it.id}`, { method: 'PATCH', body: { name } }); toast('Umbenannt.'); renderMasterData(root); }
        catch (e) { toast(e.message, 'err'); }
      });
      tr.querySelector('[data-act=describe]')?.addEventListener('click', async () => {
        const text = window.prompt(`Kurzerklärung für „${it.name}“ (ein Satz, öffentlich sichtbar; leer lassen zum Entfernen):`, it.description || '');
        if (text === null || text.trim() === (it.description || '')) return;
        try {
          await api(`/api/admin/master-data/${kind}/${it.id}`, { method: 'PATCH', body: { description: text } });
          toast(text.trim() ? 'Erklärung gespeichert.' : 'Erklärung entfernt.'); renderMasterData(root);
        } catch (e) { toast(e.message, 'err'); }
      });
      tr.querySelector('[data-act=website]')?.addEventListener('click', async () => {
        const website = window.prompt(`Webseite von „${it.name}“ (leer lassen zum Entfernen):`, it.website || 'https://');
        if (website === null || website.trim() === (it.website || '') || (!it.website && website.trim() === 'https://')) return;
        try {
          await api(`/api/admin/master-data/${kind}/${it.id}`, { method: 'PATCH', body: { website: website.trim() === 'https://' ? '' : website } });
          toast(website.trim() && website.trim() !== 'https://' ? 'Webseite gespeichert.' : 'Webseite entfernt.'); renderMasterData(root);
        } catch (e) { toast(e.message, 'err'); }
      });
      tr.querySelector('[data-act=del]').addEventListener('click', async () => {
        if (!window.confirm(`„${it.name}“ wirklich löschen?`)) return;
        try { await api(`/api/admin/master-data/${kind}/${it.id}`, { method: 'DELETE' }); toast('Gelöscht.'); renderMasterData(root); }
        catch (e) { toast(e.message, 'err'); }
      });
      tb.appendChild(tr);
    });
    if (!items.length) tb.appendChild(el(`<tr><td colspan="${kind === 'publishers' ? 4 : 3}" class="muted">Noch keine Werte.</td></tr>`));
    const input = sec.querySelector('input');
    sec.querySelector('.btn').addEventListener('click', async () => {
      const name = input.value.trim();
      if (name.length < 2) { toast('Bitte mindestens 2 Zeichen eingeben.', 'err'); return; }
      try {
        await api(`/api/admin/master-data/${kind}`, { method: 'POST', body: { name, tagKind } });
        toast('Angelegt.'); renderMasterData(root);
      } catch (e) { toast(e.message, 'err'); }
    });
    body.appendChild(sec);
  }
}

// ----------------------------------------------------------- Spielabende
export async function renderPlaySessions(root) {
  const body = mount(root, 'spielabende', 'Spielabende',
    'Gespielte und geplante Runden – auch zu Systemen außerhalb des Katalogs. Ein Datum in der Zukunft gilt als geplant. Vornamen der Mitspieler:innen sind öffentlich sichtbar, Notizen nur hier im Adminbereich.');
  body.innerHTML = '<div class="skeleton" style="height:260px"></div>';
  const [{ sessions }, { games }] = await Promise.all([
    api('/api/admin/play-sessions'),
    api('/api/admin/games-lookup'),
  ]);
  body.innerHTML = '';

  const titleToGame = new Map(games.map((g) => [g.title.toLowerCase(), g]));

  const formSection = el(`<section class="section">
    <h2>Neuer Spielabend</h2>
    <form id="ps-form">
      <div class="session-row">
        <div class="field narrow" style="margin:0"><label for="ps-date">Datum *</label><input type="date" id="ps-date" required></div>
        <div class="field" id="ps-game-field" style="margin:0"><label for="ps-game">Spiel (Katalog-Titel oder frei)</label></div>
        <div class="field" style="margin:0"><label for="ps-participants">Mitspieler:innen</label><input type="text" id="ps-participants"></div>
        <div class="field" style="margin:0"><label for="ps-campaign">Kampagne</label><input type="text" id="ps-campaign" list="ps-campaign-names"></div>
        <div class="field narrow" style="margin:0"><label for="ps-session-number">Session-Nr.</label><input type="number" min="0" title="0 = Session Zero" id="ps-session-number"></div>
        <div class="field narrow" style="margin:0"><label for="ps-campaign-kind">Kampagnenart</label><select id="ps-campaign-kind">
          <option value="">–</option>
          ${Object.entries(CAMPAIGN_KIND_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label for="ps-campaign-status">Kampagnenstatus</label><select id="ps-campaign-status">
          <option value="">–</option>
          <option value="geplant">geplant</option>
          <option value="laufend">laufend</option>
          <option value="abgeschlossen">abgeschlossen</option>
        </select></div>
<div class="field narrow" style="margin:0"><label for="ps-play-mode">Spielform</label><select id="ps-play-mode">
          <option value="">–</option>
          ${Object.entries(PLAY_MODE_LABEL).map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label for="ps-role">Rolle</label><select id="ps-role">
          <option value="">–</option>
          <option value="spielleiter">Spielleiter:in</option>
          <option value="spieler">Spieler:in</option>
        </select></div>
        <div class="field" style="margin:0"><label for="ps-campaign-announcement-url">Aushang (Link, pro Kampagne)</label><input type="url" id="ps-campaign-announcement-url" placeholder="https://drive.google.com/…"></div>
      </div>
      <div class="field" style="margin:0 0 var(--space-3)"><label for="ps-note">Notiz</label><textarea id="ps-note" rows="2" style="resize:vertical;min-height:2.4rem"></textarea></div>
      <div class="session-row">
        <div class="field wide" style="margin:0"><label for="ps-summary-url">Zusammenfassung (Link)</label><input type="url" id="ps-summary-url" placeholder="https://drive.google.com/…"></div>
        <button type="submit" class="btn btn-primary">Hinzufügen</button>
      </div>
    </form>
    <datalist id="ps-campaign-names"></datalist>
    <div id="ps-form-msg"></div>
  </section>`);
  const gameAc = autocomplete({ options: games.map((g) => g.title), placeholder: 'Titel tippen …', id: 'ps-game' });
  formSection.querySelector('#ps-game-field').appendChild(gameAc.wrap);
  body.appendChild(formSection);

  const listSection = el(`<section class="section"><div class="section-head-row"><h2>Bisherige Einträge (<span id="ps-count">${sessions.length}</span>)</h2>
    <button type="button" class="btn btn-sm" id="ps-export">Als CSV exportieren</button></div>
    <div id="ps-filter-banner"></div>
    <div class="scroll-x"><table>
      <thead><tr>${[['played_on', 'Datum'], ['game', 'Spiel'], ['campaign', 'Kampagne'], ['participants', 'Mitspieler:innen'], ['play_mode', 'Spielform'], ['role', 'Rolle'], ['note', 'Notiz']]
    .map(([k, l]) => `<th data-sort="${k}"><button type="button" class="sort-btn">${l}<span class="sort-ind" aria-hidden="true"></span></button></th>`).join('')}<th></th></tr></thead>
      <tbody id="ps-rows"></tbody>
    </table></div>
  </section>`);
  body.appendChild(listSection);

  listSection.querySelector('#ps-export').addEventListener('click', async () => {
    try {
      const res = await api('/api/admin/play-sessions.csv', { raw: true });
      if (!res.ok) throw new Error('Export nicht möglich – bitte neu anmelden.');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `rpg-katalog-spielabende-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Export erstellt.');
    } catch (e) { toast(e.message, 'err'); }
  });

  function groupKey(s) { return (s.game_id ?? `x:${s.external_title}`) + '|' + s.campaign; }
  const ROLE_LABEL = { spielleiter: 'Spielleiter:in', spieler: 'Spieler:in' };

  let allSessions = sessions;
  let campaignFilter = null;

  // Spaltensortierung: Klick auf einen Spaltenkopf sortiert, erneuter Klick
  // dreht die Richtung. Standard ist Datum, neueste zuerst. Leere Werte stehen
  // immer unten; bei Gleichstand entscheidet das Datum (neueste zuerst),
  // am selben Tag die höhere Session-Nummer.
  let sort = { key: 'played_on', dir: 'desc' };
  const SORT_VALUE = {
    played_on: (s) => s.played_on,
    game: (s) => s.game_title || s.external_title,
    campaign: (s) => s.campaign,
    participants: (s) => s.participants,
    play_mode: (s) => PLAY_MODE_LABEL[s.play_mode],
    role: (s) => ROLE_LABEL[s.role],
    note: (s) => s.note,
  };
  function sortSessions(list) {
    const get = SORT_VALUE[sort.key];
    const sign = sort.dir === 'asc' ? 1 : -1;
    // Chronologisch aufsteigend: Datum, am selben Tag die Session-Nummer.
    const chrono = (a, b) => a.played_on.localeCompare(b.played_on) || ((a.session_number ?? 0) - (b.session_number ?? 0)) || (a.id - b.id);
    const byDate = (a, b) => chrono(b, a);
    if (sort.key === 'played_on') return [...list].sort((a, b) => sign * chrono(a, b));
    return [...list].sort((a, b) => {
      const va = get(a) || '', vb = get(b) || '';
      if (!va !== !vb) return va ? -1 : 1;
      return sign * String(va).localeCompare(String(vb), 'de', { sensitivity: 'base', numeric: true }) || byDate(a, b);
    });
  }
  listSection.querySelectorAll('th[data-sort]').forEach((th) => {
    th.querySelector('button').addEventListener('click', () => {
      const key = th.dataset.sort;
      sort = sort.key === key ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'played_on' ? 'desc' : 'asc' };
      renderRows();
    });
  });

  function openEditRow(tr, s) {
    const editRow = el(`<tr><td colspan="8">
      <div class="session-row">
        <div class="field narrow" style="margin:0"><label>Datum *</label><input type="date" class="e-date" value="${esc(s.played_on)}" required></div>
        <div class="field" id="e-game-field" style="margin:0"><label>Spiel (Katalog-Titel oder frei)</label></div>
        <div class="field" style="margin:0"><label>Mitspieler:innen</label><input type="text" class="e-participants" value="${esc(s.participants || '')}"></div>
        <div class="field" style="margin:0"><label>Kampagne</label><input type="text" class="e-campaign" list="ps-campaign-names" value="${esc(s.campaign || '')}"></div>
        <div class="field narrow" style="margin:0"><label>Session-Nr.</label><input type="number" min="0" title="0 = Session Zero" class="e-session-number" value="${esc(s.session_number ?? '')}"></div>
        <div class="field narrow" style="margin:0"><label>Kampagnenart</label><select class="e-campaign-kind">
          <option value="">–</option>
          ${Object.entries(CAMPAIGN_KIND_LABEL).map(([v, l]) => `<option value="${v}" ${s.campaign_kind === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label>Kampagnenstatus</label><select class="e-campaign-status">
          <option value="">–</option>
          <option value="geplant" ${s.campaign_status === 'geplant' ? 'selected' : ''}>geplant</option>
          <option value="laufend" ${s.campaign_status === 'laufend' ? 'selected' : ''}>laufend</option>
          <option value="abgeschlossen" ${s.campaign_status === 'abgeschlossen' ? 'selected' : ''}>abgeschlossen</option>
        </select></div>
<div class="field narrow" style="margin:0"><label>Spielform</label><select class="e-play-mode">
          <option value="">–</option>
          ${Object.entries(PLAY_MODE_LABEL).map(([v, l]) => `<option value="${v}"${s.play_mode === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select></div>
        <div class="field narrow" style="margin:0"><label>Rolle</label><select class="e-role">
          <option value="">–</option>
          <option value="spielleiter" ${s.role === 'spielleiter' ? 'selected' : ''}>Spielleiter:in</option>
          <option value="spieler" ${s.role === 'spieler' ? 'selected' : ''}>Spieler:in</option>
        </select></div>
        <div class="field" style="margin:0"><label>Aushang (Link, pro Kampagne)</label><input type="url" class="e-campaign-announcement-url" value="${esc(s.campaign_announcement_url || '')}" placeholder="https://drive.google.com/…"></div>
      </div>
      <div class="field" style="margin:0 0 var(--space-3)"><label>Notiz</label><textarea class="e-note" rows="2" style="resize:vertical;min-height:2.4rem">${esc(s.note || '')}</textarea></div>
      <div class="session-row">
        <div class="field wide" style="margin:0"><label>Zusammenfassung (Link)</label><input type="url" class="e-summary-url" value="${esc(s.summary_url || '')}" placeholder="https://drive.google.com/…"></div>
        <button type="button" class="btn btn-sm btn-primary e-save">Speichern</button>
        <button type="button" class="btn btn-sm e-cancel">Abbrechen</button>
      </div>
      <div class="e-msg"></div>
    </td></tr>`);
    const editGameAc = autocomplete({ value: s.game_title || s.external_title || '', options: games.map((g) => g.title), placeholder: 'Titel tippen …' });
    editRow.querySelector('#e-game-field').appendChild(editGameAc.wrap);
    tr.replaceWith(editRow);

    editRow.querySelector('.e-cancel').addEventListener('click', () => editRow.replaceWith(tr));
    editRow.querySelector('.e-save').addEventListener('click', async () => {
      const msg = editRow.querySelector('.e-msg');
      msg.innerHTML = '';
      const gameText = editGameAc.value;
      if (!gameText) { msg.appendChild(el('<div class="error-box">Bitte ein Spiel oder einen Titel angeben.</div>')); return; }
      const matched = titleToGame.get(gameText.toLowerCase());
      const payload = {
        played_on: editRow.querySelector('.e-date').value,
        participants: editRow.querySelector('.e-participants').value.trim() || null,
        campaign: editRow.querySelector('.e-campaign').value.trim() || null,
        campaign_status: editRow.querySelector('.e-campaign-status').value || null,
        campaign_kind: editRow.querySelector('.e-campaign-kind').value || null,
        campaign_announcement_url: editRow.querySelector('.e-campaign-announcement-url').value.trim() || null,
        session_number: editRow.querySelector('.e-session-number').value || null,
        role: editRow.querySelector('.e-role').value || null,
        play_mode: editRow.querySelector('.e-play-mode').value || null,
        note: editRow.querySelector('.e-note').value.trim() || null,
        summary_url: editRow.querySelector('.e-summary-url').value.trim() || null,
      };
      if (matched) payload.game_id = matched.id; else payload.external_title = gameText;
      try {
        await api(`/api/admin/play-sessions/${s.id}`, { method: 'PATCH', body: payload });
        Object.assign(s, {
          game_id: matched?.id || null, game_slug: matched?.slug || null, game_title: matched?.title || null,
          external_title: matched ? null : gameText,
          played_on: payload.played_on, participants: payload.participants, campaign: payload.campaign,
          campaign_status: payload.campaign_status, campaign_kind: payload.campaign_kind,
          campaign_announcement_url: payload.campaign_announcement_url,
          session_number: payload.session_number === '' || payload.session_number == null ? null : Number(payload.session_number),
          role: payload.role, play_mode: payload.play_mode, note: payload.note, summary_url: payload.summary_url,
        });
        renderRows();
        toast('Gespeichert.');
      } catch (e) { msg.appendChild(el(`<div class="error-box">${esc(e.message)}</div>`)); }
    });
  }

  function renderRows() {
    const tb = listSection.querySelector('#ps-rows');
    tb.innerHTML = '';
    listSection.querySelector('#ps-count').textContent = allSessions.length;
    const campaignNames = [...new Set(allSessions.map((s) => s.campaign).filter(Boolean))];
    formSection.querySelector('#ps-campaign-names').innerHTML = campaignNames.map((c) => `<option value="${esc(c)}">`).join('');

    const banner = listSection.querySelector('#ps-filter-banner');
    banner.innerHTML = '';
    if (campaignFilter) {
      const sample = allSessions.find((s) => groupKey(s) === campaignFilter);
      const chip = el(`<p class="muted" style="margin:0 0 var(--space-3)">Gefiltert nach Kampagne „${esc(sample?.campaign || '')}" <button type="button" class="btn btn-sm" id="ps-clear-filter">× Filter aufheben</button></p>`);
      chip.querySelector('#ps-clear-filter').addEventListener('click', () => { campaignFilter = null; renderRows(); });
      banner.appendChild(chip);
    }

    listSection.querySelectorAll('th[data-sort]').forEach((th) => {
      const active = th.dataset.sort === sort.key;
      th.setAttribute('aria-sort', active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
      th.querySelector('.sort-ind').textContent = active ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
    });

    const visible = sortSessions(campaignFilter ? allSessions.filter((s) => groupKey(s) === campaignFilter) : allSessions);
    if (!visible.length) { tb.appendChild(el('<tr><td colspan="8" class="muted">Noch keine Spielabende erfasst.</td></tr>')); return; }
    visible.forEach((s) => {
      const title = s.game_title || s.external_title;
      const titleHtml = s.game_slug
        ? `<a href="#/spiele/${esc(s.game_slug)}" target="_blank" rel="noopener">${esc(title)}</a>`
        : `${esc(title)} <span class="faint" style="font-size:var(--text-xs)">(extern)</span>`;
      const planned = s.played_on > todayIso();
      const tr = el(`<tr${planned ? ' class="is-planned"' : ''}>
        <td>${esc(s.played_on)}${planned ? ' <span class="badge badge-planned">geplant</span>' : ''}</td>
        <td>${titleHtml}</td>
        <td class="campaign-cell">–</td>
        <td>${esc(s.participants || '–')}</td>
        <td>${esc(PLAY_MODE_LABEL[s.play_mode] || '–')}</td>
        <td>${esc(ROLE_LABEL[s.role] || '–')}</td>
        <td>${esc(s.note || '–')}${s.summary_url ? `<br><a href="${esc(s.summary_url)}" target="_blank" rel="noopener" class="tag tag-link">Zusammenfassung ↗</a>` : ''}</td>
        <td class="row-actions">
          <button type="button" class="btn btn-sm ps-edit">Bearbeiten</button>
          <button type="button" class="btn btn-sm btn-danger">Löschen</button>
        </td>
      </tr>`);
      const group = allSessions.filter((x) => x.campaign && groupKey(x) === groupKey(s));
      const badges = campaignSessionBadges(s, group, { onNameClick: () => { campaignFilter = groupKey(s); renderRows(); } });
      if (badges) { const cell = tr.querySelector('.campaign-cell'); cell.textContent = ''; cell.appendChild(badges); }
      tr.querySelector('.ps-edit').addEventListener('click', () => openEditRow(tr, s));
      tr.querySelector('.btn-danger').addEventListener('click', async () => {
        if (!confirmDialog(`Spielabend „${title}" vom ${s.played_on} wirklich löschen?`)) return;
        try {
          await api(`/api/admin/play-sessions/${s.id}`, { method: 'DELETE' });
          allSessions = allSessions.filter((x) => x.id !== s.id);
          renderRows();
          toast('Gelöscht.');
        } catch (e) { toast(e.message, 'err'); }
      });
      tb.appendChild(tr);
    });
  }
  renderRows();

  formSection.querySelector('#ps-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = formSection.querySelector('#ps-form-msg');
    msg.innerHTML = '';
    const gameText = gameAc.value;
    if (!gameText) { msg.appendChild(el('<div class="error-box">Bitte ein Spiel oder einen Titel angeben.</div>')); return; }
    const matched = titleToGame.get(gameText.toLowerCase());
    const payload = {
      played_on: formSection.querySelector('#ps-date').value,
      participants: formSection.querySelector('#ps-participants').value.trim() || null,
      campaign: formSection.querySelector('#ps-campaign').value.trim() || null,
      campaign_status: formSection.querySelector('#ps-campaign-status').value || null,
      campaign_kind: formSection.querySelector('#ps-campaign-kind').value || null,
      campaign_announcement_url: formSection.querySelector('#ps-campaign-announcement-url').value.trim() || null,
      session_number: formSection.querySelector('#ps-session-number').value || null,
      role: formSection.querySelector('#ps-role').value || null,
      play_mode: formSection.querySelector('#ps-play-mode').value || null,
      note: formSection.querySelector('#ps-note').value.trim() || null,
      summary_url: formSection.querySelector('#ps-summary-url').value.trim() || null,
    };
    if (matched) payload.game_id = matched.id; else payload.external_title = gameText;
    try {
      const r = await api('/api/admin/play-sessions', { method: 'POST', body: payload });
      allSessions = [{
        id: r.id, game_id: matched?.id || null, game_slug: matched?.slug || null,
        game_title: matched?.title || null, external_title: matched ? null : gameText,
        played_on: payload.played_on, participants: payload.participants, campaign: payload.campaign,
        campaign_status: payload.campaign_status, campaign_kind: payload.campaign_kind,
        campaign_announcement_url: payload.campaign_announcement_url,
        session_number: payload.session_number === '' || payload.session_number == null ? null : Number(payload.session_number),
        role: payload.role, play_mode: payload.play_mode, note: payload.note, summary_url: payload.summary_url,
      }, ...allSessions];
      renderRows();
      formSection.querySelector('#ps-form').reset();
      gameAc.input.value = '';
      toast('Spielabend hinzugefügt.');
    } catch (err) {
      msg.appendChild(el(`<div class="error-box">${esc(err.message)}</div>`));
    }
  });
}

// -------------------------------------------------------------- Protokoll
export async function renderAudit(root) {
  const body = mount(root, 'protokoll', 'Änderungsprotokoll', 'Jede Änderung wird mit Zeitpunkt und Unterschieden aufgezeichnet.');
  body.innerHTML = '<div class="skeleton" style="height:200px"></div>';
  const { entries } = await api('/api/admin/audit?limit=120');
  body.innerHTML = '';
  const holder = el(`<div class="panel scroll-x" style="padding:0"><table>
    <thead><tr><th>Zeitpunkt</th><th>Aktion</th><th>Eintrag</th><th>Details</th></tr></thead><tbody></tbody></table></div>`);
  const tb = holder.querySelector('tbody');
  if (!entries.length) tb.appendChild(el('<tr><td colspan="4" class="muted">Noch keine Einträge.</td></tr>'));
  entries.forEach((a) => tb.appendChild(auditRow(a)));
  body.appendChild(holder);
}
