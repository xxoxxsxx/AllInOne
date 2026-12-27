// 旅行攻略 SQLite 存储：独立库文件 data/travel/travel.db（与台账/股票互不影响）。
// better-sqlite3 同步接口；结构：trips → trip_days → places → place_links / place_photos。
// 排序模型：天在行程内 sort_order 升序；地点在天内 sort_order 升序；
// 游览顺序 = 天顺序 + 天内地点顺序（地图编号与列表一致）。day_id 为 NULL 表示「待安排」。

import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

import { dataDir } from "@/lib/data-dir";
import { detectPlatform } from "./platforms";
import { parsePlaceLines } from "./planning";
import { bookingTypes, emptyPreparation, type Preparation } from "./preparation";

export const TRAVEL_SCHEMA_VERSION = 4;

export type PlaceLink = {
  id: number;
  url: string;
  platform: string;
  title: string;
};

export type PlacePhoto = {
  id: number;
  file: string;
};

export type Place = {
  id: number;
  tripId: number;
  dayId: number | null;
  name: string;
  lat: number | null;
  lng: number | null;
  address: string;
  timeLabel: string;
  cost: string;
  note: string;
  links: PlaceLink[];
  photos: PlacePhoto[];
};

export type TripDay = {
  id: number;
  title: string;
  places: Place[];
};

export type RouteStyle = {
  fromPlaceId: number;
  toPlaceId: number;
  color: string;
};

export type Trip = {
  id: number;
  preparation?: Preparation;
  title: string;
  description: string;
  startDate: string;
  days: TripDay[];
  loose: Place[]; // 未分配到天的地点
  transports: TransportLeg[]; // 相邻景点间的交通方案（全行程平铺）
  routeStyles: RouteStyle[]; // 连线自定义颜色（按有向地点对）
  updatedAt: string;
};

export type TransportLeg = {
  id: number;
  fromPlaceId: number;
  toPlaceId: number;
  mode: string;
  duration: string;
  cost: string;
  note: string;
  preferred: boolean;
};

export type TripSummary = {
  id: number;
  title: string;
  description: string;
  startDate: string;
  dayCount: number;
  placeCount: number;
  coverFile: string | null;
  updatedAt: string;
};

declare global {
  var __travelSqlite: Database.Database | undefined;
}

function defaultDbPath(): string {
  return path.join(dataDir(), "travel", "travel.db");
}

export function openTravelDB(dir?: string, file = ":memory:"): Database.Database {
  const dbPath = file !== ":memory:" ? file : ":memory:";
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  } else if (dir) {
    // 测试场景：内存库但需要真实文件目录（照片等）。
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  // 独立扩展表与 v4 核心表兼容，旧行程按需创建记录。
  db.exec(`CREATE TABLE IF NOT EXISTS trip_preparations (
    trip_id INTEGER PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    preparation TEXT NOT NULL
  )`);
  return db;
}

export function getTravelDB(): Database.Database {
  if (!globalThis.__travelSqlite) {
    globalThis.__travelSqlite = openTravelDB(undefined, defaultDbPath());
  }
  return globalThis.__travelSqlite;
}

function migrate(db: Database.Database): void {
  const version = Number(db.pragma("user_version", { simple: true }));
  if (version > TRAVEL_SCHEMA_VERSION) {
    throw new Error(`travel.db schema 版本过高（${version} > ${TRAVEL_SCHEMA_VERSION}），请升级程序。`);
  }
  if (version === TRAVEL_SCHEMA_VERSION) return;
  if (version < 1) {
    db.exec(`
      CREATE TABLE trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_date TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE trip_days (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE places (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        day_id INTEGER REFERENCES trip_days(id) ON DELETE SET NULL,
        name TEXT NOT NULL,
        lat REAL,
        lng REAL,
        address TEXT NOT NULL DEFAULT '',
        time_label TEXT NOT NULL DEFAULT '',
        cost TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE place_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        url TEXT NOT NULL,
        platform TEXT NOT NULL DEFAULT 'link',
        title TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE place_photos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        file TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_trip_days_trip ON trip_days(trip_id, sort_order);
      CREATE INDEX idx_places_trip ON places(trip_id, day_id, sort_order);
      CREATE INDEX idx_place_links_place ON place_links(place_id, sort_order);
      CREATE INDEX idx_place_photos_place ON place_photos(place_id, sort_order);
    `);
  }
  if (version < 2) {
    // v2：相邻景点交通方案（按起点/终点绑定，重排不丢失；删地点级联清理）。
    db.exec(`
      CREATE TABLE place_transports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        from_place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        to_place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        mode TEXT NOT NULL,
        duration TEXT NOT NULL DEFAULT '',
        cost TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        preferred INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX idx_place_transports_trip ON place_transports(trip_id, sort_order);
      CREATE INDEX idx_place_transports_pair ON place_transports(from_place_id, to_place_id);
    `);
  }
  if (version < 3) {
    // v3：连线自定义颜色（按有向地点对；PK 天然去重，删地点级联清理）。
    db.exec(`
      CREATE TABLE route_styles (
        trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
        from_place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        to_place_id INTEGER NOT NULL REFERENCES places(id) ON DELETE CASCADE,
        color TEXT NOT NULL,
        PRIMARY KEY (trip_id, from_place_id, to_place_id)
      );
    `);
  }
  if (version < 4) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS travel_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        amap_key TEXT NOT NULL DEFAULT ''
      );
      INSERT OR IGNORE INTO travel_settings(id) VALUES(1);
    `);
  }
  db.pragma(`user_version = ${TRAVEL_SCHEMA_VERSION}`);
}

function textField(value: string, label: string, max: number): string {
  if (typeof value !== "string" || value.length > max) throw new Error(`${label}最多 ${max} 个字符`);
  return value.trim();
}

function dateField(value: string): string {
  const date = textField(value, "出发日期", 10);
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) {
    throw new Error("出发日期无效");
  }
  return date;
}

function now(): string {
  return new Date().toISOString();
}

function touchTrip(db: Database.Database, tripId: number): void {
  db.prepare(`UPDATE trips SET updated_at=? WHERE id=?`).run(now(), tripId);
}

// —— 查询 ——

function loadLinks(db: Database.Database, placeIds: number[]): Map<number, PlaceLink[]> {
  const map = new Map<number, PlaceLink[]>();
  if (placeIds.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT id,place_id,url,platform,title FROM place_links
       WHERE place_id IN (${placeIds.map(() => "?").join(",")})
       ORDER BY sort_order,id`,
    )
    .all(...placeIds) as Array<{ id: number; place_id: number; url: string; platform: string; title: string }>;
  for (const r of rows) {
    const list = map.get(r.place_id) ?? [];
    list.push({ id: r.id, url: r.url, platform: r.platform, title: r.title });
    map.set(r.place_id, list);
  }
  return map;
}

function loadPhotos(db: Database.Database, placeIds: number[]): Map<number, PlacePhoto[]> {
  const map = new Map<number, PlacePhoto[]>();
  if (placeIds.length === 0) return map;
  const rows = db
    .prepare(
      `SELECT id,place_id,file FROM place_photos
       WHERE place_id IN (${placeIds.map(() => "?").join(",")})
       ORDER BY sort_order,id`,
    )
    .all(...placeIds) as Array<{ id: number; place_id: number; file: string }>;
  for (const r of rows) {
    const list = map.get(r.place_id) ?? [];
    list.push({ id: r.id, file: r.file });
    map.set(r.place_id, list);
  }
  return map;
}

function rowToPlace(
  r: { id: number; trip_id: number; day_id: number | null; name: string; lat: number | null; lng: number | null; address: string; time_label: string; cost: string; note: string },
  links: Map<number, PlaceLink[]>,
  photos: Map<number, PlacePhoto[]>,
): Place {
  return {
    id: r.id,
    tripId: r.trip_id,
    dayId: r.day_id,
    name: r.name,
    lat: r.lat,
    lng: r.lng,
    address: r.address,
    timeLabel: r.time_label,
    cost: r.cost,
    note: r.note,
    links: links.get(r.id) ?? [],
    photos: photos.get(r.id) ?? [],
  };
}

export function getTrip(db: Database.Database, tripId: number): Trip | null {
  const trip = db.prepare(`SELECT id,title,description,start_date,updated_at,preparation FROM trips
    LEFT JOIN trip_preparations ON trip_id=trips.id WHERE trips.id=?`).get(tripId) as
    | { id: number; title: string; description: string; start_date: string; updated_at: string; preparation: string | null }
    | undefined;
  if (!trip) return null;

  const placeRows = db
    .prepare(`SELECT id,trip_id,day_id,name,lat,lng,address,time_label,cost,note FROM places WHERE trip_id=? ORDER BY sort_order,id`)
    .all(tripId) as Array<{ id: number; trip_id: number; day_id: number | null; name: string; lat: number | null; lng: number | null; address: string; time_label: string; cost: string; note: string }>;
  const links = loadLinks(db, placeRows.map((p) => p.id));
  const photos = loadPhotos(db, placeRows.map((p) => p.id));
  const byId = new Map<number, Place>();
  const loose: Place[] = [];
  for (const r of placeRows) {
    const place = rowToPlace(r, links, photos);
    byId.set(place.id, place);
    if (place.dayId === null) loose.push(place);
  }

  const dayRows = db
    .prepare(`SELECT id,title FROM trip_days WHERE trip_id=? ORDER BY sort_order,id`)
    .all(tripId) as Array<{ id: number; title: string }>;
  const days: TripDay[] = dayRows.map((d) => ({ id: d.id, title: d.title, places: [] }));
  const dayById = new Map(days.map((d) => [d.id, d]));
  for (const r of placeRows) {
    if (r.day_id === null) continue;
    dayById.get(r.day_id)?.places.push(byId.get(r.id)!);
  }

  return {
    id: trip.id,
    preparation: trip.preparation ? JSON.parse(trip.preparation) : emptyPreparation(),
    title: trip.title,
    description: trip.description,
    startDate: trip.start_date,
    days,
    loose,
    transports: listTransports(db, tripId),
    routeStyles: listRouteStyles(db, tripId),
    updatedAt: trip.updated_at,
  };
}

export function listTripSummaries(db: Database.Database): TripSummary[] {
  const trips = db
    .prepare(`SELECT id,title,description,start_date,updated_at FROM trips ORDER BY updated_at DESC, id DESC`)
    .all() as Array<{ id: number; title: string; description: string; start_date: string; updated_at: string }>;
  const dayCounts = new Map<number, number>(
    (db.prepare(`SELECT trip_id,COUNT(*) AS n FROM trip_days GROUP BY trip_id`).all() as Array<{ trip_id: number; n: number }>)
      .map((r) => [r.trip_id, r.n]),
  );
  const placeCounts = new Map<number, number>(
    (db.prepare(`SELECT trip_id,COUNT(*) AS n FROM places GROUP BY trip_id`).all() as Array<{ trip_id: number; n: number }>)
      .map((r) => [r.trip_id, r.n]),
  );
  // 封面：行程内第一张有照片的地点的第一张照片。
  const covers = new Map<number, string>();
  const coverRows = db
    .prepare(
      `SELECT p.trip_id AS trip_id, ph.file AS file
       FROM place_photos ph JOIN places p ON p.id = ph.place_id
       LEFT JOIN trip_days d ON d.id = p.day_id
       ORDER BY (d.id IS NULL), d.sort_order, p.sort_order, p.id, ph.sort_order, ph.id`,
    )
    .all() as Array<{ trip_id: number; file: string }>;
  for (const r of coverRows) {
    if (!covers.has(r.trip_id)) covers.set(r.trip_id, r.file);
  }
  return trips.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    startDate: t.start_date,
    dayCount: dayCounts.get(t.id) ?? 0,
    placeCount: placeCounts.get(t.id) ?? 0,
    coverFile: covers.get(t.id) ?? null,
    updatedAt: t.updated_at,
  }));
}

// —— 行程 ——

export function createTrip(db: Database.Database, input: { title: string; description?: string; startDate?: string }): number {
  const title = textField(input.title, "行程名称", 80);
  if (!title) throw new Error("行程名称不能为空");
  const at = now();
  const create = db.transaction(() => {
    const res = db
      .prepare(`INSERT INTO trips(title,description,start_date,created_at,updated_at) VALUES(?,?,?,?,?)`)
      .run(title, textField(input.description ?? "", "行程简介", 200), dateField(input.startDate ?? ""), at, at);
    const tripId = Number(res.lastInsertRowid);
    db.prepare(`INSERT INTO trip_days(trip_id,title,sort_order) VALUES(?,?,0)`).run(tripId, "Day 1");
    return tripId;
  });
  return create();
}

export function updateTrip(db: Database.Database, tripId: number, patch: { title?: string; description?: string; startDate?: string }): void {
  const cur = db.prepare(`SELECT title,description,start_date FROM trips WHERE id=?`).get(tripId) as
    | { title: string; description: string; start_date: string }
    | undefined;
  if (!cur) throw new Error("行程不存在");
  const title = patch.title !== undefined ? textField(patch.title, "行程名称", 80) : cur.title;
  if (!title) throw new Error("行程名称不能为空");
  const description = patch.description !== undefined ? textField(patch.description, "行程简介", 200) : cur.description;
  const startDate = patch.startDate !== undefined ? dateField(patch.startDate) : cur.start_date;
  db.prepare(`UPDATE trips SET title=?,description=?,start_date=?,updated_at=? WHERE id=?`).run(title, description, startDate, now(), tripId);
}

export function savePreparation(db: Database.Database, tripId: number, input: Preparation): void {
  const plan = emptyPreparation();
  for (const type of bookingTypes) plan.bookings[type] = textField(input.bookings[type], type, 4000);
  if (!Array.isArray(input.packing) || !Array.isArray(input.expenses) || input.packing.length > 500 || input.expenses.length > 500) {
    throw new Error("行李和支出各限 500 条");
  }
  const amount = (value: string) => {
    if (typeof value !== "string" || !/^\d{1,9}(\.\d{1,2})?$/.test(value)) throw new Error("金额需为非负数，整数最多九位，小数最多两位");
    return value;
  };
  const name = (value: string) => {
    const label = textField(value, "项目名称", 100);
    if (!label) throw new Error("请填写项目名称或移除空行");
    return label;
  };
  plan.budget = input.budget === "" ? "" : amount(input.budget);
  plan.packing = input.packing.map(item => ({ name: name(item.name), packed: item.packed === true }));
  plan.expenses = input.expenses.map(item => ({ name: name(item.name), amount: amount(item.amount) }));
  db.transaction(() => {
    db.prepare(`INSERT INTO trip_preparations(trip_id,preparation) VALUES(?,?)
      ON CONFLICT(trip_id) DO UPDATE SET preparation=excluded.preparation`).run(tripId, JSON.stringify(plan));
    touchTrip(db, tripId);
  })();
}

export function copyTrip(db: Database.Database, sourceId: number): number {
  return db.transaction(() => {
    const source = getTrip(db, sourceId);
    if (!source) throw new Error("行程不存在");
    const id = createTrip(db, { title: `${source.title.slice(0, 76)}（副本）`, description: source.description });
    db.prepare(`DELETE FROM trip_days WHERE trip_id=?`).run(id);
    const places = new Map<number, number>();
    const copyPlace = (place: Place, dayId: number | null) => {
      const newId = addPlace(db, id, dayId, place.name, place);
      places.set(place.id, newId);
      for (const link of place.links) addLink(db, newId, link.url, link.title);
    };
    for (const day of source.days) {
      const dayId = addDay(db, id, day.title);
      for (const place of day.places) copyPlace(place, dayId);
    }
    for (const place of source.loose) copyPlace(place, null);
    for (const leg of source.transports) addTransport(db, id, places.get(leg.fromPlaceId)!, places.get(leg.toPlaceId)!, leg);
    for (const style of source.routeStyles) setRouteColor(db, id, places.get(style.fromPlaceId)!, places.get(style.toPlaceId)!, style.color);
    const plan = emptyPreparation();
    plan.budget = source.preparation?.budget ?? "";
    plan.packing = source.preparation?.packing.map(({ name }) => ({ name, packed: false })) ?? [];
    savePreparation(db, id, plan);
    return id;
  }).immediate();
}

export function deleteTrip(db: Database.Database, tripId: number): string[] {
  return db.transaction(() => {
    const files = db.prepare(`SELECT ph.file FROM place_photos ph JOIN places p ON p.id=ph.place_id WHERE p.trip_id=?`).all(tripId) as Array<{ file: string }>;
    db.prepare(`DELETE FROM trips WHERE id=?`).run(tripId);
    return files.map((p) => p.file);
  })();
}

// —— 天 ——

export function addDay(db: Database.Database, tripId: number, title?: string): number {
  const n = Number((db.prepare(`SELECT COUNT(*) AS n FROM trip_days WHERE trip_id=?`).get(tripId) as { n: number } | undefined)?.n ?? 0);
  const dayTitle = textField(title ?? "", "天名称", 80) || `Day ${n + 1}`;
  const max = Number((db.prepare(`SELECT COALESCE(MAX(sort_order),-1) AS m FROM trip_days WHERE trip_id=?`).get(tripId) as { m: number } | undefined)?.m ?? -1);
  const res = db.prepare(`INSERT INTO trip_days(trip_id,title,sort_order) VALUES(?,?,?)`).run(tripId, dayTitle, max + 1);
  touchTrip(db, tripId);
  return Number(res.lastInsertRowid);
}

export function renameDay(db: Database.Database, dayId: number, title: string): void {
  const t = textField(title, "天名称", 80);
  if (!t) throw new Error("天名称不能为空");
  const day = db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(dayId) as { trip_id: number } | undefined;
  if (!day) throw new Error("天不存在");
  db.prepare(`UPDATE trip_days SET title=? WHERE id=?`).run(t, dayId);
  touchTrip(db, day.trip_id);
}

export function deleteDay(db: Database.Database, dayId: number): void {
  // 地点不删除：day_id ON DELETE SET NULL → 进入「待安排」。
  const day = db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(dayId) as { trip_id: number } | undefined;
  if (!day) return;
  db.prepare(`DELETE FROM trip_days WHERE id=?`).run(dayId);
  touchTrip(db, day.trip_id);
}

export function moveDay(db: Database.Database, dayId: number, dir: -1 | 1): void {
  const day = db.prepare(`SELECT id,trip_id,sort_order FROM trip_days WHERE id=?`).get(dayId) as
    | { id: number; trip_id: number; sort_order: number }
    | undefined;
  if (!day) return;
  const sibling = db
    .prepare(
      dir < 0
        ? `SELECT id,sort_order FROM trip_days WHERE trip_id=? AND sort_order<? ORDER BY sort_order DESC LIMIT 1`
        : `SELECT id,sort_order FROM trip_days WHERE trip_id=? AND sort_order>? ORDER BY sort_order ASC LIMIT 1`,
    )
    .get(day.trip_id, day.sort_order) as { id: number; sort_order: number } | undefined;
  if (!sibling) return;
  const swap = db.transaction(() => {
    db.prepare(`UPDATE trip_days SET sort_order=? WHERE id=?`).run(-1, day.id);
    db.prepare(`UPDATE trip_days SET sort_order=? WHERE id=?`).run(day.sort_order, sibling.id);
    db.prepare(`UPDATE trip_days SET sort_order=? WHERE id=?`).run(sibling.sort_order, day.id);
  });
  swap();
  touchTrip(db, day.trip_id);
}

// —— 地点 ——

export type PlacePatch = {
  name?: string;
  lat?: number | null;
  lng?: number | null;
  address?: string;
  timeLabel?: string;
  cost?: string;
  note?: string;
};

export function addPlace(db: Database.Database, tripId: number, dayId: number | null, name: string, patch: PlacePatch = {}): number {
  const n = textField(name, "地点名称", 80);
  if (!n) throw new Error("地点名称不能为空");
  if (dayId !== null) {
    const day = db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(dayId) as { trip_id: number } | undefined;
    if (!day || day.trip_id !== tripId) throw new Error("目标天不属于该行程");
  }
  return db.transaction(() => {
  let sortOrder = 0;
  if (dayId !== null) {
    sortOrder = Number(
      (db.prepare(`SELECT COALESCE(MAX(sort_order),-1)+1 AS s FROM places WHERE day_id=?`).get(dayId) as { s: number } | undefined)?.s ?? 0,
    );
  }
  const res = db
    .prepare(
      `INSERT INTO places(trip_id,day_id,name,sort_order,created_at) VALUES(?,?,?,?,?)`,
    )
    .run(tripId, dayId, n, sortOrder, now());
  const id = Number(res.lastInsertRowid);
  updatePlace(db, id, { ...patch, name: n });
  return id;
  })();
}

/** Validate the whole batch before writing; nested addPlace transactions use savepoints. */
export function batchAddPlaces(db: Database.Database, tripId: number, dayId: number | null, rawText: string): number[] {
  const names = parsePlaceLines(rawText);
  if (names.length === 0) throw new Error("请至少输入一个地点名称");
  if (!Number.isSafeInteger(tripId) || tripId <= 0 ||
      (dayId !== null && (!Number.isSafeInteger(dayId) || dayId <= 0))) throw new Error("行程或天参数无效");
  return db.transaction(() => {
    if (!db.prepare(`SELECT id FROM trips WHERE id=?`).get(tripId)) throw new Error("行程不存在");
    if (dayId !== null) {
      const day = db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(dayId) as { trip_id: number } | undefined;
      if (!day || day.trip_id !== tripId) throw new Error("目标天不属于该行程");
    }
    return names.map((name) => addPlace(db, tripId, dayId, name));
  }).immediate();
}

export function updatePlace(db: Database.Database, placeId: number, patch: PlacePatch): void {
  const cur = db.prepare(`SELECT trip_id,name,lat,lng,address,time_label,cost,note FROM places WHERE id=?`).get(placeId) as
    | { trip_id: number; name: string; lat: number | null; lng: number | null; address: string; time_label: string; cost: string; note: string }
    | undefined;
  if (!cur) throw new Error("地点不存在");
  const name = patch.name !== undefined ? textField(patch.name, "地点名称", 80) : cur.name;
  if (!name) throw new Error("地点名称不能为空");
  const lat = patch.lat !== undefined ? patch.lat : cur.lat;
  const lng = patch.lng !== undefined ? patch.lng : cur.lng;
  if ((lat === null) !== (lng === null)) throw new Error("经纬度必须成对设置");
  if ((lat !== null && (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90)) || (lng !== null && (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180))) {
    throw new Error("经纬度超出范围");
  }
  db.prepare(
    `UPDATE places SET name=?,lat=?,lng=?,address=?,time_label=?,cost=?,note=? WHERE id=?`,
  ).run(
    name,
    lat,
    lng,
    patch.address !== undefined ? textField(patch.address, "地址", 200) : cur.address,
    patch.timeLabel !== undefined ? textField(patch.timeLabel, "时间段", 40) : cur.time_label,
    patch.cost !== undefined ? textField(patch.cost, "花费", 40) : cur.cost,
    patch.note !== undefined ? textField(patch.note, "备注", 2000) : cur.note,
    placeId,
  );
  touchTrip(db, cur.trip_id);
}

export function deletePlace(db: Database.Database, placeId: number): string[] {
  return db.transaction(() => {
    const tripId = getTripIdOfPlace(db, placeId);
    const files = db.prepare(`SELECT file FROM place_photos WHERE place_id=?`).all(placeId) as Array<{ file: string }>;
    db.prepare(`DELETE FROM places WHERE id=?`).run(placeId);
    if (tripId) touchTrip(db, tripId);
    return files.map((p) => p.file);
  })();
}

// 天内重排：orderedIds 必须是该天全部地点 id 的一个排列（数量一致、无重复、无陌生 id）。
export function reorderPlaces(db: Database.Database, dayId: number, orderedIds: number[]): void {
  const current = db.prepare(`SELECT id FROM places WHERE day_id=?`).all(dayId) as Array<{ id: number }>;
  const currentIds = new Set(current.map((r) => r.id));
  const orderedSet = new Set(orderedIds);
  if (
    orderedIds.length !== currentIds.size ||
    orderedSet.size !== currentIds.size ||
    !orderedIds.every((id) => currentIds.has(id))
  ) {
    throw new Error("排序数据与当天地点不一致，请刷新后重试");
  }
  const tripId = (db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(dayId) as { trip_id: number } | undefined)?.trip_id;
  const update = db.transaction(() => {
    const stmt = db.prepare(`UPDATE places SET sort_order=? WHERE id=?`);
    orderedIds.forEach((id, i) => stmt.run(i, id));
  });
  update();
  if (tripId) touchTrip(db, tripId);
}

export function movePlace(db: Database.Database, placeId: number, toDayId: number | null): void {
  const place = db.prepare(`SELECT trip_id,day_id FROM places WHERE id=?`).get(placeId) as
    | { trip_id: number; day_id: number | null }
    | undefined;
  if (!place) throw new Error("地点不存在");
  if (place.day_id === toDayId) return;
  if (toDayId !== null) {
    const day = db.prepare(`SELECT trip_id FROM trip_days WHERE id=?`).get(toDayId) as { trip_id: number } | undefined;
    if (!day || day.trip_id !== place.trip_id) throw new Error("目标天不属于该行程");
  }
  let sortOrder = 0;
  if (toDayId !== null) {
    sortOrder = Number((db.prepare(`SELECT COALESCE(MAX(sort_order),-1)+1 AS s FROM places WHERE day_id=?`).get(toDayId) as { s: number } | undefined)?.s ?? 0);
  }
  db.prepare(`UPDATE places SET day_id=?, sort_order=? WHERE id=?`).run(toDayId, sortOrder, placeId);
  touchTrip(db, place.trip_id);
}

// —— 链接 ——

export function normalizeUrl(raw: string): string {
  let text = raw.trim();
  if (!text) throw new Error("链接不能为空");
  if (text.length > 2048) throw new Error("链接过长");
  if (/\s/.test(text)) throw new Error("请粘贴完整的网址");
  if (!/^https?:\/\//i.test(text)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(text)) throw new Error("仅支持 http/https 链接");
    text = `https://${text}`;
  }
  try {
    const url = new URL(text);
    if (!url.hostname || url.username || url.password) throw new Error();
    return url.href;
  } catch {
    throw new Error("链接格式无效");
  }
}

export function addLink(db: Database.Database, placeId: number, rawUrl: string, title = ""): number {
  const place = db.prepare(`SELECT trip_id FROM places WHERE id=?`).get(placeId) as { trip_id: number } | undefined;
  if (!place) throw new Error("地点不存在");
  const url = normalizeUrl(rawUrl);
  const platform = detectPlatform(url).id;
  const sortOrder = Number((db.prepare(`SELECT COALESCE(MAX(sort_order),-1)+1 AS s FROM place_links WHERE place_id=?`).get(placeId) as { s: number } | undefined)?.s ?? 0);
  const res = db
    .prepare(`INSERT INTO place_links(place_id,url,platform,title,sort_order) VALUES(?,?,?,?,?)`)
    .run(placeId, url, platform, (title ?? "").trim().slice(0, 200), sortOrder);
  touchTrip(db, place.trip_id);
  return Number(res.lastInsertRowid);
}

export function deleteLink(db: Database.Database, linkId: number): void {
  const link = db.prepare(`SELECT p.trip_id AS trip_id FROM place_links l JOIN places p ON p.id=l.place_id WHERE l.id=?`).get(linkId) as
    | { trip_id: number }
    | undefined;
  db.prepare(`DELETE FROM place_links WHERE id=?`).run(linkId);
  if (link) touchTrip(db, link.trip_id);
}

// —— 照片 ——

export function addPhotoRow(db: Database.Database, placeId: number, file: string): number {
  const place = db.prepare(`SELECT trip_id FROM places WHERE id=?`).get(placeId) as { trip_id: number } | undefined;
  if (!place) throw new Error("地点不存在");
  const sortOrder = Number((db.prepare(`SELECT COALESCE(MAX(sort_order),-1)+1 AS s FROM place_photos WHERE place_id=?`).get(placeId) as { s: number } | undefined)?.s ?? 0);
  const res = db.prepare(`INSERT INTO place_photos(place_id,file,sort_order,created_at) VALUES(?,?,?,?)`).run(placeId, file, sortOrder, now());
  touchTrip(db, place.trip_id);
  return Number(res.lastInsertRowid);
}

export function deletePhoto(db: Database.Database, photoId: number): string | null {
  const row = db.prepare(`SELECT file FROM place_photos WHERE id=?`).get(photoId) as { file: string } | undefined;
  if (!row) return null;
  const tripId = (db.prepare(`SELECT p.trip_id FROM place_photos ph JOIN places p ON p.id=ph.place_id WHERE ph.id=?`).get(photoId) as { trip_id: number }).trip_id;
  db.prepare(`DELETE FROM place_photos WHERE id=?`).run(photoId);
  touchTrip(db, tripId);
  return row.file;
}

export function getTripIdOfPlace(db: Database.Database, placeId: number): number | null {
  const row = db.prepare(`SELECT trip_id FROM places WHERE id=?`).get(placeId) as { trip_id: number } | undefined;
  return row?.trip_id ?? null;
}

export function touchTripById(db: Database.Database, tripId: number): void {
  touchTrip(db, tripId);
}


// —— 交通方案（相邻景点间；按起点/终点绑定，重排不丢失） ——

export type TransportInput = {
  mode: string;
  duration?: string;
  cost?: string;
  note?: string;
  preferred?: boolean;
};

export const MAX_TRANSPORT_OPTIONS_PER_SEGMENT = 6;

function normalizePair(db: Database.Database, tripId: number, fromPlaceId: number, toPlaceId: number): void {
  if (!Number.isSafeInteger(fromPlaceId) || !Number.isSafeInteger(toPlaceId)) throw new Error("参数无效");
  if (fromPlaceId === toPlaceId) throw new Error("起点和终点不能是同一个地点");
  const rows = db.prepare(
    `SELECT id FROM places WHERE trip_id=? AND id IN (?,?)`,
  ).all(tripId, fromPlaceId, toPlaceId) as Array<{ id: number }>;
  if (rows.length !== 2) throw new Error("地点不属于该行程");
}

function transportField(value: string, label: string, max: number): string {
  return textField(value, label, max);
}

export function listTransports(db: Database.Database, tripId: number): TransportLeg[] {
  const rows = db.prepare(
    `SELECT id,from_place_id,to_place_id,mode,duration,cost,note,preferred
     FROM place_transports WHERE trip_id=? ORDER BY sort_order,id`,
  ).all(tripId) as Array<{ id: number; from_place_id: number; to_place_id: number; mode: string; duration: string; cost: string; note: string; preferred: number }>;
  return rows.map((r) => ({
    id: r.id,
    fromPlaceId: r.from_place_id,
    toPlaceId: r.to_place_id,
    mode: r.mode,
    duration: r.duration,
    cost: r.cost,
    note: r.note,
    preferred: r.preferred === 1,
  }));
}

export function addTransport(db: Database.Database, tripId: number, fromPlaceId: number, toPlaceId: number, input: TransportInput): number {
  normalizePair(db, tripId, fromPlaceId, toPlaceId);
  const mode = transportField(input.mode, "交通方式", 40);
  if (!mode) throw new Error("交通方式不能为空");
  const segmentCount = Number((db.prepare(
    `SELECT COUNT(*) AS n FROM place_transports WHERE trip_id=? AND from_place_id=? AND to_place_id=?`,
  ).get(tripId, fromPlaceId, toPlaceId) as { n: number }).n);
  if (segmentCount >= MAX_TRANSPORT_OPTIONS_PER_SEGMENT) throw new Error(`同一段最多 ${MAX_TRANSPORT_OPTIONS_PER_SEGMENT} 个交通方案`);
  const create = db.transaction(() => {
    if (input.preferred) {
      db.prepare(`UPDATE place_transports SET preferred=0 WHERE trip_id=? AND from_place_id=? AND to_place_id=?`)
        .run(tripId, fromPlaceId, toPlaceId);
    }
    const sortOrder = Number((db.prepare(
      `SELECT COALESCE(MAX(sort_order),-1)+1 AS s FROM place_transports WHERE trip_id=? AND from_place_id=? AND to_place_id=?`,
    ).get(tripId, fromPlaceId, toPlaceId) as { s: number }).s);
    const res = db.prepare(
      `INSERT INTO place_transports(trip_id,from_place_id,to_place_id,mode,duration,cost,note,preferred,sort_order,created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      tripId, fromPlaceId, toPlaceId, mode,
      transportField(input.duration ?? "", "预计耗时", 40),
      transportField(input.cost ?? "", "费用", 40),
      transportField(input.note ?? "", "交通备注", 500),
      input.preferred ? 1 : 0,
      sortOrder, now(),
    );
    touchTrip(db, tripId);
    return Number(res.lastInsertRowid);
  });
  return create();
}

export function updateTransport(db: Database.Database, transportId: number, patch: Partial<TransportInput>): void {
  const cur = db.prepare(`SELECT trip_id,from_place_id,to_place_id,preferred FROM place_transports WHERE id=?`).get(transportId) as
    | { trip_id: number; from_place_id: number; to_place_id: number; preferred: number }
    | undefined;
  if (!cur) throw new Error("交通方案不存在");
  const update = db.transaction(() => {
    if (patch.preferred === true && !cur.preferred) {
      db.prepare(`UPDATE place_transports SET preferred=0 WHERE trip_id=? AND from_place_id=? AND to_place_id=?`)
        .run(cur.trip_id, cur.from_place_id, cur.to_place_id);
    }
    const next = {
      mode: patch.mode !== undefined ? transportField(patch.mode, "交通方式", 40) : undefined,
      duration: patch.duration !== undefined ? transportField(patch.duration, "预计耗时", 40) : undefined,
      cost: patch.cost !== undefined ? transportField(patch.cost, "费用", 40) : undefined,
      note: patch.note !== undefined ? transportField(patch.note, "交通备注", 500) : undefined,
    };
    db.prepare(
      `UPDATE place_transports SET
         mode=COALESCE(?,mode),
         duration=COALESCE(?,duration),
         cost=COALESCE(?,cost),
         note=COALESCE(?,note),
         preferred=CASE WHEN ? THEN 1 ELSE preferred END
       WHERE id=?`,
    ).run(next.mode ?? null, next.duration ?? null, next.cost ?? null, next.note ?? null, patch.preferred === true ? 1 : 0, transportId);
    // mode 置空校验：COALESCE 后可能为空串
    const mode = (db.prepare(`SELECT mode FROM place_transports WHERE id=?`).get(transportId) as { mode: string }).mode;
    if (!mode) throw new Error("交通方式不能为空");
    touchTrip(db, cur.trip_id);
  });
  update();
}

export function setPreferredTransport(db: Database.Database, transportId: number): void {
  const cur = db.prepare(`SELECT trip_id,from_place_id,to_place_id FROM place_transports WHERE id=?`).get(transportId) as
    | { trip_id: number; from_place_id: number; to_place_id: number }
    | undefined;
  if (!cur) throw new Error("交通方案不存在");
  const swap = db.transaction(() => {
    db.prepare(`UPDATE place_transports SET preferred=0 WHERE trip_id=? AND from_place_id=? AND to_place_id=?`)
      .run(cur.trip_id, cur.from_place_id, cur.to_place_id);
    db.prepare(`UPDATE place_transports SET preferred=1 WHERE id=?`).run(transportId);
    touchTrip(db, cur.trip_id);
  });
  swap();
}

export function deleteTransport(db: Database.Database, transportId: number): void {
  const cur = db.prepare(`SELECT trip_id FROM place_transports WHERE id=?`).get(transportId) as { trip_id: number } | undefined;
  if (!cur) return;
  db.prepare(`DELETE FROM place_transports WHERE id=?`).run(transportId);
  touchTrip(db, cur.trip_id);
}

/** 行程内相邻景点对（按游览顺序，天内相邻）；用于 UI 展示连线与交通。 */
export function transportSegments(db: Database.Database, tripId: number): Array<{ fromId: number; toId: number }> {
  const trip = getTrip(db, tripId);
  if (!trip) return [];
  const pairs: Array<{ fromId: number; toId: number }> = [];
  for (const day of trip.days) {
    for (let i = 1; i < day.places.length; i += 1) {
      pairs.push({ fromId: day.places[i - 1].id, toId: day.places[i].id });
    }
  }
  return pairs;
}

// —— 连线颜色（按有向地点对；空色值=重置为默认天色） ——

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/;

export function normalizeHexColor(raw: string): string {
  const value = String(raw ?? "").trim().toLowerCase();
  if (!HEX_COLOR_RE.test(value)) throw new Error("颜色格式应为 #RRGGBB");
  return value;
}

function listRouteStyles(db: Database.Database, tripId: number): RouteStyle[] {
  const rows = db.prepare(
    `SELECT from_place_id,to_place_id,color FROM route_styles WHERE trip_id=?`,
  ).all(tripId) as Array<{ from_place_id: number; to_place_id: number; color: string }>;
  return rows.map((r) => ({ fromPlaceId: r.from_place_id, toPlaceId: r.to_place_id, color: r.color }));
}

/** color 为空串时删除该对的样式（恢复默认天色）；否则严格校验 #RRGGBB 后写入。 */
export function setRouteColor(db: Database.Database, tripId: number, fromPlaceId: number, toPlaceId: number, color: string): void {
  if (!Number.isSafeInteger(fromPlaceId) || !Number.isSafeInteger(toPlaceId)) throw new Error("参数无效");
  if (fromPlaceId === toPlaceId) throw new Error("起点和终点不能是同一个地点");
  const trimmed = String(color ?? "").trim();
  if (trimmed === "") {
    db.prepare(`DELETE FROM route_styles WHERE trip_id=? AND from_place_id=? AND to_place_id=?`)
      .run(tripId, fromPlaceId, toPlaceId);
    touchTrip(db, tripId);
    return;
  }
  const normalized = normalizeHexColor(trimmed);
  const places = db.prepare(`SELECT id FROM places WHERE trip_id=? AND id IN (?,?)`)
    .all(tripId, fromPlaceId, toPlaceId) as Array<{ id: number }>;
  if (places.length !== 2) throw new Error("地点不属于该行程");
  const save = db.transaction(() => {
    db.prepare(
      `INSERT INTO route_styles(trip_id,from_place_id,to_place_id,color) VALUES(?,?,?,?)
       ON CONFLICT(trip_id,from_place_id,to_place_id) DO UPDATE SET color=excluded.color`,
    ).run(tripId, fromPlaceId, toPlaceId, normalized);
    touchTrip(db, tripId);
  });
  save();
}


// —— 高德搜索设置（Key 仅在服务端读取，页面只传 hasKey） ——
export function getAmapKey(db: Database.Database): string {
  const row = db.prepare("SELECT amap_key FROM travel_settings WHERE id=1").get() as { amap_key: string } | undefined;
  return row?.amap_key ?? "";
}

export function getAmapSettingsStatus(db: Database.Database): { hasKey: boolean } {
  return { hasKey: getAmapKey(db) !== "" };
}

/** Empty string removes the key; callers decide whether an empty form means no change. */
export function saveAmapKey(db: Database.Database, value: string): void {
  if (typeof value !== "string") throw new Error("高德 Key 格式无效，请填写 32 位十六进制 Web 服务 Key");
  const key = value.trim();
  if (key && !/^[a-f0-9]{32}$/i.test(key)) throw new Error("高德 Key 格式无效，请填写 32 位十六进制 Web 服务 Key");
  db.prepare("INSERT INTO travel_settings(id,amap_key) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET amap_key=excluded.amap_key").run(key.toLowerCase());
}
