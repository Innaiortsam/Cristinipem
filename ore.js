// Ore per cantiere: quante ne restano, quante ce ne sono questa settimana e se basteranno.
const Ore = ((A, Q, R, B) => ({
  AVVISO: 80,
  lunedi: d => { const g = new Date(d + 'T00:00:00Z').getUTCDay() || 7; return A.piuGiorni(d, 1 - g); },
  settimana: lun => Array.from({ length: 7 }, (_, i) => A.piuGiorni(lun, i)),
  // Otto ore per ogni giorno feriale di chi è in squadra e non è assente. Chi è in due squadre si divide.
  disponibili(cantiere, lun, squadre, assenze) {
    let ore = 0; const persone = new Set();
    const minuti = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), durata = s => (minuti(s.ora_al) - minuti(s.ora_dal)) / 60, visite = squadre.filter(s => !s.annullata && s.ora_dal && s.ora_al);
    Ore.settimana(lun).filter(R.feriale).forEach(g => {
      // Le ore di una visita di manutenzione si tolgono dal cantiere in cui la persona è in squadra.
      const fuori = new Map(); visite.filter(s => s.dal === g).forEach(s => s.persone.forEach(p => { const n = Q.nome(p.nome); fuori.set(n, (fuori.get(n) || 0) + durata(s)); if (s.cantiere === cantiere && !Q.assenza(n, { dal: g, al: g }, assenze)) { ore += durata(s); persone.add(n); } }));
      const dove = new Map(); squadre.filter(s => !s.annullata && !s.ora_dal).forEach(s => new Set(Q.presenti(s, g).map(p => Q.nome(p.nome))).forEach(n => dove.set(n, [...(dove.get(n) || []), s.cantiere])));
      dove.forEach((cc, n) => { const qui = cc.filter(c => c === cantiere).length; if (!qui || Q.assenza(n, { dal: g, al: g }, assenze)) return; ore += Math.max(0, 8 - (fuori.get(n) || 0)) * qui / cc.length; persone.add(n); });
    });
    return { ore: A.cent(ore), persone: persone.size };
  },
  // Una riga per cantiere: ore fatte, ore che restano, ritmo e previsione.
  situazione({ cantiere, piano, rapporti, quote, squadre, assenze, costo, lun, oggi }) {
    // Con le ore previste scritte, i lavori extra si contano a parte: non consumano le ore del contratto.
    const tutte = rapporti.filter(r => r.cantiere === cantiere), eExtra = r => A.chiave(r.settore || '') === 'extra', mie = piano ? tutte.filter(r => !eExtra(r)) : tutte, somma = f => A.cent(mie.filter(f).reduce((t, r) => t + ((quote.get(r) || {}).ore || 0), 0)), dom = A.piuGiorni(lun, 6), prima = Number(piano?.ore_prima || 0);
    const fatte = A.cent(prima + somma(() => true)), media = A.cent(somma(r => r.data > A.piuGiorni(oggi, -28) && r.data <= oggi) / 4), sett = Ore.disponibili(cantiere, lun, squadre, assenze), x = { cantiere, piano, fatte, media, settimana: { ...sett, fatte: somma(r => r.data >= lun && r.data <= dom) }, costo: A.cent(costo || 0), avvisi: [], extraOre: piano ? A.cent(tutte.filter(eExtra).reduce((t, r) => t + ((quote.get(r) || {}).ore || 0), 0)) : 0 };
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
  const lunedi = () => Ore.lunedi(oggi());
  let aperto = '', sett = '', tutte = false;
  function tutti() {
    const mm = CmpUI.computi(), pp = piani(), squadre = Sq.unisci(K.dati().squadre, K.coda(), Acq.unisci), rapporti = DB_DATA.rapporti, quote = Regole.quote(rapporti), costi = {}, limite = Acq.piuGiorni(oggi(), -45), o = oggi(), lun = lunedi();
    const pianoDi = c => pp.find(p => p.cantiere === c) || Cmp.piano(mm.filter(x => x.cantiere === c)), conPiano = {};
    Bil.personale(rapporti, getDipendenteRates, DB_DATA.percFestivo ?? 50, '').forEach(c => { if (Ext.eExtra(c.settore) && (conPiano[c.dove] ??= !!pianoDi(c.dove))) return; costi[c.dove] = (costi[c.dove] || 0) + c.importo; });
    const nomi = new Set([...pp.map(p => p.cantiere), ...mm.map(x => x.cantiere), ...squadre.filter(s => !s.al || s.al >= o).map(s => s.cantiere), ...rapporti.filter(r => r.data > limite && r.cantiere && Regole.ore(r) > 0).map(r => r.cantiere)].filter(c => !eUfficio(c)));
    const peso = x => x.avvisi.some(a => a[0] === 'b-err') ? 0 : x.avvisi.length ? 1 : x.piano ? 2 : 3;
    return [...nomi].map(c => Ore.situazione({ cantiere: c, piano: pianoDi(c), rapporti, quote, squadre, assenze: DB_DATA.assenze || [], costo: costi[c], lun, oggi: o })).sort((a, b) => peso(a) - peso(b) || a.cantiere.localeCompare(b.cantiere));
  }
  function render() {
    const b = $('oreBadge'); if (!puo('ore')) { $('oreLista').innerHTML = $('cmpLista').innerHTML = $('dashOre').innerHTML = $('rcComputi').innerHTML = ''; b.style.display = 'none'; return; }
    const tt = tutti(), gravi = tt.filter(x => x.avvisi.length), nb = gravi.length + CmpUI.controlli().length; b.textContent = nb; b.style.display = nb ? '' : 'none';
    $('dashOre').innerHTML = gravi.length ? `<div class="card"><div class="card-head"><h3>⚠️ Cantieri da controllare</h3><button class="btn btn-outline btn-xs no-print" onclick="document.getElementById('nav-ore').click()">Apri le ore</button></div><div class="card-body">${gravi.map(x => `<div class="bil-voce"><strong>${attr(x.cantiere)}</strong><span style="text-align:right">${badges(x)}</span></div>`).join('')}</div></div>` : '';
    if (CURRENT_TAB === 'dashboard') $('dashOre').innerHTML = CmpUI.daControllare() + $('dashOre').innerHTML + CmpUI.riassunto(CmpUI.tutti());
    if (CURRENT_TAB !== 'ore') return;
    const x = tt.find(y => y.cantiere === aperto); if (x) return dettaglio(x); aperto = '';
    $('oreLista').innerHTML = SalUI.promemoria() + PiaUI.visite(SqUI.tutte()) + CmpUI.daControllare() + `<div class="sq-griglia">${tt.map(y => scheda(y)).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Nessun cantiere con ore o squadre.</div>'}</div>`;
    $('cmpLista').innerHTML = '<div style="height:16px"></div>' + CmpUI.riassunto(CmpUI.tutti());
  }
  // Dentro un cantiere: il quadro, i computi con chi ci ha lavorato e le settimane.
  function dettaglio(x) {
    const s = CmpUI.tutti([x.cantiere])[0], c = attr(x.cantiere);
    $('oreLista').innerHTML = `<div class="bil-testa"><button class="btn btn-outline no-print" onclick="OreUI.apri('')">← Tutti i cantieri</button><h3>🏗️ ${c}</h3></div><div class="ore-det">${scheda(x, true)}<div>${settimane(x, s)}</div></div>`;
    $('cmpLista').innerHTML = OffUI.avanzamento(x.cantiere) + (s.righe.length ? CmpUI.scheda(s) + ExtUI.scheda(x.cantiere) : ExtUI.scheda(x.cantiere) + (OffUI.avanzamento(x.cantiere) ? '' : `<div class="card" style="padding:22px;color:var(--muted)">Ancora nessun computo in questo cantiere. Aggiungi le lavorazioni con le ore previste. <button class="btn btn-primary btn-xs no-print" data-c="${c}" onclick="CmpUI.apri('', this.dataset.c)">+ Nuovo computo</button></div>`));
  }
  function settimane(x, s) {
    const lun = lunedi(), ss = Cmp.settimane(s.lavoro), vedi = tutte ? ss : ss.slice(0, 8), nomi = new Map(s.righe.map(r => [r.c.uid, [r.c.codice, r.c.descrizione].filter(Boolean).join(' · ')])), nome = u => nomi.get(u) || 'Fuori dai computi', o1 = n => n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' h';
    return `<div class="card"><div class="card-head"><h3>📅 Settimana per settimana</h3></div><div class="table-wrap"><table><thead><tr><th>Settimana</th><th>Chi ha lavorato</th><th class="num">Ore</th><th></th></tr></thead><tbody>${vedi.map(w => `<tr style="cursor:pointer" onclick="OreUI.settimana('${w.lun}')"><td style="white-space:nowrap"><strong>${formatDateIT(w.lun)}</strong><div style="font-size:11.5px;color:var(--muted)">${w.lun === lun ? 'questa settimana' : 'al ' + formatDateIT(w.dom)}</div></td><td>${w.persone.map(p => attr(p.nome)).join(', ')}</td><td class="num"><strong>${o1(w.ore)}</strong></td><td><button class="btn btn-outline btn-xs no-print" aria-expanded="${sett === w.lun}">${sett === w.lun ? 'Chiudi' : 'Apri'}</button></td></tr>${sett !== w.lun ? '' : `<tr><td colspan="4" style="background:#F8FAFC"><strong>Chi ha fatto cosa</strong><table><thead><tr><th>Persona</th><th class="num">Giorni</th><th>Computo e ore</th><th class="num">Totale</th></tr></thead><tbody>${w.persone.map(p => `<tr><td><strong>${attr(p.nome)}</strong></td><td class="num">${p.giorni}</td><td>${Object.entries(p.computi).sort((a, b) => b[1] - a[1]).map(([u, n]) => `${attr(nome(u))}: <strong>${o1(n)}</strong>`).join('<br>')}${p.stimato ? '<div style="font-size:11.5px;color:var(--muted)">ore divise tra più computi: è una stima</div>' : ''}</td><td class="num">${o1(p.ore)}</td></tr>`).join('')}</tbody></table>
      <strong style="display:block;margin-top:14px">Giorno per giorno</strong><table><thead><tr><th>Data</th><th>Persona</th><th>Settore</th><th>Cosa ha scritto nel rapporto</th></tr></thead><tbody>${[...new Set(w.lavoro.map(l => l.r))].sort((a, b) => a.data.localeCompare(b.data) || a.dipendente.localeCompare(b.dipendente)).map(r => `<tr><td style="white-space:nowrap">${formatDateIT(r.data)}</td><td>${attr(r.dipendente)}</td><td>${attr(r.settore || '-')}</td><td>${attr(r.descrizione || '-')}</td></tr>`).join('')}</tbody></table></td></tr>`}`).join('') || '<tr><td colspan="4">Nessun rapporto in questo cantiere.</td></tr>'}</tbody></table></div>${ss.length > vedi.length ? `<div class="card-body no-print"><button class="btn btn-outline btn-xs" onclick="OreUI.tutte()">Mostra tutte le ${ss.length} settimane</button></div>` : ''}</div>`;
  }
  const badges = x => x.avvisi.map(([c, t]) => `<span class="badge ${c}" style="white-space:normal">${attr(t)}</span>`).join(' ');
  function scheda(x, dentro) {
    const p = x.piano, riga = (a, b) => `<div class="bil-voce" style="padding:3px 0"><span>${a}</span><strong>${b}</strong></div>`, w = x.settimana;
    return `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(x.cantiere)}</strong>${p ? K.segno(p) : ''}<div>${p?.fine_prevista ? 'fine prevista ' + formatDateIT(p.fine_prevista) : ''}</div></div><span class="badge ${COL[x.esito]}">${x.esito}</span></div>
      <div class="all-tot"><div><span>Disponibili questa settimana</span><strong>${h(w.ore)}</strong><div style="font-size:11.5px;color:var(--muted)">${w.persone} ${w.persone === 1 ? 'persona' : 'persone'} · già fatte ${h(w.fatte)}</div></div><div><span>${p ? 'Restano in tutto' : 'Fatte in tutto'}</span><strong style="color:${x.restano < 0 ? 'var(--err)' : 'inherit'}">${h(p ? x.restano : x.fatte)}</strong>${p ? `<div style="font-size:11.5px;color:var(--muted)">fatte ${h(x.fatte)} su ${h(x.previste)}${x.extraOre ? ` · più ${h(x.extraOre)} di extra` : ''}</div>` : ''}</div></div>
      ${p ? `<div class="bil-barra" style="margin:0" role="img" aria-label="Usato ${x.uso}% delle ore"><div style="width:${Math.min(100, x.uso)}%;background:${x.uso > 100 ? 'var(--err)' : x.uso >= Ore.AVVISO ? 'var(--warn)' : 'var(--ok)'}"></div></div><div>${p.daComputi ? '<div class="sq-note">Ore e avanzamento presi dai computi.</div>' : ''}${riga('Ore usate', x.uso + '%')}${riga('Lavoro fatto', p.avanzamento != null ? nIn(Number(p.avanzamento)) + '%' + (p.avanzamento_il ? ' <small style="font-weight:500;color:var(--muted)">al ' + formatDateIT(p.avanzamento_il) + '</small>' : '') : 'da scrivere')}${riga('Previsione alla fine', x.stima == null ? 'manca il lavoro fatto o la data di fine' : h(x.stima))}${riga('Ritmo delle ultime 4 settimane', h(x.media) + ' a settimana')}${x.settimane != null ? riga('A questo ritmo le ore finiscono tra', x.settimane.toLocaleString('it-IT') + (x.settimane === 1 ? ' settimana' : ' settimane')) : ''}${p.costo_previsto ? riga('Costo del personale', `${formatEuroIT(x.costo)} su ${formatEuroIT(p.costo_previsto)}`) : ''}</div>` : '<div class="sq-note">Scrivi le ore previste per vedere quante ne restano e se bastano.</div>'}
      ${x.avvisi.length ? `<div>${badges(x)}</div>` : ''}${p?.note ? `<div class="sq-note">${attr(p.note)}</div>` : ''}<div class="acq-az">${dentro ? '' : `<button class="btn btn-primary btn-xs" data-c="${attr(x.cantiere)}" onclick="OreUI.apri(this.dataset.c)">Apri il cantiere</button>`}<button class="btn btn-outline btn-xs" data-c="${attr(x.cantiere)}" onclick="OreUI.piano(this.dataset.c)">${p ? 'Aggiorna' : 'Scrivi le ore previste'}</button></div></div>`;
  }
  function piano(c) {
    const p = piani().find(x => x.cantiere === c) || { uid: crypto.randomUUID(), versione: 0, cantiere: c, ore_prima: 0, ore_previste: Cmp.piano(CmpUI.computi().filter(x => x.cantiere === c))?.ore_previste };
    K.modulo({ tipo: 'piano_ore', x: p, leggi }, 'Ore previste · ' + c, `<div class="form-grid">${campo('oPrev', 'Ore previste in tutto *', nIn(p.ore_previste), 'inputmode="decimal"')}${campo('oPrima', 'Ore già fatte prima dell\'app', nIn(p.ore_prima), 'inputmode="decimal"')}${campo('oFine', 'Fine prevista dei lavori', p.fine_prevista, 'type="date"')}${campo('oAv', 'Lavoro fatto fino a oggi %', nIn(p.avanzamento), 'inputmode="decimal" placeholder="Es. 40"')}${campo('oCosto', 'Costo previsto del personale €', nIn(p.costo_previsto), 'inputmode="decimal" placeholder="Facoltativo"')}</div><div class="acq-ddt">La previsione confronta il lavoro fatto con le ore usate. Esempio: 40% del lavoro con 500 ore vuol dire circa 1.250 ore alla fine. Aggiorna la percentuale ogni settimana.</div>${campo('oNote', 'Note', p.note)}`);
  }
  function leggi(M) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, n = id => Acq.num(v(id)), av = n('oAv'), x = M.x;
    const d = { uid: x.uid, versione: x.versione, cantiere: x.cantiere, ore_previste: n('oPrev'), ore_prima: n('oPrima') ?? 0, fine_prevista: v('oFine'), avanzamento: av, avanzamento_il: av == null ? '' : x.avanzamento != null && Number(x.avanzamento) === av ? x.avanzamento_il : oggi(), costo_previsto: n('oCosto'), note: v('oNote') };
    if (!(d.ore_previste > 0)) return no('Scrivi le ore previste.'); if (!(d.ore_prima >= 0)) return no('Ore già fatte non valide.'); if (av != null && !(av >= 0 && av <= 100)) return no('Il lavoro fatto va da 0 a 100%.'); if (d.costo_previsto != null && !(d.costo_previsto > 0)) return no('Costo previsto non valido.');
    return d;
  }
  // Computi del cantiere scelto dentro Riepilogo Cantiere.
  const riepilogo = c => { $('rcComputi').innerHTML = puo('ore') && c ? CmpUI.tutti([c]).map(x => CmpUI.scheda(x, true)).join('') : ''; };
  return { render, tutti, riepilogo, piano, vai(c) { $('nav-ore').click(); OreUI.apri(c); }, apri(c) { aperto = c; sett = ''; tutte = false; render(); window.scrollTo(0, 0); }, settimana(l) { sett = sett === l ? '' : l; render(); }, tutte() { tutte = true; render(); } };
})();
