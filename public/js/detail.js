// Detailseite eines Spiels: Einordnung, Produkte, Skalen, ähnliche Spiele.
import { tagInfo, tagDescription } from './tags.js';
import { api, setArchiveToken, hasArchiveToken, hasToken } from './api.js';
import { el, esc, fmtScale, gameCard, emptyState, toast, SCALE_HELP, SCALE_LABELS, STATUS_LABEL, BINDING_LABEL, PLAY_MODE_LABEL, campaignSessionBadges, campaignHref, coverUrl, plannedSessionsList, uspList } from './ui.js';

// Deep-Link-Ziel im privaten "Schwarzen Regal" (separate PDF-Datenbank,
// siehe handoff_archive_link.md). Format: #<archive_slug> -- das Regal läuft in
// einem Rahmen, der nur einfache Anker ohne "=" durchreicht.
const ARCHIVE_URL = 'https://claude.ai/artifact/T9PsrHThnX4oiZU6CnYSdm';

export async function renderDetail(root, slug, ctx) {
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:120px"></div></div>';
  let data;
  try {
    [data] = await Promise.all([api('/api/games/' + encodeURIComponent(slug)), tagInfo()]);
  } catch (e) {
    root.innerHTML = '';
    root.appendChild(emptyState(e.status === 404 ? 'Eintrag nicht gefunden' : 'Fehler beim Laden',
      e.status === 404 ? 'Dieser Eintrag existiert nicht oder ist nicht veröffentlicht.' : e.message,
      '<p><a class="btn btn-sm" href="#/">Zurück zum Katalog</a></p>'));
    return;
  }
  const g = data.game;
  const info = await tagInfo();
  // Begriff als Filterlink, mit Kurzerklärung als Tooltip.
  const tagLink = (kind, param, t) => { const d = tagDescription(info, kind, t); return `<a class="tag" href="#/?${param}=${encodeURIComponent(t)}"${d ? ` title="${esc(d)}"` : ''}>${esc(t)}</a>`; };
  document.title = `${g.title} – RPG-Katalog`;
  root.innerHTML = '';

  const head = el(`<section class="detail-head${g.cover ? ' has-cover' : ''}">
    <div>
    <div class="crumb"><a href="#/">Katalog</a> <span class="faint">/</span> ${esc(g.title)}</div>
    <div class="detail-title-row">
      <h1>${esc(g.title)}</h1>
      <span class="badge badge-lang">${esc(g.language_code)}</span>
      ${g.status !== 'published' ? `<span class="badge badge-status ${g.status}">${STATUS_LABEL[g.status]}</span>` : ''}
    </div>
    ${g.original_title ? `<p class="muted" style="margin-top:.4rem">Originaltitel: ${esc(g.original_title)}</p>` : ''}
    <p class="lede muted" style="margin-top:.6rem;max-width:70ch">${esc(g.short_description)}</p>
    ${uspList(g).replace('class="usp"', 'class="usp usp-detail"')}
    <div class="row-actions" style="margin-top:var(--space-4)">
      <button type="button" class="btn btn-sm" id="share">Link kopieren</button>
      <a class="btn btn-sm btn-ghost" href="#/?systemFamily=${encodeURIComponent(g.system_family)}">Mehr aus dieser Systemfamilie</a>
    </div>
    </div>
    ${g.cover ? `<img class="detail-cover" src="${esc(coverUrl(g.slug, g.cover))}" alt="Cover: ${esc(g.title)}"${g.cover.w && g.cover.h ? ` width="${Number(g.cover.w)}" height="${Number(g.cover.h)}" style="aspect-ratio:${Number(g.cover.w)}/${Number(g.cover.h)}"` : ''}>` : ''}
  </section>`);
  head.querySelector('.detail-cover')?.addEventListener('error', (e) => { e.target.remove(); head.classList.remove('has-cover'); });
  head.querySelector('#share').addEventListener('click', async () => {
    // Pfad-Link statt #-Link: Nur der liefert dem Server den Spieltitel und
    // das Cover für Link-Vorschauen.
    const url = location.origin + '/spiele/' + g.slug;
    try { await navigator.clipboard.writeText(url); toast('Link kopiert.'); }
    catch { toast('Link: ' + url); }
  });
  root.appendChild(head);

  const scaleRow = (key, label) => {
    const v = g[key];
    const pct = v == null ? 0 : ((v - 1) / 4) * 100;
    return `<div class="row">
      <span class="muted" title="${esc(SCALE_HELP[key])}">${label}</span>
      <span class="bar"><i style="width:${pct}%"></i></span>
      <b style="font-family:var(--font-display)">${fmtScale(v)}${v == null ? '' : ' / 5'}</b>
    </div>
    <p class="faint" style="font-size:var(--text-xs);margin:-.4rem 0 .2rem">${v == null ? 'Noch nicht bewertet.' : esc(scaleLabel(key, v))}</p>`;
  };

  // Spielgefühl: recherchierte Werte aus dem Adminbereich (Begründungen bleiben intern).
  const feel = g.wahlomat_profile || {};
  const feelRow = ([key, label, help, levels]) => {
    const v = feel[key] == null ? null : Number(feel[key]);
    const pct = v == null ? 0 : ((v - 1) / 4) * 100;
    const level = v == null ? 'Noch nicht bewertet.' : levelText(levels, v);
    return `<div class="row">
      <span class="muted" title="${esc(help)}">${label}</span>
      <span class="bar"><i style="width:${pct}%"></i></span>
      <b style="font-family:var(--font-display)">${v == null ? '–' : fmtScale(v) + ' / 5'}</b>
    </div>
    <p class="faint" style="font-size:var(--text-xs);margin:-.4rem 0 .2rem">${esc(level)}</p>`;
  };
  const feelShown = FEEL_SCALES.some(([key]) => feel[key] != null);

  const products = g.products || [];
  const sessions = g.play_sessions || [];
  const showCampaign = sessions.some((s) => s.campaign != null);
  const sites = (g.publishers || []).filter((p) => /^https?:\/\//.test(p.website || ''));
  // Öffentlich ist alles außer den Notizen; die gibt es nur im Adminbereich.
  const ROLE_LABEL = { spielleiter: 'Spielleiter:in', spieler: 'Spieler:in' };
  const summaryLink = (s) => (s.summary_url ? `<a href="${esc(s.summary_url)}" target="_blank" rel="noopener" class="tag tag-link">Zusammenfassung ↗</a>` : '');
  const fmtDateOnly = (v) => (v ? new Date(v).toLocaleDateString('de-DE') : '–');
  const layout = el(`<div class="detail-layout">
    <div>
      <section class="section">
        <h2>Einordnung der drei Skalen</h2>
        <div class="scale-detail">${scaleRow('crunch', 'Crunch')}${scaleRow('narrative', 'Narrativ')}${scaleRow('fluff', 'Fluff')}</div>
        <details class="scale-info"><summary>ⓘ Was bedeuten die Skalen?</summary>
          <p><strong>Crunch</strong> = Umfang und Detailgrad der Regeln (wie viele Werte, Sonderregeln und Teilsysteme es gibt; wie realistisch sie sind, zeigt der Wert Simulation) · <strong>Narrativ</strong> = Erzählmechanik (wie stark die Regeln narratives Spielen unterstützen) · <strong>Fluff</strong> = Ausarbeitung der Spielwelt (wie viel Lore es gibt, über alle offiziellen Veröffentlichungen – unabhängig vom eigenen Bestand).</p>
        </details>
      </section>

      ${feelShown ? `<section class="section">
        <h2>Spielgefühl</h2>
        <div class="scale-detail">${FEEL_SCALES.map(feelRow).join('')}</div>
        <details class="scale-info"><summary>ⓘ Was bedeuten diese Werte?</summary>
          ${FEEL_SCALES.map(([, label, help]) => `<p><strong>${label}</strong> = ${esc(help)}</p>`).join('')}
        </details>
      </section>` : ''}

      ${g.long_description ? `<section class="section"><h2>Beschreibung</h2><p>${esc(g.long_description)}</p></section>` : ''}

      <section class="section">
        <h2>Vorhandene Produkte (${products.length})</h2>
        ${products.length ? `<div class="scroll-x"><table>
          <thead><tr><th>Titel</th><th>Typ</th><th>Format</th><th>Ausgabe / Anmerkung</th><th>Sprache</th><th>ISBN</th></tr></thead>
          <tbody>${products.map((p) => `<tr>
            <td>${esc(p.title)}</td>
            <td>${esc(p.product_type)}</td>
            <td>${esc(BINDING_LABEL[p.binding] || '–')}</td>
            <td>${esc(p.edition || '–')}</td>
            <td>${esc((p.language || g.language_code).toUpperCase())}</td>
            <td>${esc(p.isbn || '–')}</td>
          </tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Für dieses Spiel ist derzeit kein Produkt im Bestand erfasst.</p>'}
      </section>

      <section class="section">
        <h2>Spielabende (${sessions.length})</h2>
        ${(g.planned_sessions || []).length ? `<div class="planned-box"><strong>Geplant</strong>${plannedSessionsList(g.planned_sessions, { showGame: false, others: sessions })}</div>` : ''}
        ${sessions.length ? `<div class="scroll-x"><table class="cards-on-mobile">
          <thead><tr><th>Datum</th>${showCampaign ? '<th>Kampagne</th>' : ''}<th>Mitspieler:innen</th><th>Spielform</th><th>Rolle</th><th>Zusammenfassung</th></tr></thead>
          <tbody>${sessions.map((s) => `<tr>
            <td data-label="Datum" class="card-title-cell">${esc(fmtDateOnly(s.played_on))}</td>
            ${showCampaign ? '<td data-label="Kampagne" class="session-campaign-cell">–</td>' : ''}
            <td data-label="Mitspieler:innen">${esc(s.participants || '–')}</td>
            <td data-label="Spielform">${esc(PLAY_MODE_LABEL[s.play_mode] || '–')}</td>
            <td data-label="Rolle">${esc(ROLE_LABEL[s.role] || '–')}</td>
            <td data-label="Zusammenfassung">${summaryLink(s) || '–'}</td>
          </tr>`).join('')}</tbody></table></div>`
      : '<p class="muted">Für dieses Spiel ist noch kein Spielabend protokolliert.</p>'}
      </section>
    </div>

    <aside>
      <div class="panel section">
        <h2 style="font-size:var(--text-sm);font-family:var(--font-body);text-transform:uppercase;letter-spacing:.07em;color:var(--text-faint);margin-bottom:var(--space-4)">Stammdaten</h2>
        <dl class="dl">
          <dt>Systemfamilie</dt><dd><a href="#/?systemFamily=${encodeURIComponent(g.system_family)}">${esc(g.system_family)}</a></dd>
          <dt>Verlag</dt><dd>${(g.publishers || []).map((p) => `<a href="#/?publisher=${encodeURIComponent(p.name)}">${esc(p.name)}</a>${p.is_primary && g.publishers.length > 1 ? ' <span class="faint">(Haupt)</span>' : ''}`).join(', ') || '–'}</dd>
          ${sites.length ? `<dt>Webseite${sites.length > 1 ? 'n' : ''}</dt><dd>${sites.map((p) => `<a href="${esc(p.website)}" target="_blank" rel="noopener">${esc(p.website.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))} ↗</a>${sites.length > 1 ? ` <span class="faint">(${esc(p.name)})</span>` : ''}`).join('<br>')}</dd>` : ''}
          <dt>Sprache</dt><dd>${esc(g.language_label || g.language_code)}</dd>
          ${g.edition ? `<dt>Edition</dt><dd>${esc(g.edition)}</dd>` : ''}
          ${g.release_year ? `<dt>Jahr</dt><dd>${g.release_year}</dd>` : ''}
          <dt>Top Genre / Setting</dt><dd class="tag-row">${(g.genre_setting_top || []).map((t) => tagLink('genre_setting_top', 'genreTop', t)).join('') || '–'}</dd>
          <dt>Sub Genre / Setting</dt><dd class="tag-row">${(g.genre_setting || []).map((t) => tagLink('genre_setting', 'genre', t)).join('') || '–'}</dd>
          <dt>Top Tone / Themen</dt><dd class="tag-row">${(g.tone_theme_top || []).map((t) => tagLink('tone_theme_top', 'toneTop', t)).join('') || '–'}</dd>
          <dt>Sub Tone / Themen</dt><dd class="tag-row">${(g.tone_theme || []).map((t) => tagLink('tone_theme', 'tone', t)).join('') || '–'}</dd>
          <dt>Spielfokus</dt><dd class="tag-row">${(g.play_focus || []).map((t) => tagLink('play_focus', 'focus', t)).join('') || '–'}</dd>
          ${(g.play_style || []).length ? `<dt>Spielweise</dt><dd class="tag-row">${g.play_style.map((t) => tagLink('play_style', 'style', t)).join('')}</dd>` : ''}
          <dt>Kampagnenart</dt><dd class="tag-row">${(g.campaign_type || []).map((t) => tagLink('campaign_type', 'campaign', t)).join('') || '–'}</dd>
        </dl>
        <p class="glossary-link"><a href="#/begriffe">Was bedeuten die Begriffe? →</a></p>
      </div>

      <div class="panel section">
        <h2 style="font-size:var(--text-sm);font-family:var(--font-body);text-transform:uppercase;letter-spacing:.07em;color:var(--text-faint);margin-bottom:var(--space-4)">Schwarzes Regal</h2>
        <div id="archive-panel"><p class="faint" style="font-size:var(--text-xs)">Lädt …</p></div>
      </div>
    </aside>
  </div>`);
  if (showCampaign) {
    layout.querySelectorAll('.session-campaign-cell').forEach((cell, i) => {
      const s = sessions[i];
      const badges = campaignSessionBadges(s, sessions.filter((x) => x.campaign === s.campaign), { href: campaignHref({ ...s, slug: g.slug }) });
      if (badges) { cell.textContent = ''; cell.appendChild(badges); }
    });
  }
  root.appendChild(layout);
  renderArchivePanel(layout.querySelector('#archive-panel'), g.slug, ctx);

  if (data.similar?.length) {
    const sec = el('<section class="section"><h2>Ähnliche Spiele</h2><div class="similar-grid"></div></section>');
    const grid = sec.querySelector('.similar-grid');
    data.similar.forEach((sg) => grid.appendChild(gameCard(sg)));
    root.appendChild(sec);
  }
  if (ctx?.isAdmin) {
    root.appendChild(el(`<p><a class="btn btn-sm" href="#/admin/editor/${g.id}">Diesen Eintrag im Adminbereich bearbeiten</a></p>`));
  }
}

// Spielgefühl-Werte auf der Detailseite: [Schlüssel, Name, Erklärung, Stufen 1–5].
const FEEL_SCALES = [
  ['gefahr', 'Bedrohung', 'Wie gefährlich ist die Welt? 1 = entspannt und sicher · 5 = existenziell bedrohlich',
    ['entspannt und sicher', 'gelegentlich gefährlich', 'spürbar gefährlich', 'ständig unter Druck', 'existenziell bedrohlich']],
  ['letalitaet', 'Folgen des Scheiterns', 'Was kostet ein Fehlschlag? 1 = die Handlung geht immer weiter · 5 = Tod der Figur jederzeit möglich',
    ['die Handlung geht immer weiter', 'Rückschläge', 'spürbare Verluste', 'schwere Verluste', 'Tod der Figur jederzeit möglich']],
  ['figurenkompetenz', 'Figurenkompetenz', 'Wie fähig sind die Figuren zu Beginn? 1 = Alltagsmenschen · 5 = große Held:innen',
    ['Alltagsmenschen', 'Neulinge oder Underdogs', 'fähige Abenteurer:innen', 'Profis', 'große Held:innen']],
  ['handlungsfreiheit', 'Handlungsfreiheit', 'Wer setzt die Ziele? 1 = klarer Auftrag · 5 = die Gruppe setzt Ziele und Richtung',
    ['klarer Auftrag', 'feste Abenteuer mit Spielraum', 'Mischung aus Abenteuern und eigenen Zielen', 'offene Welt', 'Sandbox']],
  ['simulation', 'Simulation', 'Wie realistisch bilden die Regeln die Welt ab, unabhängig von ihrer Menge? 1 = abstrakt · 5 = Simulation',
    ['abstrakt, Regeln dienen der Dramaturgie', 'überwiegend abstrakt', 'einzelne bodenständige Teilsysteme', 'realitätsnah', 'Simulation bis ins Detail']],
  ['vorbereitung', 'Vorbereitungsaufwand', 'Wie viel ist vor dem ersten Abend vorzubereiten – von der Spielleitung oder, bei Spielen ohne Spielleitung, von der Gruppe? 1 = sofort loslegen · 5 = sehr aufwendig',
    ['sofort loslegen', 'kurz, ein Heft lesen', 'Abenteuer lesen, Szenen vorbereiten', 'aufwendig: dichte Welt oder Kampagne', 'sehr aufwendig: Welt, Kampagne und viele Regeln']],
];

// Stufentext zu einem Wert; halbe Werte liegen zwischen zwei Stufen.
function levelText(levels, v) {
  const n = Number(v);
  if (Number.isInteger(n)) return levels[n - 1] || '';
  return `zwischen „${levels[Math.floor(n) - 1]}“ und „${levels[Math.ceil(n) - 1]}“`;
}

function scaleLabel(key, v) {
  const levels = SCALE_LABELS[key].map((l) => l.replace(/^\d+\s*=\s*/, ''));
  return Number.isInteger(Number(v)) ? SCALE_LABELS[key][v - 1] || '' : levelText(levels, v);
}

// -------------------------------------------------------- Schwarzes Regal
// Privater, passwortgeschützter Deep-Link zur separaten PDF-Datenbank
// "Schwarzes Regal" (siehe handoff_archive_link.md). archive_slug wird nie
// in der öffentlichen /api/games/:slug-Antwort mitgeliefert -- diese eigene,
// separat authentifizierte Route ist die einzige Quelle dafür.
async function renderArchivePanel(container, slug, ctx) {
  // Ohne Sitzung (laut /api/admin/session) und ohne Token im Speicher gleich
  // das Passwortfeld zeigen -- vorher lief bei jedem Besuch eine Abfrage, die
  // für normale Besucher:innen immer mit 401 endete.
  if (!(ctx?.isAdmin || ctx?.hasArchiveAccess || hasArchiveToken() || hasToken())) return renderArchiveLocked(container, slug, ctx);
  let data;
  try {
    data = await api(`/api/games/${encodeURIComponent(slug)}/archive-link`);
  } catch (e) {
    if (e.status === 401) return renderArchiveLocked(container, slug, ctx);
    container.innerHTML = '';
    return;
  }
  renderArchiveUnlocked(container, data);
}

function renderArchiveUnlocked(container, data) {
  container.innerHTML = '';
  if (!data.archive_slug) {
    container.appendChild(el('<p class="faint" style="font-size:var(--text-xs)">Kein Eintrag im Schwarzen Regal gefunden.</p>'));
    return;
  }
  const url = `${ARCHIVE_URL}#${encodeURIComponent(data.archive_slug)}`;
  container.appendChild(el(`<a class="btn btn-sm" target="_blank" rel="noopener" href="${esc(url)}">Im Schwarzen Regal öffnen ↗</a>`));
}

function renderArchiveLocked(container, slug, ctx) {
  container.innerHTML = '';
  const form = el(`<form>
    <p class="faint" style="font-size:var(--text-xs);margin-bottom:.5rem">Privat, nur für dich – Passwort eingeben.</p>
    <div style="display:flex;gap:.4rem">
      <input type="password" placeholder="Passwort" autocomplete="current-password" aria-label="Passwort fürs Schwarze Regal" style="flex:1;min-width:0">
      <button type="submit" class="btn btn-sm">Freischalten</button>
    </div>
    <div class="archive-error"></div>
  </form>`);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = form.querySelector('input');
    const errBox = form.querySelector('.archive-error');
    errBox.innerHTML = '';
    try {
      const r = await api('/api/archive/login', { method: 'POST', body: { password: input.value } });
      setArchiveToken(r.token);
      if (ctx) ctx.hasArchiveAccess = true;
      await renderArchivePanel(container, slug, ctx);
    } catch (err) {
      errBox.appendChild(el(`<p class="error-box" style="font-size:var(--text-xs);margin:.5rem 0 0">${esc(err.message)}</p>`));
    }
  });
  container.appendChild(form);
}
