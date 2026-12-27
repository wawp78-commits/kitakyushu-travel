import { isDate, normalizeItem, normalizePacking } from './model.js';

const APP = 'kitakyushu-travel';
const VERSION = 1;

export function makeBackup(items, trip, now = new Date(), packing = []) {
  const clean = items.map(({ lat, lng, coordAt, ...rest }) => rest);
  return JSON.stringify({
    app: APP,
    version: VERSION,
    exportedAt: now.toISOString(),
    trip: { start: trip?.start ?? '', end: trip?.end ?? '' },
    items: clean,
    packing,
  }, null, 2);
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('파일이 손상되어 읽을 수 없습니다. 다른 파일을 골라주세요.');
  }
  if (data?.app !== APP || !Array.isArray(data.items)) {
    throw new Error('이 앱에서 받은 파일이 아닙니다.');
  }
  if (data.version !== VERSION) throw new Error('이 앱에서 지원하지 않는 버전의 파일입니다.');
  const items = data.items.map((raw, index) => {
    const item = normalizeItem(raw);
    if (!item) throw new Error(`${index + 1}번째 항목이 잘못되어 불러오지 않았습니다.`);
    return { ...item, lat: null, lng: null, coordAt: null };
  });
  const date = (value) => (isDate(value) ? value : '');
  // 준비물이 없던 때의 파일이면 null로 알려 지금 목록을 지키게 한다.
  const packing = Array.isArray(data.packing) ? normalizePacking(data.packing) : null;
  return { items, packing, trip: { start: date(data.trip?.start), end: date(data.trip?.end) } };
}

export function mergeItems(current, incoming) {
  const merged = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const mine = merged.get(item.id);
    if (!mine) merged.set(item.id, item);
    else if (item.updatedAt > mine.updatedAt) {
      const samePlace = item.placeId && item.placeId === mine.placeId;
      merged.set(item.id, samePlace ? { ...item, lat: mine.lat, lng: mine.lng, coordAt: mine.coordAt } : item);
    }
  }
  return [...merged.values()];
}

/** 같은 준비물은 지금 기기의 표시를 남긴다. */
export function mergePacking(current, incoming) {
  const known = new Set(current.flatMap((p) => [p.id, p.text]));
  return [...current, ...incoming.filter((p) => !known.has(p.id) && !known.has(p.text))];
}
