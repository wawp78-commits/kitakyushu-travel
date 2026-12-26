/** 교통편은 출발지와 도착지가 다르므로 어느 쪽인지 지정한다. */
export function placeOf(item, side) {
  if (item.kind === 'move') {
    const query = side === 'start' ? item.details.from : item.details.to;
    if (query) return { query, placeId: '' };
  }
  return { query: item.address || item.name, placeId: item.placeMissing ? '' : item.placeId };
}

/** 현지에서 보여줄 일본어 이름이나 주소. 일본어 글자가 없으면 넣지 않는다. */
export function japaneseNames(item) {
  const names = item.kind === 'move' ? [item.details.from, item.details.to] : [item.address || item.name];
  return names.filter((name) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(name ?? ''));
}

export function searchUrl({ query, placeId }) {
  const params = new URLSearchParams({ api: '1', query });
  if (placeId) params.set('query_place_id', placeId);
  return `https://www.google.com/maps/search/?${params}`;
}

/** 구글이 준 주소는 http와 https만 연다. */
export const webUrl = (value) => (/^https?:\/\//i.test(value ?? '') ? String(value) : '');

export function telUrl(phone) {
  const digits = (phone ?? '').replace(/[^\d+]/g, '');
  return digits ? `tel:${digits}` : '';
}

/** origin이 null이면 구글 지도가 현재 위치에서 출발한다. */
export function directionsUrl(origin, destination, mode) {
  const params = new URLSearchParams({ api: '1' });
  if (origin) {
    params.set('origin', origin.query);
    if (origin.placeId) params.set('origin_place_id', origin.placeId);
  }
  params.set('destination', destination.query);
  if (destination.placeId) params.set('destination_place_id', destination.placeId);
  params.set('travelmode', mode);
  return `https://www.google.com/maps/dir/?${params}`;
}
