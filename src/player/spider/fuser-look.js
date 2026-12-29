// The default-off in-world activation switch (fv-52).
//
// The fuser layer (fuser-layer.js) is fully opt-in by design: without
// look.fuser the player is byte-for-byte the previous machine. This module is
// the switch that turns it on in the real game without any other wiring:
// the `?fuser` query flag on the page URL.
//
//   (no flag)              → null   — the layer never exists, zero new fetches
//   ?fuser                 → the production bank (assets/fuserverse-bank.glb)
//   ?fuser=1               → the production bank
//   ?fuser=0 | ?fuser=off  → null   — explicit off (overrides a caller default)
//   ?fuser=<url>           → that bank GLB (a custom or family-subset bank)
//
// The catalog and census ride with the bank (both committed, both derived
// from the canonical pipeline): the loader cross-checks them and hard-fails a
// mismatch, so a bank built from drifted data cannot load silently.
//
// The default bank is the fv-51 PER-FAMILY set (assets/banks/<family>.glb):
// each file is small enough for every host (Cloudflare's per-file static
// asset cap included), and a runtime fetches only the families a state needs
// — the fv-49 measurement's winning strategy. A family with no bank file
// (npc/additive hold no player-eligible clips) fails its fetch explicitly
// and is recorded — the state machine never requests one.
//
// Explicit config always wins: an existing look.fuser is never overwritten —
// this only supplies the default when nothing else did. The bank base URL is
// page-relative: any host that serves the repo tree serves the banks
// unchanged (the production Worker's asset set is fv-21/22 work, recorded in
// TASKS.md).
const FUSER_BANKS = 'assets/banks/'
const FUSER_CATALOG = 'assets/data.json'
const FUSER_CENSUS = 'assets/verify/fv47_census.json'

export function fuserAutoLook(search = (typeof location !== 'undefined' ? location.search : '')) {
  if (typeof search !== 'string' || !search) return null
  let params
  try { params = new URLSearchParams(search) } catch { return null }
  if (!params.has('fuser')) return null
  const v = params.get('fuser')
  if (v === '0' || v === 'off' || v === 'false') return null
  const bank = (v && v !== '1' && !/^\d+$/.test(v)) ? v : { bankBase: FUSER_BANKS }
  return { bank, catalog: FUSER_CATALOG, census: FUSER_CENSUS }
}
