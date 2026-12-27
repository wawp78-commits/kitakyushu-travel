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

/** 일정 하나를 마쳤는지. 숙소는 체크인과 체크아웃을 따로 표시한다. */
export const entryDone = ({ item, type }) => (item.kind === 'stay' && type === 'end' ? item.doneEnd : item.done);

/** 목록과 지도에서 항목 전체를 마친 것으로 볼지. 숙소는 체크아웃까지 해야 마친 것이다. */
export const itemDone = (item) => (item.kind === 'stay' && item.details.endDate ? item.done && item.doneEnd : item.done);

/** 같은 날 도착 시간이 이미 지난 교통편 */
const arrived = ({ item, type }, now) => item.kind === 'move' && type === 'start'
  && (!item.details.endDate || item.details.endDate === item.date) && item.details.endTime && item.details.endTime <= now;

/**
 * 지금 볼 일정. 시작 시간이 지났어도 다녀옴을 누르지 않았으면 다음 일정 시간이 될 때까지 '지금' 일정으로 둔다.
 * 진행 중인 일정이 없으면 다음에 갈 곳을 돌려준다. 다녀온 곳과 시간 없는 체크아웃·도착은 건너뛴다.
 */
export function focusEntry(entries, now) {
  const open = entries.filter((e) => !entryDone(e) && (e.time || e.type === 'start'));
  // 뒤 일정을 이미 다녀왔으면 표시를 빠뜨린 앞 일정으로 돌아가지 않는다.
  const last = entries.findLastIndex((e) => entryDone(e) && e.time && e.time <= now);
  const started = open.filter((e) => e.time && e.time <= now && entries.indexOf(e) > last).at(-1);
  if (started && !arrived(started, now)) return { entry: started, current: true };
  const next = open.find((e) => e.time && e.time > now) ?? open.find((e) => !e.time);
  return next ? { entry: next, current: false } : null;
}

/** 지금(HH:MM) 이후에 갈 곳. 진행 중인 일정도 포함한다. */
export const nextEntry = (entries, now) => focusEntry(entries, now)?.entry ?? null;

export const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** 아직 마치지 않은 일정 가운데 가장 먼저 오는 마감 시각과 남은 분 */
export function nextDeadline(entries, now) {
  const [entry] = entries.filter((e) => e.type === 'start' && !entryDone(e) && e.item.deadline && e.item.deadline >= now)
    .sort((a, b) => a.item.deadline.localeCompare(b.item.deadline));
  return entry ? { item: entry.item, left: minutes(entry.item.deadline) - minutes(now) } : null;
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
