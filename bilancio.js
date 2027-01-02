// SAL, incassi e bilancio: quello che entra dai cantieri contro tutto quello che si spende.
const Bil = ((A, S, R) => ({
  euro: n => '€ ' + Number(n || 0).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }),
  QUOTA_UFFICIO: 20,
  UFFICIO: 'Ufficio', ASSENZE: 'Assenze e festività pagate', DA_ASSEGNARE: 'Da assegnare', VUOTE: 'Azienda (case vuote)',
  SENZA_SETTORE: 'Senza settore', SENZA_ORE: 'Spese senza ore registrate',
  VOCI: ['Personale', 'Materiali', 'Hotel, case e pasti', 'Noleggi', 'Veicoli', 'Altro'],
  /* ---------- SAL ---------- */
  conti(s) {
    const n = Number(s.importo), iva = A.cent(n * Number(s.iva || 0) / 100), ritenuta = A.cent(n * Number(s.ritenuta || 0) / 100), totale = A.cent(n + iva), incassato = A.cent((s.incassi || []).reduce((t, x) => t + Number(x.importo), 0));
    const manca = Math.max(0, A.cent(totale - incassato)), trattenuta = s.finiti ? 0 : Math.min(ritenuta, manca);
    // La ritenuta di garanzia si incassa a lavori finiti: fino ad allora resta fuori da quello che si aspetta adesso.
    return { totale, ritenuta, incassato, daIncassare: A.cent(manca - trattenuta), trattenuta, incassatoNetto: totale ? A.cent(incassato * n / totale) : 0 };
  },
  stato(s, oggi) {
    if (s.stato !== 'Approvato') return 'Da approvare';
    const c = Bil.conti(s);
    if (c.daIncassare < 0.01) return 'Incassato';
    if (s.scadenza && s.scadenza < oggi) return 'Scaduto';
    return c.incassato > 0 ? 'Incassato in parte' : s.fattura_numero || s.fattura_importo ? 'Da incassare' : 'Da fatturare';
  },
  // Contratti di ogni cantiere con quello che è già stato ricevuto. Valori senza IVA.
  contratti(contratti, sal) {
    const r = {}, riga = k => r[k] ||= { cantiere: k, contratti: [], valore: 0, sal: 0, ricevuto: 0 };
    contratti.filter(c => !c.annullata).forEach(c => { const x = riga(c.cantiere); x.contratti.push(c); x.valore += Number(c.valore); });
    sal.filter(s => !s.annullata && s.stato === 'Approvato').forEach(s => { const x = riga(s.cantiere); x.sal += Number(s.importo); x.ricevuto += Bil.conti(s).incassatoNetto; });
    return Object.values(r).map(x => ({ ...x, valore: A.cent(x.valore), sal: A.cent(x.sal), ricevuto: A.cent(x.ricevuto), manca: A.cent(x.valore - x.ricevuto), daFare: A.cent(x.valore - x.sal), oltre: x.valore > 0 && x.sal > x.valore + 0.01, senza: !x.contratti.length })).sort((a, b) => a.cantiere.localeCompare(b.cantiere));
  },
  // Spese contro contratto: avvisa all'80% e quando si supera, o se si spende più in fretta di quanto avanza il lavoro.
  avvisiCosti: (righe, costi) => righe.filter(x => x.valore).flatMap(x => { const c = costi[x.cantiere] || 0, u = Math.round(c / x.valore * 100), s = Math.round(x.sal / x.valore * 100); return u > 100 ? [{ cantiere: x.cantiere, col: 'b-err', testo: `Le spese superano il contratto: ${u}%` }] : u >= 80 ? [{ cantiere: x.cantiere, col: 'b-warn', testo: `Le spese sono al ${u}% del contratto` }] : x.sal && u > s ? [{ cantiere: x.cantiere, col: 'b-warn', testo: `Spese al ${u}% ma SAL solo al ${s}%` }] : []; }),
  /* ---------- costi ---------- */
  dove: c => ['ufficio', 'cristini p&m'].includes(A.chiave(c)) ? Bil.UFFICIO : c || Bil.DA_ASSEGNARE,
  // Il compenso del mese di ogni persona, diviso tra i cantieri secondo le ore. Il totale è lo stesso della Dashboard.
  personale(rapporti, tariffe, perc, mese, oggi) {
    const quote = R.quote(rapporti), gruppi = new Map(), r = [];
    rapporti.filter(x => x.data && x.dipendente && (!mese || x.data.startsWith(mese))).forEach(x => { const k = x.dipendente + '|' + x.data.slice(0, 7); gruppi.has(k) ? gruppi.get(k).push(x) : gruppi.set(k, [x]); });
    gruppi.forEach(rr => {
      const st = R.riepilogo(rr, tariffe(rr[0].dipendente), perc, oggi), q = k => rr.map(x => (quote.get(x) || {})[k] || 0), dividi = (euro, pesi) => { const tot = pesi.reduce((a, b) => a + b, 0); if (euro) rr.forEach((x, i) => { const p = tot ? pesi[i] / tot : 1 / rr.length; if (p) r.push({ dove: Bil.dove(x.cantiere), voce: 'Personale', settore: x.settore || '', rapporto: x, importo: euro * p }); }); };
      dividi(st.euroOrd + st.euroStr + st.euroFest, q('ore')); dividi(st.euroTrasf, q('viaggio'));
      if (st.euroAss) r.push({ dove: Bil.ASSENZE, voce: 'Personale', importo: st.euroAss });
    });
    return r;
  },
  // Costo di ogni settore in un cantiere: il personale è quello del settore, le altre spese si dividono secondo le ore.
  // Senza cantiere: la somma di tutti i cantieri, ognuno diviso con le sue ore.
  settori({ rapporti, costi, mese, cantiere }) {
    const quote = R.quote(rapporti), interni = [Bil.UFFICIO, Bil.ASSENZE, Bil.VUOTE, Bil.DA_ASSEGNARE], per = new Map(), tot = new Map();
    const cant = c => per.get(c) || per.set(c, { ore: 0, altre: 0, s: new Map() }).get(c), riga = (m, k) => m.get(k) || m.set(k, { settore: k, ore: 0, persone: new Set(), personale: 0, altre: 0 }).get(k), va = c => cantiere ? c === cantiere : !interni.includes(c);
    rapporti.forEach(r => { const c = Bil.dove(r.cantiere), o = (quote.get(r) || {}).ore || 0; if (!o || !va(c) || (mese && !(r.data || '').startsWith(mese))) return; const x = cant(c), s = riga(x.s, r.settore || Bil.SENZA_SETTORE); x.ore += o; s.ore += o; s.persone.add(r.dipendente); });
    costi.filter(c => va(c.dove)).forEach(c => { const x = cant(c.dove); if (c.voce === 'Personale') riga(x.s, c.settore || Bil.SENZA_SETTORE).personale += c.importo; else x.altre += c.importo; });
    per.forEach(x => {
      if (x.altre && !x.ore) riga(x.s, Bil.SENZA_ORE).altre += x.altre; else x.s.forEach(s => { s.altre += x.ore ? x.altre * s.ore / x.ore : 0; });
      x.s.forEach((s, k) => { const t = riga(tot, k); t.ore += s.ore; t.personale += s.personale; t.altre += s.altre; s.persone.forEach(p => t.persone.add(p)); });
    });
    return [...tot.values()].map(s => ({ settore: s.settore, ore: s.ore, persone: s.persone.size, personale: s.personale, altre: s.altre, totale: s.personale + s.altre })).sort((a, b) => b.totale - a.totale || b.ore - a.ore);
  },
  // Il materiale costa quando arriva; quello ordinato e non ancora arrivato è impegnato.
  materiali: (ordini, mese) => ordini.filter(o => o.stato !== 'Annullato').flatMap(o => A.daPagare(o).filter(x => !mese || x.a.data.startsWith(mese)).map(x => ({ dove: Bil.dove(o.cantiere), voce: 'Materiali', importo: x.importo, data: x.a.data, cosa: 'Materiale', nota: [o.numero, A.nomeDdt(x.a), o.oggetto].filter(Boolean).join(' · '), fornitore_uid: o.fornitore_uid }))),
  impegnato: ordini => A.cent(ordini.filter(o => !['Annullato', 'Consegnato'].includes(o.stato)).reduce((t, o) => t + Math.max(0, A.totaleOrdine(o).totale - A.daPagare(o).reduce((a, x) => a + x.importo, 0)), 0)),
  voce: c => c === 'Noleggi' ? c : ['Hotel', 'Casa in affitto', 'Pasti e ristoranti'].includes(c) ? 'Hotel, case e pasti' : ['Carburante', 'Telepass e pedaggi', 'Manutenzione veicoli'].includes(c) ? 'Veicoli' : 'Altro',
  spese: (righe, mese) => righe.filter(s => !s.annullata && !S.estratto(s) && s.importo != null && (!mese || s.data.startsWith(mese))).map(s => ({ dove: Bil.dove(s.cantiere || (s.sezione === 'Ufficio' ? Bil.UFFICIO : '')), voce: Bil.voce(s.categoria), importo: Number(s.importo), data: s.data, cosa: s.categoria, nota: s.descrizione, chi: s.beneficiario })),
  /* ---------- bilancio ---------- */
  bilancio({ sal, costi, mese, oggi }) {
    const righe = {}, riga = k => righe[k] ||= { sal: 0, incassato: 0, costi: 0, ...Object.fromEntries(Bil.VOCI.map(v => [v, 0])) }, del = sal.filter(s => !s.annullata && (!mese || s.mese === mese)), ok = del.filter(s => s.stato === 'Approvato');
    ok.forEach(s => { const x = riga(s.cantiere); x.sal += Number(s.importo); x.incassato += Bil.conti(s).incassatoNetto; });
    costi.forEach(c => { const x = riga(c.dove); x[c.voce] += c.importo; x.costi += c.importo; });
    const somma = (l, f) => A.cent(l.reduce((t, x) => t + f(x), 0)), vv = Object.values(righe), incassato = somma(vv, x => x.incassato), fondo = A.cent(incassato * Bil.QUOTA_UFFICIO / 100), ufficio = A.cent(righe[Bil.UFFICIO]?.costi || 0);
    const approvati = somma(vv, x => x.sal), spese = somma(vv, x => x.costi);
    return { righe, approvati, incassato, spese, risultato: A.cent(approvati - spese), cassa: A.cent(incassato - spese), voci: Object.fromEntries(Bil.VOCI.map(v => [v, somma(vv, x => x[v])])),
      daIncassare: somma(ok, s => Bil.conti(s).daIncassare), scaduto: somma(ok.filter(s => Bil.stato(s, oggi) === 'Scaduto'), s => Bil.conti(s).daIncassare), trattenute: somma(ok, s => Bil.conti(s).trattenuta), attesa: somma(del.filter(s => s.stato !== 'Approvato'), s => Number(s.importo)), fondo, ufficio, restaUfficio: A.cent(fondo - ufficio) };
  }
}))(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./spese.js'), (require('./regole.js'), globalThis.Regole)] : [Acq, Spe, Regole]));
if (typeof module !== 'undefined') module.exports = Bil;
else window.BilUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K, SEGRETI = [Bil.UFFICIO, Bil.ASSENZE, Bil.VUOTE, Bil.DA_ASSEGNARE];
  let cantSett = '';
  const contratti = () => Acq.unisci(K.dati().contratti, K.coda(), 'contratto').filter(c => !c.annullata), perCantiere = () => costi('').reduce((o, c) => { o[c.dove] = (o[c.dove] || 0) + c.importo; return o; }, {});
  const puoSal = () => puo('sal'), sal = () => SalUI.tutti();
  const picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '', nomeMese = m => new Date(m + '-01T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
  const kpi = (et, v, sotto, c = '') => `<div class="kpi ${c}"><div class="k-label">${et}</div><div class="k-val" style="font-size:22px">${v}</div><div class="k-sub">${sotto}</div></div>`;

  // Periodo: un mese, un giorno preciso o niente (tutto lo storico).
  function costi(mese) {
    const giorno = mese.length === 10, rap = DB_DATA.rapporti.filter(r => !mese || r.data.startsWith(mese)), mesi = mese ? 1 : Math.max(1, new Set(rap.map(r => (r.data || '').slice(0, 7)).filter(Boolean)).size), dir = giorno ? 0 : getCostiFissiAdminMensile() * mesi;
    return [...Bil.personale(DB_DATA.rapporti, getDipendenteRates, DB_DATA.percFestivo ?? 50, mese.slice(0, 7)).filter(x => !giorno || x.rapporto?.data === mese), ...(dir ? [{ dove: Bil.UFFICIO, voce: 'Personale', importo: dir }] : []), ...Bil.materiali(K.ordini(), mese), ...Bil.spese(SpeUI.conAlloggi(mese), mese)];
  }
  // Quello che si è speso in ogni cantiere oltre al personale, da sempre.
  const altreSpese = () => costi('').filter(c => c.voce !== 'Personale').reduce((o, c) => { o[c.dove] = (o[c.dove] || 0) + c.importo; return o; }, {});
  const altreSpeseVoci = cant => costi('').filter(c => c.voce !== 'Personale' && c.dove === Bil.dove(cant)).reduce((o, c) => { o[c.voce] = Acq.cent((o[c.voce] || 0) + c.importo); return o; }, {});
  // Riepilogo Cantiere: tutte le spese legate al cantiere scelto.
  function cantiere(cant, per) {
    const box = $('rcSpese'); if (!puo('pagamenti')) { box.innerHTML = ''; return; }
    const cc = costi(per).filter(c => cant ? c.dove === Bil.dove(cant) : !SEGRETI.includes(c.dove)), som = l => Acq.cent(l.reduce((t, c) => t + c.importo, 0)), tot = som(cc), E = formatEuroIT, periodo = !per ? 'tutto lo storico' : per.length === 10 ? formatDateIT(per) : nomeMese(per);
    const righe = cc.filter(c => c.voce !== 'Personale').sort((a, b) => b.data.localeCompare(a.data)), r = cant && Bil.contratti(contratti(), sal()).find(x => x.cantiere === cant), sempre = r ? som(costi('').filter(c => c.dove === Bil.dove(cant))) : 0;
    box.innerHTML = `<div class="bil-testa"><h3>💶 Tutte le spese ${cant ? 'di ' + attr(cant) : 'dei cantieri'} · ${periodo}</h3></div><div class="kpi-grid">${kpi('Spese totali', E(tot), 'Personale compreso', 'dark')}${Bil.VOCI.map(v => { const n = som(cc.filter(c => c.voce === v)); return kpi(v, E(n), tot ? Math.round(n / tot * 100) + '% delle spese' : '', n ? '' : 'spento'); }).join('')}</div>
      ${r ? `<div class="card"><div class="card-head"><h3>📄 Contratto e incassi · da inizio lavori</h3></div><div class="card-body"><div class="cmp-tot">${[['Contratto', r.senza ? 'da inserire' : E(r.valore)], ['SAL approvati', E(r.sal)], ['Ricevuto', E(r.ricevuto)], ['Manca da ricevere', r.senza ? '-' : E(r.manca)], ['Spese fino a oggi', E(sempre)], ['Ricevuto meno spese', `<span style="color:${r.ricevuto < sempre ? 'var(--err)' : 'var(--ok)'}">${E(Acq.cent(r.ricevuto - sempre))}</span>`]].map(([a, b]) => `<div><span>${a}</span><strong>${b}</strong></div>`).join('')}</div></div></div>` : ''}
      <div class="card"><div class="card-head"><h3>🧾 Elenco delle spese</h3></div><div class="table-wrap"><table><thead><tr><th>Data</th>${cant ? '' : '<th>Cantiere</th>'}<th>Spesa</th><th>A chi</th><th class="num">Importo con IVA</th></tr></thead><tbody>${righe.map(c => `<tr><td style="white-space:nowrap">${formatDateIT(c.data)}</td>${cant ? '' : `<td>${attr(c.dove)}</td>`}<td><strong>${attr(c.cosa)}</strong>${picc(attr(c.nota || ''))}</td><td>${attr(c.fornitore_uid ? K.nomeForn(c.fornitore_uid) : c.chi || '-')}</td><td class="num"><strong>${E(c.importo)}</strong></td></tr>`).join('') || `<tr><td colspan="${cant ? 4 : 5}">Nessuna spesa oltre al personale in questo periodo.</td></tr>`}${righe.length ? `<tr class="acq-tot"><td colspan="${cant ? 3 : 4}"><strong>Totale senza il personale</strong></td><td class="num"><strong>${E(som(righe))}</strong></td></tr>` : ''}</tbody></table></div><div class="card-body" style="font-size:12.5px;color:var(--muted)">Hotel, cene, affitti e noleggi si contano giorno per giorno, fino a oggi. Il materiale conta quando arriva.</div></div>`;
  }
  // Anche i cantieri con spese ma senza ore si possono scegliere.
  const conSpese = per => puo('pagamenti') ? [...new Set(costi(per).map(c => c.dove))].filter(c => !SEGRETI.includes(c)) : [];
  function render() {
    const box = $('dashBilancio'); $('dashRisultati').innerHTML = ''; if (!puo('pagamenti')) { box.innerHTML = ''; return; }
    const g = oggi(), ss = sal();
    if (CURRENT_TAB === 'cantiere') renderRiepilogoCantiere();
    if (CURRENT_TAB === 'dashboard') dashboard(box, ss, g);
  }
  function dashboard(box, ss, g) {
    const mese = $('dashMese').value, cc = costi(mese), x = Bil.bilancio({ sal: ss, costi: cc, mese, oggi: g }), periodo = mese ? nomeMese(mese) : 'tutto lo storico', E = formatEuroIT;
    const lista = Bil.VOCI.filter(v => x.voci[v]).map(v => `<div class="bil-voce"><span>${v}</span><strong>${E(x.voci[v])}</strong></div>`).join('') || '<div class="bil-voce">Nessuna spesa nel periodo</div>';
    const daPrendere = kpi('Da incassare', E(x.daIncassare), x.scaduto ? `<span style="color:var(--err)">di cui scaduto ${E(x.scaduto)}</span>` : 'SAL approvati, non ancora pagati', x.scaduto ? 'warn' : '');
    const testa = `<div class="bil-testa"><h3>💶 Bilancio · ${periodo}</h3><button class="btn btn-outline btn-xs no-print" onclick="document.getElementById('nav-sal').click()">Apri contratti e incassi</button></div>`;
    if (!puoSal()) { box.innerHTML = testa + `<div class="kpi-grid">${kpi('Spese totali', E(x.spese), 'Personale, materiali e tutte le spese', 'warn')}${daPrendere}${kpi('Incassato', E(x.incassato), 'Senza IVA', 'ok')}</div><div class="card"><div class="card-head"><h3>Da dove vengono le spese</h3></div><div class="card-body">${lista}</div></div>`; return; }
    const kk = Object.keys(x.righe).sort((a, b) => SEGRETI.indexOf(a) - SEGRETI.indexOf(b) || x.righe[b].sal - x.righe[a].sal || x.righe[b].costi - x.righe[a].costi), col = v => `<td class="num">${Math.abs(v) < 0.005 ? '-' : E(v)}</td>`, ris = v => `<td class="num"><strong style="color:${v < 0 ? 'var(--err)' : 'var(--ok)'}">${E(v)}</strong></td>`;
    const uso = x.fondo ? Math.round(x.ufficio / x.fondo * 100) : 0, imp = Bil.impegnato(K.ordini());
    const av = Bil.avvisiCosti(Bil.contratti(contratti(), ss), perCantiere());
    const tabella = `<div class="card"><div class="card-head"><h3>🏗️ Risultato per cantiere</h3></div><div class="table-wrap"><table><thead><tr><th>Cantiere</th><th class="num">SAL approvati</th><th class="num">Incassato</th>${Bil.VOCI.map(v => `<th class="num">${v}</th>`).join('')}<th class="num">Spese totali</th><th class="num">Risultato</th></tr></thead><tbody>${kk.map(k => { const r = x.righe[k]; return `<tr${SEGRETI.includes(k) ? ' style="background:#F8FAFC"' : ''}><td><strong>${k === Bil.DA_ASSEGNARE ? '⚠️ ' : ''}${SEGRETI.includes(k) ? attr(k) : `<button class="bil-link" data-c="${attr(k)}" title="Vedi i settori" onclick="BilUI.settori(this.dataset.c, true)">${attr(k)}</button>`}</strong></td>${col(r.sal)}${col(r.incassato)}${Bil.VOCI.map(v => col(r[v])).join('')}${col(r.costi)}${ris(r.sal - r.costi)}</tr>`; }).join('') || `<tr><td colspan="${5 + Bil.VOCI.length}">Niente in questo periodo.</td></tr>`}${kk.length ? `<tr class="acq-tot"><td><strong>Totale</strong></td>${col(x.approvati)}${col(x.incassato)}${Bil.VOCI.map(v => col(x.voci[v])).join('')}${col(x.spese)}${ris(x.risultato)}</tr>` : ''}</tbody></table></div><div class="card-body" style="font-size:12.5px;color:var(--muted)">Il SAL conta nel mese del lavoro, anche se il cliente paga dopo. I SAL sono senza IVA, perché la versa il cliente; materiali e spese sono con IVA, quindi il risultato è prudente. Il personale è una stima diviso per ore lavorate. È un controllo interno, non il bilancio del commercialista.${x.trattenute ? ` Ritenute di garanzia da incassare alla fine: ${E(x.trattenute)}.` : ''}</div></div>`;
    $('dashRisultati').innerHTML = (av.length ? `<div class="card"><div class="card-head"><h3>⚠️ Spese da controllare</h3></div><div class="card-body">${av.map(a => `<div class="bil-voce"><strong>${attr(a.cantiere)}</strong><span class="badge ${a.col}">${a.testo}</span></div>`).join('')}</div></div>` : '') + tabella;
    box.innerHTML = testa + `<div class="kpi-grid">${kpi('SAL approvati', E(x.approvati), x.attesa ? `altri ${E(x.attesa)} da approvare` : 'Senza IVA')}${kpi('Incassato', E(x.incassato), 'Senza IVA', 'ok')}${daPrendere}${kpi('Spese totali', E(x.spese), imp ? `più ${E(imp)} di materiale già ordinato` : 'Personale, materiali e tutte le spese', 'warn')}${kpi('Risultato', `<span style="color:${x.risultato < 0 ? 'var(--err)' : 'var(--ok)'}">${E(x.risultato)}</span>`, 'SAL approvati meno spese' + (x.approvati ? ` · ${Math.round(x.risultato / x.approvati * 100)}%` : ''), 'dark')}${kpi('In cassa', `<span style="color:${x.cassa < 0 ? 'var(--err)' : 'inherit'}">${E(x.cassa)}</span>`, 'Incassato meno spese', 'dark')}</div>
      <div class="grid-2"><div class="card"><div class="card-head"><h3>🏢 Fondo per l'Ufficio: ${Bil.QUOTA_UFFICIO}% dell'incassato</h3></div><div class="card-body"><div class="bil-voce"><span>Disponibile (${Bil.QUOTA_UFFICIO}% di ${E(x.incassato)})</span><strong>${E(x.fondo)}</strong></div><div class="bil-voce"><span>Spese dell'Ufficio</span><strong>${E(x.ufficio)}</strong></div><div class="bil-barra" role="img" aria-label="Usato ${uso}%"><div style="width:${x.fondo ? Math.min(100, uso) : x.ufficio ? 100 : 0}%;background:${x.restaUfficio < 0 ? 'var(--err)' : 'var(--ok)'}"></div></div><div class="bil-voce"><span>${x.restaUfficio < 0 ? '⚠️ Manca' : 'Resta'}${x.fondo ? ` · usato ${uso}%` : ''}</span><strong style="color:${x.restaUfficio < 0 ? 'var(--err)' : 'var(--ok)'}">${E(Math.abs(x.restaUfficio))}</strong></div></div></div>
      <div class="card"><div class="card-head"><h3>Da dove vengono le spese</h3></div><div class="card-body">${lista}</div></div></div>` + schedaSettori(cc, mese, periodo, kk.filter(k => !SEGRETI.includes(k)));
  }
  function schedaSettori(cc, mese, periodo, cantieri) {
    if (!cantieri.includes(cantSett)) cantSett = '';
    const ss = Bil.settori({ rapporti: DB_DATA.rapporti, costi: cc, mese, cantiere: cantSett }), som = k => ss.reduce((t, x) => t + x[k], 0), tot = som('totale'), h = n => n ? n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' h' : '-', E = n => `<td class="num">${Math.abs(n) < 0.005 ? '-' : formatEuroIT(n)}</td>`;
    return `<div class="card" id="bilSettori"><div class="card-head"><h3>⚙️ Costi per settore · ${periodo}</h3><select class="no-print" aria-label="Cantiere" style="max-width:260px" onchange="BilUI.settori(this.value)"><option value="">Tutti i cantieri</option>${cantieri.slice().sort().map(c => `<option value="${attr(c)}"${c === cantSett ? ' selected' : ''}>${attr(c)}</option>`).join('')}</select></div>
      <div class="table-wrap"><table><thead><tr><th>Settore</th><th class="num">Persone</th><th class="num">Ore</th><th class="num">Personale</th><th class="num">Altre spese</th><th class="num">Costo totale</th><th style="min-width:130px">Parte del costo</th></tr></thead><tbody>${ss.map(s => { const p = tot ? Math.round(s.totale / tot * 100) : 0; return `<tr><td><strong>${attr(s.settore)}</strong></td><td class="num">${s.persone || '-'}</td><td class="num">${h(s.ore)}</td>${E(s.personale)}${E(s.altre)}<td class="num"><strong>${formatEuroIT(s.totale)}</strong></td><td><div class="bil-barra" role="img" aria-label="${p}%"><div style="width:${p}%;background:var(--cyan)"></div></div>${picc(p + '%')}</td></tr>`; }).join('') || '<tr><td colspan="7">Nessun lavoro in questo periodo.</td></tr>'}${ss.length ? `<tr class="acq-tot"><td><strong>Totale${cantSett ? ' · ' + attr(cantSett) : ''}</strong></td><td></td><td class="num">${h(som('ore'))}</td>${E(som('personale'))}${E(som('altre'))}${E(tot)}<td></td></tr>` : ''}</tbody></table></div><div class="card-body" style="font-size:12.5px;color:var(--muted)">Il personale è quello che ha lavorato nel settore. Le altre spese del cantiere (materiali, hotel, veicoli) non hanno un settore: si dividono secondo le ore.</div></div>`;
  }
  function elencoContratti(righe) {
    const admin = puoSal(), cc = admin ? perCantiere() : {}, av = admin ? Bil.avvisiCosti(righe, cc) : [], som = k => righe.reduce((t, x) => t + x[k], 0), n = (v, c = '') => `<td class="num"${c}>${v ? formatEuroIT(v) : '-'}</td>`;
    $('salTasti').innerHTML = '<button class="btn btn-primary" onclick="BilUI.contratto()">+ Nuovo contratto</button><span style="font-size:12.5px;color:var(--muted)">Valori senza IVA. Quello che si riceve si scala dal contratto da solo, quando registri un incasso.</span>';
    $('salLista').innerHTML = `<div class="card table-wrap"><table><thead><tr><th>Cantiere</th><th class="num">Contratto</th><th class="num">SAL approvati</th><th class="num">Ricevuto</th><th class="num">Manca da ricevere</th><th style="min-width:130px">Ricevuto su contratto</th>${admin ? '<th class="num">Spese fino a oggi</th>' : ''}<th></th></tr></thead><tbody>${righe.map(x => { const p = x.valore ? Math.round(x.ricevuto / x.valore * 100) : 0, a = av.find(y => y.cantiere === x.cantiere); return `<tr><td><strong>${attr(x.cantiere)}</strong>${x.contratti.map(c => K.segno(c)).join('')}${x.contratti.map(c => picc([attr(c.cliente || ''), attr(c.descrizione || ''), x.contratti.length > 1 ? formatEuroIT(c.valore) : ''].filter(Boolean).join(' · '))).join('')}${x.oltre ? '<span class="badge b-err">I SAL superano il contratto</span>' : ''}</td><td class="num">${x.senza ? '<span class="badge b-warn">Da inserire</span>' : `<strong>${formatEuroIT(x.valore)}</strong>`}</td>${n(x.sal)}${n(x.ricevuto)}<td class="num"><strong>${x.senza ? '-' : formatEuroIT(x.manca)}</strong></td><td>${x.senza ? '-' : `<div class="bil-barra" role="img" aria-label="${p}%"><div style="width:${Math.min(100, p)}%;background:var(--ok)"></div></div>${picc(p + '%')}`}</td>${admin ? `<td class="num">${cc[x.cantiere] ? formatEuroIT(cc[x.cantiere]) : '-'}${a ? `<div><span class="badge ${a.col}" style="white-space:normal">${a.testo}</span></div>` : ''}</td>` : ''}<td><div class="acq-az">${x.contratti.map((c, i) => `<button class="btn btn-outline btn-xs" onclick="BilUI.contratto('${c.uid}')">Apri${x.contratti.length > 1 ? ' ' + (i + 1) : ''}</button>`).join('') || `<button class="btn btn-ok btn-xs" data-c="${attr(x.cantiere)}" onclick="BilUI.contratto('', this.dataset.c)">Inserisci</button>`}</div></td></tr>`; }).join('') || '<tr><td colspan="8">Ancora nessun contratto. Premi «Nuovo contratto» per iniziare.</td></tr>'}${righe.length ? `<tr class="acq-tot"><td><strong>Totale</strong></td>${n(som('valore'))}${n(som('sal'))}${n(som('ricevuto'))}${n(som('manca'))}<td></td>${admin ? '<td></td>' : ''}<td></td></tr>` : ''}</tbody></table></div>`;
  }
  // Il prezzo accettato dalla Direzione si propone già scritto.
  const daOfferta = c => { const o = OffUI.offerte().find(x => c && x.cantiere === c && x.stato === 'Accettata'); return o ? { valore: o.netto, cliente: o.cliente, descrizione: o.titolo } : {}; };
  function contratto(uid, cantiere) {
    const c = contratti().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, cantiere, data: oggi(), ...daOfferta(cantiere) }, clienti = [...new Set([...contratti(), ...sal()].map(x => x.cliente).filter(Boolean))].sort();
    K.modulo({ tipo: 'contratto', x: c, leggi: leggiContratto }, c.versione ? 'Contratto · ' + c.cantiere : 'Nuovo contratto', `<datalist id="cCliL">${clienti.map(x => `<option value="${attr(x)}">`).join('')}</datalist><div class="form-grid">${scelta('cCant', 'Cantiere *', [['', 'Scegli...'], ...new Set([c.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], c.cantiere)}${campo('cCli', 'Cliente', c.cliente, 'list="cCliL"')}${campo('cVal', 'Valore senza IVA € *', nIn(c.valore), 'inputmode="decimal"')}${campo('cData', 'Data del contratto', c.data, 'type="date"')}${campo('cRit', 'Ritenuta di garanzia %', nIn(c.ritenuta ?? 0), 'inputmode="decimal" placeholder="Es. 5"')}${campo('cFin', 'Lavori finiti il', c.lavori_finiti_il, 'type="date"')}${campo('cDesc', 'Descrizione', c.descrizione, 'placeholder="Es. Impianto idrico, variante 1"', 'span-2')}</div><div class="acq-ddt">Se arriva una variante o un lavoro in più, aggiungi un altro contratto per lo stesso cantiere: i valori si sommano. La ritenuta si propone da sola in ogni SAL e si può chiedere quando scrivi la data di fine lavori.</div>${campo('cNote', 'Note', c.note)}`,
      c.versione && !c._attesa ? `<button type="button" class="btn btn-outline" onclick="BilUI.eliminaContratto('${c.uid}')">Elimina</button>` : '');
  }
  const soloContratto = c => Object.fromEntries(['uid', 'versione', 'cantiere', 'cliente', 'descrizione', 'valore', 'data', 'ritenuta', 'lavori_finiti_il', 'note'].map(k => [k, c[k] ?? '']));
  function leggiContratto(M) {
    const v = id => $(id).value.trim(), d = { uid: M.x.uid, versione: M.x.versione, cantiere: v('cCant'), cliente: v('cCli'), descrizione: v('cDesc'), valore: Acq.num(v('cVal')), data: v('cData'), ritenuta: Acq.num(v('cRit')) ?? 0, lavori_finiti_il: v('cFin'), note: v('cNote') };
    if (!d.cantiere) { errore('Scegli il cantiere.'); return null; } if (!(d.valore > 0)) { errore('Scrivi il valore del contratto.'); return null; } if (!(d.ritenuta >= 0 && d.ritenuta < 100)) { errore('Ritenuta non valida.'); return null; }
    return d;
  }
  return { render, cantiere, conSpese, altreSpese, altreSpeseVoci, elencoContratti, settori(c, vai) { cantSett = c; render(); if (vai) $('bilSettori').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, contratto, eliminaContratto(uid) { if (!confirm('Eliminare questo contratto?')) return; const c = contratti().find(x => x.uid === uid); K.chiudi(); K.accoda('contratto', { ...soloContratto(c), annullata: true }); } };
})();
