/**
 * Content of the fictional "Lindenhafen Live" demo (README screenshots and public demo
 * installations): shop settings, two venues (a seated hall with a curved seating plan and a 3D
 * seat view, and a club), five seated events and one admission-only event, price categories, tariffs, info boxes
 * and EN + DE translations. Event dates are relative to "now" (the first show is tonight).
 *
 * Orchestrated by `seedDemo` (demo/seed.ts); nothing here checks whether the database is empty.
 */
import { randomUUID } from 'node:crypto';
import {
  events,
  fees,
  priceCategories,
  priceCategoryTicketTypes,
  seatMaps,
  ticketTypes,
  venues,
} from '@tix/db';
import {
  layoutRowSeats,
  type DocElement,
  type DocRow,
  type DocSeat,
  type DocSection,
  type SeatMapDocument,
  type SeatView3dInput,
} from '@tix/shared';
import { invalidateShopCache } from '../cache/shop-cache';
import { seedDemoLegalPages, type DemoLegalOptions } from './legal';
import type { DemoLayout } from './models';
import type { CoreContext } from '../context';
import { saveContingent } from '../event-seating';
import { afterSeatMapSaved } from '../seatmaps/after-save';
import { cloneSeatMap } from '../seatmaps/clone';
import { loadSeatMapDocument, saveSeatMapDocument } from '../seatmaps/document';
import { insertEmptyEventSeatMap } from '../seatmaps/replace';
import { setSeatMapView3d } from '../seatmaps/view3d';
import { saveSecretSetting, saveSetting } from '../settings';

const TZ = 'Europe/Berlin';
type Locale = 'en' | 'de';
type Pt = { x: number; y: number };

// ─── Time helpers ───────────────────────────────────────────────────────────

/** Offset of Europe/Berlin at `date` in minutes (e.g. 60 in winter). */
function berlinOffsetMinutes(date: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')!.value; // "GMT+1"
  const m = /GMT([+-]\d+)(?::(\d+))?/.exec(name);
  return m ? Number(m[1]) * 60 + Math.sign(Number(m[1])) * Number(m[2] ?? 0) : 0;
}

/** Wall-clock time in Berlin, `days` after today. */
function berlinAt(days: number, hour: number, minute = 0): Date {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date()); // YYYY-MM-DD
  const [y, mo, d] = today.split('-').map(Number) as [number, number, number];
  const guess = new Date(Date.UTC(y, mo - 1, d + days, hour, minute));
  return new Date(guess.getTime() - berlinOffsetMinutes(guess) * 60_000);
}

/** Hour of the day in Berlin right now. */
const berlinHourNow = () =>
  Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(
      new Date(),
    ),
  );

// ─── Seating plan of the "Hafenhalle" ───────────────────────────────────────

const quad = (p0: Pt, p1: Pt, p2: Pt, t: number): Pt => ({
  x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t ** 2 * p2.x,
  y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t ** 2 * p2.y,
});

/** The part [a, b] of a quadratic Bézier curve, again as a quadratic curve. */
function subCurve(p0: Pt, p1: Pt, p2: Pt, a: number, b: number) {
  const blossom = (u: number, v: number): Pt => ({
    x: (1 - u) * (1 - v) * p0.x + ((1 - u) * v + u * (1 - v)) * p1.x + u * v * p2.x,
    y: (1 - u) * (1 - v) * p0.y + ((1 - u) * v + u * (1 - v)) * p1.y + u * v * p2.y,
  });
  return {
    type: 'arc' as const,
    start: quad(p0, p1, p2, a),
    control: blossom(a, b),
    end: quad(p0, p1, p2, b),
  };
}

function curveLength(c: { start: Pt; control: Pt; end: Pt }): number {
  let len = 0;
  let prev = c.start;
  for (let i = 1; i <= 64; i += 1) {
    const p = quad(c.start, c.control, c.end, i / 64);
    len += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return len;
}

const round = (n: number) => Math.round(n * 100) / 100;

interface HallPlan {
  doc: SeatMapDocument;
  /** Section id by key. */
  sections: Record<'left' | 'centre' | 'right' | 'balcony', string>;
}

/** 3D layout of the hall plus the media asset id of each of its model files. */
interface Hall3d {
  layout: DemoLayout;
  modelIds: Map<string, string>;
}

function modelId(hall3d: Hall3d, file: string): string {
  const id = hall3d.modelIds.get(file);
  if (!id) throw new Error(`Demo model ${file} was not uploaded`);
  return id;
}

/** Stage steps and 3D objects of the layout as plan elements. */
function hall3dElements(hall3d: Hall3d, firstZIndex: number): DocElement[] {
  const rect = (r: { x: number; y: number; width: number; height: number; rotation: number }) => ({
    type: 'rect' as const,
    x: r.x,
    y: r.y,
    width: r.width,
    height: r.height,
    rotation: r.rotation,
    cornerRadius: 0,
  });
  const base = { sectionId: null, assetId: null };
  const stairs = hall3d.layout.stairs.map((s): Omit<DocElement, 'zIndex'> => ({
    ...base,
    id: randomUUID(),
    type: 'STAIRS',
    label: null,
    geometry: rect(s),
    style: {
      stairs: {
        riseMetres: s.riseMetres,
        stepCount: s.stepCount,
        baseMetres: s.baseMetres,
        color3d: s.color3d,
        treadColor3d: s.treadColor3d,
      },
      hiddenInShop2d: s.hiddenInShop2d,
    },
    translations: {},
  }));
  const objects = hall3d.layout.objects.map((o): Omit<DocElement, 'zIndex'> => ({
    ...base,
    id: randomUUID(),
    type: 'PROP_3D',
    label: o.label.en,
    geometry: rect(o),
    style: {
      prop3d: {
        modelAssetId: modelId(hall3d, o.file),
        baseMetres: o.baseMetres,
        scale: o.scale,
        yawOffsetDeg: o.yawOffsetDeg,
      },
      hiddenInShop2d: o.hiddenInShop2d,
    },
    translations: { de: { label: o.label.de } },
  }));
  return [...stairs, ...objects].map((e, i) => ({ ...e, zIndex: firstZIndex + i }));
}

/** The layout's 3D scene with the asset ids and the real ids of the plan sections. */
function hall3dView(hall3d: Hall3d, sections: HallPlan['sections']): SeatView3dInput {
  const { view3d, hall, chair } = hall3d.layout;
  return {
    ...view3d,
    props: view3d.props.map(({ file, ...prop }) => ({ ...prop, assetId: modelId(hall3d, file) })),
    modelAssetId: modelId(hall3d, hall),
    seatStyle: { ...view3d.seatStyle, chairModelAssetId: modelId(hall3d, chair) },
    planToWorld: {
      default: view3d.planToWorld.default,
      sections: view3d.planToWorld.sections.map(({ section: key, ...transform }) => {
        const sectionId = sections[key as keyof HallPlan['sections']];
        if (!sectionId) throw new Error(`Demo layout names an unknown section: ${key}`);
        return { sectionId, ...transform };
      }),
    },
  };
}

function buildHafenhalle(version: number, symbols: Map<string, string>, hall3d: Hall3d): HallPlan {
  const SPACING = 26;
  const sectionIds = {
    left: randomUUID(),
    centre: randomUUID(),
    right: randomUUID(),
    balcony: randomUUID(),
  };
  const west = randomUUID();
  const east = randomUUID();
  const rows: DocRow[] = [];
  const seats: DocSeat[] = [];
  const seatsBySection = new Map<string, DocSeat[]>();

  const addRow = (
    sectionId: string,
    label: string,
    sortOrder: number,
    curve: ReturnType<typeof subCurve>,
    firstNumber: number,
    labelPlacement: 'START' | 'END' | 'BOTH' | 'NONE',
    special?: (index: number, count: number) => 'W' | 'C' | null,
  ) => {
    const count = Math.max(2, Math.floor(curveLength(curve) / SPACING) + 1);
    const rowId = randomUUID();
    rows.push({
      id: rowId,
      sectionId,
      label,
      sortOrder,
      geometry: {
        curve: {
          type: 'arc',
          start: { x: round(curve.start.x), y: round(curve.start.y) },
          end: { x: round(curve.end.x), y: round(curve.end.y) },
          control: { x: round(curve.control.x), y: round(curve.control.y) },
        },
        seatSpacing: SPACING,
        numbering: 'ASCENDING',
        labelPlacement,
      },
    });
    layoutRowSeats(rows.at(-1)!.geometry.curve, count).forEach((p, i) => {
      const kind = special?.(i, count) ?? null;
      const seat: DocSeat = {
        id: randomUUID(),
        sectionId,
        rowId,
        tableElementId: null,
        label: String(firstNumber + i),
        position: i + 1,
        x: p.x,
        y: p.y,
        rotation: p.rotation,
        priceCategoryId: null,
        bestAvailableRank: null,
        isWheelchairSpace: kind === 'W',
        isCompanionSeat: kind === 'C',
        companionOfSeatId: null,
        hasRestrictedView: false,
        blockReason: null,
        blockNote: null,
        attributes: {},
        symbolId: null,
      };
      seats.push(seat);
      const list = seatsBySection.get(sectionId) ?? [];
      list.push(seat);
      seatsBySection.set(sectionId, list);
    });
    return count;
  };

  // Stalls: 14 curved rows A–N, split by two aisles into left / centre / right.
  const STALL_ROWS = 14;
  for (let r = 0; r < STALL_ROWS; r += 1) {
    const y = 300 + r * 36;
    const half = 360 + r * 17;
    const p0 = { x: 900 - half, y };
    const p1 = { x: 900, y: y + 70 };
    const p2 = { x: 900 + half, y };
    const label = String.fromCharCode(65 + r);
    const last = r === STALL_ROWS - 1;
    let n = 1;
    n += addRow(sectionIds.left, label, r + 1, subCurve(p0, p1, p2, 0, 0.28), n, 'START', (i) =>
      last && i === 0 ? 'W' : last && i === 1 ? 'C' : null,
    );
    n += addRow(sectionIds.centre, label, r + 1, subCurve(p0, p1, p2, 0.34, 0.66), n, 'NONE');
    addRow(sectionIds.right, label, r + 1, subCurve(p0, p1, p2, 0.72, 1), n, 'END', (i, c) =>
      last && i === c - 1 ? 'W' : last && i === c - 2 ? 'C' : null,
    );
  }
  // Balcony: 5 wide rows behind the stalls.
  for (let r = 0; r < 5; r += 1) {
    const y = 950 + r * 38;
    const half = 560 + r * 16;
    const p0 = { x: 900 - half, y };
    const p1 = { x: 900, y: y + 50 };
    const p2 = { x: 900 + half, y };
    addRow(sectionIds.balcony, String(r + 1), 20 + r, subCurve(p0, p1, p2, 0, 1), 1, 'BOTH');
  }

  /** Block outline that follows the curved rows (front row, right ends, back row, left ends). */
  const outline = (id: string, pad: number) => {
    const list = seatsBySection.get(id)!;
    const byRow = rows
      .filter((r) => r.sectionId === id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((r) => list.filter((s) => s.rowId === r.id).sort((a, b) => a.position! - b.position!));
    const front = byRow[0]!;
    const back = byRow.at(-1)!;
    const p = (x: number, y: number) => ({ x: round(x), y: round(y) });
    const points = [
      p(front[0]!.x - pad, front[0]!.y - pad),
      ...front.slice(1, -1).map((s) => p(s.x, s.y - pad)),
      p(front.at(-1)!.x + pad, front.at(-1)!.y - pad),
      ...byRow.slice(1, -1).map((r) => p(r.at(-1)!.x + pad, r.at(-1)!.y)),
      p(back.at(-1)!.x + pad, back.at(-1)!.y + pad),
      ...back
        .slice(1, -1)
        .reverse()
        .map((s) => p(s.x, s.y + pad)),
      p(back[0]!.x - pad, back[0]!.y + pad),
      ...byRow
        .slice(1, -1)
        .reverse()
        .map((r) => p(r[0]!.x - pad, r[0]!.y)),
    ];
    return { type: 'polygon' as const, points };
  };
  const section = (
    id: string,
    name: string,
    de: string,
    sortOrder: number,
    priority: number,
    entranceId: string,
  ): DocSection => ({
    id,
    type: 'SEATED',
    name,
    ticketLabel: name,
    label: null,
    color: null,
    entranceId,
    priceCategoryId: null,
    bestAvailablePriority: priority,
    isBestAvailableEnabled: true,
    isActive: true,
    showNameOnMap: false,
    showLabelOnTicket: true,
    sortOrder,
    capacity: null,
    geometry: outline(id, 20),
    translations: { de: { name: de, ticketLabel: de } },
  });

  const point = (x: number, y: number) => ({ type: 'point' as const, x, y, rotation: 0 });
  const symbol = (key: string, size: number) =>
    symbols.has(key) ? { symbolId: symbols.get(key)!, symbolSize: size } : {};

  const doc: SeatMapDocument = {
    version,
    name: 'Main hall',
    canvasWidth: 1800,
    canvasHeight: 1260,
    backgroundAssetId: null,
    categories: [],
    settings: {
      gridSize: 10,
      snapToGrid: true,
      seatRadius: 10,
      showSeatNumbers: true,
      backgroundOpacity: 0.35,
      defaultSeatSymbolId: symbols.get('seat-theatre') ?? null,
    },
    entrances: [
      {
        id: west,
        name: 'West foyer',
        code: 'A',
        x: 330,
        y: 1210,
        sortOrder: 0,
        translations: { de: { name: 'Foyer West' } },
      },
      {
        id: east,
        name: 'East foyer',
        code: 'B',
        x: 1470,
        y: 1210,
        sortOrder: 1,
        translations: { de: { name: 'Foyer Ost' } },
      },
    ],
    sections: [
      section(sectionIds.left, 'Stalls left', 'Parkett links', 1, 2, west),
      section(sectionIds.centre, 'Stalls centre', 'Parkett Mitte', 2, 1, west),
      section(sectionIds.right, 'Stalls right', 'Parkett rechts', 3, 2, east),
      section(sectionIds.balcony, 'Balcony', 'Balkon', 4, 3, west),
    ],
    rows,
    seats,
    elements: [
      {
        id: randomUUID(),
        type: 'STAGE',
        sectionId: null,
        label: 'STAGE',
        geometry: {
          type: 'rect',
          x: 560,
          y: 70,
          width: 680,
          height: 140,
          rotation: 0,
          cornerRadius: 14,
        },
        style: { fill: '#1e293b', textColor: '#f8fafc', fontWeight: 'bold' },
        assetId: null,
        translations: { de: { label: 'BÜHNE' } },
        zIndex: 0,
      },
      ...[
        { x: 170, y: 560 },
        { x: 1630, y: 560 },
      ].map((p, i) => ({
        id: randomUUID(),
        type: 'EXIT' as const,
        sectionId: null,
        label: 'Exit',
        geometry: point(p.x, p.y),
        style: symbol('icon-exit', 30),
        assetId: null,
        translations: { de: { label: 'Ausgang' } },
        zIndex: 1 + i,
      })),
      ...(
        [
          ['icon-bar', 'Bar', 'Bar', 140, 1120],
          ['icon-cloakroom', 'Cloakroom', 'Garderobe', 230, 1120],
          ['icon-wc', 'WC', 'WC', 1570, 1120],
          ['icon-accessible', 'Lift', 'Aufzug', 1660, 1120],
        ] as const
      ).map(([key, label, de, x, y], i) => ({
        id: randomUUID(),
        type: 'FACILITY' as const,
        sectionId: null,
        label,
        geometry: point(x, y),
        style: symbol(key, 32),
        assetId: null,
        translations: { de: { label: de } },
        zIndex: 5 + i,
      })),
      ...hall3dElements(hall3d, 10),
    ],
  };
  return { doc, sections: sectionIds };
}

// ─── Content ────────────────────────────────────────────────────────────────

type Text = Record<Locale, string>;

interface CategorySpec {
  key: 'premium' | 'cat1' | 'cat2' | 'cat3';
  name: Text;
  color: string;
  price: number;
}

const CATEGORY_LOOK: Record<CategorySpec['key'], { name: Text; color: string }> = {
  premium: { name: { en: 'Premium', de: 'Premium' }, color: '#7c3aed' },
  cat1: { name: { en: 'Category 1', de: 'Kategorie 1' }, color: '#db2777' },
  cat2: { name: { en: 'Category 2', de: 'Kategorie 2' }, color: '#2563eb' },
  cat3: { name: { en: 'Category 3', de: 'Kategorie 3' }, color: '#65a30d' },
};

const prices = (premium: number, cat1: number, cat2: number, cat3: number): CategorySpec[] =>
  (
    [
      ['premium', premium],
      ['cat1', cat1],
      ['cat2', cat2],
      ['cat3', cat3],
    ] as const
  ).map(([key, price]) => ({ key, price, ...CATEGORY_LOOK[key] }));

interface InfoBoxSpec {
  icon: string;
  title: Text;
  content: Text;
}

const BOX_ACCESS: InfoBoxSpec = {
  icon: 'icon-accessible',
  title: { en: 'Accessibility', de: 'Barrierefreiheit' },
  content: {
    en: '<p>Wheelchair spaces with a companion seat are in row N of the stalls. The hall has step-free access from the <strong>West foyer</strong> and a lift to the balcony.</p>',
    de: '<p>Rollstuhlplätze mit Begleitplatz findest du in Reihe N im Parkett. Der Saal ist über das <strong>Foyer West</strong> stufenlos erreichbar, ein Aufzug führt zum Balkon.</p>',
  },
};
const BOX_REDUCED: InfoBoxSpec = {
  icon: 'icon-info',
  title: { en: 'Reduced tickets', de: 'Ermäßigungen' },
  content: {
    en: '<p>Pupils, students, trainees and holders of a disability card pay less. Please bring your proof – it is checked at the entrance.</p>',
    de: '<p>Schüler:innen, Studierende, Azubis und Menschen mit Schwerbehindertenausweis zahlen weniger. Bitte bring deinen Nachweis mit – er wird am Einlass geprüft.</p>',
  },
};
const BOX_TRAVEL: InfoBoxSpec = {
  icon: 'icon-entrance',
  title: { en: 'Getting there', de: 'Anreise' },
  content: {
    en: '<p>Ferry line 3 stops right at the quay (“Hafenhalle”). Bicycle racks are next to the West foyer, the harbour car park is a five-minute walk.</p>',
    de: '<p>Die Fährlinie 3 hält direkt am Kai („Hafenhalle“). Fahrradständer gibt es am Foyer West, das Hafenparkhaus ist fünf Gehminuten entfernt.</p>',
  },
};

interface EventSpec {
  slug: string;
  title: Text;
  subtitle: Text;
  description: Text;
  cover: string;
  startsAt: Date;
  doorsMinutes: number;
  endsAfterMinutes?: number;
  categories: CategorySpec[];
  /** Extra tariff with a fixed price per category key (cents). */
  child?: boolean;
  /** Public sale starts later (waiting-room lobby of the public demo). */
  publicSaleStartsAt?: Date;
  boxes: InfoBoxSpec[];
  sortOrder: number;
}

/** Event of the public demo whose sale starts in two days, behind a waiting-room lobby. */
export const DEMO_LOBBY_SLUG = 'starcatchers-summer';

function seatedEvents(demoMode: boolean): EventSpec[] {
  // The first date is tonight (check-ins already run) – or tomorrow when the script runs late.
  const firstDay = berlinHourNow() < 17 ? 0 : 1;
  const starcatchers = (n: number, startsAt: Date, sortOrder: number): EventSpec => ({
    slug: `starcatchers-${n}`,
    title: { en: 'Starcatchers – A Night in Orbit', de: 'Sternenfänger – Eine Nacht im Orbit' },
    subtitle: {
      en: 'An astronomical show with live orchestra, acrobatics and light art',
      de: 'Eine astronomische Show mit Live-Orchester, Akrobatik und Lichtkunst',
    },
    description: {
      en: '<p>Lift off for an evening among the stars: <strong>Starcatchers</strong> takes you on a journey from the harbour of Lindenhafen to the rings of Saturn. Aerial acrobats float above the stage, a 30-piece orchestra plays the soundtrack of the cosmos and a dome of light turns the Hafenhalle into a planetarium.</p><ul><li>Duration about 2 hours 15 minutes, one interval</li><li>Recommended for ages 8 and up</li><li>Doors open one hour before the show</li></ul>',
      de: '<p>Abheben für einen Abend zwischen den Sternen: <strong>Sternenfänger</strong> nimmt dich mit auf eine Reise vom Hafen Lindenhafens bis zu den Ringen des Saturn. Luftakrobat:innen schweben über der Bühne, ein 30-köpfiges Orchester spielt den Soundtrack des Kosmos und eine Lichtkuppel verwandelt die Hafenhalle in ein Planetarium.</p><ul><li>Dauer etwa 2 Stunden 15 Minuten, eine Pause</li><li>Empfohlen ab 8 Jahren</li><li>Einlass eine Stunde vor Beginn</li></ul>',
    },
    cover: 'starcatchers',
    startsAt,
    doorsMinutes: 60,
    endsAfterMinutes: 135,
    categories: prices(6900, 5400, 4200, 2900),
    boxes: [BOX_ACCESS, BOX_REDUCED, BOX_TRAVEL],
    sortOrder,
  });
  const lobby: EventSpec[] = demoMode
    ? [
        {
          ...starcatchers(4, berlinAt(firstDay + 40, 19, 30), 7),
          slug: DEMO_LOBBY_SLUG,
          title: {
            en: 'Starcatchers – Summer Premiere',
            de: 'Sternenfänger – Sommerpremiere',
          },
          // Always in the future after a reset: the lobby (countdown) is open in the meantime.
          publicSaleStartsAt: new Date(Date.now() + 2 * 86_400_000),
        },
      ]
    : [];
  return [
    ...lobby,
    starcatchers(1, berlinAt(firstDay, 19, 30), 1),
    starcatchers(2, berlinAt(firstDay + 6, 19, 30), 5),
    starcatchers(3, berlinAt(firstDay + 7, 15, 0), 6),
    {
      slug: 'jazz-on-the-quay',
      title: { en: 'Jazz on the Quay', de: 'Jazz am Kai' },
      subtitle: {
        en: 'The Lindenhafen Harbour Big Band and guests',
        de: 'Die Hafen-Bigband Lindenhafen und Gäste',
      },
      description: {
        en: '<p>Swing, bossa nova and a few surprises: the <strong>Harbour Big Band</strong> opens its winter season with sixteen musicians, two vocalists and a guest trumpeter from across the water. Expect warm brass, cool lights and the best view of the harbour from the balcony bar.</p><p>Drinks are served from the bar in the foyer before the concert and during the interval.</p>',
        de: '<p>Swing, Bossa Nova und ein paar Überraschungen: Die <strong>Hafen-Bigband</strong> eröffnet ihre Wintersaison mit sechzehn Musiker:innen, zwei Stimmen und einem Gasttrompeter von der anderen Seite des Wassers. Freu dich auf warmes Blech, kühles Licht und den schönsten Hafenblick von der Balkonbar.</p><p>Getränke gibt es vor dem Konzert und in der Pause an der Bar im Foyer.</p>',
      },
      cover: 'jazz',
      startsAt: berlinAt(firstDay + 13, 20, 0),
      doorsMinutes: 60,
      endsAfterMinutes: 150,
      categories: prices(4800, 3800, 2900, 1900),
      boxes: [BOX_ACCESS, BOX_TRAVEL],
      sortOrder: 2,
    },
    {
      slug: 'captain-gull',
      title: {
        en: 'Captain Gull and the Lighthouse Treasure',
        de: 'Käpt’n Möwe und der Leuchtturmschatz',
      },
      subtitle: {
        en: 'A family matinee with puppets, songs and a lot of sea breeze',
        de: 'Eine Familienmatinee mit Puppen, Liedern und viel Meeresbrise',
      },
      description: {
        en: '<p>Captain Gull has lost her treasure map – and only the children in the audience can help her find the way to the old lighthouse. A cheerful puppet adventure with sing-along songs for everyone from four years.</p><p>Duration about 70 minutes, no interval.</p>',
        de: '<p>Käpt’n Möwe hat ihre Schatzkarte verloren – und nur die Kinder im Publikum können ihr den Weg zum alten Leuchtturm zeigen. Ein fröhliches Puppenabenteuer mit Mitsingliedern für alle ab vier Jahren.</p><p>Dauer etwa 70 Minuten, ohne Pause.</p>',
      },
      cover: 'captain-gull',
      startsAt: berlinAt(firstDay + 20, 11, 0),
      doorsMinutes: 45,
      endsAfterMinutes: 70,
      categories: prices(2200, 1800, 1400, 1000),
      child: true,
      boxes: [BOX_ACCESS],
      sortOrder: 4,
    },
  ];
}

// ─── Seeding ────────────────────────────────────────────────────────────────

/** Media asset ids of the uploaded artwork. */
export interface DemoAssets {
  logo: string;
  favicon?: string;
  covers: Record<string, string>;
  /** 3D seat view of the seated hall (layout + uploaded model assets). */
  hall3d: Hall3d;
}

export interface DemoContentOptions {
  /**
   * Public demo installation (`TIX_DEMO_MODE=1`): no PayPal, no customer accounts (visitors could
   * never read the verification mail in the mail catcher), no required phone / address, search
   * engines kept out, e-mail to the mail catcher, an extra event with a waiting-room lobby.
   * Off: the README screenshot variant (PayPal shown with placeholder credentials).
   */
  demoMode: boolean;
  /** Scanner server address shown in the pairing QR codes. */
  scannerServerUrl: string;
  /** owner/name of the GitHub repository for scanner app updates ('' = built-in default). */
  updateRepository: string;
  /**
   * External legal pages of the demo operator (imprint, privacy, terms): each one replaces the
   * built-in page made from the templates (see demo/legal.ts).
   */
  legalLinks?: { imprintUrl?: string; privacyUrl?: string; termsUrl?: string };
  /** Operator data, hosting note … of the built-in imprint / privacy policy. */
  legal?: DemoLegalOptions;
}

type Assets = DemoAssets;

async function seedSettings(
  ctx: CoreContext,
  assets: Assets,
  options: DemoContentOptions,
): Promise<void> {
  await saveSetting(
    ctx,
    'general',
    {
      shopName: 'Lindenhafen Live',
      defaultLocale: 'en',
      defaultCurrency: 'EUR',
      defaultTimeZone: TZ,
      supportEmail: 'tickets@lindenhafen.example',
      updateCheckEnabled: false,
    },
    null,
  );
  await saveSetting(
    ctx,
    'branding',
    {
      logoAssetId: assets.logo,
      ...(assets.favicon ? { faviconAssetId: assets.favicon } : {}),
      logoHeight: 40,
      brandColor: '#0f766e',
      themeMode: 'VISITOR_CHOICE',
      defaultTheme: 'LIGHT',
      footerText:
        '<p><strong>Lindenhafen Live</strong> · Stage, club &amp; quay – tickets for Lindenhafen · Box office at the Hafenhalle, Tue–Sat 12–18</p>',
    },
    null,
  );
  await saveSetting(
    ctx,
    'organizer',
    {
      legalName: 'Lindenhafen Live GmbH',
      street: 'Kaistraße 12',
      postalCode: '24999',
      city: 'Lindenhafen',
      country: 'DE',
      vatId: 'DE000000000',
      email: 'tickets@lindenhafen.example',
      phone: '+49 30 23125 000',
      website: 'https://lindenhafen.example',
    },
    null,
  );
  await saveSetting(ctx, 'cookieNotice', { enabled: false }, null);
  // Scanner address as phones on the venue network would use it; app updates from the releases.
  await saveSetting(
    ctx,
    'scanner',
    {
      serverUrl: options.scannerServerUrl,
      // owner/name of the GitHub remote (screenshots), so the admin shows the update source.
      githubRepository: options.updateRepository,
    },
    null,
  );
  await saveSetting(ctx, 'setupChecklist', { dismissed: true }, null);
  await saveSetting(ctx, 'shopLayout', { eventsPerRow: 3 }, null);
  // The waiting-list banner of sold-out categories would push the seating plans out of view.
  await saveSetting(ctx, 'waitlist', { enabled: false }, null);
  // Vorkasse also for tonight's show (the demo orders use it), no automatic cancellation.
  await saveSetting(
    ctx,
    'bankTransfer',
    { enabled: true, disableDaysBeforeEvent: 0, cancelAfterDays: null },
    null,
  );
  if (!options.demoMode) {
    // PayPal shown as a payment option (sandbox placeholder credentials, never contacted here).
    await saveSetting(
      ctx,
      'paypal',
      { enabled: true, environment: 'sandbox', clientId: 'demo-sandbox-client-id' },
      null,
    );
    await saveSecretSetting(
      ctx,
      'paypal.credentials',
      { clientSecret: 'demo-sandbox-secret' },
      null,
    );
    return;
  }
  // Public demo: bank transfer only (admins record the payment to see the tickets).
  await saveSetting(ctx, 'paypal', { enabled: false }, null);
  // Visitors enter as little as possible (everything is visible to other demo admins).
  await saveSetting(ctx, 'checkout', { requirePhone: false, requireBillingAddress: false }, null);
  // Guest checkout only: account e-mails end in the mail catcher nobody can read.
  await saveSetting(ctx, 'customerAccounts', { enabled: false, guestCheckoutEnabled: true }, null);
  // A fake ticket shop must never show up in search results.
  await saveSetting(ctx, 'seo', { indexing: false }, null);
  // Shown as configured in the admin; the demo sends to the mail catcher whatever is stored here.
  await saveSetting(
    ctx,
    'smtp',
    {
      host: 'mailpit',
      port: 1025,
      security: 'NONE',
      fromName: 'Lindenhafen Live (demo)',
      fromEmail: 'tickets@demo.example.org',
    },
    null,
  );
  await saveSetting(ctx, 'ticketSelfService', { enabled: true }, null);
}

/** Settings of both variants, then the legal pages (they describe the seeded configuration). */
async function seedAllSettings(
  ctx: CoreContext,
  assets: Assets,
  options: DemoContentOptions,
): Promise<void> {
  await seedSettings(ctx, assets, options);
  await seedDemoLegalPages(ctx, {
    ...options.legal,
    demoMode: options.demoMode,
    legalLinks: options.legalLinks,
  });
}

/** Settings, bank account, fee, venues, the seating plan and all events. */
export async function seedDemoContent(
  ctx: CoreContext,
  assets: Assets,
  options: DemoContentOptions,
  log: (line: string) => void = () => undefined,
): Promise<void> {
  const db = ctx.db;
  const pool = (db as unknown as { $client: { query: PoolQuery } }).$client;
  await seedAllSettings(ctx, assets, options);

  const tax = await pool.query(`SELECT id FROM tax_rates WHERE is_default LIMIT 1`);
  const taxRateId = tax.rows[0]?.id as string | undefined;
  if (!taxRateId) throw new Error('No default tax rate – the stack seed did not run');
  const symbols = new Map<string, string>(
    (
      await pool.query(`SELECT id, builtin_key FROM svg_symbols WHERE builtin_key IS NOT NULL`)
    ).rows.map((r) => [r.builtin_key as string, r.id as string]),
  );

  await pool.query(
    `INSERT INTO bank_accounts (name, account_holder, iban, bic, bank_code, bank_name, currency, is_default_for_bank_transfer, is_active)
     VALUES ('Main account', 'Lindenhafen Live GmbH', 'DE89370400440532013000', 'COBADEFFXXX', '37040044', 'Hafenbank Lindenhafen', 'EUR', true, true)`,
  );
  await db.insert(fees).values({
    name: 'Service fee',
    translations: { de: { name: 'Servicegebühr' } },
    scope: 'PER_TICKET',
    calculation: 'FIXED',
    value: 150,
    sortOrder: 1,
  });

  // Venues.
  const [hall] = await db
    .insert(venues)
    .values({
      name: 'Hafenhalle Lindenhafen',
      slug: 'hafenhalle',
      street: 'Kaistraße 12',
      postalCode: '24999',
      city: 'Lindenhafen',
      country: 'DE',
      timeZone: TZ,
      latitude: 54.3101,
      longitude: 10.1402,
      websiteUrl: 'https://lindenhafen.example/hafenhalle',
      description:
        '<p>The former harbour warehouse on the quay: 650 seats in the stalls and on the balcony.</p>',
    })
    .returning();
  const [club] = await db
    .insert(venues)
    .values({
      name: 'Speicher 7',
      slug: 'speicher-7',
      street: 'Speicherweg 7',
      postalCode: '24999',
      city: 'Lindenhafen',
      country: 'DE',
      timeZone: TZ,
      latitude: 54.3089,
      longitude: 10.1437,
      description: '<p>Club and lounge in the old grain store, standing room only.</p>',
    })
    .returning();

  const [template] = await db
    .insert(seatMaps)
    .values({
      venueId: hall!.id,
      kind: 'TEMPLATE',
      name: 'Main hall',
      canvasWidth: 1800,
      canvasHeight: 1260,
    })
    .returning();
  const plan = buildHafenhalle(template!.version, symbols, assets.hall3d);
  const saved = await saveSeatMapDocument(db, template!.id, plan.doc, null);
  if (!saved.ok) throw new Error(`Template save failed: ${JSON.stringify(saved.error)}`);
  // Before the events are created: their plan copies take the scene over from the template.
  await setSeatMapView3d(ctx, template!.id, hall3dView(assets.hall3d, plan.sections));
  log(`Hafenhalle plan: ${plan.doc.seats.length} seats, 3D seat view`);

  for (const spec of seatedEvents(options.demoMode))
    log(await createSeatedEvent(ctx, spec, hall!.id, template!.id, taxRateId, assets));
  log(await createAdmissionEvent(ctx, club!.id, taxRateId, assets));
  if (options.demoMode) log(await enableDemoLobby(ctx, DEMO_LOBBY_SLUG));
  await invalidateShopCache(ctx, 'all');
}

type PoolQuery = (
  text: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;

const rich = (spec: InfoBoxSpec, symbols: Map<string, string>) => ({
  id: randomUUID(),
  title: spec.title.en,
  symbolId: symbols.get(spec.icon) ?? null,
  content: spec.content.en,
  textSize: 'M' as const,
  iconSize: 'M' as const,
  translations: { de: { title: spec.title.de, content: spec.content.de } },
});

async function createSeatedEvent(
  ctx: CoreContext,
  spec: EventSpec,
  venueId: string,
  templateId: string,
  taxRateId: string,
  assets: Assets,
): Promise<string> {
  const db = ctx.db;
  const pool = (db as unknown as { $client: { query: PoolQuery } }).$client;
  const symbols = new Map<string, string>(
    (
      await pool.query(`SELECT id, builtin_key FROM svg_symbols WHERE builtin_key IS NOT NULL`)
    ).rows.map((r) => [r.builtin_key as string, r.id as string]),
  );
  const seatMapId = await db.transaction((tx) =>
    cloneSeatMap(tx, templateId, { kind: 'EVENT', name: spec.title.en.slice(0, 120) }),
  );
  const boxes = spec.boxes.map((b) => rich(b, symbols));
  const [event] = await db
    .insert(events)
    .values({
      venueId,
      seatMapId,
      slug: spec.slug,
      title: spec.title.en,
      subtitle: spec.subtitle.en,
      description: spec.description.en,
      translations: {
        de: { title: spec.title.de, subtitle: spec.subtitle.de, description: spec.description.de },
      },
      status: 'PUBLISHED',
      startsAt: spec.startsAt,
      doorsOpenAt: new Date(spec.startsAt.getTime() - spec.doorsMinutes * 60_000),
      endsAt: spec.endsAfterMinutes
        ? new Date(spec.startsAt.getTime() + spec.endsAfterMinutes * 60_000)
        : null,
      timeZone: TZ,
      currency: 'EUR',
      taxRateId,
      heroImageAssetId: assets.covers[spec.cover] ?? null,
      orphanSeatRuleEnabled: true,
      seatView3dEnabled: true,
      shopSortOrder: spec.sortOrder,
      publicSaleStartsAt: spec.publicSaleStartsAt ?? null,
      infoBoxes: boxes,
      pageLayout: [
        [{ ref: 'WAITLIST', span: 1 }],
        [{ ref: 'SHOP', span: 1 }],
        [
          { ref: 'COVER', span: 1 },
          { ref: 'DESCRIPTION', span: 1 },
        ],
        boxes.map((b) => ({ ref: `box:${b.id}`, span: 1 })),
      ],
      publishedAt: new Date(),
    })
    .returning();

  const categories = await db
    .insert(priceCategories)
    .values(
      spec.categories.map((c, i) => ({
        eventId: event!.id,
        name: c.name.en,
        translations: { de: { name: c.name.de } },
        color: c.color,
        basePrice: c.price,
        sortOrder: i + 1,
      })),
    )
    .returning();
  const byKey = new Map(spec.categories.map((c, i) => [c.key, categories[i]!]));

  const tariffs = [
    { name: 'Regular', de: 'Normalpreis', isDefault: true },
    {
      name: 'Reduced',
      de: 'Ermäßigt',
      description: 'Pupils, students, trainees',
      discountKind: 'FIXED_AMOUNT' as const,
      discountValue: 800,
      requiresProofAtEntry: true,
      scannerWarning: 'Check proof of reduction',
    },
    ...(spec.child
      ? [
          {
            name: 'Child (under 14)',
            de: 'Kind (unter 14)',
            discountKind: 'PERCENT' as const,
            discountValue: 4000,
          },
        ]
      : []),
    {
      name: 'Wheelchair user',
      de: 'Rollstuhlnutzer:in',
      discountKind: 'PERCENT' as const,
      discountValue: 5000,
      requiredSeatFeature: 'WHEELCHAIR_SPACE' as const,
      requiresProofAtEntry: true,
      scannerWarning: 'Check disability card',
    },
    {
      name: 'Companion',
      de: 'Begleitperson',
      discountKind: 'FIXED_PRICE' as const,
      discountValue: 0,
      requiredSeatFeature: 'COMPANION_SEAT' as const,
      requiresProofAtEntry: true,
      scannerWarning: 'Companion – check the card of the wheelchair user',
    },
  ];
  const types = await db
    .insert(ticketTypes)
    .values(
      tariffs.map(({ de, ...t }, i) => ({
        eventId: event!.id,
        ...t,
        translations: { de: { name: de } },
        sortOrder: i + 1,
      })),
    )
    .returning();
  // Pricing matrix: every tariff in every category; the reduction is a little larger in the
  // expensive categories, the balcony has a fixed reduced price.
  const cells = categories.flatMap((c) =>
    types.map((t) => {
      const key = spec.categories[categories.indexOf(c)]!.key;
      if (t.name === 'Reduced' && key === 'premium')
        return {
          priceCategoryId: c.id,
          ticketTypeId: t.id,
          discountKind: 'FIXED_AMOUNT' as const,
          discountValue: 1200,
        };
      if (t.name === 'Reduced' && key === 'cat3')
        return {
          priceCategoryId: c.id,
          ticketTypeId: t.id,
          priceOverride: Math.round((c.basePrice * 0.6) / 100) * 100,
        };
      return { priceCategoryId: c.id, ticketTypeId: t.id };
    }),
  );
  await db.insert(priceCategoryTicketTypes).values(cells);

  // Categories on the seats of the event's own plan copy.
  const doc = (await loadSeatMapDocument(db, seatMapId))!;
  const sectionKey = new Map<string, string>();
  for (const s of doc.sections) {
    sectionKey.set(
      s.id,
      s.name === 'Balcony' ? 'balcony' : s.name === 'Stalls centre' ? 'centre' : 'side',
    );
  }
  const rowById = new Map(doc.rows.map((r) => [r.id, r]));
  for (const seat of doc.seats) {
    const row = rowById.get(seat.rowId!)!;
    const where = sectionKey.get(seat.sectionId);
    const r = row.sortOrder; // 1 = row A
    let key: CategorySpec['key'];
    if (where === 'balcony') key = r <= 21 ? 'cat2' : 'cat3';
    else if (where === 'centre') key = r <= 6 ? 'premium' : r <= 11 ? 'cat1' : 'cat2';
    else key = r <= 6 ? 'cat1' : 'cat2';
    seat.priceCategoryId = byKey.get(key)!.id;
    // Front-of-house desk in the middle of row K.
    if (where === 'centre' && r === 11) {
      const ownRow = doc.seats.filter((s) => s.rowId === seat.rowId);
      const mid = Math.floor(ownRow.length / 2);
      if (seat.position! >= mid - 1 && seat.position! <= mid + 2) {
        seat.blockReason = 'TECHNICAL';
        seat.blockNote = 'Front-of-house desk';
      }
    }
  }
  const result = await saveSeatMapDocument(db, seatMapId, doc, null);
  if (!result.ok) throw new Error(`Event map save failed: ${JSON.stringify(result.error)}`);
  await afterSeatMapSaved(ctx, result);
  return `${spec.slug}: ${spec.startsAt.toISOString()}`;
}

async function createAdmissionEvent(
  ctx: CoreContext,
  venueId: string,
  taxRateId: string,
  assets: Assets,
): Promise<string> {
  const db = ctx.db;
  const firstDay = berlinHourNow() < 17 ? 0 : 1;
  const startsAt = berlinAt(firstDay + 17, 22, 0);
  const seatMapId = await db.transaction((tx) =>
    insertEmptyEventSeatMap(tx, { venueId: null, name: 'Neon Harbour Night' }),
  );
  const pool = (db as unknown as { $client: { query: PoolQuery } }).$client;
  const symbols = new Map<string, string>(
    (
      await pool.query(`SELECT id, builtin_key FROM svg_symbols WHERE builtin_key IS NOT NULL`)
    ).rows.map((r) => [r.builtin_key as string, r.id as string]),
  );
  const box = rich(
    {
      icon: 'icon-info',
      title: { en: 'Good to know', de: 'Gut zu wissen' },
      content: {
        en: '<p>Admission from 18 years – please bring an ID. Lounge tickets include a seat in the gallery and a welcome drink.</p>',
        de: '<p>Einlass ab 18 Jahren – bitte bring einen Ausweis mit. Lounge-Tickets enthalten einen Platz auf der Galerie und einen Begrüßungsdrink.</p>',
      },
    },
    symbols,
  );
  const [event] = await db
    .insert(events)
    .values({
      venueId,
      seatingMode: 'ADMISSION',
      seatMapId,
      slug: 'neon-harbour-night',
      title: 'Neon Harbour Night',
      subtitle: 'Synth-pop, disco and neon lights until sunrise',
      description:
        '<p>Three floors, two DJs and a light installation that turns the old grain store into a glowing lighthouse. Dance on the <strong>Floor</strong> or relax in the <strong>Lounge</strong> gallery above the crowd.</p>',
      translations: {
        de: {
          subtitle: 'Synthpop, Disco und Neonlicht bis zum Sonnenaufgang',
          description:
            '<p>Drei Ebenen, zwei DJs und eine Lichtinstallation, die den alten Kornspeicher in einen leuchtenden Leuchtturm verwandelt. Tanz auf dem <strong>Floor</strong> oder entspann dich auf der <strong>Lounge</strong>-Galerie über der Menge.</p>',
        },
      },
      status: 'PUBLISHED',
      startsAt,
      doorsOpenAt: new Date(startsAt.getTime() - 30 * 60_000),
      endsAt: new Date(startsAt.getTime() + 6 * 3600_000),
      timeZone: TZ,
      currency: 'EUR',
      taxRateId,
      heroImageAssetId: assets.covers['neon'] ?? null,
      shopSortOrder: 3,
      infoBoxes: [box],
      pageLayout: [
        [{ ref: 'WAITLIST', span: 1 }],
        [
          { ref: 'COVER', span: 1 },
          { ref: 'DESCRIPTION', span: 1 },
        ],
        [{ ref: 'SHOP', span: 1 }],
        [{ ref: `box:${box.id}`, span: 1 }],
      ],
      publishedAt: new Date(),
    })
    .returning();
  const categories = await db
    .insert(priceCategories)
    .values([
      {
        eventId: event!.id,
        name: 'Floor',
        color: '#db2777',
        basePrice: 1800,
        sortOrder: 1,
      },
      {
        eventId: event!.id,
        name: 'Lounge',
        color: '#7c3aed',
        basePrice: 3400,
        sortOrder: 2,
      },
    ])
    .returning();
  const types = await db
    .insert(ticketTypes)
    .values([
      {
        eventId: event!.id,
        name: 'Regular',
        translations: { de: { name: 'Normalpreis' } },
        isDefault: true,
        sortOrder: 1,
      },
      {
        eventId: event!.id,
        name: 'Reduced',
        translations: { de: { name: 'Ermäßigt' } },
        discountKind: 'FIXED_AMOUNT',
        discountValue: 400,
        requiresProofAtEntry: true,
        scannerWarning: 'Check student ID',
        sortOrder: 2,
      },
    ])
    .returning();
  await db
    .insert(priceCategoryTicketTypes)
    .values(
      categories.flatMap((c) =>
        types
          .filter((t) => c.name === 'Floor' || t.name === 'Regular')
          .map((t) => ({ priceCategoryId: c.id, ticketTypeId: t.id })),
      ),
    );
  await saveContingent(ctx, event!.id, {
    name: 'Floor',
    capacity: 450,
    priceCategoryId: categories[0]!.id,
  });
  await saveContingent(ctx, event!.id, {
    name: 'Lounge',
    capacity: 60,
    priceCategoryId: categories[1]!.id,
  });
  return `neon-harbour-night: ${startsAt.toISOString()}`;
}

/** Spreads the demo orders over the last three weeks (some stay today). */
export async function spreadDemoOrderHistory(ctx: CoreContext): Promise<string> {
  const pool = (ctx.db as unknown as { $client: { query: PoolQuery } }).$client;
  const result = await pool.query(
    `WITH picked AS (
       SELECT id,
              CASE WHEN random() < 0.18 THEN 0 ELSE 1 + floor(random() ^ 1.6 * 20)::int END AS days,
              8 + floor(random() * 14)::int AS hour,
              floor(random() * 60)::int AS minute
       FROM orders WHERE NOT is_test
     ), shifted AS (
       SELECT id,
              least(now() - interval '5 minutes',
                    date_trunc('day', now() AT TIME ZONE '${TZ}' - make_interval(days => days))
                      AT TIME ZONE '${TZ}' + make_interval(hours => hour, mins => minute)) AS at
       FROM picked
     )
     UPDATE orders o
        SET created_at = s.at,
            paid_at = CASE WHEN o.paid_at IS NULL THEN NULL ELSE s.at + interval '20 minutes' END
       FROM shifted s
      WHERE o.id = s.id`,
  );
  const spread = result.rowCount ?? 0;
  // Order items keep the labels in the buyer's language (German buyers: "Kategorie 1"). The
  // statistics group by these labels, so the demo stores the base (English) names only.
  await pool.query(
    `UPDATE order_items oi
        SET category_name = pc.name, ticket_type_name = tt.name,
            section_label = COALESCE(s.ticket_label, s.name)
       FROM price_categories pc, ticket_types tt, seat_map_sections s
      WHERE pc.id = oi.price_category_id AND tt.id = oi.ticket_type_id AND s.id = oi.section_id`,
  );
  await invalidateShopCache(ctx, 'all');
  return `history: ${spread} order(s) spread over the last weeks`;
}

/**
 * Waiting room of the README screenshot: AUTO_THRESHOLD with a threshold of one active shopper
 * and one admission per ten minutes (practically everybody waits). Never for a public demo.
 */
export async function enableDemoQueue(ctx: CoreContext, slug: string): Promise<string> {
  const pool = (ctx.db as unknown as { $client: { query: PoolQuery } }).$client;
  const ev = await pool.query(`SELECT id FROM events WHERE slug = $1`, [slug]);
  const eventId = ev.rows[0]?.id as string | undefined;
  if (!eventId) throw new Error(`event ${slug} not found`);
  await pool.query(`DELETE FROM queue_configs WHERE event_id = $1`, [eventId]);
  await pool.query(
    `INSERT INTO queue_configs (event_id, mode, active_session_threshold, admission_batch_size,
       admission_interval_seconds, pass_token_ttl_seconds, title, message, translations)
     VALUES ($1, 'AUTO_THRESHOLD', 1, 1, 600, 900, $2, $3, $4)`,
    [
      eventId,
      'Starcatchers presale',
      'Demand is very high right now. Keep this page open – you will be let in automatically.',
      JSON.stringify({
        de: {
          title: 'Vorverkauf Sternenfänger',
          message:
            'Gerade ist die Nachfrage sehr hoch. Lass diese Seite offen – du wirst automatisch hereingelassen.',
        },
      }),
    ],
  );
  await invalidateShopCache(ctx, 'all');
  return `waiting room on for ${slug}`;
}

/**
 * Pre-registration lobby of the public demo: the event's public sale starts in two days and its
 * lobby is open long before (visitors see the countdown and can join; nothing else is blocked).
 */
async function enableDemoLobby(ctx: CoreContext, slug: string): Promise<string> {
  const pool = (ctx.db as unknown as { $client: { query: PoolQuery } }).$client;
  const ev = await pool.query(`SELECT id FROM events WHERE slug = $1`, [slug]);
  const eventId = ev.rows[0]?.id as string | undefined;
  if (!eventId) throw new Error(`event ${slug} not found`);
  await pool.query(
    `INSERT INTO queue_configs (event_id, mode, active_session_threshold, admission_batch_size,
       admission_interval_seconds, pass_token_ttl_seconds, lobby_opens_minutes_before,
       admission_order, title, message, translations)
     VALUES ($1, 'SCHEDULED_PRE_REGISTRATION', 250, 50, 10, 900, 10080, 'RANDOMIZED', $2, $3, $4)`,
    [
      eventId,
      'Summer premiere presale',
      'The presale starts soon. Join the lobby now – at the start everybody in the lobby gets a random place in the queue.',
      JSON.stringify({
        de: {
          title: 'Vorverkauf Sommerpremiere',
          message:
            'Der Vorverkauf startet bald. Komm jetzt in die Lobby – zum Start bekommen alle in der Lobby einen zufälligen Platz in der Warteschlange.',
        },
      }),
    ],
  );
  return `waiting-room lobby on for ${slug}`;
}
