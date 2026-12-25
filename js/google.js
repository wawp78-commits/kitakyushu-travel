// 고쿠라역 주변
export const CENTER = { lat: 33.8868, lng: 130.8826 };
const SEARCH_RADIUS = 30000;

let loading = null;

export function loadGoogle(key, onAuthError) {
  loading ??= new Promise((resolve, reject) => {
    window.gm_authFailure = onAuthError;
    window.onGoogleMapsReady = resolve;
    const params = new URLSearchParams({
      key, v: 'weekly', loading: 'async', callback: 'onGoogleMapsReady', libraries: 'places,marker', language: 'ko', region: 'JP',
    });
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
    script.async = true;
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error('구글 지도에 연결하지 못했습니다. 인터넷 연결을 확인하세요.'));
    };
    document.head.append(script);
  });
  return loading;
}

export async function createMap(element, mapId) {
  const { Map: GoogleMap } = await google.maps.importLibrary('maps');
  const { AdvancedMarkerElement } = await google.maps.importLibrary('marker');
  const map = new GoogleMap(element, {
    center: CENTER,
    zoom: 13,
    mapId: mapId || 'DEMO_MAP_ID',
    gestureHandling: 'greedy',
    streetViewControl: false,
    mapTypeControl: false,
    fullscreenControl: false,
  });
  let markers = [];
  let here = null;
  return {
    show(pins) {
      for (const marker of markers) marker.map = null;
      markers = pins.map(({ position, title, content, selected, onClick }) => {
        const marker = new AdvancedMarkerElement({ map, position, title, content, gmpClickable: true, zIndex: selected ? 10 : 1 });
        marker.addEventListener('gmp-click', onClick);
        return marker;
      });
    },
    /** 아래쪽 카드에 가려지는 높이만큼 핀을 위로 올린다. */
    focus(position, coveredHeight = 0) {
      if (map.getZoom() < 15) map.setZoom(15);
      map.panTo(position);
      if (coveredHeight) map.panBy(0, coveredHeight / 2);
    },
    fit(positions) {
      if (!positions.length) return;
      if (positions.length === 1) { map.setCenter(positions[0]); map.setZoom(15); return; }
      const bounds = new google.maps.LatLngBounds();
      positions.forEach((p) => bounds.extend(p));
      map.fitBounds(bounds, 60);
    },
    showHere(position, content) {
      if (here) here.map = null;
      here = new AdvancedMarkerElement({ map, position, title: '현재 위치', content });
      map.panTo(position);
    },
  };
}

/** 검색부터 선택까지를 한 세션으로 묶어 요금을 줄인다. */
export function createSearch() {
  let token = null;
  return {
    async suggest(input) {
      const { AutocompleteSuggestion, AutocompleteSessionToken } = await google.maps.importLibrary('places');
      token ??= new AutocompleteSessionToken();
      const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input,
        sessionToken: token,
        language: 'ko',
        region: 'jp',
        locationBias: { center: CENTER, radius: SEARCH_RADIUS },
      });
      return suggestions.filter((s) => s.placePrediction).map(({ placePrediction: p }) => ({
        main: p.mainText?.text ?? p.text.text,
        sub: p.secondaryText?.text ?? '',
        prediction: p,
      }));
    },
    async pick(prediction) {
      const place = prediction.toPlace();
      token = null;
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      return {
        placeId: place.id,
        name: place.displayName ?? '',
        address: place.formattedAddress ?? '',
        lat: place.location.lat(),
        lng: place.location.lng(),
      };
    },
  };
}

async function fetchPlace(placeId, fields) {
  const { Place } = await google.maps.importLibrary('places');
  const place = new Place({ id: placeId, requestedLanguage: 'ko' });
  await place.fetchFields({ fields });
  return place;
}

export async function fetchLocation(placeId) {
  const place = await fetchPlace(placeId, ['location']);
  return { lat: place.location.lat(), lng: place.location.lng() };
}

const PHOTO_COUNT = 3;

/** 사진 주소는 구글 규정에 따라 저장하지 않고 화면에 보일 때만 쓴다. */
export async function fetchLiveInfo(placeId) {
  const place = await fetchPlace(placeId, ['rating', 'userRatingCount', 'regularOpeningHours', 'nationalPhoneNumber', 'internationalPhoneNumber', 'websiteURI', 'photos']);
  return {
    rating: place.rating ?? null,
    count: place.userRatingCount ?? 0,
    hours: place.regularOpeningHours?.weekdayDescriptions ?? [],
    phone: place.nationalPhoneNumber ?? '',
    dial: place.internationalPhoneNumber ?? place.nationalPhoneNumber ?? '',
    website: place.websiteURI ?? '',
    photos: (place.photos ?? []).slice(0, PHOTO_COUNT).map((photo) => ({
      src: photo.getURI({ maxWidth: 400, maxHeight: 400 }),
      page: photo.googleMapsURI ?? '',
      authors: (photo.authorAttributions ?? []).map((a) => ({ name: a.displayName ?? '', url: a.uri ?? '' })),
    })),
  };
}

const errorText = (error) => `${error?.code ?? ''} ${error?.message ?? error ?? ''}`;

export const isMissingPlace = (error) => /NOT_FOUND|no longer valid/i.test(errorText(error));

export function explainGoogleError(error) {
  const text = errorText(error);
  if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|quota/i.test(text)) return '설정한 구글 사용 한도를 넘었습니다. 저장한 정보는 계속 볼 수 있습니다.';
  if (/PERMISSION_DENIED|REQUEST_DENIED|not authorized|blocked|has not been used|API key/i.test(text)) return 'API 키 권한을 확인하세요. Places API (New)가 켜져 있고 이 웹 주소가 허용되어야 합니다.';
  if (isMissingPlace(error)) return '구글에서 이 장소를 찾을 수 없습니다. 다시 검색해 연결하세요.';
  if (!navigator.onLine) return '인터넷에 연결되어 있지 않습니다.';
  return '구글 정보를 불러오지 못했습니다. 잠시 후 다시 시도하세요.';
}
