import { isDate } from './model.js';

const MAX_DAYS = 90;

export function dateRange(start, end) {
  if (!isDate(start) || !isDate(end)) return [];
  const days = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  while (days.length < MAX_DAYS) {
    const day = cursor.toISOString().slice(0, 10);
    if (day > end) break;
    days.push(day);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const hasEnd = (item) => item.kind === 'stay' || item.kind === 'move';

/** type은 시작 'start' 또는 체크아웃·도착 'end'다. 같은 날 도착하는 교통편은 한 번만 나온다. */
export function dayEntries(items, date) {
  const entries = [];
  for (const item of items) {
    if (item.date === date) entries.push({ item, type: 'start', time: item.time });
    if (hasEnd(item) && item.details.endDate === date && item.date !== date) {
      entries.push({ item, type: 'end', time: item.details.endTime });
    }
  }
  // 시간을 정하지 않은 체크아웃은 하루를 시작하는 일이라 맨 앞에 둔다.
  const leaving = (e) => e.item.kind === 'stay' && e.type === 'end' && !e.time;
  return entries.sort((a, b) => {
    if (leaving(a) !== leaving(b)) return leaving(a) ? -1 : 1;
    if (a.time && b.time) return a.time.localeCompare(b.time);
    if (a.time || b.time) return a.time ? -1 : 1;
    return a.item.order - b.item.order;
  });
}

/** 지금(HH:MM) 이후에 갈 곳. 다녀온 곳과 시간 없는 체크아웃·도착은 건너뛴다. */
export function nextEntry(entries, now) {
  const open = entries.filter((e) => !e.item.done && (e.time || e.type === 'start'));
  return open.find((e) => e.time && e.time >= now) ?? open.find((e) => !e.time) ?? null;
}

/** 그날 밤 묵는 숙소 */
export function stayFor(items, date) {
  return items.find((i) => i.kind === 'stay' && i.date && i.date <= date
    && (i.details.endDate ? date < i.details.endDate : date === i.date)) ?? null;
}

/** 그날 출발하는 숙소. 전날 밤 묵은 곳이 먼저다. 교통편은 체크인 전에 도착할 수 있어 전날 숙소만 본다. */
export function departStay(items, item) {
  if (item.kind === 'stay' || !item.date) return null;
  const lastNight = items.find((i) => i.kind === 'stay' && i.date && i.date < item.date && i.details.endDate >= item.date);
  return lastNight ?? (item.kind === 'move' ? null : stayFor(items, item.date));
}

export function planDates(items, trip) {
  const days = new Set(dateRange(trip?.start, trip?.end));
  for (const item of items) {
    if (item.date) days.add(item.date);
    if (hasEnd(item) && item.details.endDate) days.add(item.details.endDate);
  }
  return [...days].sort();
}

/** 순서가 바뀐 항목만 돌려준다. */
export function moveUntimed(items, date, id, delta) {
  const list = dayEntries(items, date).filter((e) => e.type === 'start' && !e.time).map((e) => e.item);
  const from = list.findIndex((i) => i.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return [];
  list.splice(to, 0, ...list.splice(from, 1));
  return list.map((item, order) => ({ ...item, order })).filter((item, i) => item.order !== list[i].order);
}

export function todayInJapan(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(now);
}

export function timeInJapan(now = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}
