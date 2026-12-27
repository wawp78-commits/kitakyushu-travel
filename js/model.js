export const KINDS = {
  stay: { label: '숙소', mark: '🏨' },
  food: { label: '맛집', mark: '🍜' },
  move: { label: '교통편', mark: '🚆' },
  sight: { label: '관광지', mark: '📷' },
  shop: { label: '쇼핑', mark: '🛍️' },
  etc: { label: '기타', mark: '📌' },
};

const VEHICLES = [
  [/비행기|항공/, '✈️'], [/연락선|페리|여객선|^배/, '⛴️'], [/버스/, '🚌'], [/신칸센/, '🚄'],
  [/지하철/, '🚇'], [/택시/, '🚕'], [/렌터카|자동차/, '🚗'], [/도보/, '🚶'],
];

/** 교통편은 수단에 맞는 그림을 쓴다. */
export function markOf(item) {
  const vehicle = item.kind === 'move' && VEHICLES.find(([pattern]) => pattern.test(item.details.mode));
  return vehicle ? vehicle[1] : KINDS[item.kind].mark;
}

const DETAIL_KEYS = ['endDate', 'endTime', 'booking', 'menu', 'mode', 'from', 'to', 'number', 'seat'];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const isTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const asDate = (value) => (isDate(value) ? value : '');
const asTime = (value) => (isTime(value) ? value : '');
const asNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** http, https 주소만 돌려준다. 그 밖의 값은 빈 문자열이 된다. */
export function safeUrl(value) {
  const raw = text(value);
  if (!raw) return '';
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = text(raw.name);
  if (!Object.hasOwn(KINDS, raw.kind) || !name) return null;

  const details = {};
  for (const key of DETAIL_KEYS) details[key] = text(raw.details?.[key]);
  details.endDate = asDate(details.endDate);
  details.endTime = asTime(details.endTime);

  const cost = asNumber(raw.cost);
  const lat = asNumber(raw.lat);
  const lng = asNumber(raw.lng);
  const hasCoords = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return {
    id: text(raw.id) || crypto.randomUUID(),
    kind: raw.kind,
    name,
    address: text(raw.address),
    memo: text(raw.memo),
    date: asDate(raw.date),
    time: asTime(raw.time),
    cost: cost !== null && cost >= 0 ? cost : null,
    link: safeUrl(raw.link),
    done: raw.done === true,
    doneEnd: raw.doneEnd === true,
    deadline: asTime(raw.deadline),
    deadlineNote: text(raw.deadlineNote),
    cashOnly: raw.cashOnly === true,
    todo: text(raw.todo),
    todoDone: raw.todoDone === true,
    closed: Array.isArray(raw.closed) ? [0, 1, 2, 3, 4, 5, 6].filter((day) => raw.closed.includes(day)) : [],
    order: asNumber(raw.order) ?? 0,
    updatedAt: asNumber(raw.updatedAt) ?? 0,
    placeId: text(raw.placeId),
    placeMissing: raw.placeMissing === true,
    lat: hasCoords ? lat : null,
    lng: hasCoords ? lng : null,
    coordAt: hasCoords ? asNumber(raw.coordAt) : null,
    details,
  };
}

/** 장소와 상관없는 준비물. 이름이 없는 것은 버린다. */
export const normalizePacking = (list) => (Array.isArray(list) ? list : [])
  .map((raw) => ({ id: text(raw?.id) || crypto.randomUUID(), text: text(raw?.text), done: raw?.done === true }))
  .filter((entry) => entry.text);

/** 매주 쉬는 요일(0은 일요일)에 해당하는 날짜인지 */
export const isClosedOn = (item, date) => isDate(date) && (item.closed ?? []).includes(new Date(`${date}T00:00:00Z`).getUTCDay());

export function validateItem(item) {
  const errors = [];
  const { endDate, endTime } = item.details;
  if (item.kind === 'stay' && item.date && endDate && endDate <= item.date) {
    errors.push('체크아웃 날짜는 체크인 다음 날부터 고를 수 있습니다.');
  }
  if (item.kind === 'move' && item.date) {
    const lastDate = endDate || item.date;
    const tooEarly = lastDate < item.date || (lastDate === item.date && item.time && endTime && endTime < item.time);
    if (tooEarly) errors.push('도착이 출발보다 빠릅니다. 도착 날짜와 시간을 확인하세요.');
  }
  return errors;
}
