// What to do when a third-party service stops answering. No DOM and no Leaflet, so it can be unit-tested.

/** The base maps to try, in order, when the chosen one stops loading. */
export const BASEMAP_FALLBACK = {
  streets: ['topo', 'imagery'],
  imagery: ['streets', 'topo'],
  topo: ['streets', 'imagery'],
};

/** The next base map to show for the user's choice `wanted`, skipping those that have failed; 'none' when all have. */
export function nextBasemap(wanted, failed = []) {
  for (const id of [wanted, ...(BASEMAP_FALLBACK[wanted] || [])]) if (!failed.includes(id)) return id;
  return 'none';
}

/**
 * Watches one tile layer. It has failed when `minErrors` tiles fail within `windowMs`
 * with none loading in between: a single missing tile at the edge of the world is not an outage.
 */
export function createTileWatch({ minErrors = 6, windowMs = 15000, now = () => Date.now() } = {}) {
  let errors = [];
  return {
    load() { errors = []; },
    /** Records a failed tile; true once the layer counts as down. */
    error() {
      const at = now();
      errors = errors.filter((e) => at - e < windowMs);
      errors.push(at);
      return errors.length >= minErrors;
    },
  };
}

/**
 * Remembers that a service failed, so the next requests skip it for `coolMs`
 * rather than each waiting for the time-out again.
 */
export function createBreaker({ coolMs = 5 * 60e3, now = () => Date.now() } = {}) {
  let until = 0;
  return {
    get open() { return now() < until; },
    fail() { until = now() + coolMs; },
    reset() { until = 0; },
  };
}

/** A signal that aborts when `signal` does or after `ms`, whichever comes first. */
export function withTimeout(signal, ms) {
  if (typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function') return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const stop = () => { clearTimeout(timer); ctl.abort(); };
  if (signal.aborted) stop();
  else signal.addEventListener('abort', stop, { once: true });
  return ctl.signal;
}
