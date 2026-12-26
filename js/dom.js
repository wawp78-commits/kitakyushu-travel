export const $ = (selector) => document.querySelector(selector);

/** 글자는 모두 텍스트로 넣어 저장된 내용이 HTML로 실행되지 않게 한다. */
export function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}

export const button = (label, onclick, cls = '') => h('button', { type: 'button', class: cls, onclick }, label);

export const linkOut = (label, href, cls = 'btn') => h('a', { href, class: cls, target: '_blank', rel: 'noopener noreferrer' }, label);

export const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

export function dayLabel(date) {
  const day = new Date(`${date}T00:00:00Z`);
  return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일 (${WEEK[day.getUTCDay()]})`;
}

export const weekdays = (days) => days.map((day) => `${WEEK[day]}요일`).join(', ');

export const yen = (cost) => `${cost.toLocaleString('ko-KR')}엔`;

let timer;

export function toast(message, action) {
  const box = $('#toast');
  clearTimeout(timer);
  box.replaceChildren(h('span', {}, message), ...(action ? [button(action.label, () => { box.hidden = true; action.run(); })] : []));
  box.hidden = false;
  timer = setTimeout(() => { box.hidden = true; }, action ? 8000 : 5000);
}
