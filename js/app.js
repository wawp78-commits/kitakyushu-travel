import { KINDS, isClosedOn, markOf, validateItem } from './model.js';
import { dayEntries, departStay, entryDone, focusEntry, itemDone, moveUntimed, planDates, stayFor, timeInJapan, todayInJapan } from './schedule.js';
import { directionsUrl, japaneseNames, placeOf, searchUrl, telUrl, webUrl } from './links.js';
import { coordState, dropExpired } from './coords.js';
import { makeBackup, mergeItems, parseBackup } from './backup.js';
import { openStore } from './store.js';
import { createMap, createSearch, explainGoogleError, fetchLiveInfo, fetchLocation, isMissingPlace, loadGoogle } from './google.js';
import { $, button, dayLabel, h, linkOut, toast, weekdays, yen } from './dom.js';
import { openForm } from './form.js';

const wide = matchMedia('(min-width: 900px)');
const otherTabs = 'BroadcastChannel' in window ? new BroadcastChannel('kitakyushu-travel') : null;

const state = {
  items: [], trip: { start: '', end: '' }, apiKey: '', mapId: '',
  tab: 'map', kind: 'all', date: 'all', query: '', selectedId: null,
  day: '', cardOpen: false, linkTo: null, live: new Map(),
};
let store, map, search, starting = false;

// ---------- 저장 ----------

async function change(work) {
  await work();
  state.items = await store.all();
  otherTabs?.postMessage('changed');
  render();
}

async function attempt(work, failure = '저장하지 못했습니다. 다시 시도하세요.') {
  try { await work(); return true; } catch (error) { console.error(error); toast(failure); return false; }
}

const update = (item, patch) => attempt(() => change(() => store.put({ ...item, ...patch, updatedAt: Date.now() })));

function edit(source) {
  openForm(source, async (item) => {
    await change(() => store.put(item));
    state.selectedId = item.id;
    closePick();
    render();
    if (item.lat !== null) showOnMap(item);
    toast('저장했습니다.');
  });
}

async function removeItem(item) {
  const removed = await attempt(() => change(() => store.remove(item.id)), '삭제하지 못했습니다. 다시 시도하세요.');
  if (!removed) return;
  toast(`'${item.name}' 항목을 삭제했습니다.`, { label: '실행 취소', run: () => attempt(() => change(() => store.put(item))) });
}

// ---------- 항목 카드 ----------

const badge = (item) => h('span', { class: 'badge', 'data-kind': item.kind, 'aria-hidden': 'true' }, markOf(item));
const mascot = () => h('img', { class: 'mascot', src: 'mascot.svg', alt: '', width: 60, height: 56 });

function whenText(item) {
  const { endDate, endTime } = item.details;
  const start = [item.date && dayLabel(item.date), item.time].filter(Boolean).join(' ');
  if (item.kind !== 'stay' && item.kind !== 'move') return start;
  const end = [endDate && endDate !== item.date && dayLabel(endDate), endTime].filter(Boolean).join(' ');
  return end ? `${start || '시작 미정'} ~ ${end}` : start;
}

function photoFigure(item, photo, index) {
  const image = h('img', { src: photo.src, alt: `${item.name} 사진 ${index + 1}`, referrerpolicy: 'strict-origin-when-cross-origin', onerror: (e) => e.target.closest('figure').remove() });
  const page = webUrl(photo.page);
  return h('figure', {},
    page ? linkOut(image, page, '') : image,
    h('figcaption', {}, photo.authors.map((a) => (webUrl(a.url) ? linkOut(a.name, webUrl(a.url), '') : h('span', {}, a.name)))));
}

function liveInfo(item) {
  const info = state.live.get(item.id);
  if (!info) {
    return button('평점, 영업시간, 사진 보기', async (event) => {
      const target = event.currentTarget;
      target.disabled = true;
      target.textContent = '불러오는 중';
      try {
        state.live.set(item.id, await fetchLiveInfo(item.placeId));
        render();
      } catch (error) {
        toast(explainGoogleError(error));
        if (isMissingPlace(error)) await update(item, { placeMissing: true });
        else render();
      }
    }, 'btn');
  }
  const tel = telUrl(info.dial);
  const site = webUrl(info.website);
  return h('div', { class: 'live' },
    info.photos.length ? h('div', { class: 'photos' }, info.photos.map((photo, i) => photoFigure(item, photo, i))) : h('p', {}, '등록된 사진이 없습니다.'),
    h('p', {}, info.rating === null ? '등록된 평점이 없습니다.' : `평점 ${info.rating} (${info.count.toLocaleString('ko-KR')}명)`),
    info.hours.length ? h('ul', {}, info.hours.map((line) => h('li', {}, line))) : h('p', {}, '등록된 영업시간이 없습니다.'),
    (tel || site) && h('div', { class: 'actions' },
      tel && h('a', { class: 'btn', href: tel }, `전화 ${info.phone || info.dial}`),
      site && linkOut('홈페이지 열기', site)),
    h('p', { class: 'source', translate: 'no' }, 'Google Maps'));
}

/** 택시 기사나 역무원에게 보여줄 큰 글씨 화면 */
function showJapanese(names) {
  const dialog = $('#show');
  const copy = async () => {
    try { await navigator.clipboard.writeText(names.join(' → ')); toast('복사했습니다.'); } catch { toast('복사하지 못했습니다. 글자를 길게 눌러 복사하세요.'); }
    dialog.close();
  };
  dialog.replaceChildren(
    h('div', { class: 'poster', lang: 'ja' },
      names.length > 1 ? h('p', { class: 'big' }, names[0], h('span', { class: 'down', 'aria-label': 'から' }, '↓'), names[1]) : h('p', { class: 'big' }, names[0]),
      h('p', { class: 'ask' }, 'ここへ行きたいです。')),
    h('p', { class: 'hint' }, '"여기에 가고 싶습니다."라는 뜻입니다.'),
    h('div', { class: 'actions' }, button('닫기', () => dialog.close(), 'btn main'), button('복사', copy, 'btn')));
  dialog.showModal();
}

function detail(item) {
  const d = item.details;
  const rows = [
    ['일시', whenText(item)],
    ['교통수단', item.kind === 'move' && [d.mode, d.number].filter(Boolean).join(' ')],
    ['구간', item.kind === 'move' && (d.from || d.to) && `${d.from || '미정'}에서 ${d.to || '미정'}까지`],
    ['좌석', item.kind === 'move' && d.seat],
    ['예약번호', (item.kind === 'move' || item.kind === 'stay') && d.booking],
    ['메뉴', item.kind === 'food' && d.menu],
    ['비용', item.cost !== null && yen(item.cost)],
    ['주소', item.address],
    ['메모', item.memo],
    ['쉬는 날', item.closed?.length && `매주 ${weekdays(item.closed)}`],
    ['할 일', item.todo && `${item.todo}${item.todoDone ? ' (완료)' : ''}`],
  ].filter(([, value]) => value);
  const target = placeOf(item, item.kind === 'move' ? 'start' : 'end');
  const stay = departStay(state.items, item);
  const names = japaneseNames(item);
  const linkable = map && (!item.placeId || item.placeMissing);

  return h('div', { class: 'detail' },
    rows.length ? h('dl', {}, rows.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))) : null,
    item.placeMissing && h('p', { class: 'warn' }, '구글에서 이 장소를 찾을 수 없습니다. 다시 검색해 연결하세요.'),
    h('div', { class: 'actions' },
      linkOut('대중교통 길찾기', directionsUrl(null, target, 'transit'), 'btn main'),
      linkOut('도보 길찾기', directionsUrl(null, target, 'walking'))),
    h('div', { class: 'quiet' },
      names.length > 0 && button('일본어로 크게 보기', () => showJapanese(names)),
      stay && linkOut('숙소에서 길찾기', directionsUrl(placeOf(stay, 'end'), target, 'transit'), ''),
      linkOut('구글 지도에서 보기', searchUrl(target), ''),
      item.link && linkOut('저장한 링크 열기', item.link, '')),
    map && item.placeId && !item.placeMissing && liveInfo(item),
    h('div', { class: 'quiet edit' },
      item.kind === 'stay' && item.details.endDate
        ? [button(item.done ? '체크인 해제' : '체크인 표시', () => update(item, { done: !item.done })),
          button(item.doneEnd ? '체크아웃 해제' : '체크아웃 표시', () => update(item, { doneEnd: !item.doneEnd }))]
        : button(item.done ? '다녀옴 해제' : '다녀옴 표시', () => update(item, { done: !item.done })),
      linkable && button('구글 장소 연결', () => startLinking(item)),
      button('수정', () => edit(item)),
      button('삭제', () => removeItem(item), 'danger')));
}

// ---------- 목록과 필터 ----------

function visibleItems() {
  return state.items.filter((item) => {
    if (state.kind !== 'all' && item.kind !== state.kind) return false;
    if (state.date === 'none') return !item.date;
    if (state.date === 'all') return true;
    return dayEntries([item], state.date).length > 0 || stayFor([item], state.date) !== null;
  });
}

function renderFilters() {
  const dates = planDates(state.items, {});
  if (!['all', 'none'].includes(state.date) && !dates.includes(state.date)) state.date = 'all';
  for (const box of document.querySelectorAll('[data-filters]')) {
    const chip = (id, label) => h('button', { type: 'button', class: 'chip', 'data-kind': id, 'aria-pressed': String(state.kind === id), onclick: () => { state.kind = id; render(); } }, label);
    box.replaceChildren(
      h('select', { 'aria-label': '날짜로 거르기', onchange: (e) => { state.date = e.target.value; render(); } },
        [['all', '모든 날짜'], ['none', '날짜 미정'], ...dates.map((d) => [d, dayLabel(d)])]
          .map(([value, label]) => h('option', { value, selected: state.date === value }, label))),
      h('div', { class: 'chips' }, chip('all', '전체'), Object.entries(KINDS).map(([id, k]) => chip(id, k.label))));
  }
}

function select(id) {
  state.selectedId = state.selectedId === id ? null : id;
  state.cardOpen = false;
  render();
  const item = state.items.find((i) => i.id === state.selectedId);
  if (item && item.lat !== null) showOnMap(item);
}

function renderList() {
  const words = state.query.trim().toLowerCase();
  const items = visibleItems()
    .filter((i) => !words || [i.name, i.memo, i.address, ...Object.values(i.details)].join('\n').toLowerCase().includes(words))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99') || a.order - b.order);
  const box = $('#items');
  if (!items.length) {
    box.replaceChildren(h('div', { class: 'empty' }, state.items.length
      ? h('p', {}, '조건에 맞는 항목이 없습니다.')
      : [mascot(), h('p', {}, '아직 저장한 곳이 없습니다. 예약한 숙소나 항공편부터 넣어보세요.'),
        h('div', { class: 'actions' }, button('숙소 추가', () => edit({ kind: 'stay' }), 'btn main'), button('교통편 추가', () => edit({ kind: 'move' }), 'btn'))]));
    return;
  }
  const total = items.reduce((sum, i) => sum + (i.cost ?? 0), 0);
  const groups = Map.groupBy ? Map.groupBy(items, (i) => i.date) : items.reduce((m, i) => m.set(i.date, [...(m.get(i.date) ?? []), i]), new Map());
  box.replaceChildren(
    h('p', { class: 'summary' }, `${items.length}개${total ? `, 비용 합계 ${yen(total)}` : ''}`),
    ...[...groups].map(([date, group]) => h('section', {},
      h('h2', { class: 'group' }, date ? dayLabel(date) : '날짜 미정'),
      h('ul', { class: 'items' }, group.map((item) => {
        const open = item.id === state.selectedId;
        const { endDate, endTime } = item.details;
        return h('li', { class: itemDone(item) ? 'done' : '', 'data-id': item.id },
          h('button', { type: 'button', class: 'row', 'data-key': `row-${item.id}`, 'aria-expanded': String(open), onclick: () => select(item.id) },
            badge(item),
            h('span', { class: 'text' }, h('strong', {}, item.name),
              h('small', {}, [KINDS[item.kind].label, endDate || endTime ? whenText(item) : item.time, progressText(item)].filter(Boolean).join(', ')))),
          open && detail(item));
      })))));
}

// ---------- 일정 ----------

const stopName = ({ item, type }) => `${item.name}${item.kind === 'stay' ? (type === 'end' ? ' 체크아웃' : ' 체크인') : ''}`;
const entryPlace = ({ item, type }) => placeOf(item, item.kind === 'move' && type === 'start' ? 'start' : 'end');
const doneLabel = ({ item }) => (item.kind === 'stay' ? '완료' : '다녀옴');
const markLabel = ({ item, type }) => (item.kind === 'stay' ? (type === 'end' ? '체크아웃 완료' : '체크인 완료') : '다녀옴');
/** 숙소 체크아웃은 체크인과 따로 표시한다. */
const markEntry = ({ item, type }) => update(item, item.kind === 'stay' && type === 'end' ? { doneEnd: true } : { done: true });

function progressText(item) {
  if (itemDone(item)) return item.kind === 'stay' ? '체크아웃함' : '다녀옴';
  return item.kind === 'stay' && item.done ? '체크인함' : '';
}

/** 화면을 다시 그려야 하는 때를 알기 위한 값: 오늘 날짜와 다음 일정 */
function clockKey() {
  const today = todayInJapan();
  const focus = focusEntry(dayEntries(state.items, today), timeInJapan());
  return `${today} ${focus?.entry.item.id} ${focus?.entry.type} ${focus?.current}`;
}

function leg(from, to) {
  if (from.item.kind === 'move' && from.type === 'start' && from.item.details.endDate > from.item.date) return null;
  const origin = placeOf(from.item, 'end');
  const target = entryPlace(to);
  if (origin.query === target.query && origin.placeId === target.placeId) return null;
  const go = (label, mode) => h('a', { href: directionsUrl(origin, target, mode), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${to.item.name}까지 ${label} 길찾기` }, label);
  return h('li', { class: 'leg' }, h('span', { 'aria-hidden': 'true' }, '길찾기'), go('도보', 'walking'), go('대중교통', 'transit'));
}

function openInList(id) {
  Object.assign(state, { selectedId: id, kind: 'all', date: 'all', query: '' });
  $('#query').value = '';
  setTab('list');
  const item = state.items.find((i) => i.id === id);
  if (item && item.lat !== null) showOnMap(item);
  document.querySelector(`#items [data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

/** 넓은 화면에서 핀을 누르면 보고 있던 왼쪽 창에서 그 항목을 펼친다. */
function openBeside(item) {
  if (state.tab !== 'plan') { openInList(item.id); return; }
  state.selectedId = item.id;
  showDay(item.date || 'none', false);
  if (item.lat !== null) showOnMap(item);
  document.querySelector(`#plan [data-id="${CSS.escape(item.id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

function showDay(day, clear = true) {
  state.day = day;
  if (clear) state.selectedId = null;
  render();
  $('#pane-plan').scrollTop = 0;
}

function stop(entry, date, current = false) {
  const { item, type, time } = entry;
  const done = entryDone(entry);
  const verb = item.kind === 'stay' ? ['체크인', '체크아웃'] : item.kind === 'move' ? ['출발', '도착'] : ['', ''];
  const note = item.kind === 'move' && type === 'start' && (item.details.from || item.details.to)
    ? `${item.details.from || '미정'}에서 ${item.details.to || '미정'}까지` : item.memo;
  const untimed = type === 'start' && !time;
  const open = item.id === state.selectedId;
  const shift = (delta) => attempt(async () => {
    const moved = moveUntimed(state.items, date, item.id, delta);
    if (moved.length) await change(() => store.putMany(moved));
  });
  return h('li', { class: `stop ${item.kind === 'move' ? 'ride' : 'visit'} ${done ? 'done' : ''} ${open ? 'open' : ''} ${current ? 'now' : ''}`, 'data-id': item.id }, badge(item),
    h('div', { class: 'plate' },
      h('div', { class: 'head' },
        h('button', { type: 'button', class: 'text', 'data-key': `stop-${item.id}-${type}`, 'aria-expanded': String(open), onclick: () => select(item.id) },
          h('span', { class: 'time' }, [current && '지금', time || '시간 미정', verb[type === 'end' ? 1 : 0], done && doneLabel(entry)].filter(Boolean).join(' ')),
          h('strong', {}, item.name), type === 'start' && isClosedOn(item, date) && h('span', { class: 'closed' }, `${weekdays([new Date(`${date}T00:00:00Z`).getUTCDay()])}은 쉬는 날`),
          note && !open && h('small', {}, note)),
        untimed && h('span', { class: 'shift' },
          h('button', { type: 'button', 'data-key': `up-${item.id}`, 'aria-label': `${item.name} 위로 옮기기`, onclick: () => shift(-1) }, '▲'),
          h('button', { type: 'button', 'data-key': `down-${item.id}`, 'aria-label': `${item.name} 아래로 옮기기`, onclick: () => shift(1) }, '▼'))),
      open && detail(item)));
}

function dayStrip(dates, undated, today) {
  const tab = (day, small, big, label) => h('button', { type: 'button', class: day === today ? 'is-today' : '', 'data-key': `day-${day}`, 'aria-pressed': String(state.day === day), 'aria-label': label, onclick: () => showDay(day) },
    h('small', {}, small), h('strong', {}, big));
  return h('div', { class: 'strip', role: 'group', 'aria-label': '날짜 고르기' },
    dates.map((d) => tab(d, d === today ? '오늘' : dayLabel(d).slice(-2, -1), String(Number(d.slice(8))), dayLabel(d))),
    undated.length ? tab('none', '못 정함', String(undated.length), `날짜를 못 정한 곳 ${undated.length}개`) : null);
}

/** 역 이름판. 오늘은 지금 하는 일정이나 다음 일정을, 다른 날은 날짜와 앞뒤 날을 보여준다. */
function sign(dates, entries, today, focus) {
  const date = state.day;
  const next = focus?.entry ?? null;
  const stay = stayFor(state.items, date);
  const cost = entries.reduce((sum, e) => sum + (e.type === 'start' ? e.item.cost ?? 0 : 0), 0);
  const facts = [stay && `숙박 ${stay.name}`, cost && `비용 ${yen(cost)}`].filter(Boolean).join(', ');
  if (next) {
    const at = entries.indexOf(next);
    const place = entryPlace(next);
    const side = (entry, label) => h('span', {}, entry && h('small', {}, label), entry && entry.item.name);
    return h('section', { class: 'sign', 'aria-label': '다음 일정' }, mascot(),
      h('p', { class: 'when' }, `${focus.current ? '지금 일정' : '다음 일정'} ${next.time || '시간 미정'}`),
      h('h2', {}, stopName(next)),
      japaneseNames(next.item).length > 0 ? h('p', { class: 'sub quiet' }, button(place.query, () => showJapanese(japaneseNames(next.item))))
        : place.query !== next.item.name && h('p', { class: 'sub' }, place.query),
      h('div', { class: 'band' }, side(entries[at - 1], '이전'), side(entries[at + 1], '그다음')),
      h('div', { class: 'actions' },
        linkOut('대중교통 길찾기', directionsUrl(null, place, 'transit'), 'btn main'),
        linkOut('도보', directionsUrl(null, place, 'walking')),
        (next.type === 'start' || next.item.kind === 'stay') && button(markLabel(next), () => markEntry(next), 'btn')),
      facts && h('p', { class: 'facts' }, facts));
  }
  const at = dates.indexOf(date);
  const jump = (day, label) => (day ? h('button', { type: 'button', 'data-key': label, onclick: () => showDay(day) }, h('small', {}, label), dayLabel(day)) : h('span', {}));
  // 오늘 일정을 마치면 그날 밤 묵을 숙소로 가는 길을 바로 연다.
  const home = date === today && stay && placeOf(stay, 'end');
  return h('section', { class: 'sign', 'aria-label': dayLabel(date) }, mascot(),
    h('p', { class: 'when' }, date === today ? (entries.length ? '오늘 일정을 마쳤습니다' : '오늘') : `${at + 1}일째`),
    h('h2', {}, dayLabel(date)),
    facts && h('p', { class: 'sub' }, facts),
    home && h('div', { class: 'actions' },
      linkOut('숙소로 대중교통 길찾기', directionsUrl(null, home, 'transit'), 'btn main'),
      linkOut('숙소로 도보', directionsUrl(null, home, 'walking'))),
    h('div', { class: 'band' }, jump(dates[at - 1], '전날'), jump(dates[at + 1], '다음 날')));
}

async function assignDate(item, date) {
  const patched = { ...item, date };
  const [problem] = validateItem(patched);
  if (problem) { toast(problem); render(); return; }
  if (await update(item, { date })) toast(isClosedOn(item, date) ? `'${item.name}'의 쉬는 날입니다. ${dayLabel(date)}에 넣었으니 확인하세요.` : `${dayLabel(date)} 일정에 넣었습니다.`, { label: '실행 취소', run: () => update(patched, { date: '' }) });
}

function undatedView(undated, dates) {
  return Object.entries(KINDS).map(([kind, { label }]) => {
    const group = undated.filter((i) => i.kind === kind);
    return group.length ? h('section', {}, h('h2', { class: 'group' }, `${label} ${group.length}`),
      h('ul', { class: 'items' }, group.map((item) => {
        const open = item.id === state.selectedId;
        return h('li', { 'data-id': item.id },
          h('div', { class: 'candidate' },
            h('button', { type: 'button', class: 'row', 'data-key': `pick-${item.id}`, 'aria-expanded': String(open), onclick: () => select(item.id) },
              badge(item), h('span', { class: 'text' }, h('strong', {}, item.name), item.memo && !open && h('small', {}, item.memo))),
            h('select', { 'aria-label': `${item.name} 날짜 정하기`, onchange: (e) => { if (e.target.value === 'other') { render(); edit(item); } else assignDate(item, e.target.value); } },
              h('option', { value: '', selected: true, disabled: true }, '날짜'),
              dates.map((d) => h('option', { value: d }, `${dayLabel(d)}${isClosedOn(item, d) ? ' 쉬는 날' : ''}`)), h('option', { value: 'other' }, '다른 날'))),
          open && detail(item));
      }))) : null;
  }).filter(Boolean);
}

const todoItems = () => state.items.filter((i) => i.todo)
  .sort((a, b) => a.todoDone - b.todoDone || (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99'));

function todoBar(todos) {
  const left = todos.filter((i) => !i.todoDone).length;
  return h('button', { type: 'button', class: 'todo-bar', 'data-key': 'todo', 'aria-pressed': String(state.day === 'todo'), onclick: () => showDay('todo') },
    h('strong', {}, '출발 전 할 일'), h('span', {}, left ? `${left}개 남음` : '모두 마침'));
}

function todoView(todos) {
  return h('ul', { class: 'items todos' }, todos.map((item) => {
    const open = item.id === state.selectedId;
    return h('li', { class: item.todoDone ? 'done' : '', 'data-id': item.id },
      h('div', { class: 'todo' },
        h('label', {}, h('input', { type: 'checkbox', checked: item.todoDone, 'data-key': `todo-${item.id}`, 'aria-label': `${item.todo} 완료`, onchange: (e) => update(item, { todoDone: e.target.checked }) })),
        h('button', { type: 'button', class: 'row', 'data-key': `todo-open-${item.id}`, 'aria-expanded': String(open), onclick: () => select(item.id) },
          h('span', { class: 'text' }, h('strong', {}, item.todo), h('small', {}, [item.name, item.date && dayLabel(item.date)].filter(Boolean).join(', '))))),
      open && detail(item));
  }));
}

function renderPlan() {
  const today = todayInJapan();
  const dates = planDates(state.items, state.trip);
  const undated = state.items.filter((i) => !i.date);
  const todos = todoItems();
  if (!dates.includes(state.day) && !(state.day === 'none' && undated.length) && !(state.day === 'todo' && todos.length)) {
    state.day = dates.includes(today) ? today : dates[0] ?? (undated.length ? 'none' : '');
  }
  const plan = $('#plan');
  const scrolled = plan.querySelector('.strip')?.scrollLeft ?? 0;
  const noDates = !dates.length && h('div', { class: 'empty' }, mascot(), h('p', {}, '여행 날짜를 정하면 날짜별 일정이 나타납니다.'), button('여행 날짜 정하기', () => { setTab('settings'); $('#trip-start').focus(); }, 'btn main'));
  let body = [];
  if (state.day === 'todo') {
    body = [todoView(todos)];
  } else if (state.day === 'none') {
    body = [h('p', { class: 'lead' }, '가고 싶지만 날짜를 못 정한 곳입니다. 날짜를 고르면 그날 일정에 들어갑니다.'), ...undatedView(undated, dates)];
  } else if (state.day) {
    const entries = dayEntries(state.items, state.day);
    const focus = state.day === today ? focusEntry(entries, timeInJapan()) : null;
    const stay = stayFor(state.items, state.day);
    const last = entries.at(-1);
    // 그날 마지막 일정에서 숙소로 돌아가는 길
    const home = stay && last && last.item.id !== stay.id ? leg(last, { item: stay, type: 'start' }) : null;
    body = [sign(dates, entries, today, focus),
      entries.length
        ? h('ol', { class: 'line' }, entries.flatMap((entry, i) => [i ? leg(entries[i - 1], entry) : null, stop(entry, state.day, focus?.current && focus.entry === entry)]), home)
        : h('p', { class: 'lead' }, '아직 일정이 없습니다.'),
      button(`${dayLabel(state.day)}에 추가`, () => edit({ date: state.day }), 'btn add-day')];
  }
  plan.replaceChildren(...[dates.length ? dayStrip(dates, undated, today) : null, todos.length ? todoBar(todos) : null, noDates, ...body].filter(Boolean));
  const strip = plan.querySelector('.strip');
  const active = strip?.querySelector('[aria-pressed=true]');
  if (strip) strip.scrollLeft = scrolled;
  if (active && (active.offsetLeft < strip.scrollLeft || active.offsetLeft + active.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = active.offsetLeft - 16;
}

// ---------- 지도와 검색 ----------

function mapNotice(message, action) {
  const box = $('#map-notice');
  box.hidden = !message;
  box.replaceChildren(...(message ? [h('p', {}, message), action && button(action.label, action.run, 'btn main')].filter(Boolean) : []));
}

function pin(item) {
  return h('span', { class: `pin ${item.id === state.selectedId ? 'selected' : ''} ${itemDone(item) ? 'done' : ''}`, 'data-kind': item.kind }, markOf(item));
}

function showOnMap({ lat, lng }) {
  const covered = wide.matches ? 0 : $('#card').offsetHeight || $('#pick').offsetHeight;
  map?.focus({ lat, lng }, covered);
}

const located = (items) => items.filter((i) => i.lat !== null);

function renderMap() {
  const card = $('#card');
  const item = state.items.find((i) => i.id === state.selectedId);
  card.hidden = !item || !$('#pick').hidden;
  const target = item && placeOf(item, item.kind === 'move' ? 'start' : 'end');
  const toggle = item && h('button', { type: 'button', class: 'btn', 'data-key': 'card', 'aria-expanded': String(state.cardOpen), onclick: () => { state.cardOpen = !state.cardOpen; render(); } }, state.cardOpen ? '간단히' : '자세히');
  card.replaceChildren(...(item ? [
    h('header', {}, badge(item), h('span', { class: 'text' }, h('strong', {}, item.name), h('small', {}, whenText(item) || '날짜 미정')), button('닫기', () => select(item.id), 'btn')),
    state.cardOpen ? detail(item) : null,
    h('div', { class: 'actions' }, !state.cardOpen && linkOut('대중교통 길찾기', directionsUrl(null, target, 'transit'), 'btn main'), toggle),
  ].filter(Boolean) : []));
  if (!map) return;
  const visible = visibleItems();
  map.show(located(visible).map((i) => ({
    position: { lat: i.lat, lng: i.lng }, title: i.name, content: pin(i), selected: i.id === state.selectedId,
    onClick: () => (wide.matches ? openBeside(i) : select(i.id)),
  })));
  const missing = visible.length - located(visible).length;
  $('#unlocated').textContent = missing ? `지도에 위치가 없는 항목 ${missing}개` : '';
}

function closePick() {
  $('#pick').hidden = true;
  $('#pick').replaceChildren();
  $('#suggestions').hidden = true;
  $('#search').value = '';
  state.linkTo = null;
  $('#linking').hidden = true;
}

function startLinking(item) {
  closePick();
  state.linkTo = item.id;
  state.selectedId = null;
  if (!wide.matches) setTab('map'); else render();
  $('#linking').hidden = false;
  $('#linking').replaceChildren(h('span', {}, `'${item.name}'에 연결할 장소를 고르세요.`), button('취소', () => { closePick(); render(); }, 'btn'));
  $('#search').value = item.address || item.name;
  $('#search').focus();
  suggest();
}

let searchTimer, searchCount = 0;

async function suggest() {
  const input = $('#search').value.trim();
  const box = $('#suggestions');
  const turn = ++searchCount;
  if (!input || !search) { box.hidden = true; return; }
  let content;
  try {
    const found = await search.suggest(input);
    content = found.length
      ? [h('ul', {}, found.map((s) => h('li', {}, h('button', { type: 'button', onclick: () => pick(s, input) }, h('strong', {}, s.main), h('small', {}, s.sub))))),
        h('p', { class: 'source', translate: 'no' }, 'Google Maps')]
      : [h('p', {}, '검색 결과가 없습니다. 일본어나 영어 이름으로도 찾아보세요.')];
  } catch (error) {
    console.error(error);
    content = [h('p', {}, explainGoogleError(error))];
  }
  if (turn !== searchCount) return;
  box.replaceChildren(...content);
  box.hidden = false;
}

async function pick(suggestion, typed) {
  searchCount += 1;
  $('#suggestions').hidden = true;
  let place;
  try { place = await search.pick(suggestion.prediction); } catch (error) { toast(explainGoogleError(error)); return; }
  const link = { placeId: place.placeId, placeMissing: false, lat: place.lat, lng: place.lng, coordAt: Date.now() };
  const target = state.items.find((i) => i.id === state.linkTo);
  const saved = state.items.find((i) => i.placeId === place.placeId);
  state.selectedId = null;
  $('#pick').replaceChildren(
    h('strong', {}, place.name), h('p', {}, place.address),
    h('p', { class: 'source', translate: 'no' }, 'Google Maps'),
    !target && saved ? h('p', { class: 'warn' }, `이미 '${saved.name}' 이름으로 저장한 곳입니다.`) : '',
    h('div', { class: 'actions' },
      target
        ? button('이 장소로 연결', async () => { state.live.delete(target.id); if (await update(target, link)) { closePick(); state.selectedId = target.id; render(); toast('연결했습니다.'); } }, 'btn main')
        : button('저장하기', () => edit({ name: typed, ...link }), 'btn main'),
      button('취소', () => { closePick(); render(); }, 'btn')));
  $('#pick').hidden = false;
  render();
  showOnMap(place);
}

async function refreshCoords() {
  for (const { id } of [...state.items]) {
    const item = state.items.find((i) => i.id === id);
    if (!item?.placeId || item.placeMissing || coordState(item) === 'fresh') continue;
    let patch;
    try {
      patch = { ...(await fetchLocation(item.placeId)), coordAt: Date.now() };
    } catch (error) {
      if (!isMissingPlace(error)) { console.error(error); return; }
      patch = { placeMissing: true };
    }
    const latest = state.items.find((i) => i.id === id);
    if (latest?.placeId === item.placeId) await change(() => store.put({ ...latest, ...patch }));
  }
}

async function startGoogle() {
  if (map || starting) return;
  $('#search').disabled = true;
  if (!state.apiKey) {
    mapNotice('구글 API 키를 넣으면 장소 검색과 통합 지도를 쓸 수 있습니다. 키가 없어도 목록, 일정, 길찾기는 쓸 수 있습니다.', { label: 'API 키 넣기', run: () => { setTab('settings'); $('#api-key').focus(); } });
    return;
  }
  if (!navigator.onLine) { mapNotice('인터넷에 연결되면 지도가 나타납니다. 목록과 일정은 지금도 볼 수 있습니다.'); return; }
  starting = true;
  mapNotice('지도를 불러오는 중입니다.');
  try {
    await loadGoogle(state.apiKey, () => {
      map = null;
      search = null;
      $('#search').disabled = true;
      mapNotice('구글이 API 키를 거절했습니다. 키, 결제 설정, 허용한 웹 주소, Maps JavaScript API 사용 여부를 확인하세요.', { label: '설정 확인', run: () => setTab('settings') });
      render();
    });
    map = await createMap($('#map'), state.mapId);
    search = createSearch();
    $('#search').disabled = false;
    mapNotice('');
    render();
    await refreshCoords();
    map?.fit(located(state.items).map((i) => ({ lat: i.lat, lng: i.lng })));
  } catch (error) {
    console.error(error);
    if (!map) mapNotice(error.message || '지도를 불러오지 못했습니다.', { label: '다시 시도', run: startGoogle });
  } finally {
    starting = false;
  }
}

function locate() {
  if (!map) return;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => map?.showHere({ lat: coords.latitude, lng: coords.longitude }, h('span', { class: 'here' })),
    () => toast('현재 위치를 확인하지 못했습니다. 브라우저의 위치 권한을 확인하세요.'),
    { enableHighAccuracy: true, timeout: 10000 });
}

// ---------- 설정 ----------

function fillSettings() {
  $('#trip-start').value = state.trip.start;
  $('#trip-end').value = state.trip.end;
  $('#api-key').value = state.apiKey;
  $('#map-id').value = state.mapId;
  $('#origin').textContent = `${location.origin}/*`;
}

async function saveTrip(event) {
  event.preventDefault();
  const trip = { start: $('#trip-start').value, end: $('#trip-end').value };
  if (trip.start && trip.end && trip.end < trip.start) { toast('돌아오는 날이 떠나는 날보다 빠릅니다.'); return; }
  if (await attempt(() => store.setSetting('trip', trip))) {
    state.trip = trip;
    otherTabs?.postMessage('changed');
    render();
    toast('여행 날짜를 저장했습니다.');
  }
}

async function saveKey(event) {
  event.preventDefault();
  const saved = await attempt(async () => {
    await store.setSetting('apiKey', $('#api-key').value.trim());
    await store.setSetting('mapId', $('#map-id').value.trim());
  });
  if (saved) location.reload(); // 구글 스크립트는 한 페이지에서 키를 바꿀 수 없다.
}

function downloadBackup() {
  const url = URL.createObjectURL(new Blob([makeBackup(state.items, state.trip)], { type: 'application/json' }));
  h('a', { href: url, download: `기타큐슈여행-${todayInJapan()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function readBackup(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const box = $('#restore');
  let backup;
  try { backup = parseBackup(await file.text()); } catch (error) { box.replaceChildren(h('p', { class: 'warn' }, error.message)); return; }
  const finish = async (items, trip) => {
    const done = await attempt(async () => {
      await change(() => store.replaceAll(items));
      await store.setSetting('trip', trip);
      state.trip = trip;
    }, '복원하지 못했습니다. 다시 시도하세요.');
    if (!done) return;
    box.replaceChildren();
    fillSettings();
    render();
    toast('백업을 복원했습니다.');
    if (map) refreshCoords();
  };
  const hasTrip = state.trip.start || state.trip.end;
  box.replaceChildren(
    h('p', {}, `백업 파일에 항목 ${backup.items.length}개가 있습니다. 지금 저장된 항목은 ${state.items.length}개입니다.`),
    h('div', { class: 'actions' },
      button('합치기', () => finish(mergeItems(state.items, backup.items), hasTrip ? state.trip : backup.trip), 'btn main'),
      button(`지금 있는 ${state.items.length}개를 지우고 바꾸기`, () => finish(backup.items, backup.trip), 'btn danger'),
      button('취소', () => box.replaceChildren(), 'btn')));
}

// ---------- 전체 ----------

/** 넓은 화면에서 왼쪽 창을 접으면 지도만 크게 보인다. */
function showSide(open) {
  document.body.dataset.side = open ? 'open' : 'hidden';
  $('#side').setAttribute('aria-expanded', String(open));
  $('#side').textContent = open ? '왼쪽 창 숨기기' : '왼쪽 창 보기';
}

function setTab(tab) {
  showSide(true);
  state.tab = wide.matches && tab === 'map' ? 'list' : tab;
  document.body.dataset.tab = state.tab;
  for (const b of document.querySelectorAll('nav [data-to]')) {
    if (b.dataset.to === state.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  render();
}

function renderHeader() {
  const { start, end } = state.trip;
  const left = start ? Math.round((Date.parse(start) - Date.parse(todayInJapan())) / 86400000) : null;
  const range = start ? dayLabel(start) + (end ? ` ~ ${dayLabel(end)}` : '') : '';
  $('#trip').textContent = !start ? '여행 날짜를 정해보세요' : left > 0 ? `${range}, ${left}일 남음` : end && todayInJapan() <= end ? `여행 ${1 - left}일째` : range;
  $('#offline').hidden = navigator.onLine;
}

function render() {
  const key = document.activeElement?.dataset?.key;
  renderHeader();
  renderFilters();
  renderList();
  renderPlan();
  renderMap();
  // 다시 그려도 키보드 위치를 잃지 않게 한다.
  if (key && document.activeElement === document.body) [...document.querySelectorAll(`[data-key="${CSS.escape(key)}"]`)].find((e) => e.offsetParent)?.focus({ preventScroll: true });
}

async function reload() {
  state.items = await store.all();
  state.trip = (await store.getSetting('trip')) ?? state.trip;
  render();
}

async function start() {
  try {
    store = await openStore();
    await reload();
    state.apiKey = (await store.getSetting('apiKey')) ?? '';
    state.mapId = (await store.getSetting('mapId')) ?? '';
  } catch (error) {
    console.error(error);
    $('#fatal').hidden = false;
    return;
  }
  const expired = state.items.filter((i) => dropExpired(i) !== i);
  if (expired.length) await attempt(() => change(() => store.putMany(expired.map((i) => dropExpired(i)))));

  document.querySelectorAll('nav [data-to]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.to)));
  $('#side').addEventListener('click', () => showSide(document.body.dataset.side === 'hidden'));
  $('#add').addEventListener('click', () => edit(state.tab === 'plan' && /^\d/.test(state.day) ? { date: state.day } : {}));
  $('#query').addEventListener('input', (e) => { state.query = e.target.value; renderList(); });
  $('#search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(suggest, 350); });
  $('#search').addEventListener('keydown', (e) => { if (e.key === 'Escape') { searchCount += 1; $('#suggestions').hidden = true; } });
  $('#locate').addEventListener('click', locate);
  $('#trip-form').addEventListener('submit', saveTrip);
  $('#key-form').addEventListener('submit', saveKey);
  $('#backup').addEventListener('click', downloadBackup);
  $('#backup-file').addEventListener('change', readBackup);
  wide.addEventListener('change', () => setTab(state.tab));
  addEventListener('online', () => { renderHeader(); startGoogle(); });
  addEventListener('offline', () => { renderHeader(); if (!map) startGoogle(); });
  otherTabs?.addEventListener('message', reload);

  fillSettings();
  setTab(state.items.length || state.trip.start ? 'plan' : 'list');
  // 여행 중에는 시간이 지나면 다음 일정을 바꾼다.
  let shown = clockKey();
  const tick = () => { if (!document.hidden && clockKey() !== shown) { shown = clockKey(); render(); } };
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', tick);
  navigator.storage?.persist?.();
  navigator.serviceWorker?.register('sw.js').catch(console.error);
  startGoogle();
}

start();
