import { isDate, normalizeItem } from './model.js';

const APP = 'kitakyushu-travel';
const VERSION = 1;

export function makeBackup(items, trip, now = new Date()) {
  const clean = items.map(({ lat, lng, coordAt, ...rest }) => rest);
  return JSON.stringify({
    app: APP,
    version: VERSION,
    exportedAt: now.toISOString(),
    trip: { start: trip?.start ?? '', end: trip?.end ?? '' },
    items: clean,
  }, null, 2);
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('파일이 손상되어 읽을 수 없습니다. 다른 백업 파일을 골라주세요.');
  }
  if (data?.app !== APP || !Array.isArray(data.items)) {
    throw new Error('이 앱의 백업 파일이 아닙니다.');
  }
  if (data.version !== VERSION) throw new Error('이 앱에서 지원하지 않는 버전의 백업 파일입니다.');
  const items = data.items.map((raw, index) => {
    const item = normalizeItem(raw);
    if (!item) throw new Error(`${index + 1}번째 항목이 잘못되어 복원하지 않았습니다.`);
    return { ...item, lat: null, lng: null, coordAt: null };
  });
  const date = (value) => (isDate(value) ? value : '');
  return { items, trip: { start: date(data.trip?.start), end: date(data.trip?.end) } };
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
