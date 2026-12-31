// Lo stesso calendario del Riepilogo Cantiere per tutti i campi data e mese dell'ufficio.
// Il campo resta quello di prima (valore, salvataggio, scrittura a mano): cambia solo la finestra che si apre.
(function (g) {
  const p2 = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  const sposta = (ym, n) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(y, m - 1 + n, 1)).slice(0, 7); };
  // Caselle del mese, da lunedì: null = vuota.
  function giorni(ym) {
    const [y, m] = ym.split('-').map(Number), out = Array((new Date(y, m - 1, 1).getDay() + 6) % 7).fill(null);
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) out.push(`${ym}-${p2(d)}`);
    return out;
  }
  g.Calendario = { giorni, sposta };
  if (typeof document === 'undefined') return;

  const CON_RAPPORTI = ['fGiorno', 'fDal', 'fAl', 'corDal', 'corAl', 'corData', 'rdMese', 'pmMese', 'dashMese'];
  const MESI = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString('it-IT', { month: 'short' }));
  const titolo = ym => new Date(ym + '-01T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const campoCal = t => t instanceof HTMLInputElement && (t.type === 'date' || t.type === 'month') && !t.disabled && !t.readOnly ? t : null;
  let campo = null, box = null, ym = '', vistaMesi = false;

  function chiudi() { box?.remove(); box = campo = null; }
  function apri(c) {
    chiudi(); campo = c; vistaMesi = c.type === 'month';
    ym = (c.value || iso(new Date())).slice(0, 7);
    box = document.createElement('div'); box.className = 'cal-pop cal-campo'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Calendario');
    box.addEventListener('mousedown', e => { if (e.target.tagName !== 'SELECT') e.preventDefault(); });
    box.addEventListener('click', scegli); box.addEventListener('change', e => { e.stopPropagation(); ym = `${e.target.value}-${ym.slice(5)}`; disegna(); });
    // Dentro una finestra modale il calendario deve stare nella stessa finestra, altrimenti non si può toccare.
    (c.closest('dialog') || document.body).append(box);
    if (box.showPopover) { box.popover = 'manual'; box.showPopover(); }
    disegna();
  }
  function posiziona() {
    const r = campo.getBoundingClientRect(), h = box.offsetHeight, w = box.offsetWidth, sotto = r.bottom + 6;
    box.style.top = Math.max(8, sotto + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : Math.min(sotto, innerHeight - h - 8)) + 'px';
    box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  }
  function disegna() {
    const val = campo.value, anno = Number(ym.slice(0, 4)), oggi = iso(new Date()), mese = campo.type === 'month', n = mese ? 7 : 10;
    const dati = new Set(CON_RAPPORTI.includes(campo.id) && typeof DB_DATA !== 'undefined' ? DB_DATA.rapporti.map(r => String(r.data).slice(0, vistaMesi ? 7 : 10)) : []);
    const cella = (v, t) => `<button type="button" data-v="${v}" class="${dati.has(v) ? 'dati' : ''} ${v === val.slice(0, v.length) ? 'sel' : ''}">${t}</button>`;
    let centro, griglia;
    if (vistaMesi) {
      const da = Math.min(1940, anno), a = Math.max(new Date().getFullYear() + 15, anno);
      centro = `<select aria-label="Anno">${Array.from({ length: a - da + 1 }, (_, i) => a - i).map(y => `<option ${y === anno ? 'selected' : ''}>${y}</option>`).join('')}</select>`;
      griglia = `<div class="cal-grid cal-mesi">${MESI.map((t, i) => cella(`${ym.slice(0, 4)}-${p2(i + 1)}`, t)).join('')}</div>`;
    } else {
      centro = `<button type="button" class="cal-titolo" data-mesi="1" title="Cambia mese o anno">${titolo(ym)}</button>`;
      griglia = `<div class="cal-grid">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map(x => `<span>${x}</span>`).join('')}${giorni(ym).map(v => v ? cella(v, Number(v.slice(8))) : '<i></i>').join('')}</div>`;
    }
    const cosa = vistaMesi ? 'Anno' : 'Mese';
    box.innerHTML = `<div class="cal-head"><button type="button" class="btn btn-outline btn-xs" data-passo="-1" aria-label="${cosa} precedente">◀</button>${centro}<button type="button" class="btn btn-outline btn-xs" data-passo="1" aria-label="${cosa} successivo">▶</button></div>
      <button type="button" class="btn btn-primary" style="width:100%;margin-bottom:8px;" data-fine="${oggi.slice(0, n)}">${mese ? 'Questo mese' : 'Oggi'}</button>${griglia}${val && !campo.required ? '<button type="button" class="btn btn-outline btn-xs" style="width:100%;margin-top:8px;" data-fine="">Cancella</button>' : ''}`;
    posiziona();
  }
  function scrivi(v) {
    const c = campo; chiudi();
    if (c.value === v) return;
    c.value = v;
    c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function scegli(e) {
    e.stopPropagation();
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.passo) { ym = sposta(ym, Number(b.dataset.passo) * (vistaMesi ? 12 : 1)); return disegna(); }
    if (b.dataset.mesi) { vistaMesi = true; return disegna(); }
    if (b.dataset.fine !== undefined) return scrivi(b.dataset.fine);
    if (vistaMesi && campo.type === 'date') { ym = b.dataset.v; vistaMesi = false; return disegna(); }
    scrivi(b.dataset.v);
  }

  document.addEventListener('click', e => {
    if (box?.contains(e.target)) return;
    const c = campoCal(e.target);
    if (!c) return chiudi();
    e.preventDefault(); // niente calendario del browser
    if (c !== campo) apri(c);
  }, true);
  document.addEventListener('keydown', e => {
    if (box && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return chiudi(); }
    if (box && (e.key === 'Tab' || e.key === 'Enter')) return chiudi();
    const c = campoCal(e.target);
    if (c && (e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) { e.preventDefault(); apri(c); }
  }, true);
  document.addEventListener('input', e => { if (box && e.target === campo && campo.value) { ym = campo.value.slice(0, 7); disegna(); } });
  document.addEventListener('scroll', e => { if (box && !box.contains(e.target)) campo.isConnected ? posiziona() : chiudi(); }, true);
  addEventListener('resize', chiudi);
})(typeof window === 'undefined' ? globalThis : window);
