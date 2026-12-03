// Settings, saved properties and recent searches, kept in localStorage only.

const KEY = 'slpf.v1.';

function read(name, fallback) {
  try {
    const v = localStorage.getItem(KEY + name);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(name, value) {
  try {
    localStorage.setItem(KEY + name, JSON.stringify(value));
  } catch {
    // Private browsing or a full quota: the site still works, it just forgets.
  }
}

export const settings = {
  get: (name, fallback) => read('set.' + name, fallback),
  set: (name, value) => write('set.' + name, value),
};

export const saved = {
  all: () => read('saved', []),
  has: (key) => read('saved', []).some((s) => s.key === key),
  add(item) {
    const list = read('saved', []).filter((s) => s.key !== item.key);
    list.unshift({ ...item, savedAt: Date.now() });
    write('saved', list.slice(0, 200));
  },
  remove(key) { write('saved', read('saved', []).filter((s) => s.key !== key)); },
  clear() { write('saved', []); },
};

export const recent = {
  all: () => read('recent', []),
  add(text) {
    const q = String(text).trim();
    if (!q) return;
    const list = read('recent', []).filter((r) => r.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    write('recent', list.slice(0, 8));
  },
  clear() { write('recent', []); },
};
