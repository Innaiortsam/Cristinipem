// Ore per cantiere: quante ne restano, quante ce ne sono questa settimana e se basteranno.
const Ore = ((A, Q, R, B) => ({
  AVVISO: 80,
  lunedi: d => { const g = new Date(d + 'T00:00:00Z').getUTCDay() || 7; return A.piuGiorni(d, 1 - g); },
  settimana: lun => Array.from({ length: 7 }, (_, i) => A.piuGiorni(lun, i)),
  // Otto ore per ogni giorno feriale di chi è in squadra e non è assente. Chi è in due squadre si divide.
  disponibili(cantiere, lun, squadre, assenze) {
    let ore = 0; const persone = new Set();
    Ore.settimana(lun).filter(R.feriale).forEach(g => {
      const dove = new Map(); squadre.filter(s => !s.annullata).forEach(s => new Set(Q.presenti(s, g).map(p => Q.nome(p.nome))).forEach(n => dove.set(n, [...(dove.get(n) || []), s.cantiere])));
      dove.forEach((cc, n) => { const qui = cc.filter(c => c === cantiere).length; if (!qui || Q.assenza(n, { dal: g, al: g }, assenze)) return; ore += 8 * qui / cc.length; persone.add(n); });
    });
    return { ore: A.cent(ore), persone: persone.size };
  },
  // Una riga per cantiere: ore fatte, ore che restano, ritmo e previsione.
  situazione({ cantiere, piano, rapporti, quote, squadre, assenze, costo, lun, oggi }) {
    const mie = rapporti.filter(r => r.cantiere === cantiere), somma = f => A.cent(mie.filter(f).reduce((t, r) => t + ((quote.get(r) || {}).ore || 0), 0)), dom = A.piuGiorni(lun, 6), prima = Number(piano?.ore_prima || 0);
    const fatte = A.cent(prima + somma(() => true)), media = A.cent(somma(r => r.data > A.piuGiorni(oggi, -28) && r.data <= oggi) / 4), sett = Ore.disponibili(cantiere, lun, squadre, assenze), x = { cantiere, piano, fatte, media, settimana: { ...sett, fatte: somma(r => r.data >= lun && r.data <= dom) }, costo: A.cent(costo || 0), avvisi: [] };
    if (!piano) return { ...x, esito: 'Da impostare' };
    const previste = Number(piano.ore_previste), av = Number(piano.avanzamento || 0), alGiorno = piano.avanzamento_il, base = av && alGiorno ? prima + somma(r => r.data <= alGiorno) : fatte;
    // Con l'avanzamento: ore fatte diviso lavoro fatto. Senza: il ritmo delle ultime 4 settimane fino alla data di fine.
    const stima = av >= 100 ? fatte : av > 0 && base > 0 ? Math.max(fatte, A.cent(base / av * 100)) : piano.fine_prevista && media ? A.cent(fatte + media * Math.max(0, Math.round((Date.parse(piano.fine_prevista) - Date.parse(oggi)) / 864e5)) / 7) : null;
    const restano = A.cent(previste - fatte), uso = Math.round(fatte / previste * 100), manca = stima == null ? 0 : Math.max(0, A.cent(stima - previste)), cp = Number(piano.costo_previsto || 0), usoCosto = cp ? Math.round(x.costo / cp * 100) : null;
    if (restano < 0) x.avvisi.push(['b-err', `Ore superate di ${Math.round(-restano)} h`]);
    else if (manca > 0) x.avvisi.push(['b-err', `Le ore non bastano: ne mancano circa ${Math.round(manca)}`]);
    else if (uso >= Ore.AVVISO && av < 100) x.avvisi.push(['b-warn', `Usato il ${uso}% delle ore`]);
    if (restano >= 0 && sett.ore > restano + x.settimana.fatte) x.avvisi.push(['b-warn', 'Questa settimana ci sono più ore di quelle che restano']);
    if (usoCosto > 100) x.avvisi.push(['b-err', `Costo del personale superato: ${usoCosto}%`]); else if (usoCosto >= Ore.AVVISO) x.avvisi.push(['b-warn', `Usato il ${usoCosto}% del costo del personale`]);
    if (piano.fine_prevista && piano.fine_prevista < oggi && av < 100) x.avvisi.push(['b-err', 'La data di fine è passata']);
    return { ...x, previste, restano, uso, stima, manca, usoCosto, settimane: media && restano > 0 ? Math.round(restano / media * 10) / 10 : null, esito: restano < 0 ? 'Superate' : manca > 0 ? 'Non bastano' : stima == null ? 'Senza previsione' : 'Bastano' };
  }
}))(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./squadre.js'), (require('./regole.js'), globalThis.Regole), require('./bilancio.js')] : [Acq, Sq, Regole, Bil]));
if (typeof module !== 'undefined') module.exports = Ore;
else window.OreUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K, h = n => Math.round(n).toLocaleString('it-IT') + ' h', COL = { Bastano: 'b-ok', 'Non bastano': 'b-err', Superate: 'b-err', 'Senza previsione': 'b-gray', 'Da impostare': 'b-warn' };
  const piani = () => Acq.unisci(K.dati().piani, K.coda(), 'piano_ore').filter(p => !p.annullata), eUfficio = c => Bil.dove(c) === Bil.UFFICIO;
  const lunedi = () => Ore.lunedi($('oreGiorno').value || oggi());
  function tutti() {
    const pp = piani(), squadre = Sq.unisci(K.dati().squadre, K.coda(), Acq.unisci), rapporti = DB_DATA.rapporti, quote = Regole.quote(rapporti), costi = {}, limite = Acq.piuGiorni(oggi(), -45), o = oggi(), lun = lunedi();
    Bil.personale(rapporti, getDipendenteRates, DB_DATA.percFestivo ?? 50, '').forEach(c => { costi[c.dove] = (costi[c.dove] || 0) + c.importo; });
    const nomi = new Set([...pp.map(p => p.cantiere), ...squadre.filter(s => !s.al || s.al >= o).map(s => s.cantiere), ...rapporti.filter(r => r.data > limite && r.cantiere && Regole.ore(r) > 0).map(r => r.cantiere)].filter(c => !eUfficio(c)));
    const peso = x => x.avvisi.some(a => a[0] === 'b-err') ? 0 : x.avvisi.length ? 1 : x.piano ? 2 : 3;
    return [...nomi].map(c => Ore.situazione({ cantiere: c, piano: pp.find(p => p.cantiere === c), rapporti, quote, squadre, assenze: DB_DATA.assenze || [], costo: costi[c], lun, oggi: o })).sort((a, b) => peso(a) - peso(b) || a.cantiere.localeCompare(b.cantiere));
  }
  function render() {
    const b = $('oreBadge'); if (!puo('ore')) { $('oreLista').innerHTML = $('dashOre').innerHTML = ''; b.style.display = 'none'; return; }
    const tt = tutti(), gravi = tt.filter(x => x.avvisi.length); b.textContent = gravi.length; b.style.display = gravi.length ? '' : 'none';
    $('dashOre').innerHTML = gravi.length ? `<div class="card"><div class="card-head"><h3>⚠️ Cantieri da controllare</h3><button class="btn btn-outline btn-xs no-print" onclick="document.getElementById('nav-ore').click()">Apri le ore</button></div><div class="card-body">${gravi.map(x => `<div class="bil-voce"><strong>${attr(x.cantiere)}</strong><span style="text-align:right">${badges(x)}</span></div>`).join('')}</div></div>` : '';
    if (CURRENT_TAB !== 'ore') return;
    const s = $('oreCant'), v = s.value, lun = lunedi(); s.innerHTML = '<option value="">Tutti i cantieri</option>' + tt.map(x => x.cantiere).sort().map(c => `<option>${attr(c)}</option>`).join(''); s.value = v; if (s.selectedIndex < 0) s.value = '';
    $('oreSett').textContent = `Settimana dal ${formatDateIT(lun)} al ${formatDateIT(Acq.piuGiorni(lun, 6))}`;
    $('oreLista').innerHTML = `<div class="sq-griglia">${tt.filter(x => !s.value || x.cantiere === s.value).map(scheda).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Nessun cantiere con ore o squadre.</div>'}</div>`;
  }
  const badges = x => x.avvisi.map(([c, t]) => `<span class="badge ${c}" style="white-space:normal">${attr(t)}</span>`).join(' ');
  function scheda(x) {
    const p = x.piano, riga = (a, b) => `<div class="bil-voce" style="padding:3px 0"><span>${a}</span><strong>${b}</strong></div>`, w = x.settimana;
    return `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(x.cantiere)}</strong>${p ? K.segno(p) : ''}<div>${p?.fine_prevista ? 'fine prevista ' + formatDateIT(p.fine_prevista) : ''}</div></div><span class="badge ${COL[x.esito]}">${x.esito}</span></div>
      <div class="all-tot"><div><span>Disponibili in settimana</span><strong>${h(w.ore)}</strong><div style="font-size:11.5px;color:var(--muted)">${w.persone} ${w.persone === 1 ? 'persona' : 'persone'} · già fatte ${h(w.fatte)}</div></div><div><span>${p ? 'Restano in tutto' : 'Fatte in tutto'}</span><strong style="color:${x.restano < 0 ? 'var(--err)' : 'inherit'}">${h(p ? x.restano : x.fatte)}</strong>${p ? `<div style="font-size:11.5px;color:var(--muted)">fatte ${h(x.fatte)} su ${h(x.previste)}</div>` : ''}</div></div>
      ${p ? `<div class="bil-barra" style="margin:0" role="img" aria-label="Usato ${x.uso}% delle ore"><div style="width:${Math.min(100, x.uso)}%;background:${x.uso > 100 ? 'var(--err)' : x.uso >= Ore.AVVISO ? 'var(--warn)' : 'var(--ok)'}"></div></div><div>${riga('Ore usate', x.uso + '%')}${riga('Lavoro fatto', p.avanzamento != null ? nIn(Number(p.avanzamento)) + '%' + (p.avanzamento_il ? ' <small style="font-weight:500;color:var(--muted)">al ' + formatDateIT(p.avanzamento_il) + '</small>' : '') : 'da scrivere')}${riga('Previsione alla fine', x.stima == null ? 'manca il lavoro fatto o la data di fine' : h(x.stima))}${riga('Ritmo delle ultime 4 settimane', h(x.media) + ' a settimana')}${x.settimane != null ? riga('A questo ritmo le ore finiscono tra', x.settimane.toLocaleString('it-IT') + (x.settimane === 1 ? ' settimana' : ' settimane')) : ''}${p.costo_previsto ? riga('Costo del personale', `${formatEuroIT(x.costo)} su ${formatEuroIT(p.costo_previsto)}`) : ''}</div>` : '<div class="sq-note">Scrivi le ore previste per vedere quante ne restano e se bastano.</div>'}
      ${x.avvisi.length ? `<div>${badges(x)}</div>` : ''}${p?.note ? `<div class="sq-note">${attr(p.note)}</div>` : ''}<div class="acq-az"><button class="btn btn-ok btn-xs" data-c="${attr(x.cantiere)}" onclick="OreUI.piano(this.dataset.c)">${p ? 'Aggiorna' : 'Scrivi le ore previste'}</button></div></div>`;
  }
  function piano(c) {
    const p = piani().find(x => x.cantiere === c) || { uid: crypto.randomUUID(), versione: 0, cantiere: c, ore_prima: 0 };
    K.modulo({ tipo: 'piano_ore', x: p, leggi }, 'Ore previste · ' + c, `<div class="form-grid">${campo('oPrev', 'Ore previste in tutto *', nIn(p.ore_previste), 'inputmode="decimal"')}${campo('oPrima', 'Ore già fatte prima dell\'app', nIn(p.ore_prima), 'inputmode="decimal"')}${campo('oFine', 'Fine prevista dei lavori', p.fine_prevista, 'type="date"')}${campo('oAv', 'Lavoro fatto fino a oggi %', nIn(p.avanzamento), 'inputmode="decimal" placeholder="Es. 40"')}${campo('oCosto', 'Costo previsto del personale €', nIn(p.costo_previsto), 'inputmode="decimal" placeholder="Facoltativo"')}</div><div class="acq-ddt">La previsione confronta il lavoro fatto con le ore usate. Esempio: 40% del lavoro con 500 ore vuol dire circa 1.250 ore alla fine. Aggiorna la percentuale ogni settimana.</div>${campo('oNote', 'Note', p.note)}`);
  }
  function leggi(M) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, n = id => Acq.num(v(id)), av = n('oAv'), x = M.x;
    const d = { uid: x.uid, versione: x.versione, cantiere: x.cantiere, ore_previste: n('oPrev'), ore_prima: n('oPrima') ?? 0, fine_prevista: v('oFine'), avanzamento: av, avanzamento_il: av == null ? '' : x.avanzamento != null && Number(x.avanzamento) === av ? x.avanzamento_il : oggi(), costo_previsto: n('oCosto'), note: v('oNote') };
    if (!(d.ore_previste > 0)) return no('Scrivi le ore previste.'); if (!(d.ore_prima >= 0)) return no('Ore già fatte non valide.'); if (av != null && !(av >= 0 && av <= 100)) return no('Il lavoro fatto va da 0 a 100%.'); if (d.costo_previsto != null && !(d.costo_previsto > 0)) return no('Costo previsto non valido.');
    return d;
  }
  return { render, piano, sposta(n) { $('oreGiorno').value = n ? Acq.piuGiorni(lunedi(), 7 * n) : oggi(); render(); } };
})();
