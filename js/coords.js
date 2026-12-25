// 구글 정책상 좌표는 30일까지만 보관할 수 있다.
const DAY = 86400000;
const REFRESH_AFTER = 25 * DAY;
const EXPIRE_AFTER = 30 * DAY;

export function coordState(item, now = Date.now()) {
  if (item.lat === null || item.lng === null) return 'none';
  const age = now - (item.coordAt ?? 0);
  if (age >= EXPIRE_AFTER || age < -DAY) return 'expired';
  return age >= REFRESH_AFTER ? 'stale' : 'fresh';
}

export function dropExpired(item, now = Date.now()) {
  return coordState(item, now) === 'expired' ? { ...item, lat: null, lng: null, coordAt: null } : item;
}
