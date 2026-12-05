// RPG-Wahlomat: sieben Schritte – Vor dem Start (Name, Gruppe, Blaupause),
// Genre, Ton, Spielstil, Figuren & Freiheit, Regeln und Welt (Crunch,
// Simulation, Narrativ, Fluff, Vorbereitungsaufwand) und Prioritäten, danach ein
// Ranking der eigenen Sammlung. Genre, Ton und Spielstil haben je eine
// Tag-Matrix, aus der man 0–3 Untergenres, Untertöne bzw. Fokus-Tags wählt.
//
// Datengrundlage pro Frage (wichtig für die Einschätzung der Ergebnisse):
//  - Genre, Ton, Crunch/Narrativ/Fluff: exakte Werte aus dem Katalog
//    (genre_setting_top, tone_theme_top, crunch/narrative/fluff-Skalen).
//    Die Auswahllisten werden bei jedem Aufruf live aus den tatsächlich
//    vergebenen Tags gebaut -- neue Top-Genres/-Tones tauchen also
//    automatisch auf, nichts ist hartkodiert.
//  - Spielstil/Aktivitäten: aus Spielfokus-Tags abgeleitet (play_focus).
//  - Simulation und Vorbereitungsaufwand: recherchierte Werte aus
//    games.wahlomat_profile (öffentlich auf der Detailseite); fehlt einer, gilt 3.
//  - Bedrohung/Druck, Folgen des Scheiterns,
//    Figurenkompetenz, Handlungsfreiheit: kommen aus den internen
//    Wahlomat-Werten (games.wahlomat_profile, nur im Admin sichtbar). Fehlt
//    ein Wert, wird er wie früher geschätzt: aus der vollen
//    Tag-Palette eines Spiels (Top+Sub-Genre, Top+Sub-Tone, Spielfokus)
//    gezählt werden -- je mehr passende Signal-Tags ein Spiel trägt, desto
//    weiter schlägt der Wert aus 3 (Mitte) aus. Das ist präziser als eine
//    grobe Genre-Schublade, bleibt aber eine Näherung, keine recherchierte
//    Tatsache wie Crunch/Narrativ/Fluff.
import { api } from './api.js';
import { el, esc, toast, uspList } from './ui.js';
import { tagInfo, tagDescription } from './tags.js';

const B = {
  genre: { total: 7, max: 4, key: 'genre', labels: {} },
  ton: { total: 7, max: 4, key: 'ton', labels: {} },
  aktivitaeten: {
    total: 7, max: 4, key: 'aktivitaeten',
    labels: { kampf_taktik: 'Kämpfen & taktisch planen', erkundung: 'Erkunden & entdecken', ermittlung: 'Ermitteln & Rätsel lösen', soziale_szenen: 'Beziehungen & Rollenspiel', survival: 'Überleben & Ressourcen', weltgestaltung: 'Welt, Basis & Fraktionen' },
  },
};

// Gewichte so kalibriert, dass bei gemischten Antworten Genre, Ton und
// Spielstil je etwa 12–14 % der Unterschiede zwischen den Spielen ausmachen und
// die übrigen acht Bereiche je etwa 7–8 % (Härte = Bedrohung + Scheitern).
// Simulation braucht etwas mehr Gewicht als Fluff, weil die meisten Spiele
// zwischen 1,5 und 2,5 liegen und ein Regler dort weniger trennt.
// Die Zahlen selbst sind deshalb ungleich: Ja/Nein-Fragen (Genre, Ton) trennen
// stärker als Regler mit Teilpunkten, und fast jedes Spiel trifft irgendeinen
// Spielstil. Gemessen mit zufälligen Profilen gegen die Katalogdaten (neu
// kalibriert Dez. 2026; scripts/check-wahlomat.mjs prüft die Anteile).
const W = { genre: 6, tone: 5.5, threat: 4.5, activities: 6, agency: 11, figures: 10, lethality: 4.5, crunch: 11, narrativ: 10, fluff: 8, simulation: 9.5, vorbereitung: 9, subGenre: 8, subTon: 8, fokus: 8 };

// Tag-Matrizen: je Kategorie 0–5 Begriffe. Die Auswahllisten entstehen beim
// Laden aus den tatsächlich vergebenen Tags (siehe renderWahlomat).
const TAG_MAX = 5;
const TAG_KINDS = {
  subGenre: { label: 'Untergenres', source: 'genre_setting', step: 2, comp: 'Untergenre', full: 2 },
  subTon: { label: 'Untertöne', source: 'tone_theme', step: 3, comp: 'Unterton', full: 3 },
  fokus: { label: 'Spielfokus', source: 'play_focus', step: 4, comp: 'Fokus', full: 4 },
};
// Begriffe, die im Fragebogen als eine Option erscheinen und gleich zählen:
// Wer die Option wählt, trifft jedes Spiel mit einem der beiden Begriffe.
const WEIRD = 'Weird Fantasy / Weird Fiction';
const TAG_ALIASES = { subGenre: { 'Weird Fantasy': WEIRD, 'Weird Fiction': WEIRD } };
const aliasTags = (kind, tags) => [...new Set((tags || []).map((t) => TAG_ALIASES[kind]?.[t] || t))];
const TAG_OPTIONS = { subGenre: new Map(), subTon: new Map(), fokus: new Map() };
// Alle vergebenen Begriffe (auch die im Fragebogen ausgeblendeten mit weniger als drei Spielen):
// gespeicherte Antworten behalten solche Begriffe und werten sie weiter.
const TAG_KNOWN = { subGenre: new Map(), subTon: new Map(), fokus: new Map() };
// Thematische Gruppen für die langen Matrizen (von Hand gepflegt). Neue
// Begriffe, die hier fehlen, landen unter „Weitere“.
const TAG_GROUPS = {
  subGenre: [
    ['Fantasy', ['High Fantasy', 'Dark Fantasy', 'Low Fantasy', WEIRD, 'Sword & Sorcery', 'Urban Fantasy', 'Märchenfantasy', 'Asiatische Martial-Arts-Welt']],
    ['Historisch & Urzeit', ['Mittelalter', 'Antike', 'Viktorianisch', 'Primal Punk']],
    ['Krimi, Noir & Action', ['Krimi', 'Noir', 'Cinematic Action']],
    ['Science-Fiction', ['Space Opera', 'Low-Fi Sci-Fi']],
    ['Universal', ['Generisch']],
  ],
  subTon: [
    ['Leicht & humorvoll', ['Verspielt', 'Warmherzig', 'Gemütlich', 'Skurril', 'Schwarzer Humor']],
    ['Action & Abenteuer', ['Pulp', 'Actionreich', 'Entdeckergeist', 'Episch', 'Folkloristisch']],
    ['Düster & unheimlich', ['Unheimlich', 'Existenzielle Angst', 'Klaustrophobisch', 'Brutal', 'Grimdark', 'Konsequenzenreich', 'Überlebenskampf', 'Verfall', 'Verbotene Magie', 'Geheimnisse']],
    ['Macht, Intrige & Gesellschaft', ['Machtstreben', 'Höfische Intrige', 'Fraktionskonflikt', 'Kulturkonflikt', 'Konzernmacht', 'Korrupt', 'Verrat', 'Geheimbund', 'Straßenleben', 'Gesellschaftliche Ausgrenzung']],
    ['Figuren & Gefühle', ['Persönliches Wachstum', 'Teamgeist', 'Verantwortung', 'Opferbereitschaft', 'Verlust', 'Rivalität', 'Moralische Grauzonen']],
  ],
  fokus: [
    ['Kampf & Action', ['Kampf / Taktik', 'Action', 'Missionen / Aufträge']],
    ['Erkunden & Reisen', ['Erkundung', 'Dungeon-Crawls', 'Reise']],
    ['Ermitteln & Rätseln', ['Ermittlungen', 'Mystery', 'Rätsel', 'kreative Problemlösung']],
    ['Beziehungen & Intrigen', ['Charakterspiel', 'Charakterentwicklung', 'Soziale Konflikte', 'Intrigen']],
    ['Überleben & Aufbau', ['Überleben', 'Ressourcenmanagement', 'Fraktionen', 'Aufbau einer Festung']],
  ],
};

const FIGURE_OPTIONS = [
  [1.5, 'Alltagsmenschen in einer außergewöhnlichen Lage'],
  [2, 'Neulinge, Außenseiter:innen oder Underdogs'],
  [3, 'Fähige Abenteurer:innen'],
  [4, 'Profis und Spezialist:innen'],
  [5, 'Große Held:innen oder außergewöhnliche Wesen'],
];

// Interner Label (muss zu den Komponenten-Labels in scoreGame() passen) +
// Anzeigetext für die optionale Prioritäten-Auswahl im letzten Schritt.
const PRIORITY_OPTIONS = [
  ['Genre', 'Genre'],
  ['Ton', 'Ton'],
  ['Härte', 'Härte (Bedrohung & Scheitern)'],
  ['Spielstil', 'Spielstil / Aktivitäten'],
  ['Freiheit', 'Handlungsfreiheit'],
  ['Figurenbild', 'Figurenkompetenz'],
  ['Crunch', 'Crunch (Detailgrad der Regeln)'],
  ['Narrativ', 'Erzählmechanik (Narrativ)'],
  ['Fluff', 'Welttiefe (Ausarbeitung der Spielwelt)'],
  ['Simulation', 'Simulation (Realismus der Regeln)'],
  ['Vorbereitung', 'Vorbereitungsaufwand'],
];
const PRIORITY_MAX = 3;
// Regler-Schlüssel -> internes Komponenten-Label (für "Egal": abgewählte Regler
// im Prioritäten-Schritt sperren und im Ergebnis benennen).
const SCALAR_TO_PRIORITY = { gefahr: 'Härte', handlungsfreiheit: 'Freiheit', letalitaet: 'Härte', figurenkompetenz: 'Figurenbild', crunch: 'Crunch', narrativ: 'Narrativ', fluff: 'Fluff', simulation: 'Simulation', vorbereitung: 'Vorbereitung' };
const PRIORITY_BOOST = 1.5;

// Einzelfragen mit Regler 1-5, je Schritt zugeordnet.
const RANGES = {
  // Eine Frage für Bedrohung UND Scheitern-Folgen: Die beiden wurden fast
  // immer gleich beantwortet. Der Wert gilt für beide Achsen.
  5: [['gefahr', 'Wie hart soll es werden?', '1 = gemütlich, Scheitern kostet wenig · 5 = gnadenlos, Figurentod jederzeit möglich'], ['handlungsfreiheit', 'Wie offen soll die Handlung sein?', '1 = klarer Auftrag · 5 = Gruppe setzt Ziele und Richtung']],
  6: [['crunch', 'Wie detailliert sollen die Regeln sein?', '1 = sehr leicht, wenige Werte · 5 = sehr regelreich (viele Teilsysteme und Sonderregeln, Charakterbau …)'], ['simulation', 'Wie realistisch sollen die Regeln die Welt abbilden?', '1 = abstrakt, Regeln dienen der Dramaturgie · 5 = Simulation bis ins Detail'], ['narrativ', 'Wie stark sollen die Regeln narratives Spiel unterstützen?', '1 = klassisch, Regeln lösen Aktionen auf · 5 = die Regeln drehen sich ums gemeinsame Erzählen'], ['fluff', 'Wie ausgearbeitet soll die Spielwelt sein?', '1 = loser Rahmen, viel selbst ausdenken · 5 = viel Lore: Geschichte, Orte, Fraktionen, Hintergrundmaterial'], ['vorbereitung', 'Wie viel Vorbereitung soll es vor dem ersten Abend sein?', '1 = sofort loslegen · 5 = sich gründlich in Welt, Kampagne und Regeln einlesen']],
};
// Ein Satz je Stufe: Unter dem Regler steht, was der gewählte Wert bedeutet.
const RANGE_DESC = {
  gefahr: ['Gemütlich – kaum Gefahr, Scheitern sorgt höchstens für Umwege.', 'Leichte Spannung – Rückschläge, aber selten ernste Folgen.', 'Spürbare Gefahr – Scheitern tut weh, die Figuren kommen meist durch.', 'Hart – ständiger Druck, Verluste und Figurentod sind möglich.', 'Gnadenlos – existenzielle Bedrohung, Figuren sterben schnell.'],
  handlungsfreiheit: ['Klarer Auftrag – die Handlung ist weitgehend vorgegeben.', 'Feste Abenteuer mit Spielraum, wie die Gruppe sie löst.', 'Mischung aus vorbereiteten Abenteuern und eigenen Zielen.', 'Offene Welt – die Gruppe entscheidet meist selbst, wohin es geht.', 'Sandbox – die Gruppe setzt Ziele und Richtung komplett selbst.'],
  crunch: ['Kaum Regeln – ein Wurf entscheidet, es gibt nur wenige Werte.', 'Ein paar Werte, kaum Sonderregeln, in 15 Minuten erklärt.', 'Solides Regelwerk – Fertigkeiten, Kampf und einige Sonderregeln.', 'Regelreich – viele Teilsysteme und Sonderregeln, Charakterbau lohnt sich.', 'Sehr regelreich – eigene Regeln für Kampf, Verletzungen, Ausrüstung und mehr.'],
  narrativ: ['Klassisch – Regeln lösen Aktionen auf, erzählt wird frei drumherum.', 'Wenig Erzählmechanik – gutes Rollenspiel wird hier und da belohnt.', 'Ausgewogen – einige Regeln fördern Drama, Charakterspiel und Wendungen.', 'Stark – Mechaniken treiben Szenen und Konflikte an, die Spieler:innen bringen eigene Fakten ein.', 'Durchgehend narrativ – die Regeln dienen dem Erzählen, alle gestalten Handlung und Welt mit.'],
  simulation: ['Abstrakt – die Regeln dienen der Dramaturgie, nicht der Realität.', 'Überwiegend abstrakt mit ein paar bodenständigen Details.', 'Einzelne bodenständige Teilsysteme, etwa Vorräte, Licht oder Verletzungen.', 'Realitätsnah – vieles verhält sich, wie man es in der Welt erwarten würde.', 'Simulation bis ins Detail – Wunden, Ausrüstung und Alltag folgen genauen Regeln.'],
  vorbereitung: ['Sofort loslegen – auspacken, kurz erklären, spielen.', 'Kurz vorbereiten – ein Heft oder ein paar Seiten lesen.', 'Ein Abenteuer lesen und Szenen vorbereiten.', 'Aufwendig – eine dichte Welt verinnerlichen oder eine Kampagne aufbauen.', 'Sehr aufwendig – Welt, Kampagne und viele Regeln gründlich einlesen.'],
  fluff: ['Loser Rahmen – fast alles denkt sich die Gruppe selbst aus.', 'Knappe Welt mit ein paar Eckpunkten.', 'Solide ausgearbeitete Welt mit Orten und Fraktionen.', 'Umfangreiche Welt mit viel Hintergrund und Abenteuern.', 'Enzyklopädisch – Geschichte, Karten und Material ohne Ende.'],
};

const STEPS = [
  { n: 1, title: 'Vor dem Start', lede: '', setup: true },
  { n: 2, title: 'Genre & Setting', lede: 'Welche Art Welt soll deine Geschichte tragen?', budget: 'genre', budgetLegend: 'Welche Welten interessieren dich?' },
  { n: 3, title: 'Ton & Themen', lede: 'Welche Stimmung soll deine Runde prägen?', budget: 'ton', budgetLegend: 'Welcher Grundton passt zu dir?' },
  { n: 4, title: 'Spielstil', lede: 'Was möchtest du am Tisch überwiegend tun?', budget: 'aktivitaeten', budgetLegend: 'Worauf soll der Fokus liegen?' },
  { n: 5, title: 'Figuren, Härte & Freiheit', lede: 'Wen spielst du, wie hart darf die Welt sein – und wie offen die Handlung?' },
  { n: 6, title: 'Regeln, Welt & Vorbereitung', lede: 'Wie viel System, wie viel Realismus, wie viel gemeinsame Gestaltung, wie viel ausgearbeitete Welt – und wie viel Vorbereitung willst du?' },
  { n: 7, title: 'Prioritäten', lede: 'Optional: Was soll im Ergebnis besonders stark zählen?', priorities: true },
];

// Kurze Erklärungen ("Was ist gemeint?") je Frage – bewusst ohne Beispielspiele,
// damit die Antworten nicht durch bekannte Titel vorgeprägt werden.
const HELP = {
  genre: { text: 'Die Art Welt, in der die Geschichten spielen: Fantasy, Science-Fiction, Horror, Gegenwart … Markiere, was dich reizt („Sehr gern“ zählt doppelt so viel wie „Gern“) und was du lieber nicht spielen willst („Eher nicht“). Alles andere bleibt „Egal“ und zählt nicht.' },
  ton: { text: 'Die Grundstimmung am Tisch – unabhängig vom Setting. Eine Fantasywelt kann gemütlich-humorvoll oder bitter-düster sein; hier geht es um das Gefühl, nicht um die Welt.' },
  aktivitaeten: { text: 'Womit möchtest du die meiste Spielzeit verbringen? Kämpfen = Gefechte und Taktik stehen im Mittelpunkt. Erkunden = unbekannte Orte, Dungeons, Reisen. Ermitteln = Rätsel, Spuren, Intrigen. Beziehungen = Gespräche, Gefühle, Figurenspiel. Überleben = knappe Vorräte, harte Umgebung. Welt & Fraktionen = eigene Basis, Gruppen, Einfluss aufbauen.' },
  gefahr: { text: 'Wie viel Druck spüren die Figuren – und was passiert, wenn etwas schiefgeht? Niedrig: gemütlich, Rückschläge bleiben ohne große Folgen. Hoch: ständige Bedrohung, Figuren können sterben oder dauerhaft verlieren. Das ist unabhängig vom Genre – auch ein Fantasyspiel kann sehr behaglich sein.' },
  handlungsfreiheit: { text: 'Wer setzt die Ziele? Gibt das Spiel eher Aufträge und Szenarien vor, die die Gruppe abarbeitet, oder entscheidet die Gruppe selbst, wohin es geht und was sie erreichen will (Sandbox)? Gemeint ist die Wahl der Ziele, nicht der Lösungsweg: Auch bei einem klaren Auftrag kann die Gruppe frei entscheiden, wie sie ihn löst.' },
  figurenkompetenz: { text: 'Wie fähig sind die Figuren zu Beginn im Vergleich zur Welt? Kleine Leute, die über sich hinauswachsen – oder Profis und Held:innen, die von Anfang an glänzen?' },
  crunch: { text: 'Wie umfangreich und detailliert sind die Regeln? Niedrig: wenige Werte, die meisten Situationen entscheidet ein einfacher Wurf. Hoch: eigene Regeln für Kampf, Verletzungen, Ausrüstung, Reisen und mehr.' },
  narrativ: { text: 'Steuern die Regeln nur, ob eine Aktion gelingt – oder auch, wie sich die Geschichte entwickelt? Niedrig: Würfel entscheiden über Treffer und Erfolg, die Handlung erzählt die Spielleitung frei drumherum. Hoch: Regeln für Szenen, Dramatik und Wendungen; Spieler:innen dürfen oft selbst Fakten über die Welt festlegen, nicht nur über ihre Figur.' },
  simulation: { text: 'Wie realistisch bilden die Regeln die Welt ab – unabhängig davon, wie viele Regeln es gibt? Niedrig: Regeln dienen der Spannung und Dramaturgie, Ausrüstung und Wunden bleiben abstrakt. Hoch: Verletzungen, Vorräte, Reisen und Alltag folgen nachvollziehbaren, realitätsnahen Regeln.' },
  vorbereitung: { text: 'Wie viel muss vor dem ersten Abend gelesen und vorbereitet werden – von der Spielleitung oder, bei Spielen ohne Spielleitung, von der Gruppe? Niedrig: auspacken und loslegen. Hoch: sich in eine dichte Welt, eine Kampagne und viele Regeln einlesen. Manche lieben genau das, andere wollen schnell spielen.' },
  fluff: { text: 'Wie ausgearbeitet ist die Welt – wie viel Lore gibt es? Gemeint ist alles offiziell Veröffentlichte: Geschichte, Orte, Fraktionen, Abenteuer. Niedrig: ein loser Rahmen, den die Gruppe selbst füllt. Hoch: viele Bücher voller Hintergrund.' },
  tags: { text: 'Optional: Wähle bis zu fünf Begriffe, die für dich infrage kommen. Du musst nicht alle in einem Spiel wiederfinden: Ein Spiel passt voll, wenn seine eigenen Begriffe dieser Art in deiner Auswahl liegen. Mehrere Begriffe sind Alternativen. Die Zahl dahinter zeigt, wie viele Spiele den Begriff tragen.' },
  priorities: { text: 'Jede Frage zählt normalerweise mit ihrem festen Gewicht ins Ergebnis. Was du hier ankreuzt, zählt anderthalbmal so viel – etwa „Crunch“, wenn dir die Regelmenge wichtiger ist als alles andere. Nicht Angekreuztes zählt weiter ganz normal mit, es wird nichts ausgeblendet. Wer nichts wählt, bekommt ein ausgewogenes Ergebnis.' },
};

// ---- Spielstil/Aktivitäten aus Spielfokus- und Spielweise-Tags abgeleitet. Nur Namen,
// die es als Tag gibt – das Prüfskript (scripts/check-wahlomat.mjs) achtet darauf.
const AKTIVITAETEN_TAGS = {
  kampf_taktik: new Set(['Missionen / Aufträge', 'Kampf / Taktik', 'Action']),
  erkundung: new Set(['Erkundung', 'Dungeon-Crawls', 'Reise']),
  ermittlung: new Set(['Rätsel', 'Ermittlungen', 'Mystery', 'Intrigen', 'kreative Problemlösung']),
  soziale_szenen: new Set(['Charakterentwicklung', 'Charakterspiel', 'Soziale Konflikte', 'Erzählorientiert']),
  survival: new Set(['Überleben', 'Ressourcenmanagement', 'Old-School-Spiel']),
  weltgestaltung: new Set(['Gemeinsamer Weltenbau', 'Fraktionen', 'Aufbau einer Festung', 'Sandbox']),
};

// ---- Signal-Tagsets für die vier nicht direkt im Katalog erfassten Achsen.
// Bewusst breit über Top+Sub-Genre, Top+Sub-Tone UND Spielfokus gestreut,
// damit tatsächlich die recherchierten Sub-Tone-Tags (die genauesten Daten,
// die wir pro Spiel haben) mit einfließen statt nur grobe Genre-Schubladen.
const SIGNALS = {
  gefahrHigh: new Set(['Existenzielle Angst', 'Brutal', 'Klaustrophobisch', 'Überlebenskampf', 'Horror', 'Überleben', 'Konsequenzenreich']),
  gefahrLow: new Set(['Gemütlich', 'Warmherzig', 'Verspielt', 'Einsteigerfreundlich', 'Kinderfreundlich / Familienrunden']),

  letalHigh: new Set(['Verlust', 'Opferbereitschaft', 'Existenzielle Angst', 'Brutal', 'Überlebenskampf', 'Konsequenzenreich', 'Old-School-Spiel', 'Dungeon-Crawls']),
  letalLow: new Set(['Gemütlich', 'Kinderfreundlich / Familienrunden', 'Einsteigerfreundlich', 'Verspielt']),

  figHigh: new Set(['Heroisch', 'Superhelden', 'Cinematic Action', 'Episch']),
  figLow: new Set(['Kinderfreundlich / Familienrunden', 'Schnelle Charaktererstellung']),

  handlHigh: new Set(['Sandbox', 'Sandbox-Szenarien', 'Gemeinsamer Weltenbau', 'Fraktionen', 'Aufbau einer Festung', 'Improvisation', 'Freie Weltgestaltung']),
  handlLow: new Set(['Missionen / Aufträge', 'Cinematic Action']),
};

function anyCount(tags, set) { return tags.filter((t) => set.has(t)).length; }

// Zählbasierte Schätzung statt starrer Wenn/Sonst-Stufen: je mehr Signal-Tags
// in eine Richtung zeigen, desto weiter weicht der Wert von der Mitte (3) ab.
// Das verhindert, dass viele unterschiedliche Spiele auf denselben groben
// Wert kollabieren.
function scaleFromTags(tags, highSet, lowSet, step = 0.45) {
  const value = 3 + (anyCount(tags, highSet) - anyCount(tags, lowSet)) * step;
  return Math.min(5, Math.max(1, Math.round(value * 2) / 2));
}

function automaticProfile(game) {
  // Spielweise-Tags (play_style) zählen für die Schätzungen mit – früher standen sie im Spielfokus.
  const focusAndStyle = [...game.play_focus, ...(game.play_style || [])];
  const allTags = [...game.genre_setting_top, ...game.genre_setting, ...focusAndStyle, ...game.tone_theme_top, ...game.tone_theme];
  const aktivitaeten = {};
  Object.entries(AKTIVITAETEN_TAGS).forEach(([key, set]) => { aktivitaeten[key] = anyCount(focusAndStyle, set) ? 4 : 1.5; });

  return {
    gefahr: scaleFromTags(allTags, SIGNALS.gefahrHigh, SIGNALS.gefahrLow),
    letalitaet: scaleFromTags(allTags, SIGNALS.letalHigh, SIGNALS.letalLow),
    figurenkompetenz: scaleFromTags(allTags, SIGNALS.figHigh, SIGNALS.figLow),
    handlungsfreiheit: scaleFromTags(allTags, SIGNALS.handlHigh, SIGNALS.handlLow),
    aktivitaeten,
  };
}

const WAHLOMAT_AXES = ['gefahr', 'letalitaet', 'figurenkompetenz', 'handlungsfreiheit', 'simulation', 'vorbereitung'];

function buildGames(catalog) {
  if (!catalog || !Array.isArray(catalog.games) || !catalog.games.length) {
    throw new Error('Der Katalog enthält kein gültiges Spiele-Array.');
  }
  return catalog.games.map((game) => {
    const g = {
      genre_setting_top: game.genre_setting_top || [], genre_setting: game.genre_setting || [],
      play_focus: game.play_focus || [], play_style: game.play_style || [], tone_theme_top: game.tone_theme_top || [], tone_theme: game.tone_theme || [],
    };
    return {
      id: game.slug,
      title: game.title,
      language: game.language,
      system_family: game.system_family,
      genre: g.genre_setting_top,
      ton: g.tone_theme_top,
      crunch: Number(game.crunch ?? 3),
      narrativ: Number(game.narrative ?? 3),
      fluff: Number(game.fluff ?? 3),
      subGenre: aliasTags('subGenre', g.genre_setting), subTon: g.tone_theme, fokus: g.play_focus,
      usp: Array.isArray(game.usp) ? game.usp : [],
      simulation: 3, vorbereitung: 3,
      ...automaticProfile(g),
      // Im Admin gepflegte Werte haben Vorrang vor der Tag-Schätzung.
      ...Object.fromEntries(Object.entries(game.wahlomat_profile || {})
        .filter(([key, v]) => WAHLOMAT_AXES.includes(key) && Number.isFinite(Number(v)))
        .map(([key, v]) => [key, Number(v)])),
    };
  });
}

// Nähe auf den 1-5-Skalen: ab 3 Punkten Abstand gibt es nichts mehr. Vorher
// lief die Gerade bis Abstand 4, dadurch unterschied ein Regler kaum zwischen
// 2,5 und 3 -- alle acht Regler zusammen machten nur ein Fünftel der
// Score-Unterschiede aus, Genre/Ton/Spielstil den Rest.
function proximity(gameValue, desiredValue) { return Math.max(0, 1 - Math.abs(Number(gameValue) - Number(desiredValue)) / 3); }
// Genre, Ton und Spielstil: Pro Spiel zählt der beste Treffer EINMAL
// („Sehr gern“ voll, „Gern“ halb – relativ zum höchsten vergebenen Wunsch),
// weitere Treffer bringen nichts dazu. Hat das Spiel etwas mit „Eher nicht“,
// wird ebenfalls einmal abgezogen, und zwar genau so viel, wie „Gern“ gebracht
// hätte. So bleibt die Rechnung nachvollziehbar und Mischspiele werden nicht
// bevorzugt, nur weil sie viele Tags tragen.
// „Eher nicht“ ist das Gegenstück zu „Gern“ (-2 gegen +2), kein Ausschluss.
// Ältere Antworten mit -1 gelten als -2.
const MEH = -2;
const hasWish = (tags, wishes) => tags.some((t) => (wishes[t] || 0) > 0);
const disliked = (tags, wishes) => tags.filter((t) => (wishes[t] || 0) < 0);
const SEHR_GERN = 4;
function tagScore(tags, wishes) {
  const top = Math.max(0, ...Object.values(wishes));
  if (!top) {
    // Nur Ablehnungen („Horror eher nicht“, sonst nichts): Alles, was nicht
    // abgelehnt ist, passt voll; ein abgelehnter Begriff kostet so viel, wie
    // „Gern“ gegenüber „Sehr gern“ bringt (-2 von 4 = halbe Punkte).
    if (!Object.values(wishes).some((v) => v < 0)) return 0;
    return 1 + Math.min(0, ...tags.map((t) => wishes[t] || 0)) / SEHR_GERN;
  }
  if (!tags.length) return 0;
  const values = tags.map((t) => wishes[t] || 0);
  return (Math.max(0, ...values) + Math.min(0, ...values)) / top;
}
// Universalsysteme haben kein festes Genre: Sie passen zu jedem Wunschgenre
// halb (wie „Gern“ gegenüber „Sehr gern“). Wer „Universal“ selbst bewertet,
// bekommt genau diese Bewertung.
const UNIVERSAL = 'Universal';
function universalJoker(tags, wishes) {
  const top = Math.max(0, ...Object.values(wishes));
  return tags.includes(UNIVERSAL) && !wishes[UNIVERSAL] && top > 0;
}
function genreScore(tags, wishes) {
  if (!universalJoker(tags, wishes)) return tagScore(tags, wishes);
  const top = Math.max(0, ...Object.values(wishes));
  return tagScore(tags, { ...wishes, [UNIVERSAL]: top / 2 });
}
function activityScore(activities, wishes) {
  return tagScore(Object.keys(activities).filter((key) => (activities[key] || 0) >= 3), wishes);
}
// Figurenbild: Jede gewählte Stufe deckt ±0,5 ab. Die Katalogwerte liegen
// oft auf 2,5/3,5/4,5, also zwischen den Optionen -- ohne Toleranz bekämen
// 18 Spiele mit einer Auswahl nie volle Punkte.
function figureScore(gameValue, selectedValues) {
  if (!selectedValues || !selectedValues.length) return 0;
  return Math.max(...selectedValues.map((v) => proximity(gameValue - Math.sign(gameValue - v) * Math.min(0.5, Math.abs(gameValue - v)), v)));
}

// Härte: Eine Frage setzt Bedrohung UND Scheitern-Folgen. Weichen die beiden
// Werte eines Spiels voneinander ab, gilt jede Antwort zwischen ihnen als
// voller Treffer -- sonst käme so ein Spiel nie auf 100 %.
function hardnessScore(game, desired) {
  const lo = Math.min(game.gefahr, game.letalitaet);
  const hi = Math.max(game.gefahr, game.letalitaet);
  return proximity(Math.min(hi, Math.max(lo, desired)), desired);
}

// Tag-Matrix: Anteil der gewählten Begriffe, die das Spiel trägt. Volle
// Punkte gibt es schon ab `full` Treffern – oder ab so vielen Treffern, wie
// das Spiel Begriffe dieser Art hat, falls es weniger trägt. Sonst könnte ein
// Spiel mit nur 3 Fokus-Begriffen bei 4 gewählten nie die volle Punktzahl holen.
// Universal-Joker wie beim Genre: Ein Universalsystem ohne Begriffe dieser
// Art (etwa Genesys ohne Untertöne) bekommt halbe Punkte statt 0.
function pickScore(tags, picks, full = picks?.length, universal = false) {
  if (!picks || !picks.length) return 0;
  if (!tags.length && universal) return 0.5;
  const need = Math.min(picks.length, full, tags.length || full);
  return Math.min(1, picks.filter((t) => tags.includes(t)).length / need);
}
const hasPicks = (profile, kind) => Array.isArray(profile[kind]) && profile[kind].length > 0;

// Genre, Ton und Spielstil zählen nur, wenn dort etwas angetippt wurde –
// wie bei den Reglern zählt „Egal“ weder im Zähler noch im Nenner.
const hasWishes = (wishes) => Object.values(wishes || {}).some((v) => v);
function profileHasAnswers(profile) {
  return hasWishes(profile.genre) || hasWishes(profile.ton) || hasWishes(profile.aktivitaeten)
    || ['gefahr', 'letalitaet', 'handlungsfreiheit', 'figurenkompetenz', 'crunch', 'narrativ', 'fluff', 'simulation', 'vorbereitung'].some((k) => profile[k] != null)
    || Object.keys(TAG_KINDS).some((k) => Array.isArray(profile[k]) && profile[k].length > 0);
}
function scoreGame(game, profile) {
  const components = [
    ['Genre', W.genre, hasWishes(profile.genre), genreScore(game.genre, profile.genre || {})],
    ['Ton', W.tone, hasWishes(profile.ton), tagScore(game.ton, profile.ton || {})],
    ['Bedrohung', W.threat, profile.gefahr != null, profile.gefahr != null ? hardnessScore(game, profile.gefahr) : 0],
    ['Spielstil', W.activities, hasWishes(profile.aktivitaeten), activityScore(game.aktivitaeten, profile.aktivitaeten || {})],
    ['Freiheit', W.agency, profile.handlungsfreiheit != null, profile.handlungsfreiheit != null ? proximity(game.handlungsfreiheit, profile.handlungsfreiheit) : 0],
    ['Figurenbild', W.figures, profile.figurenkompetenz != null, figureScore(game.figurenkompetenz, profile.figurenkompetenz)],
    ['Scheitern', W.lethality, profile.letalitaet != null, profile.letalitaet != null ? hardnessScore(game, profile.letalitaet) : 0],
    ['Crunch', W.crunch, profile.crunch != null, profile.crunch != null ? proximity(game.crunch, profile.crunch) : 0],
    ['Narrativ', W.narrativ, profile.narrativ != null, profile.narrativ != null ? proximity(game.narrativ, profile.narrativ) : 0],
    ['Fluff', W.fluff, profile.fluff != null, profile.fluff != null ? proximity(game.fluff, profile.fluff) : 0],
    ['Simulation', W.simulation, profile.simulation != null, profile.simulation != null ? proximity(game.simulation, profile.simulation) : 0],
    ['Vorbereitung', W.vorbereitung, profile.vorbereitung != null, profile.vorbereitung != null ? proximity(game.vorbereitung, profile.vorbereitung) : 0],
    ...Object.entries(TAG_KINDS).map(([kind, cfg]) => [cfg.comp, W[kind], hasPicks(profile, kind), pickScore(game[kind] || [], profile[kind], cfg.full, (game.genre || []).includes(UNIVERSAL))]),
  ];
  // Bis zu drei per "Prioritäten"-Schritt gewählte Dimensionen zählen stärker.
  const priorities = profile.priorities || [];
  // „Härte“ steht für Bedrohung und Scheitern zusammen (eine Frage, zwei Achsen).
  const boosted = (label) => priorities.includes(label) || (priorities.includes('Härte') && (label === 'Bedrohung' || label === 'Scheitern'));
  const weightOf = (label, base) => (boosted(label) ? base * PRIORITY_BOOST : base);
  const activeWeight = components.reduce((sum, [label, weight, active]) => sum + (active ? weightOf(label, weight) : 0), 0) || 1;
  const breakdown = {};
  let raw = 0;
  // Mit "Egal" abgewählte Regler (Wert null) sind inaktiv: Sie zählen weder
  // im Zähler noch im Nenner und tauchen in der Aufschlüsselung nicht auf.
  components.forEach(([label, weight, active, value]) => { if (!active) return; const c = weightOf(label, weight) * value; breakdown[label] = c; raw += c; });
  return { ...game, score: Math.max(0, (raw / activeWeight) * 100), breakdown };
}

// Für jede skalare Achse (1-5) symmetrisch prüfen: nah dran -> gut-Chip,
// deutlich daneben -> Warn-Chip in die passende Richtung. Vorher gab es das
// nur für Fluff/Letalität -- Crunch, Narrativ, Bedrohung und Handlungsfreiheit
// hatten gar keine oder nur eine einseitige Rückmeldung,
// wodurch am Ende fast immer nur "Mehr/weniger Lore" als Warnung auftauchte.
const SCALAR_AXES = [
  ['crunch', 'Passender Regelumfang', 'Mehr Crunch als gewünscht', 'Weniger Crunch als gewünscht'],
  ['narrativ', 'Passende Erzählmechanik', 'Mehr Erzählmechanik als gewünscht', 'Weniger Erzählmechanik als gewünscht'],
  ['fluff', 'Passende Welttiefe', 'Mehr Lore als gewünscht', 'Weniger Lore als gewünscht'],
  ['simulation', 'Passender Realismus der Regeln', 'Realistischer als gewünscht', 'Abstrakter als gewünscht'],
  ['vorbereitung', 'Passender Vorbereitungsaufwand', 'Mehr Vorbereitung als gewünscht', 'Weniger Vorbereitung als gewünscht'],
  ['gefahr', 'Passende Bedrohungsintensität', 'Bedrohlicher als gewünscht', 'Harmloser als gewünscht'],
  ['letalitaet', 'Passende Schärfe beim Scheitern', 'Tödlicher als gewünscht', 'Glimpflicher als gewünscht'],
  ['handlungsfreiheit', 'Passende Handlungsfreiheit', 'Offener als gewünscht', 'Linearer als gewünscht'],
];

function makeChips(game, profile) {
  const highest = (values) => Object.entries(values).sort((a, b) => b[1] - a[1])[0]?.[0];
  const good = [];
  const warnings = [];

  const genre = highest(profile.genre);
  const tone = highest(profile.ton);
  const activity = highest(profile.aktivitaeten);
  const genreHit = hasWish(game.genre, profile.genre);
  const tonHit = hasWish(game.ton, profile.ton);
  [...disliked(game.genre, profile.genre), ...disliked(game.ton, profile.ton)].forEach((t) => warnings.push(`„${t}“ eher nicht gewünscht`));
  if (genreHit) good.push(`Genre „${genre && game.genre.includes(genre) ? genre : game.genre[0]}“`);
  else if (universalJoker(game.genre, profile.genre)) good.push('Universalsystem, für jedes Genre nutzbar');
  else warnings.push('Kein Wunschgenre getroffen');
  if (tonHit) good.push(`Ton „${tone && game.ton.includes(tone) ? tone : game.ton[0]}“`);
  else warnings.push('Kein Wunschton getroffen');
  if (activity && game.aktivitaeten[activity] >= 3.5) good.push('Stark bei ' + B.aktivitaeten.labels[activity]);
  const tagHits = Object.keys(TAG_KINDS).flatMap((kind) => (profile[kind] || []).filter((t) => (game[kind] || []).includes(t)));
  if (tagHits.length) good.push(`${tagHits.length === 1 ? 'Begriff' : 'Begriffe'} ${tagHits.slice(0, 3).map((t) => `„${t}“`).join(', ')}${tagHits.length > 3 ? ` (+${tagHits.length - 3})` : ''}`);

  for (const [key, goodLabel, warnHighLabel, warnLowLabel] of SCALAR_AXES) {
    const desired = profile[key];
    if (desired == null) continue;
    const gameValue = game[key];
    if (proximity(gameValue, desired) >= 0.82) good.push(goodLabel);
    else if (Math.abs(gameValue - desired) >= 1.5) warnings.push(gameValue > desired ? warnHighLabel : warnLowLabel);
  }

  return { good: good.slice(0, 6), warnings: warnings.slice(0, 5) };
}

// ------------------------------------------------------- Teilen & Gruppe
// Die Antworten einer Person stehen kompakt (JSON → Base64url) in der URL:
// #/wahlomat?p=<Person 1>&p=<Person 2>. So lässt sich ein Ergebnis per Link
// teilen, und eine Gruppe sammelt ihre Antworten, indem jede Person den
// Link öffnet, sich hinzufügt und den neuen Link weitergibt. Gespeichert
// werden nur vergebene Punkte und bewegte Regler.
const SCALAR_KEYS = Object.keys(SCALAR_TO_PRIORITY).filter((k) => k !== 'figurenkompetenz');
const STORAGE_KEY = 'rpg-wahlomat:last';
// Zufällige ID des eigenen Ergebnisses auf dem Server (Bearbeiten aktualisiert es).
const RESULT_ID_KEY = 'rpg-wahlomat:resultId';
const newResultId = () => Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]).join('');
function storedResultId() { try { return localStorage.getItem(RESULT_ID_KEY); } catch { return null; } }
const MAX_MEMBERS = 12;

function toB64url(text) {
  let bin = '';
  new TextEncoder().encode(text).forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(code) {
  const bin = atob(String(code).replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

function encodeMember({ name, profile }) {
  const positive = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0));
  return toB64url(JSON.stringify({
    n: name,
    g: positive(profile.genre), t: positive(profile.ton), a: positive(profile.aktivitaeten),
    s: Object.fromEntries(SCALAR_KEYS.filter((k) => profile[k] != null).map((k) => [k, profile[k]])),
    f: profile.figurenkompetenz,
    p: profile.priorities,
    ...Object.fromEntries(Object.keys(TAG_KINDS).filter((k) => hasPicks(profile, k)).map((k) => [k, profile[k]])),
    ...(profile.likes?.length ? { r: profile.likes } : {}),
  }));
}

// „Das reizt mich“: markierte Besonderheiten als "spiel-slug#Index" (0–2).
const LIKE_MAX = 30;
const LIKE_RE = /^[a-z0-9-]{1,120}#[0-2]$/;
const cleanLikes = (list) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string' && LIKE_RE.test(x)))].slice(0, LIKE_MAX) : []);

// Unbekannte Schlüssel (etwa ein inzwischen umbenanntes Genre) und Werte
// außerhalb der Skalen fallen still heraus; ein kaputter Link ergibt null.
function decodeMember(code) {
  try {
    const o = JSON.parse(fromB64url(code));
    const budget = (src, cfg) => Object.fromEntries(Object.entries(src || {})
      .filter(([k, v]) => Object.hasOwn(cfg.labels, k) && Number.isInteger(v) && v !== 0 && v >= -cfg.max && v <= cfg.max)
      .map(([k, v]) => [k, v < 0 ? MEH : v]));
    const scalar = (v) => (v != null && Number(v) >= 1 && Number(v) <= 5 ? Number(v) : null);
    const figureValues = FIGURE_OPTIONS.map(([v]) => v);
    const figures = Array.isArray(o.f) ? o.f.filter((v) => figureValues.includes(v)) : [];
    return {
      name: String(o.n || '').trim().slice(0, 40),
      profile: {
        genre: budget(o.g, B.genre), ton: budget(o.t, B.ton), aktivitaeten: budget(o.a, B.aktivitaeten),
        ...Object.fromEntries(SCALAR_KEYS.map((k) => [k, scalar(o.s?.[k])])),
        figurenkompetenz: figures.length ? figures : null,
        priorities: Array.isArray(o.p) ? o.p.filter((p) => PRIORITY_OPTIONS.some(([k]) => k === p)).slice(0, PRIORITY_MAX) : [],
        ...Object.fromEntries(Object.keys(TAG_KINDS).map((k) => [k, Array.isArray(o[k]) ? aliasTags(k, o[k]).filter((t) => TAG_KNOWN[k].has(t)).slice(0, TAG_MAX) : []])),
        likes: cleanLikes(o.r),
      },
    };
  } catch { return null; }
}

// Gruppenwertung: 60 % Durchschnitt + 40 % schwächster Einzelwert. Oben
// landet, womit alle gut leben können -- ein Spiel, das eine Person begeistert
// und eine andere gar nicht abholt, rutscht nach unten.
// Gleichstand-Regeln (ändern nicht die Punktzahl, nur die Reihenfolge unter
// Spielen mit gleicher angezeigter Punktzahl):
// 1. Wie viele „Sehr gern“-/„Gern“-Wünsche trifft das Spiel insgesamt
//    (Genre, Ton, Spielstil)?
// 2. Wie gezielt passt es – welcher Anteil seiner Genres, Töne und
//    Schwerpunkte ist gewünscht? „Fantasy, düster“ passt zu „Fantasy +
//    düster“ genauer als „Fantasy, Horror, historisch, düster, tragisch“.
function wishFit(game, profile) {
  const ownActivities = Object.keys(game.aktivitaeten).filter((k) => (game.aktivitaeten[k] || 0) >= 3);
  const parts = [[game.genre, profile.genre], [game.ton, profile.ton], [ownActivities, profile.aktivitaeten]];
  const matches = parts.reduce((n, [tags, wishes]) => n + tags.filter((t) => (wishes[t] || 0) > 0).length, 0)
    + Object.keys(TAG_KINDS).reduce((n, k) => n + (profile[k] || []).filter((t) => (game[k] || []).includes(t)).length, 0);
  const total = parts.reduce((n, [tags]) => n + tags.length, 0);
  return { matches, focus: total ? matches / total : 0 };
}
// Sortierung: angezeigte Punktzahl, dann Treffer, dann Zielgenauigkeit, dann exakter Wert.
function compareResults(a, b) {
  return Math.round(b.score) - Math.round(a.score) || (b.likes || 0) - (a.likes || 0) || b.matches - a.matches || b.focus - a.focus || b.score - a.score;
}

function scoreForGroup(game, members) {
  const fits = members.map((m) => wishFit(game, m.profile));
  const matches = fits.reduce((n, f) => n + f.matches, 0);
  const focus = fits.reduce((n, f) => n + f.focus, 0) / (fits.length || 1);
  // Herzen („Das reizt mich“) entscheiden bei gleicher angezeigter Punktzahl.
  const likes = members.reduce((n, m) => n + (m.profile.likes || []).filter((x) => x.startsWith(`${game.id}#`)).length, 0);
  return { ...scoreForGroupRaw(game, members), matches, focus, likes };
}
function scoreForGroupRaw(game, members) {
  const single = members.map((m) => scoreGame(game, m.profile));
  if (single.length === 1) return { ...single[0], perPerson: [single[0].score] };
  const scores = single.map((r) => r.score);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return { ...game, score: 0.6 * mean + 0.4 * Math.min(...scores), perPerson: scores };
}

// ------------------------------------------------------------ Klartext
const joinDe = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} und ${items.at(-1)}`);
const lowerFirst = (t) => (/^(Genre|Ton|Begriffe?) /.test(t) ? t : t[0].toLowerCase() + t.slice(1));

// Gewicht je Regler-Achse (wie in scoreGame), um die teuerste Abweichung
// einer Person zu finden.
const AXIS_WEIGHT = { crunch: W.crunch, narrativ: W.narrativ, fluff: W.fluff, simulation: W.simulation, vorbereitung: W.vorbereitung, gefahr: W.threat, letalitaet: W.lethality, handlungsfreiheit: W.agency };

// Die Abweichung, die eine Person die meisten Punkte kostet: verfehltes
// Genre/Ton oder der Regler mit dem größten gewichteten Abstand.
function mainWarning(game, profile) {
  const candidates = [];
  if (!hasWish(game.genre, profile.genre) && !universalJoker(game.genre, profile.genre)) candidates.push([W.genre, 'kein Wunschgenre']);
  if (!hasWish(game.ton, profile.ton)) candidates.push([W.tone, 'kein Wunschton']);
  disliked(game.genre, profile.genre).forEach((t) => candidates.push([W.genre * 0.5, `„${t}“ eher nicht`]));
  disliked(game.ton, profile.ton).forEach((t) => candidates.push([W.tone * 0.5, `„${t}“ eher nicht`]));
  for (const [key, , warnHigh, warnLow] of SCALAR_AXES) {
    const desired = profile[key];
    if (desired == null || Math.abs(game[key] - desired) < 1.5) continue;
    candidates.push([AXIS_WEIGHT[key] * (1 - proximity(game[key], desired)), lowerFirst(game[key] > desired ? warnHigh : warnLow)]);
  }
  return candidates.sort((a, b) => b[0] - a[0])[0]?.[1] || '';
}

function explain(game, members) {
  const chips = members.map((m) => makeChips(game, m.profile));
  if (members.length === 1) {
    const { good, warnings } = chips[0];
    return {
      good: good.length ? `Passt: ${joinDe(good.map(lowerFirst))}.` : '',
      warn: warnings.length ? `Weicht ab: ${joinDe(warnings.map(lowerFirst))}.` : '',
      details: [],
    };
  }
  // Gruppe: zählen, für wie viele ein Punkt passt; gezeigt wird, was für
  // alle oder die Mehrheit passt (höchstens vier Punkte).
  const n = members.length;
  const counts = new Map();
  chips.forEach((c) => new Set(c.good).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
  const min = Math.max(2, Math.ceil(n / 2));
  const shown = [...counts.entries()].filter(([, k]) => k >= min).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const byCount = new Map();
  shown.forEach(([t, k]) => byCount.set(k, [...(byCount.get(k) || []), lowerFirst(t)]));
  const good = [...byCount.entries()].map(([k, items]) => `Passt für ${k === n ? 'alle' : `${k} von ${n}`}: ${joinDe(items)}`).join(' · ');
  // Pro Person nur die teuerste Abweichung; die volle Liste gibt es aufklappbar.
  const warn = members.map((m) => { const w = mainWarning(game, m.profile); return w ? `${m.name}: ${w}` : ''; }).filter(Boolean);
  return {
    good: good ? `${good}.` : '',
    warn: warn.length ? `Hakt bei ${warn.join(' · ')}.` : '',
    details: chips.map((c, i) => [members[i].name, c.warnings.map(lowerFirst)]).filter(([, w]) => w.length),
  };
}

// ------------------------------------------------------- Netzdiagramm
const RADAR_AXES = [
  ['gefahr', 'Bedrohung', 'Bedrohung & Druck'], ['handlungsfreiheit', 'Freiheit', 'Handlungsfreiheit'],
  ['letalitaet', 'Scheitern', 'Scheitern-Folgen'],
  ['figurenkompetenz', 'Figuren', 'Figurenkompetenz'], ['crunch', 'Crunch', 'Crunch'],
  ['narrativ', 'Narrativ', 'Erzählmechanik (Narrativ)'], ['fluff', 'Welttiefe', 'Welttiefe (Ausarbeitung der Spielwelt)'],
  ['simulation', 'Simulation', 'Simulation'], ['vorbereitung', 'Vorbereitung', 'Vorbereitungsaufwand'],
];
const fmtNum = (v) => String(Math.round(v * 10) / 10).replace('.', ',');

// Wunschwert einer Achse, gemittelt über alle, die sie nicht auf „Egal“
// gelassen haben (Figurenbild: Mittel der gewählten Stufen).
function wishValue(members, key) {
  const vals = members.map((m) => m.profile[key])
    .filter((v) => v != null && !(Array.isArray(v) && !v.length))
    .map((v) => (Array.isArray(v) ? v.reduce((a, b) => a + b, 0) / v.length : v));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function radarSvg(game, members) {
  const w = 380; const h = 290; const cx = w / 2; const cy = h / 2; const r = 100;
  const n = RADAR_AXES.length;
  const pt = (i, v) => {
    const a = -Math.PI / 2 + (i / n) * 2 * Math.PI;
    return [cx + Math.cos(a) * (v / 5) * r, cy + Math.sin(a) * (v / 5) * r].map((x) => Math.round(x * 10) / 10);
  };
  const poly = (pts) => pts.map((p) => p.join(',')).join(' ');
  const rings = [1, 2, 3, 4, 5].map((v) => `<polygon points="${poly(RADAR_AXES.map((_, i) => pt(i, v)))}" class="radar-grid${v === 3 ? ' mid' : ''}"/>`).join('');
  const spokes = RADAR_AXES.map((_, i) => { const [x, y] = pt(i, 5); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" class="radar-grid"/>`; }).join('');
  const gamePts = RADAR_AXES.map(([k], i) => pt(i, Number(game[k] ?? 3)));
  const wish = RADAR_AXES.map(([k], i) => { const v = wishValue(members, k); return v == null ? null : pt(i, v); }).filter(Boolean);
  const labels = RADAR_AXES.map(([, label], i) => {
    const [x, y] = pt(i, 5.75);
    const anchor = Math.abs(x - cx) < 2 ? 'middle' : x > cx ? 'start' : 'end';
    return `<text x="${x}" y="${y}" text-anchor="${anchor}" dominant-baseline="middle">${label}</text>`;
  }).join('');
  const title = `Profil von ${game.title}${wish.length ? ' im Vergleich mit den Wünschen' : ''}`;
  return `<svg viewBox="0 0 ${w} ${h}" class="radar" role="img" aria-label="${esc(title)}">
    ${rings}${spokes}
    <polygon points="${poly(gamePts)}" class="radar-game"/>
    ${wish.length >= 3 ? `<polygon points="${poly(wish)}" class="radar-wish"/>` : ''}
    ${wish.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" class="radar-wish-dot"/>`).join('')}
    ${labels}
  </svg>`;
}

function radarTable(game, members) {
  // In der Gruppe zusätzlich eine Spalte je Person (rechts vom Durchschnitt).
  const people = members.length > 1 ? members : [];
  const cell = (v) => (v == null ? '<span class="faint">egal</span>' : fmtNum(v));
  return `<div class="radar-table-wrap scroll-x"><table class="radar-table"><thead><tr><th>Achse</th><th>Spiel</th><th>${people.length ? 'Gruppe (Ø)' : 'Wunsch'}</th>${people.map((m) => `<th class="radar-person">${esc(m.name)}</th>`).join('')}</tr></thead><tbody>${RADAR_AXES.map(([k, , long]) => {
    const v = wishValue(members, k);
    return `<tr><td>${long}</td><td>${fmtNum(Number(game[k] ?? 3))}</td><td>${cell(v)}</td>${people.map((m) => `<td class="radar-person">${cell(wishValue([m], k))}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
}

// ------------------------------------------------- Antworten einer Person
// Nur zum Ansehen (Klick auf einen Namen in der Gruppe). „Egal“ wird nicht
// aufgezählt, damit die Übersicht kurz bleibt.
function memberAnswers(m) {
  const p = m.profile;
  const level = (v) => (v >= 3 ? 'Sehr gern' : v > 0 ? 'Gern' : v < 0 ? 'Eher nicht' : null);
  const budget = (key) => {
    const groups = { 'Sehr gern': [], Gern: [], 'Eher nicht': [] };
    Object.entries(p[key] || {}).forEach(([k, v]) => { const l = level(v); if (l) groups[l].push(B[key].labels[k] || k); });
    const parts = Object.entries(groups).filter(([, list]) => list.length).map(([l, list]) => `<span class="faint">${l}:</span> ${esc(list.join(', '))}`);
    return parts.length ? parts.join('<br>') : '<span class="faint">Egal</span>';
  };
  const tags = (key) => (p[key]?.length ? `<br><span class="faint">Begriffe:</span> ${esc(p[key].join(', '))}` : '');
  const scalar = (key) => {
    const v = p[key];
    if (v == null) return '<span class="faint">Egal</span>';
    const texts = RANGE_DESC[key];
    const lo = texts?.[Math.floor(v) - 1];
    const hi = texts?.[Math.ceil(v) - 1];
    return `${fmtNum(v)} <span class="faint">– ${esc(!texts ? '' : lo === hi ? lo : `zwischen „${lo}“ und „${hi}“`)}</span>`;
  };
  const figures = p.figurenkompetenz?.length
    ? esc(FIGURE_OPTIONS.filter(([v]) => p.figurenkompetenz.includes(v)).map(([, l]) => l).join(', '))
    : '<span class="faint">Egal</span>';
  const prios = p.priorities?.length
    ? esc(p.priorities.map((k) => PRIORITY_OPTIONS.find(([x]) => x === k)?.[1] || k).join(', '))
    : '<span class="faint">keine</span>';
  const ranges = [...RANGES[5], ...RANGES[6]].map(([key, question]) => `<div><dt>${esc(question)}</dt><dd>${scalar(key)}</dd></div>`).join('');
  return `<section class="panel wahlomat-answers">
    <h3>Antworten von ${esc(m.name)}</h3>
    <dl>
      <div><dt>Genre & Setting</dt><dd>${budget('genre')}${tags('subGenre')}</dd></div>
      <div><dt>Ton & Themen</dt><dd>${budget('ton')}${tags('subTon')}</dd></div>
      <div><dt>Spielstil</dt><dd>${budget('aktivitaeten')}${tags('fokus')}</dd></div>
      <div><dt>Welche Art Figuren?</dt><dd>${figures}</dd></div>
      ${ranges}
      <div><dt>Besonders wichtig</dt><dd>${prios}</dd></div>
    </dl>
  </section>`;
}

// Alle Antworten nebeneinander: Spalte „Gruppe“ (Durchschnitt bzw. wie oft
// etwas gewählt wurde), dann eine Spalte je Person.
function groupAnswers(members) {
  const egal = '<span class="faint">egal</span>';
  const level = (v) => (v >= 3 ? 'Sehr gern' : v > 0 ? 'Gern' : v < 0 ? 'Eher nicht' : null);
  const personBudget = (m, key) => {
    const groups = { 'Sehr gern': [], Gern: [], 'Eher nicht': [] };
    Object.entries(m.profile[key] || {}).forEach(([k, v]) => { const l = level(v); if (l) groups[l].push(B[key].labels[k] || k); });
    const parts = Object.entries(groups).filter(([, list]) => list.length).map(([l, list]) => `<span class="faint">${l}:</span> ${esc(list.join(', '))}`);
    return parts.length ? parts.join('<br>') : egal;
  };
  // Je Option: wer was gewählt hat, sortiert nach Gesamtzustimmung.
  const groupBudget = (key) => {
    const opts = new Map();
    members.forEach((m) => Object.entries(m.profile[key] || {}).forEach(([k, v]) => {
      const l = level(v);
      if (!l) return;
      const o = opts.get(k) || { sum: 0, counts: {} };
      o.sum += v; o.counts[l] = (o.counts[l] || 0) + 1;
      opts.set(k, o);
    }));
    if (!opts.size) return egal;
    return [...opts.entries()].sort((a, b) => b[1].sum - a[1].sum).map(([k, o]) => {
      const detail = ['Sehr gern', 'Gern', 'Eher nicht'].filter((l) => o.counts[l]).map((l) => `${l}${o.counts[l] > 1 ? ` ×${o.counts[l]}` : ''}`).join(', ');
      return `${esc(B[key].labels[k] || k)} <span class="faint">(${detail})</span>`;
    }).join('<br>');
  };
  const tagList = (lists) => {
    const count = new Map();
    lists.flat().forEach((t) => count.set(t, (count.get(t) || 0) + 1));
    return count.size ? [...count.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)}${n > 1 ? ` <span class="faint">×${n}</span>` : ''}`).join(', ') : egal;
  };
  const scalar = (v) => (v == null ? egal : fmtNum(v));
  const figureLabel = (v) => FIGURE_OPTIONS.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[1];
  const figuresOf = (m) => (m.profile.figurenkompetenz?.length
    ? esc(FIGURE_OPTIONS.filter(([v]) => m.profile.figurenkompetenz.includes(v)).map(([, l]) => l).join(', ')) : egal);
  const prioLabel = (k) => PRIORITY_OPTIONS.find(([x]) => x === k)?.[1] || k;
  const rows = [
    ['Genre & Setting', groupBudget('genre'), (m) => personBudget(m, 'genre')],
    ['Untergenres', tagList(members.map((m) => m.profile.subGenre || [])), (m) => tagList([m.profile.subGenre || []])],
    ['Ton & Themen', groupBudget('ton'), (m) => personBudget(m, 'ton')],
    ['Untertöne', tagList(members.map((m) => m.profile.subTon || [])), (m) => tagList([m.profile.subTon || []])],
    ['Spielstil', groupBudget('aktivitaeten'), (m) => personBudget(m, 'aktivitaeten')],
    ['Spielfokus', tagList(members.map((m) => m.profile.fokus || [])), (m) => tagList([m.profile.fokus || []])],
    ['Welche Art Figuren?', (() => { const v = wishValue(members, 'figurenkompetenz'); return v == null ? egal : `Ø ${fmtNum(v)} <span class="faint">– ${esc(figureLabel(v))}</span>`; })(), figuresOf],
    ...[...RANGES[5], ...RANGES[6]].map(([key, question]) => [question, (() => { const v = wishValue(members, key); return v == null ? egal : `Ø ${fmtNum(v)}`; })(), (m) => scalar(m.profile[key])]),
    ['Besonders wichtig', tagList(members.map((m) => (m.profile.priorities || []).map(prioLabel))).replace(egal, '<span class="faint">keine</span>'),
      (m) => (m.profile.priorities?.length ? esc(m.profile.priorities.map(prioLabel).join(', ')) : '<span class="faint">keine</span>')],
  ];
  return `<section class="panel wahlomat-answers">
    <h3>Antworten der Gruppe</h3>
    <div class="scroll-x"><table class="wahlomat-answers-table">
      <thead><tr><th>Frage</th><th>Gruppe</th>${members.map((m) => `<th>${esc(m.name)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([q, g, per]) => `<tr><th scope="row">${esc(q)}</th><td class="is-group">${g}</td>${members.map((m) => `<td>${per(m)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

// ------------------------------------------------------- Gruppenbild
// Wo liegen die Wünsche nah beieinander, wo weit auseinander? Hilft beim
// Gespräch, warum das Gruppenergebnis so aussieht.
function groupPicture(members) {
  const agree = [];
  const differ = [];
  RADAR_AXES.forEach(([key, , long]) => {
    const vals = members.map((m) => ({ name: m.name, v: wishValue([m], key) })).filter((x) => x.v != null);
    if (vals.length < 2) return;
    const spread = Math.max(...vals.map((x) => x.v)) - Math.min(...vals.map((x) => x.v));
    if (spread <= 1) agree.push(long);
    else if (spread >= 2) differ.push(`${long} (${vals.map((x) => `${x.name} ${fmtNum(x.v)}`).join(' · ')})`);
  });
  const shared = (key) => Object.entries(B[key].labels).filter(([k]) => members.every((m) => (m.profile[key][k] || 0) > 0)).map(([, label]) => label);
  const row = (label, items, empty) => `<div><dt>${label}</dt><dd>${items.length ? esc(items.join(', ')) : `<span class="faint">${empty}</span>`}</dd></div>`;
  return `<section class="panel wahlomat-group">
    <h3>Gruppenbild</h3>
    <dl>
      ${row('Gemeinsame Genres', shared('genre'), 'keine Überschneidung')}
      ${row('Gemeinsamer Ton', shared('ton'), 'keine Überschneidung')}
      ${row('Gemeinsamer Spielstil', shared('aktivitaeten'), 'keine Überschneidung')}
      ${row('Einig bei', agree, '–')}
      ${row('Weit auseinander', differ, 'nirgends – ihr liegt überall nah beieinander')}
    </dl>
  </section>`;
}

// Wie oft und wann ein Spiel zuletzt am Tisch lag (aus dem Spielabend-Protokoll).
function playHistory(sessions) {
  const map = new Map();
  sessions.forEach((s) => {
    if (!s.slug) return;
    const h = map.get(s.slug) || { count: 0, last: '' };
    h.count += 1;
    if (s.played_on > h.last) h.last = s.played_on;
    map.set(s.slug, h);
  });
  return map;
}
const fmtDay = (v) => new Date(v).toLocaleDateString('de-DE');

// Server-Gruppen: Die Tokens zum Ändern/Entfernen bleiben auf dem Gerät,
// das den Eintrag (bzw. die Gruppe) angelegt hat.
const groupKey = (id) => `rpg-wahlomat:group:${id}`;
function loadGroupStore(id) {
  try { return { members: {}, ...JSON.parse(localStorage.getItem(groupKey(id)) || '{}') }; } catch { return { members: {} }; }
}
function saveGroupStore(id, data) {
  try { localStorage.setItem(groupKey(id), JSON.stringify(data)); } catch { /* privat/gesperrt */ }
}
const groupPath = (id) => `#/wahlomat/gruppe/${encodeURIComponent(id)}`;
// Alle Gruppen, die auf diesem Gerät erstellt oder betreten wurden (= für
// die ein Token gespeichert ist), neueste zuerst.
function myGroups() {
  const list = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith('rpg-wahlomat:group:')) continue;
      const id = key.slice('rpg-wahlomat:group:'.length);
      const data = loadGroupStore(id);
      if (data.adminToken || Object.keys(data.members).length) list.push({ id, data });
    }
  } catch { /* privat/gesperrt */ }
  return list.sort((a, b) => (b.data.seenAt || 0) - (a.data.seenAt || 0));
}
function forgetGroup(id) {
  try { localStorage.removeItem(groupKey(id)); } catch { /* privat/gesperrt */ }
}

// ---------------------------------------------------------------- Rendering
export async function renderWahlomat(root, params, groupId = null) {
  root.innerHTML = '<div class="catalog-head"><div class="skeleton" style="height:220px"></div></div>';
  document.title = 'RPG-Wahlomat – RPG-Katalog';

  let games;
  let played = new Map();
  let groupData = null;
  let tagNotes = null; // Kurzerklärungen der Begriffe (Map aus tags.js)
  try {
    // Das Protokoll ist nur Beiwerk: Fehlt es, läuft der Wahlomat ohne
    // „zuletzt gespielt“ weiter.
    const [data, log, grp, info] = await Promise.all([
      api('/api/wahlomat.json'),
      api('/api/play-sessions.json').catch(() => null),
      groupId ? api(`/api/wahlomat/groups/${encodeURIComponent(groupId)}`) : null,
      tagInfo(),
    ]);
    groupData = grp;
    tagNotes = info;
    // Auswahllisten für Genre & Ton live aus den tatsächlich vergebenen
    // Top-Tags bauen -- so tauchen alle Top-Genres/-Tones automatisch auf,
    // auch neu hinzugekommene, ohne Codeänderung.
    const genreSet = new Set();
    const tonSet = new Set();
    (data.games || []).forEach((g) => {
      (g.genre_setting_top || []).forEach((t) => genreSet.add(t));
      (g.tone_theme_top || []).forEach((t) => tonSet.add(t));
    });
    B.genre.labels = Object.fromEntries([...genreSet].sort().map((t) => [t, t]));
    B.ton.labels = Object.fromEntries([...tonSet].sort().map((t) => [t, t]));

    // Tag-Matrizen: alle vergebenen Untertags alphabetisch; die Zahl = Spiele mit dem Tag.
    const fill = (kind, tagsOf) => {
      const counts = new Map();
      (data.games || []).forEach((g) => (tagsOf(g) || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1)));
      TAG_KNOWN[kind] = counts;
      TAG_OPTIONS[kind] = counts;
    };
    fill('subGenre', (g) => aliasTags('subGenre', g.genre_setting));
    fill('subTon', (g) => g.tone_theme);
    fill('fokus', (g) => g.play_focus);
    // In allen drei Matrizen nur Begriffe, die mindestens drei Spiele tragen – Einzelbegriffe helfen bei der Suche nicht.
    TAG_OPTIONS.fokus = new Map([...TAG_OPTIONS.fokus].filter(([, n]) => n >= 3));
    TAG_OPTIONS.subTon = new Map([...TAG_OPTIONS.subTon].filter(([, n]) => n >= 3));
    TAG_OPTIONS.subGenre = new Map([...TAG_OPTIONS.subGenre].filter(([, n]) => n >= 3));
    games = buildGames(data);
    played = playHistory(log?.sessions || []);
  } catch (e) {
    root.innerHTML = '';
    if (groupId && e.status === 404) {
      root.appendChild(el(`<div class="empty"><h3>Gruppe nicht gefunden</h3><p class="muted">${esc(e.message)} Vielleicht ist der Link unvollständig.</p><p><a class="btn btn-sm" href="#/wahlomat">Zum Wahlomat</a></p></div>`));
      return;
    }
    root.appendChild(el(`<div class="empty"><h3>Wahlomat nicht verfügbar</h3><p class="muted">${esc(e.message)}</p></div>`));
    toast(e.message, 'err');
    return;
  }
  const gamesById = new Map(games.map((g) => [g.id, g]));

  // Gruppe vom Server oder Personen aus einem geteilten Ergebnis-Link.
  const members = [];
  let group = null;
  let store = { members: {} };
  function applyGroup(d) {
    group = { id: d.id, name: d.name };
    members.length = 0;
    d.members.forEach((x) => { const m = decodeMember(x.answers); if (m) members.push({ ...m, name: x.name, id: x.id }); });
  }
  async function reloadGroup() { applyGroup(await api(`/api/wahlomat/groups/${encodeURIComponent(group.id)}`)); }
  if (groupData) {
    applyGroup(groupData);
    store = loadGroupStore(group.id);
    if (store.adminToken || Object.keys(store.members).length) {
      Object.assign(store, { name: group.name, seenAt: Date.now() });
      saveGroupStore(group.id, store);
    }
    document.title = `${group.name} – RPG-Wahlomat – RPG-Katalog`;
  } else {
    (params?.getAll('p') || []).map(decodeMember).filter(Boolean).slice(0, MAX_MEMBERS).forEach((m) => members.push(m));
    members.forEach((m, i) => { if (!m.name) m.name = `Person ${i + 1}`; });
  }
  const isMine = (m) => !!(group && m.id != null && store.members[m.id]);
  // „?ansehen=1“ (z. B. aus dem Adminbereich): Ergebnis zeigen statt Fragebogen.
  let peekResults = params?.get('ansehen') === '1';

  root.innerHTML = '';
  const head = el(`<section class="catalog-head">
    <h1>RPG-Wahlomat${group ? ` <span class="wahlomat-group-title">· ${esc(group.name)}</span>` : ''}</h1>
    <p class="lede">Welches Spiel aus der Sammlung (${games.length} Spiele) passt zu dir oder eurer Gruppe? Sieben kurze Schritte.</p>
    <details class="wahlomat-howto"><summary>So funktioniert’s</summary><ol><li><strong>Vor dem Start:</strong> Name eintragen (optional, außer in einer Gruppe). Optional als Abkürzung: ein Lieblingsspiel als Vorlage wählen – dann sind alle Fragen damit vorausgefüllt und du änderst nur, was anders sein soll.</li><li><strong>Genre, Ton, Spielstil:</strong> Tippe an, was dich reizt („Sehr gern“ zählt doppelt so viel wie „Gern“) oder was du lieber nicht willst („Eher nicht“). Was du nicht antippst, bleibt „Egal“. Darunter kannst du optional bis zu fünf genauere Begriffe wählen.</li><li><strong>Figuren, Härte, Freiheit, Regeln, Welt:</strong> Figurenstufen ankreuzen, den Rest mit Reglern einstellen. Alles steht auf „Egal“, bis du es anfasst – was dir nicht wichtig ist, lässt du einfach stehen.</li><li><strong>Prioritäten (optional):</strong> bis zu drei Punkte, die anderthalbmal so viel zählen.</li></ol><p>Danach bekommt jedes Spiel bis zu 100 Punkte, je nachdem, wie gut seine Katalogdaten zu deinen Antworten passen. „Was ist gemeint?“ unter jeder Frage erklärt die Begriffe. Als Gruppe: Gruppe erstellen und den Link verschicken – alle füllen für sich aus, und wer neu dazukommt, sieht das Gruppenergebnis erst nach dem eigenen Ausfüllen. Dein Zwischenstand wird in diesem Browser gespeichert; abgeschlossene Antworten werden mit deinem Namen auch auf dem Server abgelegt, damit sie einer Gruppe zugeordnet werden können.</p></details>
  </section>`);
  root.appendChild(head);

  const resumeWrap = el('<div></div>');
  root.appendChild(resumeWrap);

  const progress = el(`<div class="panel wahlomat-progress">
    <div class="wahlomat-progress-head"><span id="wProgressText"></span><span class="wahlomat-progress-right"><button type="button" class="link-btn" id="wReset">Antworten zurücksetzen</button><span class="muted" id="wProgressPct"></span></span></div>
    <div class="bar"><i id="wProgressBar" style="width:0%"></i></div>
    <nav class="wahlomat-dots" aria-label="Schritte">${STEPS.map((st) => `<button type="button" data-step="${st.n}" title="${st.n}. ${esc(st.title)}" aria-label="Schritt ${st.n}: ${esc(st.title)}">${st.n}</button>`).join('')}</nav>
  </div>`);
  root.appendChild(progress);

  // Alle Antworten im Fragebogen leeren; Name und bearbeitete Person bleiben.
  progress.querySelector('#wReset').addEventListener('click', () => {
    if (!window.confirm('Alle Antworten zurücksetzen und bei Schritt 1 neu beginnen?')) return;
    const { name, editIndex } = state;
    loadState(null);
    Object.assign(state, { name, editIndex });
    clearDraft();
    setStep(1);
    toast('Antworten zurückgesetzt.');
  });
  // Direkt zu einem Schritt springen; geprüft wird erst beim Abschluss.
  progress.querySelectorAll('.wahlomat-dots button').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.step);
    if (n !== state.step) setStep(n);
  }));

  const quizWrap = el('<div id="wQuiz"></div>');
  const resultsWrap = el('<div id="wResults" hidden></div>');
  root.appendChild(quizWrap);
  root.appendChild(resultsWrap);

  // ---- Zwischenstand & Browser-Verlauf
  // Jeder Schritt bekommt einen eigenen Eintrag im Verlauf (…?schritt=N), damit
  // „Zurück“ (auch die Wischgeste am Handy) einen Schritt zurückgeht statt den
  // Wahlomat zu verlassen. Der Router baut die Seite dabei neu auf; die
  // Antworten kommen aus dem laufend gespeicherten Zwischenstand.
  const basePath = group ? groupPath(group.id) : '#/wahlomat';
  const draftKey = `rpg-wahlomat:draft:${group ? group.id : 'solo'}`;
  function loadDraft() {
    try { const d = JSON.parse(localStorage.getItem(draftKey) || 'null'); return d && typeof d === 'object' && d.step ? d : null; } catch { return null; }
  }
  // Ein leerer Fragebogen überschreibt keinen gespeicherten Zwischenstand.
  function hasAnswers(st) {
    return ['genre', 'ton', 'aktivitaeten'].some((k) => Object.values(st[k] || {}).some((v) => v)) || SCALAR_KEYS.some((k) => st[k] != null)
      || Object.keys(TAG_KINDS).some((k) => (st[k] || []).length)
      || st.figurenkompetenz != null || (st.priorities || []).length > 0 || !!st.baseGame;
  }
  function saveDraft(extra = {}) {
    if (!hasAnswers(state)) return;
    const editId = state.editIndex != null ? members[state.editIndex]?.id ?? null : null;
    const data = {
      v: 2, step: state.step, maxStep: Math.max(state.maxStep || 1, state.step), name: state.name, editIndex: state.editIndex, editId, baseGame: state.baseGame,
      genre: state.genre, ton: state.ton, aktivitaeten: state.aktivitaeten, figurenkompetenz: state.figurenkompetenz, priorities: state.priorities,
      ...Object.fromEntries(Object.keys(TAG_KINDS).map((k) => [k, state[k]])),
      ...Object.fromEntries(SCALAR_KEYS.map((k) => [k, state[k]])), done: false, ts: Date.now(), ...extra,
    };
    state.maxStep = data.maxStep;
    try { localStorage.setItem(draftKey, JSON.stringify(data)); } catch { /* privat/gesperrt */ }
  }
  function markDraftDone() { const d = loadDraft(); if (d) { try { localStorage.setItem(draftKey, JSON.stringify({ ...d, done: true })); } catch { /* */ } } }
  function clearDraft() { try { localStorage.removeItem(draftKey); } catch { /* privat/gesperrt */ } }
  function restoreDraft(d) {
    loadState(null);
    ['genre', 'ton', 'aktivitaeten'].forEach((k) => {
      Object.entries(d[k] || {}).forEach(([key, v]) => { if (key in state[k] && Number.isFinite(v)) state[k][key] = v; });
    });
    SCALAR_KEYS.forEach((k) => { state[k] = Number.isFinite(d[k]) ? d[k] : null; });
    state.figurenkompetenz = Array.isArray(d.figurenkompetenz) ? d.figurenkompetenz : null;
    state.priorities = Array.isArray(d.priorities) ? d.priorities : [];
    Object.keys(TAG_KINDS).forEach((k) => { state[k] = Array.isArray(d[k]) ? d[k].filter((t) => TAG_OPTIONS[k].has(t)).slice(0, TAG_MAX) : []; });
    state.name = d.name || '';
    state.baseGame = d.baseGame || null;
    // Ältere Zwischenstände kennen „Vor dem Start“ noch nicht als eigenen Schritt.
    const shift = d.v === 2 ? 0 : 1;
    state.maxStep = (d.maxStep || d.step) + shift;
    // Bearbeitung einer Person nur fortsetzen, wenn es den Eintrag noch gibt.
    state.editIndex = d.editIndex != null && (d.editId == null || members[d.editIndex]?.id === d.editId) ? d.editIndex : null;
    state.step = Math.min(STEPS.length, Math.max(1, d.step + shift));
  }
  function setUrl(hash, push) {
    if (location.hash === hash) return;
    history[push ? 'pushState' : 'replaceState'](null, '', hash);
  }
  function setStep(n, { push = true } = {}) {
    state.step = n;
    quizWrap.hidden = false;
    progress.hidden = false;
    resultsWrap.hidden = true;
    setUrl(`${basePath}?schritt=${n}`, push);
    renderStep();
  }
  // Jede Eingabe im Fragebogen landet sofort im Zwischenstand.
  let draftTimer;
  const queueDraft = () => { clearTimeout(draftTimer); draftTimer = setTimeout(() => { if (!quizWrap.hidden) saveDraft(); }, 150); };
  ['input', 'change', 'click'].forEach((type) => quizWrap.addEventListener(type, queueDraft));

  // "Was ist gemeint?" je Frage.
  function helpBox(key) {
    const h = HELP[key];
    if (!h) return null;
    return el(`<details class="wahlomat-help"><summary>Was ist gemeint?</summary><p>${esc(h.text)}</p></details>`);
  }

  function freshBudget(key) { return Object.fromEntries(Object.keys(B[key].labels).map((k) => [k, 0])); }

  const state = {
    step: 1,
    name: '',
    // Index der Person, deren Antworten gerade bearbeitet werden; null = neue Person.
    editIndex: null,
    genre: freshBudget('genre'),
    ton: freshBudget('ton'),
    aktivitaeten: freshBudget('aktivitaeten'),
    // Regler und Figurenbild starten als "Egal" (null): Unberührt heißt
    // "zählt nicht", nicht "Mittelmaß gewünscht". Wer einen Regler bewegt
    // oder eine Figurenstufe anklickt, aktiviert die Frage damit.
    figurenkompetenz: null,
    gefahr: null, handlungsfreiheit: null, letalitaet: null,
    crunch: null, narrativ: null, fluff: null, simulation: null, vorbereitung: null,
    priorities: [],
    subGenre: [], subTon: [], fokus: [],
    // Spiel, mit dessen Profil vorbelegt wurde (nur zur Anzeige).
    baseGame: null,
  };

  // Lädt die Antworten einer Person in den Fragebogen (oder leert ihn).
  function loadState(member) {
    const p = member?.profile;
    state.step = 1;
    state.name = member?.name || '';
    ['genre', 'ton', 'aktivitaeten'].forEach((k) => { state[k] = { ...freshBudget(k), ...(p?.[k] || {}) }; });
    SCALAR_KEYS.forEach((k) => { state[k] = p?.[k] ?? null; });
    // Ältere Antworten hatten zwei getrennte Regler; jetzt gilt einer für beide.
    state.gefahr = state.gefahr ?? state.letalitaet;
    state.letalitaet = state.gefahr;
    state.figurenkompetenz = p?.figurenkompetenz ? [...p.figurenkompetenz] : null;
    state.priorities = p ? [...p.priorities] : [];
    Object.keys(TAG_KINDS).forEach((k) => { state[k] = p?.[k] ? [...p[k]] : []; });
    state.baseGame = null;
  }


  // Je Option „Sehr gern“ (4), „Gern“ (2), „Egal“ (0) oder „Eher nicht“ (-2). Die Wertung
  // arbeitet relativ zu den vergebenen Werten, eine feste Punktsumme braucht
  // es nicht. Ältere Antworten mit 1–4 Punkten werden als Gern/Sehr gern gezeigt.
  const TAP_LEVELS = [[4, 'Sehr gern'], [2, 'Gern'], [0, 'Egal'], [MEH, 'Eher nicht']];
  // Genre und Ton sind Hauptkategorien – ihre Kurzerklärung steht direkt unter dem Begriff.
  const BUDGET_TAG_KIND = { genre: 'genre_setting_top', ton: 'tone_theme_top' };
  function renderBudget(config) {
    const wrap = el('<div class="wahlomat-taps"></div>');
    Object.entries(config.labels).forEach(([key, label]) => {
      const d = BUDGET_TAG_KIND[config.key] ? tagDescription(tagNotes, BUDGET_TAG_KIND[config.key], key) : '';
      const row = el(`<div class="wahlomat-tap-row">
        <span>${esc(label)}${d ? `<small class="tap-desc">${esc(d)}</small>` : ''}</span>
        <div class="wahlomat-seg" role="group" aria-label="${esc(label)}">${TAP_LEVELS.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="false">${t}</button>`).join('')}</div>
      </div>`);
      const btns = row.querySelectorAll('button');
      const sync = () => {
        const cur = state[config.key][key] || 0;
        const level = cur >= 3 ? 4 : cur > 0 ? 2 : cur < 0 ? MEH : 0;
        btns.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.v) === level)));
        row.classList.toggle('is-set', level > 0);
        row.classList.toggle('is-meh', level < 0);
      };
      btns.forEach((b) => b.addEventListener('click', () => { state[config.key][key] = Number(b.dataset.v); sync(); updateError(); }));
      sync();
      wrap.appendChild(row);
    });
    return wrap;
  }

  function rangeField(name, label, hint) {
    const wrap = el(`<fieldset class="wahlomat-field">
      <legend>${esc(label)}</legend>
      <small>${esc(hint)}</small>
      <div class="wahlomat-range">
        <input type="range" min="1" max="5" step=".5" value="${state[name] ?? 3}">
        <output>${state[name] ?? 3}</output>
        <label class="wahlomat-skip"><input type="checkbox"> Egal</label>
      </div>
      <p class="wahlomat-range-desc" aria-live="polite"></p>
    </fieldset>`);
    const input = wrap.querySelector('input[type=range]');
    const output = wrap.querySelector('output');
    const skip = wrap.querySelector('.wahlomat-skip input');
    const desc = wrap.querySelector('.wahlomat-range-desc');
    // Die Härte-Frage setzt Bedrohung und Scheitern-Folgen gemeinsam.
    const mirror = name === 'gefahr' ? 'letalitaet' : null;
    const setValue = (v) => { state[name] = v; if (mirror) state[mirror] = v; };
    const describe = () => {
      const v = state[name];
      if (v == null) { desc.textContent = 'Egal – zählt nicht ins Ergebnis.'; return; }
      const texts = RANGE_DESC[name];
      const lo = texts?.[Math.floor(v) - 1];
      const hi = texts?.[Math.ceil(v) - 1];
      desc.textContent = !texts ? '' : lo === hi ? lo : `Zwischen „${lo}“ und „${hi}“`;
    };
    // "Egal" setzt den Wert auf null -> die Komponente zählt in scoreGame()
    // weder im Zähler noch im Nenner. Vorher hieß ein unberührter Regler
    // "3 = Mittelmaß gewünscht" und bevorzugte mittige Spiele.
    const range = wrap.querySelector('.wahlomat-range');
    const sync = () => { skip.checked = state[name] == null; range.classList.toggle('is-egal', skip.checked); describe(); };
    sync();
    // Bewegen des Reglers hebt "Egal" auf; der Regler bleibt dafür bedienbar.
    input.addEventListener('input', () => { setValue(Number(input.value)); output.textContent = String(state[name]); sync(); });
    skip.addEventListener('change', () => { setValue(skip.checked ? null : Number(input.value)); sync(); });
    const help = helpBox(name);
    if (help) wrap.querySelector('small').after(help);
    return wrap;
  }

  // Tag-Matrix: Spalten = Oberbegriff, darin die Untertags als Chips.
  // Gruppen zu den oben gewünschten Optionen stehen zuerst und offen.
  function tagMatrix(kind) {
    const cfg = TAG_KINDS[kind];
    const members = (t) => Object.entries(TAG_ALIASES[kind] || {}).filter(([, a]) => a === t).map(([name]) => name);
    const note = (t) => (members(t).length
      ? members(t).map((m) => `${m}: ${tagDescription(tagNotes, cfg.source, m)}`).join(' ')
      : tagDescription(tagNotes, cfg.source, t));
    const wrap = el(`<fieldset class="wahlomat-field wahlomat-tagmatrix">
      <legend>Genauer: ${esc(cfg.label)} <span class="tm-count"></span></legend>
      <small>Optional: bis zu ${TAG_MAX} Begriffe, die für dich infrage kommen. Du musst nicht alle in einem Spiel wiederfinden.</small>
      <div class="tm-body"></div>
    </fieldset>`);
    const help = helpBox('tags');
    if (help) wrap.querySelector('small').after(help);
    const grid = wrap.querySelector('.tm-body');
    const counter = wrap.querySelector('.tm-count');
    const sync = () => {
      const picked = state[kind];
      counter.textContent = `${picked.length}/${TAG_MAX}`;
      grid.querySelectorAll('button[data-tag]').forEach((b) => {
        const on = picked.includes(b.dataset.tag);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = !on && picked.length >= TAG_MAX;
      });
    };
    const chip = (t, n) => {
      const d = note(t);
      const b = el(`<button type="button" class="tm-chip" data-tag="${esc(t)}" aria-pressed="false"${d ? ` title="${esc(d)}"` : ''}>${esc(t)} <span class="tm-n">${n}</span></button>`);
      b.addEventListener('click', () => {
        const picked = state[kind];
        state[kind] = picked.includes(t) ? picked.filter((x) => x !== t) : [...picked, t].slice(0, TAG_MAX);
        sync();
      });
      return b;
    };
    const options = TAG_OPTIONS[kind];
    if (!TAG_GROUPS[kind]) {
      const chips = el('<div class="tm-chips"></div>');
      [...options.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de')).forEach(([t, n]) => chips.appendChild(chip(t, n)));
      grid.appendChild(chips);
    } else {
      // Gruppen zu, außer es ist daraus schon etwas gewählt; darin die häufigsten zuerst.
      const known = new Set(TAG_GROUPS[kind].flatMap(([, tags]) => tags));
      const groups = [...TAG_GROUPS[kind], ['Weitere', [...options.keys()].filter((t) => !known.has(t))]];
      groups.forEach(([name, tags]) => {
        const used = tags.filter((t) => options.has(t)).sort((a, b) => options.get(b) - options.get(a) || a.localeCompare(b, 'de'));
        if (!used.length) return;
        const open = used.some((t) => state[kind].includes(t));
        const box = el(`<details class="tm-group"${open ? ' open' : ''}><summary>${esc(name)} <span class="faint">(${used.length})</span></summary><div class="tm-chips"></div></details>`);
        used.forEach((t) => box.querySelector('.tm-chips').appendChild(chip(t, options.get(t))));
        grid.appendChild(box);
      });
    }
    // Erklärungen zum Aufklappen (Tooltips gibt es auf dem Handy nicht).
    const explained = [...options.keys()].filter((t) => note(t)).sort((a, b) => a.localeCompare(b, 'de'));
    if (explained.length) {
      wrap.appendChild(el(`<details class="tm-glossary"><summary>Was bedeuten die Begriffe?</summary>
        <dl>${explained.map((t) => `<dt>${esc(t)}</dt><dd>${esc(note(t))}</dd>`).join('')}</dl></details>`));
    }
    sync();
    return wrap;
  }

  function figureField() {
    const wrap = el(`<fieldset class="wahlomat-field">
      <legend>Welche Art Figuren möchtest du spielen?</legend>
      <small>Wähle alle Stufen, die für dich passen.</small>
      <div class="wahlomat-choices"></div>
      <label class="wahlomat-skip"><input type="checkbox"> Egal</label>
    </fieldset>`);
    const list = wrap.querySelector('.wahlomat-choices');
    const skip = wrap.querySelector('.wahlomat-skip input');
    const help = helpBox('figurenkompetenz');
    if (help) wrap.querySelector('small').after(help);
    const sync = () => { skip.checked = state.figurenkompetenz == null; list.classList.toggle('is-egal', skip.checked); };
    FIGURE_OPTIONS.forEach(([value, label]) => {
      const checked = (state.figurenkompetenz || []).includes(value);
      const item = el(`<label class="wahlomat-choice"><input type="checkbox" value="${value}" ${checked ? 'checked' : ''}><span>${esc(label)}</span></label>`);
      const cb = item.querySelector('input');
      cb.addEventListener('change', () => {
        const current = state.figurenkompetenz || [];
        state.figurenkompetenz = cb.checked ? [...current, value] : current.filter((v) => v !== value);
        sync();
        updateError();
      });
      list.appendChild(item);
    });
    skip.addEventListener('change', () => {
      state.figurenkompetenz = skip.checked ? null : [];
      if (skip.checked) list.querySelectorAll('input').forEach((cb) => { cb.checked = false; });
      sync();
      updateError();
    });
    sync();
    return wrap;
  }

  function priorityField() {
    const wrap = el(`<fieldset class="wahlomat-field">
      <legend>Was ist dir am wichtigsten?</legend>
      <small>Optional: Wähle bis zu ${PRIORITY_MAX} Dimensionen, die dir besonders wichtig sind. Sie zählen anderthalbmal so viel. Ohne Auswahl zählt alles normal.</small>
      <div class="wahlomat-choices"></div>
    </fieldset>`);
    const list = wrap.querySelector('.wahlomat-choices');
    const help = helpBox('priorities');
    if (help) wrap.querySelector('small').after(help);
    function refresh() {
      const atMax = state.priorities.length >= PRIORITY_MAX;
      list.querySelectorAll('input').forEach((cb) => { if (!cb.checked) cb.disabled = atMax || cb.closest('.is-off') !== null; });
    }
    const skipped = new Set(Object.entries(SCALAR_TO_PRIORITY).filter(([axis]) => state[axis] == null).map(([, label]) => label));
    PRIORITY_OPTIONS.forEach(([key, label]) => {
      const off = skipped.has(key);
      const item = el(`<label class="wahlomat-choice${off ? ' is-off' : ''}" ${off ? 'title="Als „Egal“ abgewählt – zählt nicht"' : ''}><input type="checkbox" value="${esc(key)}" ${state.priorities.includes(key) && !off ? 'checked' : ''} ${off ? 'disabled' : ''}><span>${esc(label)}${off ? ' (egal)' : ''}</span></label>`);
      const cb = item.querySelector('input');
      cb.addEventListener('change', () => {
        state.priorities = cb.checked
          ? [...state.priorities, key]
          : state.priorities.filter((v) => v !== key);
        refresh();
      });
      list.appendChild(item);
    });
    state.priorities = state.priorities.filter((p) => !skipped.has(p));
    refresh();
    return wrap;
  }

  function setupPanel() {
    const wrap = el('<div class="wahlomat-setup"></div>');
    wrap.appendChild(nameField());
    // „Als Gruppe spielen?“ nur im Einzelmodus, nicht in einer bestehenden Gruppe.
    if (!group && !members.length) {
      const box = el(`<div class="wahlomat-start-group">
        <strong>Als Gruppe spielen?</strong>
        <p class="muted">Neue Gruppe erstellen, Link verschicken – jede:r trägt sich mit Namen ein und füllt aus. Hast du schon einen Gruppenlink bekommen? Dann öffne einfach den.</p>
      </div>`);
      const mine = myGroups();
      if (mine.length) {
        const list = el(`<div class="wahlomat-my-groups"><p class="muted">Deine Gruppen auf diesem Gerät:</p><ul></ul></div>`);
        const ul = list.querySelector('ul');
        mine.forEach(({ id, data }) => {
          const role = data.adminToken ? 'erstellt' : 'dabei';
          const li = el(`<li><a href="${groupPath(id)}">${esc(data.name || 'Gruppe')}</a> <span class="faint">· ${role}</span>
            <button type="button" class="wahlomat-member-btn" title="Nur aus dieser Liste entfernen – die Gruppe selbst bleibt bestehen" aria-label="Aus der Liste entfernen">×</button></li>`);
          li.querySelector('button').addEventListener('click', () => { forgetGroup(id); li.remove(); if (!ul.children.length) list.remove(); });
          // Ältere Einträge ohne Namen nachladen; gelöschte Gruppen verschwinden.
          if (!data.name) {
            api(`/api/wahlomat/groups/${encodeURIComponent(id)}`).then((d) => {
              saveGroupStore(id, { ...loadGroupStore(id), name: d.name });
              li.querySelector('a').textContent = d.name;
            }).catch((e) => { if (e.status === 404) { forgetGroup(id); li.remove(); } });
          }
          ul.appendChild(li);
        });
        box.appendChild(list);
      }
      box.appendChild(createGroupForm());
      wrap.appendChild(box);
    }
    wrap.appendChild(baseGameField());
    return wrap;
  }

  // Optional: alle Antworten mit dem Profil eines bekannten Spiels vorbelegen.
  function baseGameField() {
    const sorted = [...games].sort((a, b) => a.title.localeCompare(b.title, 'de'));
    // Bewusst zugeklappt: Ohne Hinweis hielten viele die Vorlage für Pflicht
    // und haben ihre Antworten nur noch von einem Spiel übernommen.
    const wrap = el(`<details class="wahlomat-base" ${state.baseGame ? 'open' : ''}>
      <summary>Optional: Fragebogen mit einem Lieblingsspiel vorausfüllen</summary>
      <p class="muted">Nur als Abkürzung gedacht – normalerweise einfach auf „Weiter“ gehen und die Fragen selbst beantworten. Wer ein Spiel wählt, bekommt alle Fragen mit dessen Einordnung vorausgefüllt und ändert dann nur, was anders sein soll.</p>
      <div class="wahlomat-base-row">
        <select id="wBase" aria-label="Spiel als Vorlage"><option value="">– Spiel wählen –</option>${sorted.map((g) => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('')}</select>
        <button type="button" class="btn">Vorausfüllen</button>
      </div>
      ${state.baseGame ? `<p class="wahlomat-base-note">✓ Vorausgefüllt mit „${esc(gamesById.get(state.baseGame)?.title || '')}“ – geh die Fragen durch und pass an, was anders sein soll.</p>` : ''}
    </details>`);
    const select = wrap.querySelector('select');
    select.value = state.baseGame || '';
    wrap.querySelector('button').addEventListener('click', () => {
      const g = gamesById.get(select.value);
      if (!g) { toast('Bitte zuerst ein Spiel wählen.', 'err'); return; }
      applyGameProfile(g);
      renderStep();
    });
    return wrap;
  }

  function applyGameProfile(g) {
    ['genre', 'ton'].forEach((k) => { state[k] = freshBudget(k); g[k].forEach((t) => { if (t in state[k]) state[k][t] = 4; }); });
    state.aktivitaeten = freshBudget('aktivitaeten');
    Object.entries(g.aktivitaeten).forEach(([k, v]) => { if (v >= 3) state.aktivitaeten[k] = 4; });
    // Ohne erkannten Spielstil bleibt nichts gewählt – dann fragt Schritt 4 nach.
    ['handlungsfreiheit', 'crunch', 'narrativ', 'fluff', 'simulation', 'vorbereitung'].forEach((k) => { state[k] = Math.round(g[k] * 2) / 2; });
    // Die Vorlage übernimmt Bedrohung und Scheitern-Folgen getrennt, damit das
    // Spiel sich selbst exakt trifft. Erst wer den Härte-Regler bewegt, setzt
    // wieder beide auf denselben Wert.
    state.gefahr = Math.round(g.gefahr * 2) / 2;
    state.letalitaet = Math.round(g.letalitaet * 2) / 2;
    // Liegt das Spiel zwischen zwei Figurenbildern (z.B. 4,5), werden beide
    // Nachbarn gewählt – ihr Mittel ist dann genau der Spielwert.
    const values = FIGURE_OPTIONS.map(([v]) => v);
    const exact = values.find((v) => v === g.figurenkompetenz);
    const below = values.filter((v) => v < g.figurenkompetenz).pop();
    const above = values.find((v) => v > g.figurenkompetenz);
    state.figurenkompetenz = exact != null ? [exact]
      : below != null && above != null ? [below, above]
        : [below ?? above];
    // Bis zu TAG_MAX eigene Tags je Matrix, damit die Blaupause sich selbst trifft.
    Object.keys(TAG_KINDS).forEach((k) => { state[k] = (g[k] || []).filter((t) => TAG_OPTIONS[k].has(t)).slice(0, TAG_MAX); });
    state.baseGame = g.id;
  }

  function nameField() {
    const wrap = el(`<label class="wahlomat-name">
      <span>${group ? 'Dein Name <span class="faint">(Pflicht – so sehen die anderen, wer ausgefüllt hat)</span>' : 'Wer füllt aus?'}</span>
      <input type="text" maxlength="40" placeholder="Name" value="${esc(state.name)}" ${group ? 'required' : ''}>
      ${group ? '' : '<small class="faint">Name und Antworten werden gespeichert, damit sie später einer Gruppe zugeordnet werden können.</small>'}
    </label>`);
    wrap.querySelector('input').addEventListener('input', (e) => { state.name = e.target.value; updateError(); });
    return wrap;
  }

  let errorBox;
  // Die Meldung erscheint erst, wenn jemand auf "Weiter" geklickt hat --
  // vorher stand bei jedem Punkteschritt sofort rot "aktuell 0/7" da.
  let attempted = false;
  function updateError() {
    if (!errorBox || !attempted) return;
    errorBox.textContent = stepMessage(state.step);
  }
  function stepMessage(n) {
    const s = STEPS[n - 1];
    let msg = '';
    if (s.budget) {
      if (!Object.values(state[s.budget]).some((v) => v > 0)) msg = 'Bitte wähle mindestens eine Option mit „Sehr gern“ oder „Gern“.';
    }
    if (s.n === 5 && state.figurenkompetenz && !state.figurenkompetenz.length) msg = 'Bitte wähle mindestens ein Figurenbild – oder hake „Egal“ an.';
    if (s.n === 1 && group) {
      const nm = state.name.trim();
      if (!nm) msg = 'Bitte trag deinen Namen ein.';
      else if (members.some((m, i) => i !== state.editIndex && m.name.toLowerCase() === nm.toLowerCase())) msg = `„${nm}“ ist in dieser Gruppe schon vergeben – bitte einen anderen Namen wählen.`;
    }
    return msg;
  }

  function stepValid() {
    attempted = true;
    updateError();
    return !errorBox.textContent;
  }

  // Wer gerade ausfüllt, sobald schon andere im Ergebnis stehen.
  function personLabel() {
    if (group) return state.name.trim();
    const idx = state.editIndex ?? members.length;
    return state.name.trim() || members[idx]?.name || `Person ${idx + 1}`;
  }

  function renderStep() {
    const s = STEPS[state.step - 1];
    quizWrap.innerHTML = '';
    const section = el(`<section class="panel wahlomat-step">
      <h2><span class="step-num">${s.n}</span> ${esc(s.title)}</h2>
      <p class="muted">${esc(s.setup ? (group ? 'Trag deinen Namen ein und geh dann auf „Weiter“.' : 'Alles optional – du kannst direkt auf „Weiter“ gehen.') : s.lede)}</p>
    </section>`);
    if (s.setup) section.appendChild(setupPanel());

    if (s.budget) {
      const cfg = B[s.budget];
      const fs = el(`<fieldset class="wahlomat-field"><legend>${esc(s.budgetLegend)}</legend><small>Tippe an, was dich reizt – alles andere bleibt „Egal“.</small></fieldset>`);
      const help = helpBox(s.budget);
      if (help) fs.appendChild(help);
      fs.appendChild(renderBudget(cfg));
      section.appendChild(fs);
    }
    Object.entries(TAG_KINDS).filter(([, cfg]) => cfg.step === s.n).forEach(([kind]) => section.appendChild(tagMatrix(kind)));
    if (s.n === 5) section.appendChild(figureField());
    if (s.priorities) section.appendChild(priorityField());
    (RANGES[s.n] || []).forEach(([name, label, hint]) => section.appendChild(rangeField(name, label, hint)));

    errorBox = el('<p class="wahlomat-error"></p>');
    section.appendChild(errorBox);

    const nav = el('<div class="row-actions" style="justify-content:space-between;margin-top:var(--space-4)"></div>');
    const left = el('<div class="row-actions"></div>');
    const back = el('<button type="button" class="btn">Zurück</button>');
    back.disabled = state.step === 1;
    back.addEventListener('click', () => history.back());
    left.appendChild(back);
    // Wer eine Person hinzufügt oder bearbeitet, kommt ohne Änderung zurück.
    if (members.length || group) {
      const cancel = el('<button type="button" class="btn btn-ghost">Abbrechen</button>');
      cancel.addEventListener('click', () => renderResults({ push: true }));
      left.appendChild(cancel);
    }
    const next = el(`<button type="button" class="btn btn-primary">${state.step === STEPS.length ? 'Ergebnisse anzeigen' : 'Weiter'}</button>`);
    next.addEventListener('click', () => {
      if (!stepValid()) return;
      if (state.step === STEPS.length) {
        // Wer per Schritt-Punkt gesprungen ist: zum ersten unvollständigen Schritt.
        const open = STEPS.find((st) => stepMessage(st.n));
        if (open) { setStep(open.n); attempted = true; updateError(); return; }
        next.disabled = true;
        finishQuiz().finally(() => { next.disabled = false; });
        return;
      }
      setStep(state.step + 1);
    });
    nav.appendChild(left); nav.appendChild(next);
    section.appendChild(nav);

    quizWrap.innerHTML = '';
    quizWrap.appendChild(section);
    attempted = false;
    errorBox.textContent = '';

    // „Letzte Antworten“ nur auf der ersten Seite.
    resumeWrap.hidden = state.step !== 1;
    const pct = Math.round(state.step / STEPS.length * 100);
    // Name nur zeigen, wenn mehrere Personen im Spiel sind oder einer eingetragen ist.
    const who = personLabel();
    const showWho = who && (group || members.length > 1 || !/^Person \d+$/.test(who));
    progress.querySelector('#wProgressText').textContent = `${showWho ? `${who} · ` : ''}Schritt ${state.step} von ${STEPS.length}`;
    progress.querySelector('#wProgressPct').textContent = `${pct} %`;
    progress.querySelector('#wProgressBar').style.width = `${pct}%`;
    progress.querySelectorAll('.wahlomat-dots button').forEach((b) => {
      const n = Number(b.dataset.step);
      b.toggleAttribute('aria-current', n === state.step);
      b.classList.toggle('is-done', n !== state.step && n <= (state.maxStep || 1) && !stepMessage(n));
    });
    saveDraft();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function currentProfile() {
    return {
      genre: state.genre, ton: state.ton, aktivitaeten: state.aktivitaeten,
      gefahr: state.gefahr, handlungsfreiheit: state.handlungsfreiheit,
      figurenkompetenz: state.figurenkompetenz, letalitaet: state.letalitaet,
      crunch: state.crunch, narrativ: state.narrativ, fluff: state.fluff,
      simulation: state.simulation, vorbereitung: state.vorbereitung,
      priorities: state.priorities,
      subGenre: state.subGenre, subTon: state.subTon, fokus: state.fokus,
    };
  }

  function startQuiz(member = null, editIndex = null, { push = true } = {}) {
    loadState(member);
    state.editIndex = editIndex;
    state.maxStep = member ? STEPS.length : 1;
    resumeWrap.innerHTML = '';
    setStep(1, { push });
  }

  async function finishQuiz() {
    const idx = state.editIndex ?? members.length;
    const member = { name: personLabel(), profile: currentProfile() };
    // Herzen aus dem Ergebnis bleiben beim Ändern der Antworten erhalten.
    const prev = state.editIndex != null ? members[state.editIndex] : null;
    member.profile.likes = prev?.profile.likes || [];
    // Für „Letzte Antworten“ beim nächsten Besuch – nur in diesem Browser.
    try { localStorage.setItem(STORAGE_KEY, encodeMember(member)); } catch { /* privat/gesperrt */ }
    if (!group) {
      member.rid = members[idx]?.rid || (idx === 0 ? storedResultId() : null) || newResultId();
      if (idx === 0) { try { localStorage.setItem(RESULT_ID_KEY, member.rid); } catch { /* privat/gesperrt */ } }
      // Auf dem Server ablegen, damit es später einer Gruppe zugewiesen werden kann.
      api('/api/wahlomat/results', { method: 'POST', body: { id: member.rid, name: member.name, answers: encodeMember(member) } }).catch(() => {});
      members[idx] = member; markDraftDone(); renderResults({ push: true }); return;
    }
    const existing = state.editIndex != null ? members[state.editIndex] : null;
    const body = { name: member.name, answers: encodeMember(member) };
    if (existing?.id != null) Object.assign(body, { memberId: existing.id, token: store.members[existing.id] });
    try {
      const r = await api(`/api/wahlomat/groups/${encodeURIComponent(group.id)}/members`, { method: 'POST', body });
      if (r.token) store.members[r.memberId] = r.token;
      Object.assign(store, { name: group.name, seenAt: Date.now() });
      saveGroupStore(group.id, store);
      await reloadGroup();
      markDraftDone();
      renderResults({ push: true });
      toast('Gespeichert – deine Antworten zählen jetzt im Gruppenergebnis.');
    } catch (e) {
      toast(e.message, 'err');
      if (e.status === 409) setStep(1);
    }
  }

  // Neue Gruppe anlegen; optional gleich die erste Person mit ihren Antworten.
  async function createGroup(name, firstMember = null) {
    const g = await api('/api/wahlomat/groups', { method: 'POST', body: { name } });
    const st = { adminToken: g.adminToken, members: {}, name: g.name, seenAt: Date.now() };
    if (firstMember) {
      const r = await api(`/api/wahlomat/groups/${encodeURIComponent(g.id)}/members`, { method: 'POST', body: { name: firstMember.name, answers: encodeMember(firstMember) } });
      st.members[r.memberId] = r.token;
    }
    saveGroupStore(g.id, st);
    // Den oben eingetragenen Namen im „Mitmachen“-Feld der neuen Gruppe vorbelegen.
    if (!firstMember && state.name.trim()) {
      try { sessionStorage.setItem('rpg-wahlomat:joinName', state.name.trim()); } catch { /* privat/gesperrt */ }
    }
    location.hash = groupPath(g.id);
  }

  function createGroupForm({ withMe = null } = {}) {
    const form = el(`<form class="wahlomat-join">
      <input type="text" name="group" maxlength="60" required placeholder="Gruppenname, z. B. Donnerstagsrunde" aria-label="Gruppenname">
      ${withMe ? `<input type="text" name="me" maxlength="40" required placeholder="Dein Name" aria-label="Dein Name" value="${esc(/^Person \d+$/.test(withMe.name) ? '' : withMe.name)}">` : ''}
      <button type="submit" class="btn btn-primary">Gruppe erstellen</button>
    </form>`);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        const name = form.group.value.trim();
        await createGroup(name, withMe ? { ...withMe, name: form.me.value.trim() } : null);
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; }
    });
    return form;
  }

  function shareHash() {
    const qs = members.map((m) => `p=${encodeMember(m)}`).join('&');
    return `#/wahlomat${qs ? `?${qs}` : ''}`;
  }
  function resultsHash() { return group ? basePath + (peekResults && !members.some(isMine) ? '?ansehen=1' : '') : (members.length ? shareHash() : basePath); }

  async function share() {
    // Pfad statt #-Link, damit Messenger eine Vorschau zeigen; app.js macht daraus wieder die Hash-Route.
    const url = `${location.origin}/${(group ? groupPath(group.id) : shareHash()).replace(/^#\//, '')}`;
    const text = group ? `Mach mit beim RPG-Wahlomat der Gruppe „${group.name}“: Namen eintragen, Fragen beantworten – dann sehen wir, welches Spiel zu uns allen passt.` : 'Mein Ergebnis im RPG-Wahlomat';
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: 'RPG-Wahlomat', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(group ? 'Gruppenlink kopiert – einfach an alle schicken.' : 'Link kopiert.');
    } catch {
      window.prompt('Link zum Kopieren:', url);
    }
  }

  function restart() {
    if (members.length > 1 && !window.confirm('Alle Antworten der Gruppe verwerfen und neu starten?')) return;
    members.length = 0;
    clearDraft();
    startQuiz();
  }

  // Überblick über die besten zehn: Plätze 1–3 nebeneinander mit allen
  // Besonderheiten, Plätze 4–10 als kompakte Zeilen zum Aufklappen.
  function overview(top) {
    if (!top.length) return '';
    const me = editTarget()?.member || null;
    const score = (g) => `<span class="badge badge-lang">${Math.round(g.score)}/100</span>`;
    const title = (g) => `<a href="#/spiele/${esc(g.id)}">${esc(g.title)}</a>`;
    const points = (g) => (g.usp || []).map((u, i) => [u, i]).filter(([u]) => u && (u.k || u.t));
    // Wer hat diese Besonderheit markiert?
    const fans = (key) => members.filter((m) => (m.profile.likes || []).includes(key));
    const heart = (g, i) => {
      const key = `${g.id}#${i}`;
      const who = fans(key);
      const mine = !!me && (me.profile.likes || []).includes(key);
      const tip = who.length ? `Reizt: ${who.map((m) => m.name).join(', ')}` : 'Reizt mich';
      return me
        ? `<button type="button" class="wo-like" data-like="${esc(key)}" aria-pressed="${mine}" title="${esc(tip)}">♥${who.length ? ` ${who.length}` : ''}</button>`
        : (who.length ? `<span class="wo-like is-static" title="${esc(tip)}">♥ ${who.length}</span>` : '');
    };
    const list = (g) => {
      const items = points(g);
      return items.length
        ? `<ul class="wo-usp">${items.map(([u, i]) => `<li><span>${u.k ? `<strong>${esc(u.k)}${u.t ? ':' : ''}</strong> ` : ''}${esc(u.t || '')}</span>${heart(g, i)}</li>`).join('')}</ul>`
        : '<p class="faint">Noch keine Besonderheiten eingetragen.</p>';
    };
    const total = (g) => (g.likes ? `<span class="wo-like-total" title="Herzen insgesamt">♥ ${g.likes}</span>` : '');
    const podium = top.slice(0, 3).map((g, i) => `<article class="wo-top">
        <div class="wo-top-head"><span class="faint">#${i + 1}</span><span>${total(g)} ${score(g)}</span></div>
        <h3>${title(g)}</h3>
        ${list(g)}
      </article>`).join('');
    const rows = top.slice(3).map((g, i) => {
      const u = points(g)[0]?.[0];
      return `<details class="wo-row"><summary><span class="faint">#${i + 4}</span><span class="wo-row-title">${esc(g.title)}</span><span>${total(g)} ${score(g)}</span>${u ? `<span class="wo-row-usp">★ ${esc(u.k || u.t)}</span>` : ''}</summary>
        <div class="wo-row-body">${list(g)}<a class="btn btn-sm btn-ghost" href="#/spiele/${esc(g.id)}">Zum Spiel</a></div></details>`;
    }).join('');
    const hint = me
      ? `<p class="muted wo-hint">Tippe ♥ bei Besonderheiten, die dich reizen. Bei gleicher Punktzahl entscheidet die Zahl der Herzen.</p>`
      : (members.some((m) => (m.profile.likes || []).length) ? '<p class="muted wo-hint">♥ zeigt, wen eine Besonderheit reizt. Bei gleicher Punktzahl entscheidet die Zahl der Herzen.</p>' : '');
    return `<h3 class="wo-heading">Die besten ${top.length} auf einen Blick</h3>${hint}
      <div class="wo-podium">${podium}</div>${rows ? `<div class="wo-rows">${rows}</div>` : ''}
      <h3 class="wo-heading">Alle Details</h3>`;
  }

  // Herz setzen oder entfernen und mit den Antworten speichern.
  async function toggleLike(key) {
    const t = editTarget();
    if (!t) return;
    const m = t.member;
    const likes = new Set(m.profile.likes || []);
    if (likes.has(key)) likes.delete(key); else if (likes.size < LIKE_MAX) likes.add(key); else { toast(`Mehr als ${LIKE_MAX} Herzen gehen nicht.`, 'err'); return; }
    m.profile.likes = [...likes];
    const y = window.scrollY;
    try {
      if (group) {
        await api(`/api/wahlomat/groups/${encodeURIComponent(group.id)}/members`, { method: 'POST', body: { name: m.name, answers: encodeMember(m), memberId: m.id, token: store.members[m.id] } });
      } else {
        try { localStorage.setItem(STORAGE_KEY, encodeMember(m)); } catch { /* privat/gesperrt */ }
        if (m.rid) api('/api/wahlomat/results', { method: 'POST', body: { id: m.rid, name: m.name, answers: encodeMember(m) } }).catch(() => {});
      }
    } catch (e) { toast(e.message, 'err'); }
    renderResults({ keepScroll: true });
    window.scrollTo({ top: y });
  }

  function resultCard(g, rank, group) {
    const score = Math.round(g.score);
    const why = explain(g, members);
    const h = played.get(g.id);
    const langLabel = (l) => (l === 'de' ? 'Deutsch' : l === 'en' ? 'Englisch' : l || 'Sprache offen');
    const playedHtml = h
      ? `<span class="wahlomat-played">${h.count}× gespielt, zuletzt ${esc(fmtDay(h.last))}</span>`
      : '<span class="wahlomat-played is-new">noch nie gespielt</span>';
    const perPerson = group
      ? `<div class="tag-row">${members.map((m, j) => `<span class="badge">${esc(m.name)}: <strong>${Math.round(g.perPerson[j])}</strong></span>`).join('')}</div>`
      : '';
    const breakdown = group ? '' : `<details><summary>Punkteaufschlüsselung</summary><div class="tag-row" style="margin-top:var(--space-2)">${Object.entries(g.breakdown).map(([n, v]) => `<span class="badge">${esc(n === 'Fluff' ? 'Welttiefe' : n)}: <strong>${v.toFixed(1)}</strong></span>`).join(' ')}</div></details>`;
    return `<article class="card wahlomat-result">
      <div class="wahlomat-result-top">
        <span class="faint">#${rank}${g.tied ? `<span class="wahlomat-tied" title="Gleiche Punktzahl wie andere Spiele. Zuerst entscheiden die Herzen (♥) bei den Besonderheiten, dann, wie viele der Wünsche (Genre, Ton, Spielstil) das Spiel insgesamt trifft – und danach, wie gezielt es passt, also ohne viel Ungewünschtes drumherum.">gleichauf</span>` : ''}</span>
        <div><h3><a href="#/spiele/${esc(g.id)}">${esc(g.title)}</a></h3><div class="muted" style="font-size:var(--text-xs)">${esc(g.system_family || '–')} · ${esc(langLabel(g.language))} · ${playedHtml}</div></div>
        <span class="badge badge-lang">${score}/100</span>
      </div>
      <div class="bar"><i style="width:${score}%"></i></div>
      ${uspList(g, { limit: 1, heading: false }).replace('class="usp"', 'class="usp usp-card usp-wahlomat"')}
      ${why.good || why.warn ? `<p class="wahlomat-why">${why.good ? `<span class="is-good">✓ ${esc(why.good)}</span>` : ''}${why.warn ? `<span class="is-warn">△ ${esc(why.warn)}</span>` : ''}</p>` : ''}
      ${perPerson}
      <div class="wahlomat-more">
        <details class="wahlomat-radar" data-id="${esc(g.id)}"><summary>Profilvergleich</summary><div class="radar-slot"></div></details>
        ${breakdown}
        ${why.details.length ? `<details><summary>Alle Abweichungen</summary><ul class="wahlomat-deviations">${why.details.map(([name, w]) => `<li><strong>${esc(name)}:</strong> ${esc(joinDe(w))}</li>`).join('')}</ul></details>` : ''}
      </div>
    </article>`;
  }

  // Personen-Leiste: Namen mit ✎/× und – je nach Modus – Mitmachen,
  // weitere Person am selben Gerät oder Gruppe erstellen.
  function membersPanel(multi, hidden) {
    const mine = members.filter(isMine).length;
    const people = members.length === 1 ? '1 Person' : `${members.length} Personen`;
    const intro = group
      ? (mine
        ? 'Schick den Gruppenlink an alle, die mitspielen. Wer ausgefüllt hat, erscheint hier – „Aktualisieren“ holt den neuesten Stand.'
        : 'Trag dich mit deinem Namen ein und beantworte die Fragen. Danach siehst du hier das gemeinsame Ergebnis.')
      : 'Spielst du mit anderen? Erstelle eine Gruppe und schick den Link herum: Jede:r trägt sich mit Namen ein und füllt aus, das Ergebnis sammelt sich automatisch.';
    const rule = multi ? ' Das Ranking verbindet alle Antworten: 60 % Durchschnitt, 40 % der schwächste Einzelwert – oben steht, womit alle gut leben können.' : '';
    const panel = el(`<div class="panel wahlomat-members">
      <div class="wahlomat-members-head">
        <strong>${group ? (members.length ? `${people} dabei` : 'Noch hat niemand ausgefüllt') : (multi ? `Gruppe · ${people}` : 'Als Gruppe spielen')}</strong>
        <p class="muted">${esc(intro + rule)}</p>
      </div>
      <div class="wahlomat-member-list"></div>
    </div>`);
    const list = panel.querySelector('.wahlomat-member-list');
    // Antworten der anderen ansehen: erst, wenn das Gruppenergebnis sichtbar ist.
    const canView = members.length > 1 && !hidden;
    const answersSlot = el('<div class="wahlomat-answers-slot"></div>');
    let shown = null;
    if (canView) {
      panel.querySelector('.wahlomat-members-head p').insertAdjacentText('beforeend', ' Tippe auf „Gruppe“ für alle Antworten nebeneinander oder auf einen Namen für die Antworten dieser Person.');
      const all = el('<span class="wahlomat-member wahlomat-member-all"><button type="button" class="wahlomat-member-name" data-act="view" aria-expanded="false" title="Antworten aller nebeneinander ansehen">Gruppe</button></span>');
      all.querySelector('button').addEventListener('click', (ev) => {
        list.querySelectorAll('[data-act=view]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
        if (shown === 'all') { shown = null; answersSlot.innerHTML = ''; return; }
        shown = 'all';
        ev.currentTarget.setAttribute('aria-expanded', 'true');
        answersSlot.innerHTML = groupAnswers(members);
      });
      list.appendChild(all);
    }
    members.forEach((m, i) => {
      const canEdit = group ? isMine(m) : members.length === 1;
      const canRemove = group ? (isMine(m) || !!store.adminToken) : multi;
      const chip = el(`<span class="wahlomat-member${isMine(m) ? ' is-mine' : ''}">${canView ? `<button type="button" class="wahlomat-member-name" data-act="view" aria-expanded="false" title="Antworten von ${esc(m.name)} ansehen">${esc(m.name)}</button>` : `<span>${esc(m.name)}</span>`}
        ${canEdit ? `<button type="button" class="wahlomat-member-btn" data-act="edit" title="Antworten von ${esc(m.name)} ändern" aria-label="Antworten von ${esc(m.name)} ändern">✎</button>` : ''}
        ${canRemove ? `<button type="button" class="wahlomat-member-btn" data-act="remove" title="${esc(m.name)} entfernen" aria-label="${esc(m.name)} entfernen">×</button>` : ''}
      </span>`);
      chip.querySelector('[data-act=edit]')?.addEventListener('click', () => startQuiz(m, i));
      chip.querySelector('[data-act=view]')?.addEventListener('click', (ev) => {
        list.querySelectorAll('[data-act=view]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
        if (shown === i) { shown = null; answersSlot.innerHTML = ''; return; }
        shown = i;
        ev.currentTarget.setAttribute('aria-expanded', 'true');
        answersSlot.innerHTML = memberAnswers(m);
      });
      chip.querySelector('[data-act=remove]')?.addEventListener('click', async () => {
        if (!group) { members.splice(i, 1); renderResults(); return; }
        if (!window.confirm(`${m.name} aus der Gruppe entfernen?`)) return;
        try {
          await api(`/api/wahlomat/groups/${encodeURIComponent(group.id)}/members/${m.id}`, { method: 'DELETE', body: { token: store.members[m.id], adminToken: store.adminToken } });
          delete store.members[m.id];
          saveGroupStore(group.id, store);
          await reloadGroup();
          renderResults();
        } catch (e) { toast(e.message, 'err'); }
      });
      list.appendChild(chip);
    });
    if (canView) panel.appendChild(answersSlot);
    if (group && !mine) {
      let pending = '';
      try { pending = sessionStorage.getItem('rpg-wahlomat:joinName') || ''; sessionStorage.removeItem('rpg-wahlomat:joinName'); } catch { /* privat/gesperrt */ }
      const join = el(`<form class="wahlomat-join">
        <input type="text" maxlength="40" required placeholder="Dein Name" aria-label="Dein Name" value="${esc(pending)}">
        <button type="submit" class="btn btn-primary">Mitmachen</button>
      </form>`);
      join.addEventListener('submit', (ev) => {
        ev.preventDefault();
        const name = join.querySelector('input').value.trim();
        if (members.some((m) => m.name.toLowerCase() === name.toLowerCase())) { toast(`„${name}“ ist in dieser Gruppe schon vergeben – bitte einen anderen Namen wählen.`, 'err'); return; }
        startQuiz({ name });
      });
      panel.appendChild(join);
    } else if (group && members.length < 20) {
      const add = el('<button type="button" class="btn btn-sm">+ Weitere Person an diesem Gerät</button>');
      add.addEventListener('click', () => startQuiz());
      list.appendChild(add);
    } else if (!group && members.length === 1) {
      panel.appendChild(el('<p class="faint wahlomat-join-hint">Erstellt eine <strong>neue</strong> Gruppe, deine Antworten werden übernommen. Gibt es deine Gruppe schon, öffne stattdessen den Gruppenlink – dort kannst du deine Antworten übernehmen.</p>'));
      panel.appendChild(createGroupForm({ withMe: members[0] }));
    }
    return panel;
  }

  // Wessen Antworten „Antworten ändern“ öffnet: allein die eigene Person, in
  // der Gruppe der erste eigene Eintrag auf diesem Gerät.
  function editTarget() {
    if (group) { const i = members.findIndex(isMine); return i >= 0 ? { member: members[i], index: i } : null; }
    return members.length === 1 ? { member: members[0], index: 0 } : null;
  }

  function renderResults({ push = false, keepScroll = false } = {}) {
    setUrl(resultsHash(), push);
    resumeWrap.innerHTML = '';
    const multi = members.length > 1;
    // Wer über den Gruppenlink kommt und noch nicht ausgefüllt hat, sieht das
    // Ergebnis der anderen erst danach – sonst beeinflusst es die Antworten.
    const hidden = !!group && members.length > 0 && !members.some(isMine) && !peekResults;
    // Ohne eine einzige Antwort gibt es nichts zu vergleichen – keine Scheinrangliste.
    const empty = members.length > 0 && !hidden && !members.some((m) => profileHasAnswers(m.profile));
    const results = members.length && !hidden && !empty ? games.map((g) => scoreForGroup(g, members)).sort(compareResults) : [];
    // Spiele mit gleicher angezeigter Punktzahl bekommen den Hinweis „gleichauf“.
    const scoreCount = new Map();
    results.forEach((g) => { const k = Math.round(g.score); scoreCount.set(k, (scoreCount.get(k) || 0) + 1); });
    results.forEach((g) => { g.tied = scoreCount.get(Math.round(g.score)) > 1; });
    let skippedNote = '';
    if (members.length === 1) {
      const skippedLabels = [...new Set(Object.entries(SCALAR_TO_PRIORITY).filter(([axis]) => members[0].profile[axis] == null)
        .map(([, key]) => PRIORITY_OPTIONS.find(([k]) => k === key)[1]))];
      skippedNote = skippedLabels.length ? ` <span title="${esc(skippedLabels.join(', '))}">${skippedLabels.length === 1 ? '1 Frage steht' : `${skippedLabels.length} Fragen stehen`} auf „Egal“ und ${skippedLabels.length === 1 ? 'zählt' : 'zählen'} nicht.</span>` : '';
    }

    quizWrap.hidden = true;
    progress.hidden = true;
    resultsWrap.hidden = false;
    resultsWrap.innerHTML = '';

    const section = el(`<section>
      <div class="result-bar">
        <div><p class="eyebrow">${group ? 'Gruppenergebnis' : multi ? 'Gruppenergebnis' : 'Dein Ergebnis'}</p><h2>${hidden ? 'Erst ausfüllen, dann vergleichen' : members.length ? 'Passende Spiele' : 'Noch keine Antworten'}</h2></div>
        <div class="row-actions">
          ${editTarget() ? '<button type="button" class="btn" id="wEdit">Antworten ändern</button>' : ''}
          <button type="button" class="btn btn-primary" id="wShare">${group ? 'Gruppenlink teilen' : 'Link teilen'}</button>
          ${group ? '<button type="button" class="btn" id="wReload">Aktualisieren</button>' : '<button type="button" class="btn" id="wRestart">Neu starten</button>'}
        </div>
      </div>
      ${group || multi ? '<div id="wMembersSlot"></div>' : ''}
      <div id="wDraftSlot"></div>
      ${hidden ? `<div class="help-box wahlomat-hidden-results"><span>Das Ergebnis der Gruppe bleibt verdeckt, bis du selbst ausgefüllt hast – so beeinflusst es deine Antworten nicht.</span>
        <span class="row-actions"><button type="button" class="btn btn-sm btn-ghost" id="wPeek">Trotzdem ansehen</button></span></div>` : ''}
      ${multi && !hidden ? groupPicture(members) : ''}
      ${empty ? '<div class="help-box"><span>Es ist noch keine Frage beantwortet, alles steht auf „Egal“. Beantworte mindestens eine Frage, dann bekommst du passende Spiele.</span></div>' : ''}
      ${members.length && !hidden && !empty ? `<p class="wahlomat-meta">Bewertet: alle ${results.length} Spiele der Sammlung.${skippedNote}</p>
      ${played.size ? '<label class="wahlomat-skip wahlomat-filter"><input type="checkbox" id="wUnplayed"> Nur Spiele, die noch nie am Tisch lagen</label>' : ''}
      <div class="wahlomat-overview"></div>
      <div class="wahlomat-results"></div>
      <div class="wahlomat-more-results"></div>` : ''}
      ${group || multi ? '' : '<div id="wMembersSlot"></div>'}
    </section>`);
    section.querySelector('#wMembersSlot').replaceWith(membersPanel(multi, hidden));
    // Angefangener, noch nicht abgeschickter Fragebogen in dieser Gruppe.
    const draft = loadDraft();
    if (group && draft && !draft.done && hasAnswers(draft)) {
      const box = el(`<div class="help-box wahlomat-resume"><span>Du hast den Fragebogen angefangen (Schritt ${draft.step} von ${STEPS.length}).</span>
        <span class="row-actions"><button type="button" class="btn btn-sm btn-primary">Weitermachen</button><button type="button" class="btn btn-sm btn-ghost">Verwerfen</button></span></div>`);
      const [goOn, drop] = box.querySelectorAll('button');
      goOn.addEventListener('click', () => { restoreDraft(draft); setStep(state.step); });
      drop.addEventListener('click', () => { clearDraft(); box.remove(); });
      section.querySelector('#wDraftSlot').replaceWith(box);
    } else section.querySelector('#wDraftSlot').remove();

    const listWrap = section.querySelector('.wahlomat-results');
    const overviewWrap = section.querySelector('.wahlomat-overview');
    const unplayed = section.querySelector('#wUnplayed');
    const moreWrap = section.querySelector('.wahlomat-more-results');
    let showAll = false;
    const renderList = () => {
      const all = unplayed?.checked ? results.filter((g) => !played.has(g.id)) : results;
      // Erst die besten 10, der Rest auf Wunsch.
      const shown = showAll ? all : all.slice(0, 10);
      overviewWrap.innerHTML = overview(all.slice(0, 10));
      listWrap.innerHTML = shown.map((g, i) => resultCard(g, i + 1, multi)).join('') || '<p class="muted">Alle passenden Spiele lagen schon am Tisch.</p>';
      moreWrap.innerHTML = '';
      if (all.length > shown.length) {
        const more = el(`<button type="button" class="btn">Weitere ${all.length - shown.length} Spiele anzeigen</button>`);
        more.addEventListener('click', () => { showAll = true; renderList(); });
        moreWrap.appendChild(more);
      }
      // Das Netzdiagramm entsteht erst beim Aufklappen.
      listWrap.querySelectorAll('details.wahlomat-radar').forEach((d) => d.addEventListener('toggle', () => {
        if (!d.open || d.dataset.ready) return;
        d.dataset.ready = '1';
        const g = gamesById.get(d.dataset.id);
        d.querySelector('.radar-slot').innerHTML = `<div class="radar-wrap">${radarSvg(g, members)}
          <div class="radar-legend"><span><i class="lg-game"></i>${esc(g.title)}</span><span><i class="lg-wish"></i>${multi ? 'Gruppe (Ø)' : 'Dein Wunsch'}</span></div>
          ${radarTable(g, members)}</div>`;
      }));
      // Die ersten drei Treffer zeigen ihr Netzdiagramm gleich aufgeklappt.
      [...listWrap.querySelectorAll('details.wahlomat-radar')].slice(0, 3).forEach((d) => { d.open = true; });
    };
    overviewWrap?.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-like]');
      if (b) { ev.preventDefault(); toggleLike(b.dataset.like); }
    });
    if (listWrap) { unplayed?.addEventListener('change', renderList); renderList(); }

    section.querySelector('#wShare').addEventListener('click', share);
    section.querySelector('#wPeek')?.addEventListener('click', () => { peekResults = true; renderResults(); });
    section.querySelector('#wEdit')?.addEventListener('click', () => { const t = editTarget(); startQuiz(t.member, t.index); });
    section.querySelector('#wRestart')?.addEventListener('click', restart);
    section.querySelector('#wReload')?.addEventListener('click', async (ev) => {
      ev.target.disabled = true;
      try { await reloadGroup(); renderResults(); toast('Auf dem neuesten Stand.'); } catch (e) { toast(e.message, 'err'); ev.target.disabled = false; }
    });
    resultsWrap.appendChild(section);
    if (!keepScroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Rücksprung im Verlauf (…?schritt=N) oder Neuladen mitten im Fragebogen:
  // mit dem gespeicherten Zwischenstand genau dort weitermachen.
  const wantedStep = Number(params?.get('schritt'));
  const draft = loadDraft();
  if (wantedStep && draft) {
    restoreDraft(draft);
    setStep(Math.min(STEPS.length, Math.max(1, wantedStep)), { push: false });
    return;
  }

  // Wer über den Gruppenlink kommt und an diesem Gerät noch nicht eingetragen
  // ist, landet direkt im Fragebogen (Name in Schritt 1) – das Ergebnis der
  // anderen sieht er erst danach und bleibt so unbeeinflusst.
  if (group && !members.some(isMine) && !peekResults) {
    if (draft && !draft.done && hasAnswers(draft)) { restoreDraft(draft); setStep(state.step, { push: false }); return; }
    startQuiz(null, null, { push: false });
    // Schon einmal ohne Gruppe ausgefüllt? Diese Antworten anbieten.
    let earlier = null;
    try { earlier = decodeMember(localStorage.getItem(STORAGE_KEY)); } catch { /* privat/gesperrt */ }
    if (earlier) {
      const who = earlier.name && !/^Person \d+$/.test(earlier.name) ? earlier.name : '';
      const box = el(`<div class="help-box wahlomat-resume">
        <span>Du hast den Wahlomat auf diesem Gerät schon einmal ausgefüllt${who ? ` (als ${esc(who)})` : ''}. Willst du diese Antworten für die Gruppe übernehmen?</span>
        <span class="row-actions"><button type="button" class="btn btn-sm btn-primary">Antworten übernehmen</button></span>
      </div>`);
      box.querySelector('button').addEventListener('click', () => { startQuiz({ name: who, profile: earlier.profile }, null); toast('Antworten übernommen – prüf sie kurz und speichere am Ende.'); });
      resumeWrap.appendChild(box);
    }
    return;
  }
  // Sonst die Gruppenansicht mit dem Ergebnis.
  if (group || members.length) { renderResults(); return; }

  // Einzeln: Fragebogen starten; angefangene bzw. frühere Antworten anbieten.
  let saved = null;
  try { saved = decodeMember(localStorage.getItem(STORAGE_KEY)); } catch { /* privat/gesperrt */ }
  startQuiz(null, null, { push: false });
  if (draft && !draft.done && hasAnswers(draft)) {
    const box = el(`<div class="help-box wahlomat-resume">
      <span>Du hast den Fragebogen angefangen (Schritt ${draft.step} von ${STEPS.length}).</span>
      <span class="row-actions"><button type="button" class="btn btn-sm btn-primary">Weitermachen</button><button type="button" class="btn btn-sm btn-ghost">Verwerfen</button></span>
    </div>`);
    const [goOn, drop] = box.querySelectorAll('button');
    goOn.addEventListener('click', () => { restoreDraft(draft); resumeWrap.innerHTML = ''; setStep(state.step, { push: false }); });
    drop.addEventListener('click', () => { clearDraft(); box.remove(); });
    resumeWrap.appendChild(box);
  } else if (saved) {
    const box = el(`<div class="help-box wahlomat-resume">
      <span>Du hast den Wahlomat hier schon einmal ausgefüllt${saved.name && !/^Person \d+$/.test(saved.name) ? ` (als ${esc(saved.name)})` : ''}.</span>
      <span class="row-actions"><button type="button" class="btn btn-sm btn-primary">Letztes Ergebnis ansehen</button><button type="button" class="btn btn-sm">Antworten bearbeiten</button><button type="button" class="btn btn-sm btn-ghost">Vergessen</button></span>
    </div>`);
    const [showBtn, editBtn, forgetBtn] = box.querySelectorAll('button');
    // Löscht die gespeicherten Antworten aus diesem Browser.
    forgetBtn.addEventListener('click', () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch { /* privat/gesperrt */ }
      box.remove();
      toast('Gespeicherte Antworten gelöscht.');
    });
    showBtn.addEventListener('click', () => { members.push({ ...saved, name: saved.name || 'Person 1' }); renderResults({ push: true }); });
    editBtn.addEventListener('click', () => startQuiz(saved, 0));
    resumeWrap.appendChild(box);
  }
}
