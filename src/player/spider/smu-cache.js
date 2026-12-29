// The SMU rig cache and budget policy (fv-07) — FuserVerse layer.
//
// 100 playable figures, each a loaded Collada scene with its textures, its
// retarget state and a mixer: the game cannot hold them all. The foundation's
// own budget governor (src/crowd/budget.js) measures frames and steps down;
// a figure cache's budget is bytes and rigs, so this module keeps the same
// honesty in a shape a cache can keep:
//   - a figure enters through acquire(key, factory): one in-flight build per
//     key (double-acquire shares the promise), the built entry recorded with
//     the byte cost the CALLER reports (geometry + texture estimate — the
//     caller measured it, this module does not guess);
//   - release(key) drops the pin; an unpinned figure is evicted when the
//     cache exceeds maxBytes or maxRigs, least-recently-used first;
//   - eviction calls the caller's disposer and counts what it freed (the
//     disposer returns the count — explicit, never guessed);
//   - a pinned figure is never evicted; exceeding the budget with everything
//     pinned is reported in stats() as `overBudget` — the honest state, not
//     a silent shrink;
//   - every transition lands in a bounded event ring (the fuser layer's
//     convention): acquire, ready, pin, release, evict, dispose-error.
export function createRigCache({ maxRigs = 3, maxBytes = 320 * 1048576, dispose } = {}) {
  const entries = new Map(); // key → { entry, bytes, pinned, lastUse, building? }
  const loading = new Map(); // key → in-flight factory promise
  const events = [];
  let disposedTotal = 0;
  const event = (kind, detail = {}) => {
    events.push({ t: Date.now() / 1000, kind, ...detail });
    if (events.length > 200) events.shift();
  };

  function overBudget() {
    let bytes = 0, rigs = 0;
    for (const e of entries.values()) { bytes += e.bytes; rigs++; }
    return { bytes, rigs, overBytes: bytes > maxBytes, overRigs: rigs > maxRigs, over: bytes > maxBytes || rigs > maxRigs };
  }

  function evict() {
    let freed = 0, evicted = 0;
    for (;;) {
      const state = overBudget();
      if (!state.over) break;
      // unpinned, least-recently-used first; a fully pinned cache stays over
      // budget and reports it (stats().overBudget) — never a silent shrink
      const candidates = [...entries.entries()]
        .filter(([, e]) => !e.pinned && !e.building)
        .sort((a, b) => a[1].lastUse - b[1].lastUse);
      if (!candidates.length) break;
      const [key, e] = candidates[0];
      let n = 0;
      try {
        n = dispose ? (dispose(e.entry, key) ?? 0) : 0;
      } catch (err) {
        event('dispose-error', { key, error: String(err?.message ?? err) });
      }
      entries.delete(key);
      freed += n;
      evicted++;
      event('evict', { key, freed: n });
    }
    disposedTotal += freed;
    return { freed, evicted };
  }

  async function acquire(key, factory) {
    const have = entries.get(key);
    if (have && !have.building) {
      have.pinned = true;
      have.lastUse = Date.now() / 1000;
      event('pin', { key, cached: true });
      return have.entry;
    }
    if (loading.has(key)) {
      const entry = await loading.get(key);
      const e = entries.get(key);
      if (e) e.pinned = true;
      event('pin', { key, shared: true });
      return entry;
    }
    const p = (async () => {
      const entry = await factory();
      if (typeof entry?.bytes !== 'number') throw new Error('rig factory must return { entry, bytes } — the cost is the caller\u2019s measurement');
      entries.set(key, { entry: entry.entry, bytes: entry.bytes, pinned: true, lastUse: Date.now() / 1000 });
      event('ready', { key, bytes: entry.bytes });
      evict();
      return entry.entry;
    })().finally(() => loading.delete(key));
    loading.set(key, p);
    return p;
  }

  function release(key) {
    const e = entries.get(key);
    if (!e) return false;
    e.pinned = false;
    event('release', { key });
    evict();
    return true;
  }

  function disposeAll() {
    let freed = 0;
    for (const [key, e] of entries) {
      try { freed += dispose ? (dispose(e.entry, key) ?? 0) : 0; } catch (err) { event('dispose-error', { key, error: String(err?.message ?? err) }); }
    }
    disposedTotal += freed;
    const n = entries.size;
    entries.clear();
    loading.clear();
    event('dispose-all', { freed, rigs: n });
    return { freed, rigs: n };
  }

  const stats = () => {
    const state = overBudget();
    return { ...state, loading: loading.size, disposedTotal, overBudget: state.over && state.rigs > 0 };
  };

  return { acquire, release, stats, disposeAll, events: () => [...events] };
}
