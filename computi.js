// Computi: ore previste per ogni lavorazione, ore usate, risparmio e guadagno extra a fine cantiere.
const Cmp = ((A, B) => ({
  /* Le ore arrivano dai rapporti: stesso cantiere e settore, tra l'inizio e la fine del computo.
     Se nello stesso giorno sono aperti più computi dello stesso settore, si dividono secondo le ore previste. */
  // Le ore del settore EXTRA vanno solo ai lavori extra, mai a un computo senza settore.
  aperti: (cc, r) => cc.filter(c => (c.extra ? A.chiave(r.settore || '') === 'extra' : c.settore ? A.chiave(c.settore) === A.chiave(r.settore || '') : A.chiave(r.settore || '') !== 'extra') && (!c.dal || r.data >= c.dal) && (!c.finito_il || r.data <= c.finito_il)),
  // Chi è assegnato a un computo conta solo lì. Chi non è assegnato conta nei computi senza nomi, se ce ne sono.
  scelti(cc, r) {
    const aa = Cmp.aperti(cc, r), n = A.chiave(r.dipendente || ''), suoi = aa.filter(c => (c.persone || []).some(p => A.chiave(p) === n)), liberi = aa.filter(c => !(c.persone || []).length);
    return suoi.length ? suoi : liberi.length ? liberi : aa;
  },
  // Ogni pezzo di lavoro: chi, quando, in quale computo e quante ore. «stimato» quando le ore sono divise tra più computi.
  lavoro({ cantiere, computi, rapporti, quote, costi, oggi }) {
    const cc = computi.filter(c => !c.annullata && !c.offerta_uid && c.cantiere === cantiere), l = []; // le voci importate dal cliente non hanno ore
    rapporti.filter(r => r.cantiere === cantiere && r.data <= oggi).forEach(r => {
      const ore = (quote.get(r) || {}).ore || 0, costo = costi?.get(r) || 0; if (!ore) return;
      const aa = Cmp.scelti(cc, r), pesi = aa.every(c => Number(c.ore_previste) > 0) ? aa.map(c => Number(c.ore_previste)) : aa.map(() => 1), tot = pesi.reduce((t, n) => t + n, 0), uno = { r, data: r.data, chi: r.dipendente, settore: r.settore };
      if (!aa.length) l.push({ ...uno, uid: null, ore, costo, stimato: false }); else aa.forEach((c, i) => { const q = pesi[i] / tot; l.push({ ...uno, uid: c.uid, ore: ore * q, costo: costo * q, stimato: aa.length > 1 }); });
    });
    return l;
  },
  persone(lavoro) {
    const m = new Map(); lavoro.forEach(x => { const k = A.chiave(x.chi || ''), p = m.get(k) || { nome: x.chi, ore: 0, giorni: new Set(), computi: {}, stimato: false }; p.ore += x.ore; p.giorni.add(x.data); p.computi[x.uid || ''] = (p.computi[x.uid || ''] || 0) + x.ore; p.stimato ||= x.stimato; m.set(k, p); });
    return [...m.values()].map(p => ({ ...p, ore: A.cent(p.ore), giorni: p.giorni.size })).sort((a, b) => b.ore - a.ore);
  },
  settimane(lavoro) {
    const m = {}; lavoro.forEach(x => { const g = new Date(x.data + 'T00:00:00Z').getUTCDay() || 7, lun = A.piuGiorni(x.data, 1 - g); (m[lun] ||= []).push(x); });
    return Object.entries(m).map(([lun, l]) => ({ lun, dom: A.piuGiorni(lun, 6), lavoro: l, ore: A.cent(l.reduce((t, x) => t + x.ore, 0)), persone: Cmp.persone(l), uids: [...new Set(l.map(x => x.uid || ''))] })).sort((a, b) => b.lun.localeCompare(a.lun));
  },
  // Controllo di fine lavoro: prima la Cristini, poi la commessa.
  vistoria: c => !c.finito_il ? '' : c.vistoria === 'Approvata' ? c.commessa_ok_il ? 'Accettata dalla commessa' : c.commessa_il ? 'Commessa avvisata' : 'Pronta per la commessa' : c.vistoria || 'Da controllare',
  situazione({ cantiere, computi, rapporti, quote, costi, altre = null, oggi }) {
    const ee = computi.filter(c => !c.annullata && c.cantiere === cantiere && c.extra), cc = computi.filter(c => !c.annullata && c.cantiere === cantiere && !c.extra && !c.offerta_uid), per = new Map([...cc, ...ee].map(c => [c.uid, { ore: 0, costo: 0, alGiorno: 0 }])), somma = f => A.cent(cc2.reduce((t, x) => t + (f(x) || 0), 0));
    let fuori = 0, oreTot = 0, costoTot = 0; const lavoro = Cmp.lavoro({ cantiere, computi, rapporti, quote, costi, oggi });
    lavoro.forEach(l => {
      oreTot += l.ore; costoTot += l.costo; if (!l.uid) { if (A.chiave(l.settore || '') !== 'extra') fuori += l.ore; return; } // le ore EXTRA hanno il loro avviso
      const x = per.get(l.uid), al = x.al ??= [...cc, ...ee].find(c => c.uid === l.uid).avanzamento_il || ''; x.ore += l.ore; x.costo += l.costo; if (!al || l.data <= al) x.alGiorno += l.ore;
    });
    const media = oreTot && costoTot ? costoTot / oreTot : null, cc2 = cc.map(c => {
      const x = per.get(c.uid), corretto = c.ore_usate != null && c.ore_usate !== '', previste = Number(c.ore_previste), usate = A.cent(corretto ? Number(c.ore_usate) : x.ore), av = Number(c.avanzamento || 0), finito = !!c.finito_il, base = corretto ? usate : x.alGiorno, costoOra = x.ore && x.costo ? x.costo / x.ore : media;
      const fine = finito ? usate : av > 0 && base > 0 ? Math.max(usate, A.cent(base / av * 100)) : null, ore = fine == null ? null : A.cent(previste - fine);
      return { c, chi: Cmp.persone(lavoro.filter(l => l.uid === c.uid)), vistoria: Cmp.vistoria(c), corretto, previste, usate, restano: A.cent(previste - usate), uso: Math.round(usate / previste * 100), fine, ore, euro: ore == null || costoOra == null ? null : A.cent(ore * costoOra), costoOra, finito, stato: finito ? 'Finito' : usate > previste ? 'Ore superate' : ore != null && ore < 0 ? 'Non bastano' : usate || av ? 'In corso' : 'Da iniziare' };
    });
    const chiuso = cc2.length > 0 && cc2.every(x => x.finito), spesePreviste = somma(x => Number(x.c.spese_previste || 0)), valore = cc2.length && cc2.every(x => x.c.valore) ? somma(x => Number(x.c.valore)) : null;
    // Le altre spese contano a cantiere finito, o subito se hanno già superato il previsto.
    const ottenuto = somma(x => x.finito && x.euro), atteso = somma(x => !x.finito && x.euro), spese = spesePreviste && altre != null && (chiuso || altre > spesePreviste) ? A.cent(spesePreviste - altre) : null, costoPrevisto = media == null ? null : A.cent(somma(x => x.previste) * media + spesePreviste);
    return { cantiere, lavoro, extraLavori: ee, righe: cc2, chiuso, finiti: cc2.filter(x => x.finito).length, fuori: A.cent(fuori), previste: somma(x => x.previste), usate: somma(x => x.usate), ottenutoOre: somma(x => x.finito && x.ore), attesoOre: somma(x => !x.finito && x.ore), ottenuto, atteso, possibile: somma(x => !x.finito && x.euro > 0 && x.euro), rischio: somma(x => !x.finito && x.euro < 0 && x.euro), senzaPrevisione: cc2.filter(x => x.ore == null).length, senzaCosto: media == null,
      spesePreviste, altre, risparmioSpese: spese, extra: A.cent(ottenuto + (spese || 0)), extraPrevisto: A.cent(ottenuto + atteso + (spese || 0)), valore, costoPrevisto, margine: valore == null || costoPrevisto == null ? null : A.cent(valore - costoPrevisto) };
  },
  // Se nessuno ha scritto le ore del cantiere, valgono quelle dei computi.
  piano(computi) {
    const cc = computi.filter(c => !c.annullata && !c.extra && !c.offerta_uid); if (!cc.length) return null;
    const ore = cc.reduce((t, c) => t + Number(c.ore_previste), 0), fatto = cc.reduce((t, c) => t + Number(c.ore_previste) * (c.finito_il ? 100 : Number(c.avanzamento || 0)), 0) / ore, date = cc.map(c => c.finito_il || c.avanzamento_il).filter(Boolean).sort();
    return { daComputi: true, ore_previste: A.cent(ore), ore_prima: 0, avanzamento: fatto ? Math.round(fatto * 10) / 10 : null, avanzamento_il: fatto ? date.at(-1) : null };
  },
  costiRapporti: personale => { const m = new Map(); personale.forEach(x => { if (x.rapporto) m.set(x.rapporto, (m.get(x.rapporto) || 0) + x.importo); }); return m; }
}))(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./bilancio.js')] : [Acq, Bil]));
if (typeof module !== 'undefined') module.exports = Cmp;
else window.CmpUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K, h = n => n == null ? '-' : n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' h';
  const COL = { Finito: 'b-ok', 'In corso': 'b-cyan', 'Da iniziare': 'b-gray', 'Non bastano': 'b-err', 'Ore superate': 'b-err' }, VCOL = { 'Da controllare': 'b-warn', 'Da ricontrollare': 'b-warn', 'Da sistemare': 'b-err', 'Pronta per la commessa': 'b-cyan', 'Commessa avvisata': 'b-cyan', 'Accettata dalla commessa': 'b-ok' }, picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '';
  const segnato = (n, testo) => n == null ? '-' : `<strong style="color:${n < 0 ? 'var(--err)' : n > 0 ? 'var(--ok)' : 'inherit'}">${testo}</strong>`, euro = n => segnato(n, formatEuroIT(n).replace('€ ', n > 0 ? '€ +' : '€ ')), diOre = n => segnato(n, (n > 0 ? '+' : '') + h(n));
  const computi = () => OffUI.conNetti(Off.conVoci(Acq.unisci(K.dati().computi, K.coda(), 'computo'), K.coda()).filter(c => !c.annullata)), cantieri = () => [...new Set(computi().map(c => c.cantiere))].sort();
  function tutti(soli) {
    const cc = computi(), nomi = soli || cantieri(); if (!nomi.length) return [];
    const rapporti = DB_DATA.rapporti, quote = Regole.quote(rapporti), costi = Cmp.costiRapporti(Bil.personale(rapporti, getDipendenteRates, DB_DATA.percFestivo ?? 50, '')), altre = puo('pagamenti') ? BilUI.altreSpese() : null;
    return nomi.map(cantiere => Cmp.situazione({ cantiere, computi: cc, rapporti, quote, costi, altre: altre && (altre[cantiere] || 0), oggi: oggi() }));
  }
  const nomeC = c => [c.codice, c.descrizione].filter(Boolean).join(' · '), chi = x => x.chi.map(p => `${attr(p.nome)} ${h(p.ore)}`).join(', ');
  function statoVistoria(x) {
    const c = x.c; if (!x.vistoria) return '-';
    return `<span class="badge ${VCOL[x.vistoria]}" style="white-space:normal">${x.vistoria}</span>${picc([c.vistoria_da && c.vistoria ? `${attr(c.vistoria_da)}, ${formatDateIT(c.vistoria_il)}` : '', c.vistoria === 'Da sistemare' ? attr(c.vistoria_note || '') : ''].filter(Boolean).join(' · '))}`;
  }
  // I controlli che aspettano qualcuno: per la Direzione quelli da fare, per la Produzione quelli da sistemare.
  function controlli() {
    const vuole = puo('sal') ? ['Da controllare', 'Da ricontrollare', 'Pronta per la commessa'] : ['Da sistemare'];
    return computi().map(c => ({ c, vistoria: Cmp.vistoria(c) })).filter(x => vuole.includes(x.vistoria));
  }
  function daControllare() {
    const l = controlli(); if (!l.length) return '';
    return `<div class="card"><div class="card-head"><h3>🔎 ${puo('sal') ? 'Vistorie da fare' : 'Lavori da sistemare dopo la vistoria'}</h3></div><div class="table-wrap"><table><thead><tr><th>Cantiere</th><th>Computo</th><th>Finito il</th><th>Vistoria</th><th></th></tr></thead><tbody>${l.map(x => `<tr><td><strong>${attr(x.c.cantiere)}</strong></td><td>${attr(nomeC(x.c))}${picc(x.c.responsabile ? 'Responsabile: ' + attr(x.c.responsabile) : '')}</td><td>${formatDateIT(x.c.finito_il)}</td><td>${statoVistoria(x)}</td><td><div class="acq-az">${tastiVistoria(x)}</div></td></tr>`).join('')}</tbody></table></div></div>`;
  }
  const tastiVistoria = x => !x.vistoria ? '' : puo('sal') ? `<button class="btn ${x.vistoria === 'Accettata dalla commessa' ? 'btn-outline' : 'btn-primary'} btn-xs" onclick="CmpUI.vistoria('${x.c.uid}')">Vistoria</button>` : x.vistoria === 'Da sistemare' ? `<button class="btn btn-ok btn-xs" onclick="CmpUI.sistemato('${x.c.uid}')">Sistemato</button>` : '';
  function scheda(s, leggere) {
    if (!s.righe.length) return ''; const v = puo('pagamenti'), soldi = puo('valori'), kpi = (a, b, c) => `<div><span>${a}</span><strong>${b}</strong>${picc(c)}</div>`;
    return `<div class="card"><div class="card-head"><h3>📐 Computi · ${attr(s.cantiere)}</h3>${leggere ? '' : `<button class="btn btn-ok btn-xs no-print" data-c="${attr(s.cantiere)}" onclick="CmpUI.apri('', this.dataset.c)">+ Computo</button>`}</div>
      <div class="card-body"><div class="cmp-tot">${kpi('Ore ancora disponibili', h(Acq.cent(s.previste - s.usate)), `usate ${h(s.usate)} su ${h(s.previste)}`)}${!soldi ? kpi('Ore risparmiate finora', diOre(s.ottenutoOre), `${s.finiti} finiti su ${s.righe.length}`) + '</div></div>' : `${kpi(s.ottenuto < 0 ? 'Speso in più finora' : 'Risparmiato finora', euro(s.ottenuto), `${s.finiti} finiti su ${s.righe.length} · ${h(s.ottenutoOre)}`)}${s.chiuso ? '' : kpi('Si può ancora risparmiare', euro(s.possibile), s.senzaPrevisione ? `${s.senzaPrevisione} senza lavoro fatto %` : 'se si continua così') + (s.rischio ? kpi('⚠️ Rischio di spendere in più', euro(s.rischio), 'computi in ritardo') : '')}${kpi(s.chiuso ? '🏁 Guadagno extra finale' : 'Guadagno extra previsto', euro(s.chiuso ? s.extra : s.extraPrevisto), !v ? 'solo ore di lavoro' : s.chiuso ? 'in più del margine stimato' : s.risparmioSpese < 0 ? 'altre spese oltre il previsto comprese' : 'a fine cantiere')}${v && s.margine != null ? kpi('Margine stimato', formatEuroIT(s.margine), `valore dei computi ${formatEuroIT(s.valore)}`) + kpi('Margine con il guadagno extra', formatEuroIT(Acq.cent(s.margine + (s.chiuso ? s.extra : s.extraPrevisto))), '') : ''}${v && s.spesePreviste ? kpi(s.altre > s.spesePreviste ? '⚠️ Altre spese' : 'Altre spese', formatEuroIT(s.altre), `previste ${formatEuroIT(s.spesePreviste)}${s.risparmioSpese == null ? '' : ' · differenza ' + formatEuroIT(s.risparmioSpese)}`) : ''}</div></div>`}
      <div class="table-wrap"><table><thead><tr><th style="min-width:170px">Computo</th><th class="num">Ore previste</th><th class="num">Ore usate</th><th class="num">Disponibili</th><th class="num">Fatto</th><th class="num">Alla fine</th><th class="num">Risparmio</th><th>Stato</th><th>Vistoria</th>${leggere ? '' : '<th style="width:120px"></th>'}</tr></thead><tbody>${s.righe.map(x => `<tr><td><strong>${attr([x.c.codice, x.c.descrizione].filter(Boolean).join(' · '))}</strong>${K.segno(x.c)}${picc([attr(x.c.settore || 'Tutti i settori'), x.finito ? 'finito il ' + formatDateIT(x.c.finito_il) : x.c.dal ? 'dal ' + formatDateIT(x.c.dal) : '', v && x.c.valore ? 'valore ' + formatEuroIT(x.c.valore) : ''].filter(Boolean).join(' · '))}${picc(x.c.responsabile ? 'Responsabile: <strong>' + attr(x.c.responsabile) + '</strong>' : '')}${picc(x.chi.length ? '👷 ' + chi(x) : '')}</td><td class="num">${h(x.previste)}</td><td class="num">${h(x.usate)}${x.corretto ? picc('corrette a mano') : ''}</td><td class="num"><strong style="color:${x.restano < 0 ? 'var(--err)' : 'inherit'}">${h(x.restano)}</strong></td><td class="num">${x.finito ? '100%' : x.c.avanzamento != null && x.c.avanzamento !== '' ? nIn(Number(x.c.avanzamento)) + '%' : '-'}${Number(x.c.quantita) ? picc(`${Ext.it(Ext.quantita(x.c))} su ${Ext.it(x.c.quantita)} ${attr(x.c.unita || '')}`) : ''}</td><td class="num">${h(x.fine)}</td><td class="num">${diOre(x.ore)}${!soldi || x.euro == null ? '' : `<div>${euro(x.euro)}</div>`}${x.ore != null && !x.finito ? picc('previsione') : ''}</td><td><span class="badge ${COL[x.stato]}">${x.stato}</span></td><td>${statoVistoria(x)}</td>${leggere ? '' : `<td><div class="acq-az" style="flex-wrap:wrap;max-width:190px">${tastiVistoria(x)}${x.finito ? '' : `<button class="btn btn-ok btn-xs" onclick="CmpUI.finito('${x.c.uid}')">Finito</button>`}<button class="btn btn-primary btn-xs" onclick="ExtUI.avanza('${x.c.uid}')">Avanzamento</button><button class="btn btn-outline btn-xs" onclick="CmpUI.apri('${x.c.uid}')">Modifica</button></div></td>`}</tr>`).join('')}</tbody></table></div>
      <div class="card-body" style="font-size:12.5px;color:var(--muted)">${s.fuori ? `⚠️ ${h(s.fuori)} lavorate nel cantiere non rientrano in nessun computo: controlla settori e date. ` : ''}${soldi ? 'Il risparmio in euro è: ore risparmiate × costo medio di un\'ora. ' : ''}${soldi && s.senzaCosto ? 'Il costo di un\'ora arriva con i primi rapporti. ' : ''}Se due computi dello stesso settore sono aperti insieme, le ore si dividono secondo quelle previste: per averle precise, scrivi in «Modifica» chi ci lavora.</div></div>`;
  }
  // Riassunto per la Dashboard: una riga per cantiere.
  function riassunto(tt) {
    tt = tt.filter(s => s.righe.length);
    if (!tt.length) return ''; const som = f => Acq.cent(tt.reduce((t, s) => t + f(s), 0));
    return `<div class="card"><div class="card-head"><h3>💰 Guadagno extra dai computi</h3><span class="no-print" style="font-size:12px;color:var(--muted)">premi un cantiere per aprirlo</span></div><div class="table-wrap"><table><thead><tr><th>Cantiere</th><th class="num">Finiti</th><th class="num">Ore disponibili</th><th class="num">Risparmiato</th><th class="num">Ancora possibile</th><th class="num">A rischio</th><th class="num">Guadagno extra finale</th></tr></thead><tbody>${tt.map(s => `<tr style="cursor:pointer" data-c="${attr(s.cantiere)}" onclick="OreUI.vai(this.dataset.c)"><td style="min-width:130px"><strong>${attr(s.cantiere)}</strong>${s.chiuso ? ' <span class="badge b-ok">Tutto finito</span>' : ''}</td><td class="num">${s.finiti} su ${s.righe.length}</td><td class="num">${h(Acq.cent(s.previste - s.usate))}</td><td class="num">${euro(s.ottenuto)}</td><td class="num">${s.chiuso || s.righe.every(x => x.finito || x.ore == null) ? '-' : euro(s.possibile)}</td><td class="num">${s.rischio ? euro(s.rischio) : '-'}</td><td class="num">${euro(s.chiuso ? s.extra : s.extraPrevisto)}</td></tr>`).join('')}${tt.length > 1 ? `<tr class="acq-tot"><td><strong>Totale</strong></td><td></td><td class="num">${h(som(s => s.previste - s.usate))}</td><td class="num">${euro(som(s => s.ottenuto))}</td><td class="num">${euro(som(s => s.possibile))}</td><td class="num">${som(s => s.rischio) ? euro(som(s => s.rischio)) : '-'}</td><td class="num">${euro(som(s => s.chiuso ? s.extra : s.extraPrevisto))}</td></tr>` : ''}</tbody></table></div></div>`;
  }
  let P = [], X = null;
  const gente = c => [...new Set([c.responsabile, ...(c.persone || []), ...(DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^admin$/i.test(d.ruolo || '')).map(d => d.nome).sort()].filter(Boolean))];
  function disegna(c = X) { X = c; $('cmpGente').innerHTML = gente(c).map(n => { const si = P.includes(n); return `<button type="button" class="${si ? 'all-squadra' : ''}" aria-pressed="${si}" data-n="${attr(n)}" onclick="CmpUI.persona(this.dataset.n)">${si ? '✓ ' : '+ '}${attr(n)}</button>`; }).join(''); }
  function apri(uid, cantiere) {
    const c = computi().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, cantiere, persone: [] }, v = vede(), sett = [...new Set([c.settore, ...(DB_DATA.settori || [])].filter(Boolean))];
    if (c.extra) return ExtUI.apri(uid);
    K.modulo({ tipo: 'computo', x: c, leggi }, c.versione ? 'Computo · ' + c.descrizione : 'Nuovo computo', `<div class="form-grid">${scelta('cmpCant', 'Cantiere *', [['', 'Scegli...'], ...new Set([c.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], c.cantiere)}${campo('cmpCod', 'Codice', c.codice, 'placeholder="Es. 1.2"')}${scelta('cmpSet', 'Settore', [['', 'Tutti i settori'], ...sett], c.settore)}${campo('cmpDesc', 'Lavorazione *', c.descrizione, 'placeholder="Es. Posa tubazioni piano terra"', 'span-2')}${campo('cmpOre', 'Ore previste *', nIn(c.ore_previste), 'inputmode="decimal"')}${campo('cmpSpe', 'Altre spese previste €', nIn(c.spese_previste), 'inputmode="decimal" placeholder="Materiali, noleggi, hotel"')}${campo('cmpQua', 'Quantità di contratto', nIn(c.quantita), 'inputmode="decimal" placeholder="Vuoto = a corpo"')}${campo('cmpUni', 'Unità di misura', c.unita, 'placeholder="m, mq, cad" list="cmpUniL"')}<datalist id="cmpUniL"><option value="m"><option value="mq"><option value="mc"><option value="cad"><option value="kg"></datalist>${v ? campo('cmpPre', 'Prezzo per unità €', nIn(c.prezzo_unitario), 'inputmode="decimal" placeholder="Dal computo"') + campo('cmpVal', 'Valore nel computo €', nIn(c.valore), 'inputmode="decimal" placeholder="Vuoto = quantità × prezzo"') : ''}${campo('cmpDal', 'Iniziato il', c.dal, 'type="date"')}</div>
      <div class="acq-ddt"><strong>Andamento</strong><div class="form-grid" style="margin:10px 0 0">${campo('cmpAv', 'Lavoro fatto fino a oggi %', nIn(c.avanzamento), 'inputmode="decimal" placeholder="Es. 40"')}${campo('cmpFin', 'Finito il', c.finito_il, 'type="date"')}${campo('cmpUsa', 'Ore usate, se vuoi correggerle', nIn(c.ore_usate), 'inputmode="decimal" placeholder="Vuoto = dai rapporti"')}</div></div>
      <div class="acq-ddt"><strong>Chi ci lavora</strong> <span class="acq-aiuto">le ore di queste persone vanno solo a questo computo</span><div id="cmpGente" class="sq-scelta" style="margin-top:10px"></div>${scelta('cmpResp', 'Responsabile del lavoro', [['', 'Nessuno'], ...gente(c)], c.responsabile)}</div>${campo('cmpNote', 'Note', c.note)}`,
      c.versione && !c._attesa ? `<button type="button" class="btn btn-outline" onclick="CmpUI.elimina('${c.uid}')">Elimina</button>` : '');
    P = [...(c.persone || [])]; disegna(c);
  }
  const vede = () => puo('pagamenti') || puo('commessa');
  const NUOVI = ['extra', 'unita', 'quantita', 'misure', 'giornata', 'extra_stato', 'richiesto_da', 'richiesto_come', 'richiesto_il'], SOLDI = ['valore', 'prezzo_unitario', 'tariffa_ora'];
  const CAMPI = ['uid', 'versione', 'cantiere', 'codice', 'descrizione', 'settore', 'ore_previste', 'spese_previste', 'dal', 'avanzamento', 'avanzamento_il', 'finito_il', 'ore_usate', 'responsabile', 'note'], pulisci = c => ({ ...Object.fromEntries([...CAMPI, ...(vede() ? SOLDI : []), ...NUOVI].map(k => [k, c[k] ?? ''])), extra: !!c.extra, misure: c.misure || [], voci: c.voci || [], persone: c.persone || [] });
  function leggi(M) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, n = id => Acq.num(v(id)), x = M.x, fin = v('cmpFin'), av = fin ? 100 : n('cmpAv'), uguale = x.avanzamento != null && x.avanzamento !== '' && Number(x.avanzamento) === av;
    // Una percentuale scritta qui entra nella storia dell'avanzamento, come le altre.
    const misure = av == null || uguale ? x.misure || [] : [...((x.misure || []).length ? x.misure : Ext.storia({ ...x, finito_il: '' }).map(({ data, perc }) => ({ data, perc, nota: '' }))), ...(fin && Number(n('cmpQua')) ? [] : [{ data: fin || oggi(), perc: av, nota: '', chi: K.io().nome }])];
    const d = { ...pulisci(x), misure, quantita: n('cmpQua'), unita: v('cmpUni'), uid: x.uid, versione: x.versione, cantiere: v('cmpCant'), codice: v('cmpCod'), descrizione: v('cmpDesc'), settore: v('cmpSet'), ore_previste: n('cmpOre'), spese_previste: n('cmpSpe'), dal: v('cmpDal'), avanzamento: av, avanzamento_il: av == null ? '' : uguale ? x.avanzamento_il : fin || oggi(), finito_il: fin, ore_usate: n('cmpUsa'), responsabile: v('cmpResp'), persone: P, note: v('cmpNote') };
    if ($('cmpVal')) { d.prezzo_unitario = n('cmpPre'); d.valore = n('cmpVal') ?? (d.quantita > 0 && d.prezzo_unitario > 0 ? Acq.cent(d.quantita * d.prezzo_unitario) : null); }
    if (d.quantita != null && !(d.quantita > 0) || d.prezzo_unitario != null && !(d.prezzo_unitario >= 0)) return no('Controlla quantità e prezzo.'); if (!d.quantita && av % 1) return no('Per un lavoro a corpo usa una percentuale intera, per esempio 45.'); if (!d.quantita && misure.some(m => m.qta != null)) return no('Ci sono già quantità scritte: lascia la quantità di contratto.');
    if (!d.cantiere) return no('Scegli il cantiere.'); if (!d.descrizione) return no('Scrivi la lavorazione.'); if (!(d.ore_previste > 0)) return no('Scrivi le ore previste.');
    if ([d.spese_previste, d.ore_usate, d.avanzamento].some(Number.isNaN) || (d.valore != null && !(d.valore > 0))) return no('Controlla i numeri: uno non è valido.');
    if (av != null && !(av >= 0 && av <= 100)) return no('Il lavoro fatto va da 0 a 100%.'); if (fin > oggi()) return no('La data di fine è nel futuro.'); if (fin && d.dal && fin < d.dal) return no('La fine è prima dell\'inizio.');
    return d;
  }
  function finito(uid) {
    const c = computi().find(x => x.uid === uid); if (!confirm(`«${c.descrizione}» è finito oggi?\nDa domani le ore non si contano più su questo computo.`)) return;
    K.accoda('computo', { ...pulisci(c), avanzamento: 100, avanzamento_il: oggi(), finito_il: oggi() });
  }
  function vistoria(uid) {
    const c = computi().find(x => x.uid === uid), si = c.vistoria === 'Approvata';
    K.modulo({ tipo: 'computo', x: c, leggi: leggiVistoria }, 'Vistoria · ' + c.descrizione, `<div class="acq-ddt">${attr(c.cantiere)} · ${attr(nomeC(c))} · finito il ${formatDateIT(c.finito_il)}${c.responsabile ? ' · responsabile ' + attr(c.responsabile) : ''}</div><div class="form-grid">${scelta('cmpEsito', 'Vistoria della Cristini *', [['', 'Scegli...'], ['Approvata', '✅ Va bene'], ['Da sistemare', '🔧 Da sistemare']], c.vistoria === 'Da ricontrollare' ? '' : c.vistoria, 'onchange="CmpUI.esito()"')}${campo('cmpVNote', 'Cosa hai visto', c.vistoria_note, 'placeholder="Obbligatorio se è da sistemare"', 'span-2')}</div>
      <div id="cmpComm" class="acq-ddt"><strong>Vistoria della commessa</strong><div class="form-grid" style="margin:10px 0 0">${campo('cmpAvv', 'Commessa avvisata il', c.commessa_il, 'type="date"')}${campo('cmpAcc', 'Accettata dalla commessa il', c.commessa_ok_il, 'type="date"')}</div><div class="acq-aiuto">Qui si segna solo la data: l'app non manda messaggi alla commessa.</div></div>`);
    esito();
  }
  const esito = () => { $('cmpComm').style.display = $('cmpEsito').value === 'Approvata' ? '' : 'none'; };
  function leggiVistoria(M) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, e = v('cmpEsito'), ok = e === 'Approvata', a = ok ? v('cmpAvv') : '', b = ok ? v('cmpAcc') : '';
    if (!e) return no('Scegli come è andata la vistoria.'); if (!ok && !v('cmpVNote')) return no('Scrivi cosa c\'è da sistemare.'); if (a > oggi() || b > oggi()) return no('La data è nel futuro.'); if (a && b && b < a) return no('La commessa non può accettare prima di essere avvisata.');
    return { ...pulisci(M.x), vistoria: e, vistoria_note: v('cmpVNote'), commessa_il: a || b, commessa_ok_il: b };
  }
  function sistemato(uid) { const c = computi().find(x => x.uid === uid); if (confirm(`«${c.descrizione}» è sistemato?\nLa Direzione lo vedrà tra le vistorie da rifare.`)) K.accoda('computo', { ...pulisci(c), vistoria: 'Da ricontrollare' }); }
  function elimina(uid) { if (!confirm('Eliminare questo computo?')) return; const c = computi().find(x => x.uid === uid); K.chiudi(); K.accoda('computo', { ...pulisci(c), annullata: true }); }
  return { controlli, daControllare, vistoria, esito, sistemato, pulisci, persona(n) { P = P.includes(n) ? P.filter(x => x !== n) : [...P, n]; disegna(); }, computi, tutti, scheda, riassunto, apri, finito, elimina };
})();
