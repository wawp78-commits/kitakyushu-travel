import { KINDS, normalizeItem, safeUrl, validateItem } from './model.js';
import { $, WEEK, button, h } from './dom.js';

const LABELS = {
  stay: { date: '체크인 날짜', time: '체크인 시간', endDate: '체크아웃 날짜', endTime: '체크아웃 시간' },
  move: { date: '출발 날짜', time: '출발 시간', endDate: '도착 날짜', endTime: '도착 시간' },
  food: { date: '방문 날짜', time: '예약 시간' },
};

const EXTRA = {
  stay: [['booking', '예약번호']],
  food: [['menu', '먹고 싶은 메뉴']],
  move: [['mode', '교통수단', '비행기, 버스 등'], ['number', '편명 또는 노선'], ['from', '출발지'], ['to', '도착지'], ['seat', '좌석'], ['booking', '예약번호']],
};

/** 저장에 성공했을 때만 창을 닫는다. onSave가 오류를 던지면 입력 내용은 그대로 남는다. */
export function openForm(source, onSave) {
  const dialog = $('#editor');
  const draft = { kind: 'sight', name: '', ...source, details: { ...source.details } };
  const isNew = !source.updatedAt;
  let dirty = false;

  const field = (label, key, { detail, ...props } = {}) => {
    const target = detail ? draft.details : draft;
    const tag = props.rows ? 'textarea' : 'input';
    return h('label', { class: `field ${props.wide ? 'wide' : ''}` }, h('span', {}, label), h(tag, {
      name: key, type: tag === 'input' ? 'text' : null, autocomplete: 'off', ...props, wide: null, value: target[key] ?? '',
      oninput: (e) => { target[key] = e.target.value; dirty = true; },
    }));
  };

  const errors = h('div', { class: 'errors', role: 'alert' });
  const fields = h('div', { class: 'fields' });

  const closedDays = () => h('fieldset', { class: 'chips wide' }, h('legend', {}, '매주 쉬는 요일'),
    WEEK.map((label, day) => h('label', { class: 'chip' },
      h('input', { type: 'checkbox', checked: (draft.closed ?? []).includes(day), onchange: (e) => {
        draft.closed = (draft.closed ?? []).filter((d) => d !== day).concat(e.target.checked ? day : []);
        dirty = true;
      } }), label)));

  const renderFields = () => {
    const labels = LABELS[draft.kind] ?? {};
    fields.replaceChildren(
      field('내가 붙인 이름', 'name', { required: true, wide: true }),
      field(labels.date ?? '날짜', 'date', { type: 'date' }),
      field(labels.time ?? '시간', 'time', { type: 'time' }),
      ...(labels.endDate ? [field(labels.endDate, 'endDate', { type: 'date', detail: true }), field(labels.endTime, 'endTime', { type: 'time', detail: true })] : []),
      ...(EXTRA[draft.kind] ?? []).map(([key, label, placeholder]) => field(label, key, { detail: true, placeholder })),
      field('비용 (엔)', 'cost', { type: 'number', min: 0, step: 1, inputmode: 'numeric' }),
      field('주소 또는 지도 검색어', 'address', { wide: true, placeholder: draft.placeId ? '구글 장소와 연결됨' : '비워두면 이름으로 찾습니다' }),
      field('링크', 'link', { wide: true, inputmode: 'url', placeholder: '예약 페이지나 참고할 글' }),
      field('메모', 'memo', { rows: 3, wide: true }),
      field('늦으면 안 되는 시각', 'deadline', { type: 'time' }),
      field('무엇의 마감인가요', 'deadlineNote', { placeholder: '막차, 입장 마감 등' }),
      h('label', { class: 'switch wide' }, h('span', {}, '현금만 받는 곳'),
        h('input', { type: 'checkbox', role: 'switch', checked: draft.cashOnly === true, onchange: (e) => { draft.cashOnly = e.target.checked; dirty = true; } })),
      field('출발 전 할 일', 'todo', { wide: true, placeholder: '예약하기, 시간 확인하기 등' }),
      ...(draft.kind === 'stay' || draft.kind === 'move' ? [] : [closedDays()]),
    );
  };

  const kinds = h('fieldset', { class: 'chips' }, h('legend', {}, '종류'),
    Object.entries(KINDS).map(([id, kind]) => h('label', { class: 'chip', 'data-kind': id },
      h('input', { type: 'radio', name: 'kind', value: id, checked: id === draft.kind, onchange: () => { draft.kind = id; dirty = true; renderFields(); } }), kind.label)));

  // 확인 창을 막는 브라우저가 있어 화면 안에서 한 번 더 묻는다.
  let warned = false;
  const close = () => {
    if (dirty && !warned) {
      warned = true;
      errors.replaceChildren(h('p', {}, '입력한 내용이 저장되지 않았습니다. 그래도 닫으려면 닫기를 한 번 더 누르세요.'));
      return;
    }
    dialog.close();
  };

  const submit = h('button', { type: 'submit', class: 'btn main' }, '저장');
  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      const link = String(draft.link ?? '').trim();
      const cost = draft.cost === '' || draft.cost === null || draft.cost === undefined ? null : Number(draft.cost);
      const todoDone = draft.todoDone && String(draft.todo ?? '').trim() === source.todo;
      const item = normalizeItem({ ...draft, todoDone, cost, updatedAt: Date.now(), order: draft.order ?? Date.now() });
      const problems = !item ? ['이름을 입력하세요.'] : validateItem(item);
      if (link && !safeUrl(link)) problems.push('링크는 http 또는 https로 시작하는 주소만 쓸 수 있습니다.');
      errors.replaceChildren(...problems.map((p) => h('p', {}, p)));
      if (problems.length) { errors.scrollIntoView({ block: 'nearest' }); return; }
      submit.disabled = true;
      try {
        await onSave(item);
        dialog.close();
      } catch {
        errors.replaceChildren(h('p', {}, '저장하지 못했습니다. 기기의 저장 공간을 확인한 뒤 다시 저장하세요.'));
      } finally {
        submit.disabled = false;
      }
    },
  },
  h('header', {}, h('h2', { id: 'editor-title' }, isNew ? '새로 추가' : '수정'), button('닫기', close, 'btn')),
  h('div', { class: 'body' }, kinds, fields, h('p', { class: 'hint' }, '시간은 일본 현지 시각으로 입력하세요.'), errors),
  h('footer', {}, submit));

  renderFields();
  dialog.replaceChildren(form);
  dialog.oncancel = (event) => { event.preventDefault(); close(); };
  dialog.showModal();
  form.elements.name.focus();
}
