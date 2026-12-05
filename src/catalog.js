// Katalog-Queries: öffentliche Suche/Facetten/Detail sowie administrative
// CRUD-Operationen auf Spielen, Produkten und Stammdaten.
import { pool, withTransaction } from './db.js';
import { parseFilters, buildWhere, gameDetailCte, CARD_COLUMNS, SORTS, PAGE_SIZE, PLAYED } from './filters.js';
import { BACKUP_TABLES, backupSelect } from './backupTables.js';

// Session-Nummer: leer -> null, sonst Zahl. 0 steht für die Session Zero
// (Vorbesprechung vor der eigentlichen Kampagne) und darf nicht als "leer" gelten.
const sessionNumber = (v) => (v === '' || v == null ? null : Number(v));

// ------------------------------------------------------------- Hilfsfunktionen
export function slugify(text) {
  return String(text)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // Akzente entfernen
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

function toScale(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Interne Wahlomat-Werte (nur Admin + Wahlomat, nirgends im Katalog
// angezeigt). Leere Werte fallen weg; ist gar nichts gesetzt, wird NULL
// gespeichert und der Wahlomat schätzt wie bisher aus den Tags.
// Spielgefühl-Werte je Spiel (1–5). Die ersten vier rechnet der Wahlomat mit;
// Simulation und Vorbereitung werden bisher nur im Katalog gezeigt.
export const WAHLOMAT_KEYS = ['gefahr', 'letalitaet', 'figurenkompetenz', 'handlungsfreiheit', 'simulation', 'vorbereitung'];
function toWahlomatProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const key of WAHLOMAT_KEYS) {
    const v = toScale(raw[key]);
    if (v !== null) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}
// Kurzbegründungen je Wahlomat-Wert: nur bekannte Schlüssel, Text bis 500 Zeichen.
function toWahlomatNotes(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const key of WAHLOMAT_KEYS) {
    const v = String(raw[key] ?? '').trim().slice(0, 500);
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : null;
}

// „Das macht … aus“: höchstens drei Punkte aus Stichwort (k) und Satz (t).
export const USP_MAX = 3;
function toUsp(raw) {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .map((u) => ({ k: String(u?.k ?? '').trim().slice(0, 80), t: String(u?.t ?? '').trim().slice(0, 400) }))
    .filter((u) => u.k || u.t)
    .slice(0, USP_MAX);
  return out.length ? JSON.stringify(out) : null;
}
const toUspSource = (raw) => String(raw ?? '').trim().slice(0, 2000) || null;

async function uniqueSlug(client, baseSlug, excludeId = null) {
  let slug = baseSlug || 'eintrag';
  let n = 2;
  for (;;) {
    const r = await client.query(
      excludeId
        ? 'SELECT 1 FROM katalog.games WHERE slug = $1 AND id <> $2'
        : 'SELECT 1 FROM katalog.games WHERE slug = $1',
      excludeId ? [slug, excludeId] : [slug],
    );
    if (!r.rowCount) return slug;
    slug = `${baseSlug}-${n++}`;
  }
}

/** Sucht (per Name, case-insensitive) oder legt einen Stammdaten-Datensatz an. */
async function resolveOrCreate(client, table, name) {
  const trimmed = String(name).trim();
  const r = await client.query(`SELECT id FROM katalog.${table} WHERE lower(name) = lower($1)`, [trimmed]);
  if (r.rowCount) return r.rows[0].id;
  const slug = slugify(trimmed);
  const ins = await client.query(
    `INSERT INTO katalog.${table} (name, slug) VALUES ($1, $2) ON CONFLICT (slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`,
    [trimmed, slug || `wert-${Date.now()}`],
  );
  return ins.rows[0].id;
}

async function resolveOrCreateTag(client, kind, name) {
  const trimmed = String(name).trim();
  const r = await client.query('SELECT id FROM katalog.tags WHERE kind = $1 AND lower(name) = lower($2)', [kind, trimmed]);
  if (r.rowCount) return r.rows[0].id;
  const slug = slugify(trimmed);
  const ins = await client.query(
    `INSERT INTO katalog.tags (kind, name, slug) VALUES ($1, $2, $3)
     ON CONFLICT (kind, slug) DO UPDATE SET slug = EXCLUDED.slug RETURNING id`,
    [kind, trimmed, slug || `tag-${Date.now()}`],
  );
  return ins.rows[0].id;
}

async function languageIdByCode(client, code) {
  const r = await client.query('SELECT id FROM katalog.languages WHERE code = $1', [code]);
  if (!r.rowCount) throw httpError(400, `Unbekannter Sprachcode „${code}".`);
  return r.rows[0].id;
}

function httpError(status, message, extra = {}) {
  const e = new Error(message);
  e.status = status;
  Object.assign(e, extra);
  return e;
}

// -------------------------------------------------------------- Validierung
export function validateGamePayload(payload, { forPublish }) {
  const errors = [];
  const push = (field, message) => errors.push({ field, message });

  const title = (payload.title || '').trim();
  if (title.length < 2 || title.length > 200) push('title', 'Titel muss 2–200 Zeichen lang sein.');

  const desc = (payload.short_description || '').trim();
  if (desc.length < 10 || desc.length > 400) push('short_description', 'Kurzbeschreibung muss 10–400 Zeichen lang sein.');

  if (!payload.system_family || !String(payload.system_family).trim()) push('system_family', 'Systemfamilie ist Pflicht.');
  if (!Array.isArray(payload.publishers) || !payload.publishers.length) push('publishers', 'Mindestens ein Verlag ist Pflicht.');
  if (!Array.isArray(payload.genre_setting) || !payload.genre_setting.length) push('genre_setting', 'Mindestens ein Genre/Setting ist Pflicht.');

  for (const key of ['crunch', 'narrative', 'fluff']) {
    const v = toScale(payload[key]);
    if (v !== null && (v < 1 || v > 5 || Math.round(v * 2) !== v * 2)) {
      push(key, `${key} muss zwischen 1 und 5 in 0,5er-Schritten liegen.`);
    }
  }
  for (const [key, v] of Object.entries(toWahlomatProfile(payload.wahlomat_profile) || {})) {
    if (v < 1 || v > 5 || Math.round(v * 2) !== v * 2) push('wahlomat_profile', `Wahlomat-Wert ${key} muss zwischen 1 und 5 in 0,5er-Schritten liegen.`);
  }
  if (payload.release_year) {
    const y = Number(payload.release_year);
    if (!Number.isInteger(y) || y < 1970 || y > 2100) push('release_year', 'Erscheinungsjahr muss zwischen 1970 und 2100 liegen.');
  }
  const status = payload.status || 'draft';
  if (!['draft', 'published', 'archived'].includes(status)) push('status', 'Ungültiger Status.');
  if (status === 'published' && (toScale(payload.crunch) === null || toScale(payload.narrative) === null)) {
    push('status', 'Zum Veröffentlichen müssen Crunch und Narrativ gesetzt sein.');
  }
  for (const prod of payload.products || []) {
    if (prod.title && prod.title.trim().length > 200) push('products', `Produkttitel „${prod.title}" ist zu lang.`);
    if (prod.isbn && !/^[0-9Xx-]{10,17}$/.test(prod.isbn)) push('products', `ISBN „${prod.isbn}" hat ein ungültiges Format.`);
  }
  for (const s of payload.play_sessions || []) {
    if (s.played_on && Number.isNaN(new Date(s.played_on).getTime())) push('play_sessions', `Ungültiges Datum „${s.played_on}".`);
  }
  return errors;
}

// -------------------------------------------------------------- Duplikate
export async function findDuplicates({ title, language, edition, excludeId }) {
  if (!title) return [];
  const norm = title.trim().toLowerCase();
  const editionNorm = (edition || '').trim().toLowerCase();
  const params = [norm, language || 'de', editionNorm];
  let sql = `
    SELECT g.title, g.slug, l.code AS language_code, g.edition,
      (lower(btrim(g.title)) = $1 AND coalesce(lower(btrim(g.edition)),'') = $3) AS exact,
      similarity(lower(katalog.imm_unaccent(g.title)), lower(katalog.imm_unaccent($1))) AS sim
    FROM katalog.games g JOIN katalog.languages l ON l.id = g.language_id
    WHERE l.code = $2
      AND (
        (lower(btrim(g.title)) = $1 AND coalesce(lower(btrim(g.edition)),'') = $3)
        OR similarity(lower(katalog.imm_unaccent(g.title)), lower(katalog.imm_unaccent($1))) > 0.4
      )`;
  if (excludeId) { params.push(excludeId); sql += ` AND g.id <> $${params.length}`; }
  sql += ' ORDER BY exact DESC, sim DESC LIMIT 8';
  const r = await pool.query(sql, params);
  return r.rows;
}

// ------------------------------------------------------------ Audit-Log
export async function logAudit(client, { actor = 'admin', action, entity, entityId, diff }) {
  await client.query(
    `INSERT INTO katalog.audit_log (actor, action, entity, entity_id, diff) VALUES ($1,$2,$3,$4,$5)`,
    [actor, action, entity, entityId ? String(entityId) : null, diff ? JSON.stringify(diff) : null],
  );
}

export async function getAuditLog(limit = 120) {
  const r = await pool.query(
    `SELECT a.*, g.title FROM katalog.audit_log a
     LEFT JOIN katalog.games g ON a.entity = 'games' AND a.entity_id = g.id::text
     ORDER BY a.created_at DESC LIMIT $1`,
    [limit],
  );
  return r.rows;
}

// --------------------------------------------------------- Wahlomat
// Liefert alle veröffentlichten Spiele mit genau den Feldern, die der
// RPG-Wahlomat für sein automatisches Profil (Genre/Ton/Fokus-Tags,
// Crunch/Narrativ/Fluff) braucht -- ohne Paginierung, da der Wahlomat immer
// mit der vollständigen Sammlung rechnet.
export async function getWahlomatData() {
  const cte = gameDetailCte(false);
  const sql = `WITH ${cte}
    SELECT slug, title, language_code AS language, system_family,
      genre_setting_top, genre_setting, play_focus, play_style, tone_theme_top, tone_theme,
      crunch, narrative, fluff, usp,
      (SELECT g.wahlomat_profile FROM katalog.games g WHERE g.id = gd.id) AS wahlomat_profile
    FROM gd WHERE status = 'published' ORDER BY title`;
  const r = await pool.query(sql);
  return { games: r.rows };
}

// --------------------------------------------------------- Statistik
// Öffentliches Spielabend-Protokoll für Statistik → Spielabende. Öffentlich ist
// alles außer den Notizen (die gibt es nur im Adminbereich). rolesByYear bleibt
// für die Rollen-Summen pro Jahr erhalten.
export async function getPlaySessionLog() {
  const visible = "(g.id IS NULL OR g.status = 'published')";
  const cols = `to_char(ps.played_on, 'YYYY-MM-DD') AS played_on, g.slug, COALESCE(g.title, ps.external_title) AS title,
        ps.campaign, ps.campaign_status, ps.campaign_kind, ps.campaign_announcement_url, ps.session_number, ps.play_mode, ps.summary_url,
        ps.participants, ps.role`;
  const [sessions, planned, roles] = await Promise.all([
    pool.query(`SELECT ${cols}
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE ${visible} AND ${PLAYED}
      ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC`),
    pool.query(`SELECT ${cols}
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE ${visible} AND NOT ${PLAYED}
      ORDER BY ps.played_on, ps.session_number NULLS LAST, ps.id`),
    pool.query(`SELECT extract(year FROM ps.played_on)::int AS year, ps.role, count(*)::int AS count
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE ${visible} AND ${PLAYED} AND ps.role IS NOT NULL
      GROUP BY 1, 2`),
  ]);
  return { sessions: sessions.rows, planned: planned.rows, rolesByYear: roles.rows };
}

// Vollständige Sicherung aller Tabellen (Tabellenliste: src/backupTables.js).
export async function getFullBackup() {
  const r = await pool.query(backupSelect());
  const missing = (await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'katalog' AND table_type = 'BASE TABLE'`))
    .rows.map((x) => x.table_name).filter((t) => !(t in BACKUP_TABLES));
  return { meta: { erstellt: new Date().toISOString(), schema: 'katalog', fehlende_tabellen: missing }, ...r.rows[0].data };
}

// Aggregierte Kennzahlen über die veröffentlichte Sammlung fürs Statistik-
// Dashboard: Verteilungen, Skalen-Durchschnitte sowie Spielabend-Auswertung.
export async function getStats() {
  const cte = gameDetailCte(false);
  const [totals, genreDist, toneDist, langDist, scales, scatter, systemDist, campaignDist, mostPlayed, recentSessions, roleStats, campaigns] = await Promise.all([
    pool.query(`SELECT
      (SELECT count(*) FROM katalog.games WHERE status = 'published')::int AS games,
      (SELECT count(*) FROM katalog.products pr JOIN katalog.games g ON g.id = pr.game_id WHERE g.status = 'published')::int AS products,
      (SELECT count(DISTINCT gp.publisher_id) FROM katalog.game_publishers gp JOIN katalog.games g ON g.id = gp.game_id WHERE g.status = 'published')::int AS publishers,
      (SELECT count(*) FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id WHERE (g.id IS NULL OR g.status = 'published') AND ${PLAYED})::int AS sessions`),
    pool.query(`WITH ${cte}
      SELECT value, count(*)::int AS count FROM gd, unnest(gd.genre_setting_top) AS value
      WHERE gd.status = 'published' GROUP BY value ORDER BY count DESC, value`),
    pool.query(`WITH ${cte}
      SELECT value, count(*)::int AS count FROM gd, unnest(gd.tone_theme_top) AS value
      WHERE gd.status = 'published' GROUP BY value ORDER BY count DESC, value`),
    pool.query(`WITH ${cte}
      SELECT language_label AS value, count(*)::int AS count FROM gd
      WHERE gd.status = 'published' GROUP BY language_label ORDER BY count DESC, value`),
    pool.query(`WITH ${cte}
      SELECT round(avg(gd.crunch)::numeric, 1) AS crunch, round(avg(gd.narrative)::numeric, 1) AS narrativ, round(avg(gd.fluff)::numeric, 1) AS fluff,
        ${WAHLOMAT_KEYS.map((k) => `round(avg((gd.wahlomat_profile->>'${k}')::numeric), 1) AS ${k}`).join(', ')}
      FROM gd WHERE gd.status = 'published'`),
    pool.query(`WITH ${cte}
      SELECT gd.slug, gd.title, gd.crunch, gd.narrative, gd.fluff,
        ${WAHLOMAT_KEYS.map((k) => `(gd.wahlomat_profile->>'${k}')::numeric AS ${k}`).join(', ')}
      FROM gd
      WHERE gd.status = 'published' AND gd.crunch IS NOT NULL AND gd.narrative IS NOT NULL
      ORDER BY title`),
    pool.query(`WITH ${cte}
      SELECT system_family AS value, count(*)::int AS count FROM gd
      WHERE gd.status = 'published' GROUP BY system_family ORDER BY count DESC, value LIMIT 8`),
    pool.query(`WITH ${cte}
      SELECT value, count(*)::int AS count FROM gd, unnest(gd.campaign_type) AS value
      WHERE gd.status = 'published' GROUP BY value ORDER BY count DESC, value`),
    pool.query(`SELECT g.slug, COALESCE(g.title, ps.external_title) AS title, count(ps.id)::int AS sessions, to_char(max(ps.played_on), 'YYYY-MM-DD') AS last_played
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE (g.id IS NULL OR g.status = 'published') AND ${PLAYED}
      GROUP BY g.id, g.slug, g.title, ps.external_title ORDER BY sessions DESC, last_played DESC`),
    pool.query(`SELECT g.slug, COALESCE(g.title, ps.external_title) AS title, to_char(ps.played_on, 'YYYY-MM-DD') AS played_on
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE (g.id IS NULL OR g.status = 'published') AND ${PLAYED}
      ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC LIMIT 8`),
    pool.query(`SELECT ps.role AS value, count(*)::int AS count
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE (g.id IS NULL OR g.status = 'published') AND ${PLAYED} AND ps.role IS NOT NULL
      GROUP BY ps.role`),
    // Status, Art und Aushang gelten für die ganze Kampagne und kommen vom
    // neuesten Spielabend (der Aushang vom neuesten, der einen hat). Vorher
    // stand eine Kampagne doppelt in der Liste, sobald sich ein Abend im
    // Status unterschied.
    pool.query(`SELECT g.slug, COALESCE(g.title, ps.external_title) AS title, ps.campaign,
        (array_agg(ps.campaign_status ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC))[1] AS campaign_status,
        (array_agg(ps.campaign_kind ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC))[1] AS campaign_kind,
        (array_agg(ps.campaign_announcement_url ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC) FILTER (WHERE ps.campaign_announcement_url IS NOT NULL))[1] AS campaign_announcement_url,
        count(*)::int AS sessions, to_char(max(ps.played_on), 'YYYY-MM-DD') AS last_played
      FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
      WHERE ps.campaign IS NOT NULL AND (g.id IS NULL OR g.status = 'published') AND ${PLAYED}
      GROUP BY g.slug, g.title, ps.external_title, ps.campaign
      ORDER BY sessions DESC, ps.campaign`),
  ]);

  return {
    totals: totals.rows[0],
    genreDist: genreDist.rows,
    toneDist: toneDist.rows,
    langDist: langDist.rows,
    scales: scales.rows[0],
    scatter: scatter.rows,
    systemDist: systemDist.rows,
    campaignDist: campaignDist.rows,
    mostPlayed: mostPlayed.rows,
    recentSessions: recentSessions.rows,
    roleStats: roleStats.rows,
    campaigns: campaigns.rows,
  };
}

// --------------------------------------------------------- Öffentliche API
export async function listGames(query, isAdmin) {
  const f = parseFilters(query, isAdmin);
  const { whereSql, params } = buildWhere(f, isAdmin);
  const cte = gameDetailCte(isAdmin);
  const pageSize = f.pageSize || PAGE_SIZE;
  const offset = (f.page - 1) * pageSize;

  const countSql = `WITH ${cte} SELECT count(*)::int AS total FROM gd ${whereSql}`;
  const totalR = await pool.query(countSql, params);
  const total = totalR.rows[0].total;
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const listSql = `WITH ${cte}
    SELECT ${CARD_COLUMNS} FROM gd ${whereSql}
    ORDER BY ${SORTS[f.sort]}
    LIMIT ${pageSize} OFFSET ${offset}`;
  const listR = await pool.query(listSql, params);

  return { games: listR.rows, total, page: f.page, pages, pageSize };
}

async function facetCounts(cte, whereSql, params, { column, isArray, tagKind }) {
  const notNull = `gd.${column} IS NOT NULL`;
  const combinedWhere = whereSql ? `${whereSql} AND ${notNull}` : `WHERE ${notNull}`;
  const fromExpr = isArray ? `gd, unnest(gd.${column}) AS value` : `gd`;
  const valueExpr = isArray ? 'value' : `gd.${column} AS value`;
  // Für Tag-Dimensionen mit einer sinnvollen inhärenten Reihenfolge (z.B.
  // Kampagnenart: One-Shot vor Kampagne vor Sandbox) wird nach der
  // sort_order der Tags sortiert statt nach Häufigkeit; neue Tags ohne
  // eigene sort_order (Default 100) landen dabei alphabetisch am Ende.
  const orderExpr = tagKind
    ? `(SELECT t.sort_order FROM katalog.tags t WHERE t.kind = '${tagKind}'::katalog.tag_kind AND t.name = value), value`
    : 'count DESC, value';
  const sql = `WITH ${cte}
    SELECT ${valueExpr}, count(*)::int AS count
    FROM ${fromExpr}
    ${combinedWhere}
    GROUP BY value ORDER BY ${orderExpr}`;
  const r = await pool.query(sql, params);
  return r.rows;
}

export async function getFacets(query, isAdmin) {
  const f = parseFilters(query, isAdmin);
  const cte = gameDetailCte(isAdmin);

  const dims = [
    ['languages', 'language_code', false],
    ['publishers', 'publisher_names', true],
    ['systemFamilies', 'system_family', false],
    ['genresTop', 'genre_setting_top', true],
    ['genres', 'genre_setting', true],
    ['focus', 'play_focus', true],
    ['styles', 'play_style', true],
    ['campaigns', 'campaign_type', true, 'campaign_type'],
    ['toneThemesTop', 'tone_theme_top', true],
    ['toneThemes', 'tone_theme', true],
  ];
  // Alle neun Zählungen parallel -- nacheinander dauerte der Aufruf ~600 ms
  // und bremste jede Filteränderung im Katalog.
  const results = await Promise.all(dims.map(async ([key, column, isArray, tagKind]) => {
    // Zähle jede Facette unter allen Filtern AUSSER dem eigenen Feld, damit
    // Nutzer:innen sehen, wie viele Treffer eine weitere Auswahl brächte.
    const fCopy = { ...f };
    if (column === 'language_code') fCopy.language = [];
    if (column === 'publisher_names') fCopy.publisher = [];
    if (column === 'system_family') fCopy.systemFamily = [];
    if (column === 'genre_setting_top') fCopy.genreTop = [];
    if (column === 'genre_setting') fCopy.genre = [];
    if (column === 'play_focus') fCopy.focus = [];
    if (column === 'play_style') fCopy.style = [];
    if (column === 'campaign_type') fCopy.campaign = [];
    if (column === 'tone_theme_top') fCopy.toneTop = [];
    if (column === 'tone_theme') fCopy.tone = [];
    const { whereSql, params } = buildWhere(fCopy, isAdmin, { excludeScales: false });
    const rows = await facetCounts(cte, whereSql, params, { column, isArray, tagKind });
    return [key, rows.map((r) => ({ value: r.value, label: r.value, count: r.count }))];
  }));

  return Object.fromEntries(results);
}

export async function getGameBySlug(slug, isAdmin) {
  if (typeof slug !== 'string' || !slug || slug.length > 200 || /\u0000/.test(slug)) return null;
  const cte = gameDetailCte(isAdmin);
  const r = await pool.query(`WITH ${cte} SELECT * FROM gd WHERE slug = $1`, [slug]);
  if (!r.rowCount) return null;
  const g = r.rows[0];
  if (g.status !== 'published' && !isAdmin) return null;

  const [publishers, products, playSessions] = await Promise.all([
    pool.query(
      `SELECT p.name, p.website, gp.is_primary FROM katalog.game_publishers gp JOIN katalog.publishers p ON p.id = gp.publisher_id
       WHERE gp.game_id = $1 ORDER BY gp.is_primary DESC, p.name`, [g.id],
    ),
    pool.query(
      `SELECT pr.title, pt.name AS product_type, pr.binding, pr.edition, pr.language_id, l.code AS language, pr.isbn
       FROM katalog.products pr JOIN katalog.product_types pt ON pt.id = pr.product_type_id
       LEFT JOIN katalog.languages l ON l.id = pr.language_id
       WHERE pr.game_id = $1 ORDER BY pr.sort_order, pr.title`, [g.id],
    ),
    pool.query(
      `SELECT to_char(played_on, 'YYYY-MM-DD') AS played_on, participants, role, summary_url, campaign, campaign_status, campaign_kind, campaign_announcement_url, session_number, play_mode,
         ${PLAYED} AS played
       FROM katalog.play_sessions ps
       WHERE game_id = $1 ORDER BY played_on DESC, session_number DESC NULLS LAST, id DESC`, [g.id],
    ),
  ]);
  g.publishers = publishers.rows;
  g.products = products.rows;
  g.play_sessions = playSessions.rows.filter((s) => s.played);
  g.planned_sessions = playSessions.rows.filter((s) => !s.played).reverse();
  delete g.search_vector;

  // Ähnliche Spiele: gleiche Systemfamilie zählt am meisten, dazu
  // Überschneidungen bei Top-Genre, Top-Ton und Spielfokus. Vorher zählte nur
  // die Systemfamilie, und 28 von 58 Spielen bekamen keinen einzigen
  // Vorschlag. Mindestpunktzahl 3: gleiche Familie allein reicht, ein
  // einzelnes gemeinsames Top-Genre (z.B. "Fantasy" bei 33 Spielen) nicht.
  let similar = [];
  try {
    const similarR = await pool.query(`WITH ${cte}, cand AS (
      SELECT ${CARD_COLUMNS},
        (CASE WHEN gd.system_family IS NOT NULL AND gd.system_family = $2 THEN 4 ELSE 0 END)
        + 2 * cardinality(ARRAY(SELECT unnest(gd.genre_setting_top) INTERSECT SELECT unnest($3::text[])))
        + 2 * cardinality(ARRAY(SELECT unnest(gd.tone_theme_top) INTERSECT SELECT unnest($4::text[])))
        + cardinality(ARRAY(SELECT unnest(gd.play_focus) INTERSECT SELECT unnest($5::text[]))) AS score
      FROM gd WHERE gd.id <> $1 AND gd.status = 'published')
      SELECT * FROM cand WHERE score >= 3 ORDER BY score DESC, title LIMIT 4`,
    [g.id, g.system_family ?? null, g.genre_setting_top || [], g.tone_theme_top || [], g.play_focus || []]);
    similar = similarR.rows;
  } catch (err) {
    // Die Detailseite darf an den Vorschlägen nicht scheitern.
    // eslint-disable-next-line no-console
    console.error('Ähnliche Spiele konnten nicht ermittelt werden:', err.message);
  }

  return { game: g, similar };
}

// Bewusst getrennt von getGameBySlug()/gameDetailCte(): archive_slug bleibt
// aus der öffentlichen Katalog-CTE komplett heraus, damit er nie ungeschützt
// in /api/games/:slug landen kann -- siehe requireArchiveAccess in auth.js
// und die Route GET /api/games/:slug/archive-link in server.js.
export async function getArchiveSlug(slug) {
  const r = await pool.query('SELECT archive_slug FROM katalog.games WHERE slug = $1', [slug]);
  if (!r.rowCount) return undefined;
  return r.rows[0].archive_slug;
}

export async function getGameById(id) {
  const cte = gameDetailCte(true);
  const r = await pool.query(`WITH ${cte} SELECT * FROM gd WHERE id = $1`, [id]);
  if (!r.rowCount) return null;
  const g = r.rows[0];
  const [publishers, products, playSessions] = await Promise.all([
    pool.query(
      `SELECT p.name, gp.is_primary FROM katalog.game_publishers gp JOIN katalog.publishers p ON p.id = gp.publisher_id
       WHERE gp.game_id = $1 ORDER BY gp.is_primary DESC, p.name`, [g.id],
    ),
    pool.query(
      `SELECT pr.id, pr.title, pt.name AS product_type, pr.binding, pr.edition, l.code AS language, pr.isbn, pr.no_isbn
       FROM katalog.products pr JOIN katalog.product_types pt ON pt.id = pr.product_type_id
       LEFT JOIN katalog.languages l ON l.id = pr.language_id
       WHERE pr.game_id = $1 ORDER BY pr.sort_order, pr.title`, [g.id],
    ),
    pool.query(
      `SELECT id, to_char(played_on, 'YYYY-MM-DD') AS played_on, participants, note, summary_url, campaign, campaign_status, campaign_kind, campaign_announcement_url, session_number, role, play_mode FROM katalog.play_sessions
       WHERE game_id = $1 ORDER BY played_on DESC, session_number DESC NULLS LAST, id DESC`, [g.id],
    ),
  ]);
  g.publishers = publishers.rows;
  g.products = products.rows;
  g.play_sessions = playSessions.rows;
  delete g.search_vector;
  return g;
}

export async function getMasterData() {
  const [languages, publishers, systemFamilies, productTypes, tags] = await Promise.all([
    pool.query('SELECT code, label_de FROM katalog.languages ORDER BY sort_order, label_de'),
    pool.query(`SELECT p.id, p.name, p.website, count(gp.game_id)::int AS usage_count
      FROM katalog.publishers p LEFT JOIN katalog.game_publishers gp ON gp.publisher_id = p.id
      GROUP BY p.id ORDER BY p.name`),
    pool.query(`SELECT sf.id, sf.name, count(g.id)::int AS usage_count
      FROM katalog.system_families sf LEFT JOIN katalog.games g ON g.system_family_id = sf.id
      GROUP BY sf.id ORDER BY sf.name`),
    pool.query(`SELECT pt.id, pt.name, count(pr.id)::int AS usage_count
      FROM katalog.product_types pt LEFT JOIN katalog.products pr ON pr.product_type_id = pt.id
      GROUP BY pt.id ORDER BY pt.sort_order, pt.name`),
    pool.query(`SELECT t.id, t.kind, t.name, t.description, count(gt.game_id)::int AS usage_count
      FROM katalog.tags t LEFT JOIN katalog.game_tags gt ON gt.tag_id = t.id
      GROUP BY t.id ORDER BY t.kind, t.sort_order, t.name`),
  ]);
  return {
    languages: languages.rows,
    publishers: publishers.rows,
    systemFamilies: systemFamilies.rows,
    productTypes: productTypes.rows,
    tags: tags.rows,
  };
}

export async function getDashboard() {
  const [counts, productCount, audit, openIsbn] = await Promise.all([
    pool.query(`SELECT
      count(*) FILTER (WHERE status = 'published')::int AS published,
      count(*) FILTER (WHERE status = 'draft')::int AS draft,
      count(*) FILTER (WHERE status = 'archived')::int AS archived
      FROM katalog.games`),
    pool.query('SELECT count(*)::int AS n FROM katalog.products'),
    getAuditLog(20),
    // Produkte ohne ISBN, die nicht als „keine ISBN“ markiert sind.
    pool.query(`SELECT pr.id, pr.title, pr.game_id, g.title AS game_title
      FROM katalog.products pr JOIN katalog.games g ON g.id = pr.game_id
      WHERE coalesce(pr.isbn, '') = '' AND NOT pr.no_isbn AND g.status <> 'archived'
      ORDER BY g.title, pr.sort_order`),
  ]);
  return { counts: counts.rows[0], productCount: productCount.rows[0].n, audit, openIsbn: openIsbn.rows };
}

// ------------------------------------------------- Spielabende (Verwaltung)
// Eigenständige Verwaltung aller Spielabende (nicht an einen Spiel-Editor
// gebunden) -- u.a. für Sessions zu Systemen außerhalb des eigenen Katalogs
// (external_title statt game_id).
export async function listPlaySessions() {
  const r = await pool.query(`
    SELECT ps.id, ps.game_id, g.slug AS game_slug, g.title AS game_title, ps.external_title,
      to_char(ps.played_on, 'YYYY-MM-DD') AS played_on, ps.participants, ps.note, ps.summary_url, ps.campaign, ps.campaign_status, ps.campaign_kind, ps.campaign_announcement_url, ps.session_number, ps.role, ps.play_mode
    FROM katalog.play_sessions ps LEFT JOIN katalog.games g ON g.id = ps.game_id
    ORDER BY ps.played_on DESC, ps.session_number DESC NULLS LAST, ps.id DESC`);
  return r.rows;
}

export async function getGameLookup() {
  const r = await pool.query('SELECT id, slug, title FROM katalog.games ORDER BY title');
  return r.rows;
}

// Spielform eines Abends: am Tisch (vor Ort) oder online.
const PLAY_MODES = ['am-tisch', 'online'];

function validatePlaySessionPayload(payload) {
  const errors = [];
  const push = (field, message) => errors.push({ field, message });
  if (!payload.played_on || Number.isNaN(new Date(payload.played_on).getTime())) push('played_on', 'Gültiges Datum ist Pflicht.');
  const hasGame = payload.game_id !== undefined && payload.game_id !== null && payload.game_id !== '';
  const hasExternal = !!(payload.external_title && String(payload.external_title).trim());
  if (hasGame === hasExternal) push('game', 'Entweder ein Katalog-Spiel oder ein externer Titel -- nicht beides, nicht keins.');
  if (payload.campaign_status && !['geplant', 'laufend', 'abgeschlossen'].includes(payload.campaign_status)) push('campaign_status', 'Ungültiger Kampagnenstatus.');
  if (payload.campaign_kind && !['one-shot', 'few-shot', 'kampagne', 'epische-kampagne', 'sandbox-szenarien'].includes(payload.campaign_kind)) push('campaign_kind', 'Ungültige Kampagnenart.');
  if (sessionNumber(payload.session_number) != null && (!Number.isInteger(sessionNumber(payload.session_number)) || sessionNumber(payload.session_number) < 0)) push('session_number', 'Sessionnummer muss eine Ganzzahl ab 0 sein (0 = Session Zero).');
  if (payload.role && !['spielleiter', 'spieler'].includes(payload.role)) push('role', 'Ungültige Rolle.');
  if (payload.play_mode && !PLAY_MODES.includes(payload.play_mode)) push('play_mode', 'Ungültige Spielform.');
  return errors;
}

export async function createPlaySession(payload, actor) {
  const errors = validatePlaySessionPayload(payload);
  if (errors.length) throw httpError(422, 'Bitte die markierten Felder prüfen.', { errors });
  const r = await pool.query(
    `INSERT INTO katalog.play_sessions (game_id, external_title, played_on, participants, note, summary_url, campaign, campaign_status, campaign_kind, campaign_announcement_url, session_number, role, play_mode)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [payload.game_id || null, payload.external_title ? String(payload.external_title).trim() : null, payload.played_on,
      payload.participants ? String(payload.participants).trim() : null, payload.note ? String(payload.note).trim() : null,
      payload.summary_url ? String(payload.summary_url).trim() : null,
      payload.campaign ? String(payload.campaign).trim() : null,
      payload.campaign_status || null, payload.campaign_kind || null,
      payload.campaign_announcement_url ? String(payload.campaign_announcement_url).trim() : null,
      sessionNumber(payload.session_number),
      payload.role || null, payload.play_mode || null],
  );
  await logAudit(pool, { actor, action: 'insert', entity: 'play_sessions', entityId: r.rows[0].id, diff: { played_on: payload.played_on } });
  return { id: r.rows[0].id };
}

export async function updatePlaySession(id, payload, actor) {
  const errors = validatePlaySessionPayload(payload);
  if (errors.length) throw httpError(422, 'Bitte die markierten Felder prüfen.', { errors });
  const r = await pool.query(
    `UPDATE katalog.play_sessions SET
       game_id = $1, external_title = $2, played_on = $3, participants = $4, note = $5,
       summary_url = $6, campaign = $7, campaign_status = $8, campaign_kind = $9, campaign_announcement_url = $10, session_number = $11, role = $12, play_mode = $13
     WHERE id = $14 RETURNING id`,
    [payload.game_id || null, payload.external_title ? String(payload.external_title).trim() : null, payload.played_on,
      payload.participants ? String(payload.participants).trim() : null, payload.note ? String(payload.note).trim() : null,
      payload.summary_url ? String(payload.summary_url).trim() : null,
      payload.campaign ? String(payload.campaign).trim() : null,
      payload.campaign_status || null, payload.campaign_kind || null,
      payload.campaign_announcement_url ? String(payload.campaign_announcement_url).trim() : null,
      sessionNumber(payload.session_number),
      payload.role || null, payload.play_mode || null, id],
  );
  if (!r.rowCount) throw httpError(404, 'Eintrag nicht gefunden.');
  await logAudit(pool, { actor, action: 'update', entity: 'play_sessions', entityId: id, diff: { played_on: payload.played_on } });
  return { id };
}

export async function deletePlaySession(id, actor) {
  const r = await pool.query('DELETE FROM katalog.play_sessions WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw httpError(404, 'Eintrag nicht gefunden.');
  await logAudit(pool, { actor, action: 'delete', entity: 'play_sessions', entityId: id });
}

// --------------------------------------------------------- Anlegen/Ändern
async function upsertRelations(client, gameId, payload) {
  await client.query('DELETE FROM katalog.game_publishers WHERE game_id = $1', [gameId]);
  const publisherNames = payload.publishers || [];
  for (let i = 0; i < publisherNames.length; i++) {
    const publisherId = await resolveOrCreate(client, 'publishers', publisherNames[i]);
    await client.query(
      'INSERT INTO katalog.game_publishers (game_id, publisher_id, is_primary) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [gameId, publisherId, i === 0],
    );
  }

  await client.query('DELETE FROM katalog.game_tags WHERE game_id = $1', [gameId]);
  const tagGroups = [
    ['genre_setting_top', payload.genre_setting_top],
    ['genre_setting', payload.genre_setting],
    ['play_focus', payload.play_focus],
    ['play_style', payload.play_style],
    ['campaign_type', payload.campaign_type],
    ['tone_theme_top', payload.tone_theme_top],
    ['tone_theme', payload.tone_theme],
  ];
  for (const [kind, names] of tagGroups) {
    for (const name of names || []) {
      const tagId = await resolveOrCreateTag(client, kind, name);
      await client.query('INSERT INTO katalog.game_tags (game_id, tag_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [gameId, tagId]);
    }
  }

  await client.query('DELETE FROM katalog.products WHERE game_id = $1', [gameId]);
  let sortOrder = 10;
  for (const prod of payload.products || []) {
    if (!prod.title || !prod.title.trim()) continue;
    const typeR = await client.query('SELECT id FROM katalog.product_types WHERE lower(name) = lower($1)', [prod.product_type]);
    if (!typeR.rowCount) throw httpError(400, `Unbekannter Produkttyp „${prod.product_type}".`);
    const langId = prod.language ? await languageIdByCode(client, prod.language) : null;
    await client.query(
      `INSERT INTO katalog.products (game_id, product_type_id, title, binding, edition, language_id, isbn, no_isbn, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [gameId, typeR.rows[0].id, prod.title.trim(), prod.binding || null, prod.edition || null, langId, prod.isbn || null, !prod.isbn && prod.no_isbn === true, sortOrder],
    );
    sortOrder += 10;
  }

  await client.query('DELETE FROM katalog.play_sessions WHERE game_id = $1', [gameId]);
  for (const s of payload.play_sessions || []) {
    if (!s.played_on) continue;
    await client.query(
      `INSERT INTO katalog.play_sessions (game_id, played_on, participants, note, summary_url, campaign, campaign_status, campaign_kind, campaign_announcement_url, session_number, role, play_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [gameId, s.played_on, s.participants || null, s.note || null, s.summary_url || null, s.campaign || null,
        s.campaign_status || null, s.campaign_kind || null, s.campaign_announcement_url || null,
        sessionNumber(s.session_number), s.role || null,
        PLAY_MODES.includes(s.play_mode) ? s.play_mode : null],
    );
  }
}

export async function createGame(payload, actor) {
  const errors = validateGamePayload(payload, { forPublish: payload.status === 'published' });
  if (errors.length) throw httpError(422, 'Bitte die markierten Felder prüfen.', { errors });

  if (!payload.confirmDuplicate) {
    const dupes = await findDuplicates({ title: payload.title, language: payload.language, edition: payload.edition });
    if (dupes.length) {
      const exact = dupes.some((d) => d.exact);
      throw httpError(409, exact ? 'Ein identischer Eintrag existiert bereits.' : 'Mögliche Dublette gefunden.', {
        duplicates: dupes, blocking: exact,
      });
    }
  }

  return withTransaction(async (client) => {
    const languageId = await languageIdByCode(client, payload.language || 'de');
    const systemFamilyId = await resolveOrCreate(client, 'system_families', payload.system_family);
    const baseSlug = slugify(payload.title) || 'eintrag';
    const slug = await uniqueSlug(client, baseSlug);

    const ins = await client.query(
      `INSERT INTO katalog.games (
        slug, title, original_title, sort_title, language_id, system_family_id, edition, release_year,
        short_description, long_description, crunch, narrative, fluff, status, editorial_note,
        published_at, wahlomat_profile, wahlomat_notes, usp, usp_source
      ) VALUES (
        $1,$2,$3,$2,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
        CASE WHEN $15 = 'published' THEN now() ELSE NULL END, $16, $17, $18::jsonb, $19
      ) RETURNING id, slug`,
      [
        slug, payload.title.trim(), payload.original_title || null, languageId, systemFamilyId,
        payload.edition || null, payload.release_year || null, payload.short_description.trim(),
        payload.long_description || null, toScale(payload.crunch), toScale(payload.narrative), toScale(payload.fluff),
        payload.status || 'draft', payload.editorial_note || null, payload.status || 'draft',
        toWahlomatProfile(payload.wahlomat_profile), toWahlomatNotes(payload.wahlomat_notes),
        toUsp(payload.usp), toUspSource(payload.usp_source),
      ],
    );
    const gameId = ins.rows[0].id;
    await upsertRelations(client, gameId, payload);
    await logAudit(client, { actor, action: 'insert', entity: 'games', entityId: gameId, diff: { title: payload.title } });
    return { id: gameId, slug: ins.rows[0].slug };
  });
}

export async function updateGame(id, payload, actor) {
  const errors = validateGamePayload(payload, { forPublish: payload.status === 'published' });
  if (errors.length) throw httpError(422, 'Bitte die markierten Felder prüfen.', { errors });

  if (!payload.confirmDuplicate) {
    const dupes = await findDuplicates({ title: payload.title, language: payload.language, edition: payload.edition, excludeId: id });
    if (dupes.length) {
      const exact = dupes.some((d) => d.exact);
      throw httpError(409, exact ? 'Ein identischer Eintrag existiert bereits.' : 'Mögliche Dublette gefunden.', {
        duplicates: dupes, blocking: exact,
      });
    }
  }

  return withTransaction(async (client) => {
    const before = await client.query('SELECT title, slug, status FROM katalog.games WHERE id = $1', [id]);
    if (!before.rowCount) throw httpError(404, 'Eintrag nicht gefunden.');

    const languageId = await languageIdByCode(client, payload.language || 'de');
    const systemFamilyId = await resolveOrCreate(client, 'system_families', payload.system_family);
    // Slug nur bei geändertem Titel neu bilden – sonst brechen bestehende Links.
    const titleChanged = before.rows[0].title !== payload.title.trim();
    const slug = titleChanged
      ? await uniqueSlug(client, slugify(payload.title) || 'eintrag', id)
      : before.rows[0].slug;
    const wasPublished = before.rows[0].status === 'published';
    const willPublish = payload.status === 'published';

    await client.query(
      `UPDATE katalog.games SET
        slug=$1, title=$2, original_title=$3, sort_title=$2, language_id=$4, system_family_id=$5,
        edition=$6, release_year=$7, short_description=$8, long_description=$9,
        crunch=$10, narrative=$11, fluff=$12, status=$13, editorial_note=$14,
        published_at = CASE WHEN $16 = 'published' AND published_at IS NULL THEN now() ELSE published_at END,
        wahlomat_profile = CASE WHEN $17 THEN $18::jsonb ELSE wahlomat_profile END,
        wahlomat_notes = CASE WHEN $19 THEN $20::jsonb ELSE wahlomat_notes END,
        usp = CASE WHEN $21 THEN $22::jsonb ELSE usp END,
        usp_source = CASE WHEN $23 THEN $24 ELSE usp_source END
      WHERE id = $15`,
      [
        slug, payload.title.trim(), payload.original_title || null, languageId, systemFamilyId,
        payload.edition || null, payload.release_year || null, payload.short_description.trim(),
        payload.long_description || null, toScale(payload.crunch), toScale(payload.narrative), toScale(payload.fluff),
        payload.status || 'draft', payload.editorial_note || null, id, payload.status || 'draft',
        // Nur überschreiben, wenn das Feld mitgeschickt wird -- ältere
        // Formulare/Skripte ohne Wahlomat-Werte löschen sie so nicht.
        Object.prototype.hasOwnProperty.call(payload, 'wahlomat_profile'), toWahlomatProfile(payload.wahlomat_profile),
        Object.prototype.hasOwnProperty.call(payload, 'wahlomat_notes'), toWahlomatNotes(payload.wahlomat_notes),
        Object.prototype.hasOwnProperty.call(payload, 'usp'), toUsp(payload.usp),
        Object.prototype.hasOwnProperty.call(payload, 'usp_source'), toUspSource(payload.usp_source),
      ],
    );
    await upsertRelations(client, id, payload);
    const action = !wasPublished && willPublish ? 'publish' : 'update';
    await logAudit(client, { actor, action, entity: 'games', entityId: id, diff: { title: payload.title } });
    return { id, slug };
  });
}

export async function setGameStatus(id, status, actor) {
  if (!['draft', 'published', 'archived'].includes(status)) throw httpError(400, 'Ungültiger Status.');
  return withTransaction(async (client) => {
    const before = await client.query('SELECT status, crunch, narrative FROM katalog.games WHERE id = $1', [id]);
    if (!before.rowCount) throw httpError(404, 'Eintrag nicht gefunden.');
    if (status === 'published' && (before.rows[0].crunch === null || before.rows[0].narrative === null)) {
      throw httpError(422, 'Zum Veröffentlichen müssen Crunch und Narrativ gesetzt sein.');
    }
    await client.query(
      `UPDATE katalog.games SET status=$1, published_at = CASE WHEN $1='published' AND published_at IS NULL THEN now() ELSE published_at END
       WHERE id = $2`, [status, id],
    );
    const action = status === 'archived' ? 'archive' : status === 'published' ? 'publish' : 'restore';
    await logAudit(client, { actor, action, entity: 'games', entityId: id, diff: { status: { vorher: before.rows[0].status, nachher: status } } });
    return { id, status };
  });
}

export async function deleteGame(id, force, actor) {
  if (!force) return setGameStatus(id, 'archived', actor);
  return withTransaction(async (client) => {
    const r = await client.query('SELECT title FROM katalog.games WHERE id = $1', [id]);
    if (!r.rowCount) throw httpError(404, 'Eintrag nicht gefunden.');
    await client.query('DELETE FROM katalog.games WHERE id = $1', [id]);
    await logAudit(client, { actor, action: 'delete', entity: 'games', entityId: id, diff: { title: r.rows[0].title } });
    return { id, deleted: true };
  });
}

// ------------------------------------------------------------- Stammdaten
const MASTER = {
  publishers: { table: 'publishers', hasSlug: true },
  'system-families': { table: 'system_families', hasSlug: true },
  'product-types': { table: 'product_types', hasSlug: true },
  tags: { table: 'tags', hasSlug: true, needsKind: true },
};

export function masterConfig(kind) {
  const cfg = MASTER[kind];
  if (!cfg) throw httpError(404, 'Unbekannte Stammdaten-Kategorie.');
  return cfg;
}

export async function createMasterEntry(kind, name, tagKind, actor) {
  const cfg = masterConfig(kind);
  const trimmed = String(name).trim();
  if (trimmed.length < 2) throw httpError(400, 'Name muss mindestens 2 Zeichen haben.');
  const slug = slugify(trimmed);
  const cols = cfg.needsKind ? '(kind, name, slug)' : '(name, slug)';
  const vals = cfg.needsKind ? [tagKind, trimmed, slug] : [trimmed, slug];
  const params = vals.map((_, i) => `$${i + 1}`).join(',');
  const r = await pool.query(`INSERT INTO katalog.${cfg.table} ${cols} VALUES (${params}) RETURNING id`, vals);
  await logAudit(pool, { actor, action: 'insert', entity: cfg.table, entityId: r.rows[0].id, diff: { name: trimmed } });
  return r.rows[0];
}

export async function renameMasterEntry(kind, id, name, actor) {
  const cfg = masterConfig(kind);
  const trimmed = String(name).trim();
  if (trimmed.length < 2) throw httpError(400, 'Name muss mindestens 2 Zeichen haben.');
  const r = await pool.query(`UPDATE katalog.${cfg.table} SET name=$1, slug=$2 WHERE id=$3 RETURNING id`, [trimmed, slugify(trimmed), id]);
  if (!r.rowCount) throw httpError(404, 'Nicht gefunden.');
  await logAudit(pool, { actor, action: 'update', entity: cfg.table, entityId: id, diff: { name: trimmed } });
  return r.rows[0];
}

// Webseite eines Verlags (leer = entfernen). Ohne Schema wird https:// ergänzt.
// Kurzerklärung eines Begriffs (ein Satz, öffentlich sichtbar). Leer = keine Erklärung.
export async function setTagDescription(id, description, actor) {
  const text = String(description ?? '').trim().replace(/\s+/g, ' ');
  if (text.length > 300) throw httpError(400, 'Die Erklärung darf höchstens 300 Zeichen haben.');
  const r = await pool.query(
    `UPDATE katalog.tags t SET description = $1
     FROM (SELECT id, description FROM katalog.tags WHERE id = $2) old
     WHERE t.id = old.id RETURNING t.id, t.name, old.description AS old_description`,
    [text || null, id],
  );
  if (!r.rowCount) throw httpError(404, 'Nicht gefunden.');
  await logAudit(pool, { actor, action: 'update', entity: 'tags', entityId: id, diff: { name: r.rows[0].name, description: { from: r.rows[0].old_description, to: text || null } } });
  return { id: r.rows[0].id, description: text || null };
}

export async function setPublisherWebsite(id, website, actor) {
  let url = String(website ?? '').trim();
  if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
  if (url && (!/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(url) || url.length > 300)) {
    throw httpError(400, 'Bitte eine gültige Webadresse angeben (z. B. https://verlag.de).');
  }
  const r = await pool.query(
    `UPDATE katalog.publishers p SET website = $1, updated_at = now()
     FROM (SELECT id, website FROM katalog.publishers WHERE id = $2) old
     WHERE p.id = old.id RETURNING p.id, p.website, old.website AS old_website`,
    [url || null, id],
  );
  if (!r.rowCount) throw httpError(404, 'Nicht gefunden.');
  const { old_website: before } = r.rows[0];
  if ((before || null) !== (url || null)) {
    await logAudit(pool, { actor, action: 'update', entity: 'publishers', entityId: id, diff: { website: `${before || '–'} → ${url || '–'}` } });
  }
  return { id: r.rows[0].id, website: r.rows[0].website };
}

export async function deleteMasterEntry(kind, id, actor) {
  const cfg = masterConfig(kind);
  try {
    const r = await pool.query(`DELETE FROM katalog.${cfg.table} WHERE id=$1 RETURNING id`, [id]);
    if (!r.rowCount) throw httpError(404, 'Nicht gefunden.');
    await logAudit(pool, { actor, action: 'delete', entity: cfg.table, entityId: id });
  } catch (err) {
    if (err.code === '23503') throw httpError(409, 'Wird noch verwendet und kann nicht gelöscht werden.');
    throw err;
  }
}

export { httpError };
