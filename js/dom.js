// Small DOM helpers shared by the app modules.

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

/** replaceChildren that skips null/false and flattens arrays. */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

export function icon(id) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  return svg;
}

export function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const debounce = (fn, ms) => {
  let id;
  return (...args) => { clearTimeout(id); id = setTimeout(() => fn(...args), ms); };
};

/**
 * Copies text to the clipboard. The message is shown by the app's toast,
 * which listens for 'bheka:toast', so modules without a toast can copy too.
 */
export async function copyText(text, message = null) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { class: 'sr-only' }, text);
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  window.dispatchEvent(new CustomEvent('bheka:toast', { detail: message }));
}

/** Icon button that copies text, or what a function returns at the moment of the click. */
export function copyButton(text, ariaLabel, title) {
  return h('button', { type: 'button', class: 'copy-btn', 'aria-label': ariaLabel, title, onclick: () => copyText(typeof text === 'function' ? text() : text) }, icon('i-copy'));
}

/** Labelled chip that copies text (or a function's result) and shows a message. */
export function copyChip(label, text, message) {
  return h('button', { type: 'button', class: 'chip-btn', onclick: () => copyText(typeof text === 'function' ? text() : text, message) }, icon('i-copy'), label);
}
