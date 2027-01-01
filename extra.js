// Lavori extra, avanzamento per computo e relazione per la commessa (stampa, Excel, PriMus).
const Ext = ((A, C, B) => {
  const due = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100, num = x => x == null || x === '' ? null : Number(x), prima = (d, m) => d < m + '-01', nel = (d, m) => !m || d.startsWith(m);
  const E = {
    GIORNATE: [8, 11], STATI: ['Da chiedere', 'Chiesto alla commessa', 'Accettato', 'Rifiutato'],
    /* ---------- avanzamento ---------- */
    // Le misure scritte dalla Produzione, in ordine. «qta» è quello fatto in quel momento, «perc» il totale raggiunto.
    storia(c) {
      const tot = num(c.quantita) || 0; let q = 0;
      const mm = (c.misure || []).length ? [...c.misure].sort((a, b) => a.data.localeCompare(b.data)) : num(c.avanzamento) ? [{ data: c.avanzamento_il || c.finito_il, perc: Number(c.avanzamento) }] : [];
      // A corpo e finito: vale il 100%. A misura restano i metri scritti.
      if (c.finito_il && !mm.some(m => m.qta != null) && !mm.some(m => m.perc >= 100)) mm.push({ data: c.finito_il, perc: 100 });
      return mm.map(m => { const p = q, base = tot || 1; q = m.qta != null ? q + Number(m.qta) : base * Number(m.perc) / 100; return { ...m, fatto: q - p, totale: q, percento: due(q / base * 100) }; });
    },
    quantita: (c, f = () => true) => E.storia(c).filter(m => f(m.data)).reduce((t, m) => t + m.fatto, 0),
    avanzamento(c) { const s = E.storia(c).at(-1); return s ? { avanzamento: Math.max(0, Math.min(100, s.percento)), avanzamento_il: s.data } : { avanzamento: null, avanzamento_il: '' }; },
    prezzo: c => num(c.prezzo_unitario) ?? (num(c.valore) ? Number(c.valore) / (num(c.quantita) || 1) : null),
    /* ---------- lavori extra ---------- */
    // Ore vere dai rapporti e le stesse ore contate in giornate da 8 o da 11: il totale delle ore non cambia mai.
    giornate: (ore, giornata) => giornata ? due(ore / giornata) : null,
    ore(c, lavoro, mese = '') {
      const mie = lavoro.filter(l => l.uid === c.uid), vere = mie.reduce((t, l) => t + l.ore, 0), corretto = num(c.ore_usate), k = corretto == null ? 1 : vere ? corretto / vere : 0, l = mie.filter(x => nel(x.data, mese));
      let tot = l.reduce((t, x) => t + x.ore, 0) * k; if (corretto != null && !vere && nel(c.finito_il || c.dal || c.richiesto_il || '', mese)) tot = corretto;
      const persone = C.persone(l).map(p => ({ nome: p.nome, ore: A.cent(p.ore * k), giorni: p.giorni }));
      return { ore: A.cent(tot), persone, corretto: corretto != null, giornate: E.giornate(tot, num(c.giornata)), giornoPiuLungo: Math.max(0, ...Object.values(l.reduce((o, x) => { const q = x.chi + x.data; o[q] = (o[q] || 0) + x.ore; return o; }, {}))) };
    },
    codice(computi, cantiere) { const nn = computi.filter(c => c.extra && c.cantiere === cantiere).map(c => Number((/^EX-(\d+)$/.exec(c.codice || '') || [])[1] || 0)); return 'EX-' + (Math.max(0, ...nn) + 1); },
    // Ore scritte nel settore EXTRA che non hanno ancora un lavoro extra: si propone di crearlo già compilato.
    daRegistrare(lavoro) {
      const l = lavoro.filter(x => !x.uid && E.eExtra(x.settore)); if (!l.length) return null;
      const dd = l.map(x => x.data).sort(); return { ore: A.cent(l.reduce((t, x) => t + x.ore, 0)), persone: C.persone(l).map(p => p.nome), dal: dd[0], al: dd.at(-1), testi: [...new Set(l.map(x => (x.r?.descrizione || '').trim()).filter(Boolean))] };
    },
    eExtra: s => A.chiave(s || '') === 'extra',
    /* ---------- relazione per la commessa ---------- */
    righe({ cantiere, computi, lavoro, mese = '' }) {
      const r = [], cc = computi.filter(c => !c.annullata && c.cantiere === cantiere), metti = x => { const prezzo = x.prezzo == null ? null : due(x.prezzo); r.push({ ...x, prima: due(x.prima || 0), qta: due(x.qta), totale: due((x.prima || 0) + x.qta), prezzo, importo: prezzo == null ? null : due(due(x.qta) * prezzo) }); if (x.valore) { const u = r.at(-1), q = n => due(x.valore * n / x.contratto); u.importo = due(q(u.totale) - q(u.prima)); } }; // del computo importato si divide l'importo: a fine lavori il totale torna esatto
      cc.filter(c => !c.extra).forEach(c => {
        const p = mese ? E.quantita(c, d => prima(d, mese)) : 0, q = E.quantita(c, d => nel(d, mese)), ss = E.storia(c).filter(m => nel(m.data, mese));
        if (!p && !q) return;
        metti({ uid: c.uid, chiave: c.uid, tipo: 'Computo', valore: c.offerta_uid ? c.valore : null, codice: c.codice || (c.offerta_uid ? 'V.' + c.posizione : ''), descrizione: c.titolo || c.descrizione, estesa: c.offerta_uid ? c.descrizione : '', unita: num(c.quantita) ? c.unita || 'cad' : 'corpo', contratto: num(c.quantita) || 1, prima: p, qta: q, prezzo: E.prezzo(c), data: ss.at(-1)?.data || '', misure: ss.map(m => ({ data: m.data, testo: m.nota || 'Lavoro eseguito', qta: due(m.fatto) })) });
      });
      cc.filter(c => c.extra && c.extra_stato !== 'Rifiutato').forEach(c => {
        const o = E.ore(c, lavoro, mese), g = num(c.giornata), t = num(c.tariffa_ora), n = o.persone.length, data = lavoro.filter(l => l.uid === c.uid && nel(l.data, mese)).map(l => l.data).sort().at(-1) || c.finito_il || c.dal || c.richiesto_il || '', base = { uid: c.uid, tipo: 'Extra', stato: c.extra_stato || 'Da chiedere', data };
        if (o.ore) { const testo = `${n ? `${n} ${n === 1 ? 'persona' : 'persone'}, ` : ''}${E.it(o.ore)} ore in totale${g ? `, pari a ${E.it(o.giornate)} giornate da ${g} ore` : ''}`; metti({ ...base, chiave: c.uid + ':ore', codice: c.codice || '', descrizione: `${c.descrizione} - manodopera`, nota: testo, unita: g ? 'gg' : 'h', qta: g ? o.giornate : o.ore, prezzo: t == null ? null : t * (g || 1), misure: [{ data, testo, qta: g ? o.giornate : o.ore }] }); }
        if (nel(c.dal || c.richiesto_il || data, mese)) (c.voci || []).forEach((v, i) => metti({ ...base, chiave: c.uid + ':' + (v.id || i), codice: `${c.codice || 'EX'}.${i + 1}`, descrizione: v.descrizione, nota: v.tipo, unita: v.unita || 'cad', qta: Number(v.qta), prezzo: num(v.prezzo), misure: [{ data, testo: v.tipo, qta: Number(v.qta) }] }));
      });
      const som = f => due(r.filter(f).reduce((t, x) => t + (x.importo || 0), 0));
      return { righe: r, lavori: som(x => x.tipo === 'Computo'), extra: som(x => x.tipo === 'Extra'), totale: som(() => true), avvisi: E.avvisi(r, cc) };
    },
    avvisi(r, cc) {
      const a = [], senza = r.filter(x => x.prezzo == null), nuovi = [...new Set(r.filter(x => x.tipo === 'Extra' && x.stato !== 'Accettato').map(x => cc.find(c => c.uid === x.uid)?.descrizione))], oltre = r.filter(x => x.contratto && x.totale > x.contratto + 0.005);
      if (senza.length) a.push('Senza prezzo: ' + senza.map(x => x.descrizione).join(', ')); if (nuovi.length) a.push('Extra non ancora accettati dalla commessa: ' + nuovi.join(', ')); if (oltre.length) a.push('Più della quantità di contratto: ' + oltre.map(x => x.descrizione).join(', '));
      const cod = r.map(x => x.codice); if (r.some(x => !x.codice)) a.push('Senza codice: ' + r.filter(x => !x.codice).map(x => x.descrizione).join(', ')); if (new Set(cod.filter(Boolean)).size < cod.filter(Boolean).length) a.push('Ci sono codici uguali: ogni riga deve avere il suo');
      return a;
    },
    it: n => Number(n).toLocaleString('it-IT', { maximumFractionDigits: 2 }),
    // Foglio per Excel: separato da punto e virgola, con la virgola nei numeri. Un testo che inizia con = non diventa una formula.
    csv(R) {
      const q = s => { const t = String(s ?? ''); return '"' + (/^[=+\-@\t]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }, n = x => x == null ? '' : x.toFixed(2).replace('.', ',');
      return '\ufeff' + [['Tipo', 'Codice', 'Descrizione', 'Nota', 'U.M.', 'Prima', 'Periodo', 'Totale', 'Prezzo unitario', 'Importo periodo'].map(q).join(';'), ...R.righe.map(x => [q(x.tipo), q(x.codice), q(x.descrizione), q(x.nota), q(x.unita), n(x.prima), n(x.qta), n(x.totale), n(x.prezzo), n(x.importo)].join(';')), ['', '', q('Totale'), '', '', '', '', '', '', n(R.totale)].join(';')].join('\r\n');
    },
    // Formato di scambio XPWE di PriMus: elenco prezzi, poi le voci con le loro misure.
    xpwe({ R, cantiere, cliente = '', oggetto = '', oggi }) {
      const x = s => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]), t = (n, v = '') => `<${n}>${x(v)}</${n}>`, d = s => (s || oggi).split('-').reverse().join('/'), gruppi = ['Computo', 'Extra'].filter(g => R.righe.some(r => r.tipo === g && r.qta)), vv = Ext.pari(R), nomi = { Computo: 'Lavori a computo', Extra: 'Lavori extra' };
      const voce = (r, i) => `<EPItem ID="${i + 1}">${t('TipoEP', 0)}${t('Tariffa', r.codice || 'V.' + (i + 1))}${t('Articolo')}${t('DesRidotta', r.descrizione.slice(0, 120))}${t('DesEstesa', [r.estesa || r.descrizione, r.nota].filter(Boolean).join(' - '))}${t('DesBreve', r.descrizione.slice(0, 60))}${t('UnMisura', r.unita)}${t('Prezzo1', r.prezzo ?? 0)}${[2, 3, 4, 5].map(n => t('Prezzo' + n, 0)).join('')}${t('IDSpCap', 0)}${t('IDCap', 0)}${t('IDSbCap', 0)}${t('Flags', 0)}${t('Data', '30/12/1899')}${t('AdrInternet')}<PweEPAnalisi></PweEPAnalisi></EPItem>`;
      const mis = (r, i) => `<VCItem ID="${i + 1}">${t('IDEP', i + 1)}${t('Quantita', r.qta)}${t('DataMis', d(r.data))}${t('Flags', 0)}${t('IDSpCat', 0)}${t('IDCat', gruppi.indexOf(r.tipo) + 1)}${t('IDSbCat', 0)}<PweVCMisure>${E.quadra(r).map((m, j) => `<RGItem ID="${j + 1}">${t('IDVV', -2)}${t('Descrizione', (m.data ? d(m.data) + ' - ' : '') + m.testo)}${t('PartiUguali', m.qta)}${t('Lunghezza')}${t('Larghezza')}${t('HPeso')}${t('Quantita', m.qta)}${t('Flags', 0)}</RGItem>`).join('')}</PweVCMisure></VCItem>`;
      return `<?xml version="1.0" encoding="UTF-8"?>\n<PweDocumento>${t('CopyRight', 'Copyright ACCA software S.p.A.')}${t('TipoDocumento', 1)}${t('TipoFormato', 'XMLPwe')}${t('Versione')}${t('SourceVersione', '1.0')}${t('SourceNome', 'Cristini P&M')}${t('FileNameDocumento')}<PweDatiGenerali><PweDGProgetto><PweDGDatiGenerali>${t('PercPrezzi', 0)}${t('Comune')}${t('Provincia')}${t('Oggetto', oggetto || cantiere)}${t('Committente', cliente)}${t('Impresa', 'Cristini P&M Impianti Tecnologici S.r.l.')}${t('ParteOpera')}</PweDGDatiGenerali></PweDGProgetto><PweDGCapitoliCategorie><PweDGCategorie>${gruppi.map((g, i) => `<DGCategorieItem ID="${i + 1}">${t('DesSintetica', nomi[g])}${t('DesEstesa')}${t('DataInit', d(oggi))}${t('Durata', 0)}${t('CodFase')}${t('Percentuale', 0)}${t('Codice')}</DGCategorieItem>`).join('')}</PweDGCategorie></PweDGCapitoliCategorie></PweDatiGenerali><PweMisurazioni><PweElencoPrezzi>${vv.map(voce).join('')}</PweElencoPrezzi><PweVociComputo>${vv.map(mis).join('')}</PweVociComputo></PweMisurazioni></PweDocumento>`;
    },
    // PriMus moltiplica quantità per prezzo con due decimali: la differenza di pochi centesimi va in una riga a parte, così il totale è quello del SAL.
    pari(R) { const vv = R.righe.filter(r => r.qta), diff = due((R.totale ?? 0) - vv.reduce((t, r) => t + due(due(r.qta) * due(r.prezzo ?? 0)), 0)); return Math.abs(diff) < 0.005 || R.righe.some(r => r.prezzo == null) ? vv : [...vv, { tipo: vv[0].tipo, codice: 'ARR', descrizione: 'Arrotondamento', unita: 'corpo', qta: diff < 0 ? -1 : 1, prezzo: Math.abs(diff), data: vv[0].data, misure: [{ testo: 'Arrotondamento', qta: diff < 0 ? -1 : 1 }] }]; },
    // Le misure arrotondate devono fare esattamente la quantità della riga.
    quadra(r) { const mm = r.misure.map(m => ({ ...m })), diff = due(r.qta - mm.reduce((t, m) => t + m.qta, 0)); if (diff && mm.length) mm.at(-1).qta = due(mm.at(-1).qta + diff); return mm.length ? mm : [{ data: r.data, testo: r.descrizione, qta: r.qta }]; }
  };
  return E;
})(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./computi.js'), require('./bilancio.js')] : [Acq, Cmp, Bil]));
if (typeof module !== 'undefined') module.exports = Ext;
else window.ExtUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K, h = n => Ext.it(n) + ' h', picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '', valori = () => puo('pagamenti') || puo('commessa');
  const COL = { 'Da chiedere': 'b-warn', 'Chiesto alla commessa': 'b-cyan', Accettato: 'b-ok', Rifiutato: 'b-gray' }, trova = uid => CmpUI.computi().find(c => c.uid === uid);
  const lavoro = (cantiere, computi = CmpUI.computi()) => Cmp.lavoro({ cantiere, computi, rapporti: DB_DATA.rapporti, quote: Regole.quote(DB_DATA.rapporti), oggi: oggi() });
  const importo = (c, o) => { const t = c.tariffa_ora === '' || c.tariffa_ora == null ? null : Number(c.tariffa_ora), g = Number(c.giornata) || 0, man = t == null ? null : Acq.cent((g ? o.giornate : o.ore) * t * (g || 1)), voci = Acq.cent((c.voci || []).reduce((s, v) => s + (Number(v.qta) || 0) * (Number(v.prezzo) || 0), 0)); return { man, voci, tot: Acq.cent((man || 0) + voci) }; };
  const conversione = o => `${h(o.ore)} = <strong>${Ext.it(Ext.giornate(o.ore, 8))} giornate da 8 h</strong> oppure ${Ext.it(Ext.giornate(o.ore, 11))} da 11 h`;

  /* ---------- avanzamento, dal rapporto degli operai ---------- */
  let M = null;
  function avanza(uid) {
    const c = trova(uid), misura = Number(c.quantita) > 0; M = { c, mm: (c.misure || []).length ? c.misure.map(m => ({ ...m })) : Ext.storia(c).map(({ data, perc }) => ({ data, perc, nota: '' })) };
    const l = lavoro(c.cantiere).filter(x => x.uid === uid), rr = (c.offerta_uid ? DB_DATA.rapporti.filter(r => r.cantiere === c.cantiere && r.descrizione) : [...new Set(l.map(x => x.r))]).sort((a, b) => b.data.localeCompare(a.data)).slice(0, 12);
    K.modulo({ tipo: 'computo', x: c, leggi: leggiMisure }, 'Avanzamento · ' + (c.titolo || c.descrizione), `${c.offerta_uid ? `<details class="acq-ddt"><summary style="cursor:pointer">Testo completo del computo</summary><div style="white-space:pre-line;margin-top:8px;font-size:13px">${attr(c.descrizione)}</div></details>` : ''}<div class="acq-ddt"><strong>Cosa hanno scritto nei rapporti</strong>${rr.length ? `<div class="table-wrap" style="max-height:230px;overflow:auto;margin-top:8px"><table><tbody>${rr.map(r => `<tr><td style="white-space:nowrap">${formatDateIT(r.data)}</td><td>${attr(r.dipendente)}</td><td>${attr(r.descrizione || '-')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="acq-aiuto">Ancora nessun rapporto su questo lavoro.</div>'}</div>
      <div class="form-grid">${campo('exMData', 'Giorno *', oggi(), 'type="date"')}${misura ? campo('exMQta', `Fatto adesso (${c.unita || 'quantità'})`, '', 'inputmode="decimal" placeholder="Es. 12,5"') : ''}${campo('exMPerc', misura ? 'oppure totale fatto %' : 'Totale fatto fino a oggi % *', '', 'inputmode="decimal" placeholder="Es. 40"')}${campo('exMNota', 'Nota', '', 'placeholder="Es. corridoio piano terra"')}</div><button type="button" class="btn btn-primary btn-xs" onclick="ExtUI.piuMisura()">+ Aggiungi</button><div id="exMis" style="margin-top:14px"></div>`);
    misure();
  }
  function misure() {
    const c = { ...M.c, misure: M.mm, avanzamento: null, finito_il: M.c.finito_il }, s = M.mm.length ? Ext.storia(c) : [], u = attr(c.unita || '');
    $('exMis').innerHTML = s.length ? `<div class="table-wrap"><table><thead><tr><th>Giorno</th><th class="num">Fatto</th><th class="num">Totale</th><th>Nota</th><th></th></tr></thead><tbody>${s.map(m => { const i = M.mm.findIndex(y => y.data === m.data && y.qta === m.qta && y.perc === m.perc && y.nota === m.nota), p = Number(c.quantita) > 0; return `<tr><td>${formatDateIT(m.data)}</td><td class="num">${p ? Ext.it(m.fatto) + ' ' + u : Ext.it(m.fatto * 100) + '%'}</td><td class="num"><strong>${p ? Ext.it(m.totale) + ' ' + u + ' · ' : ''}${Ext.it(m.percento)}%</strong></td><td>${attr(m.nota || '-')}${picc(attr(m.chi || ''))}</td><td>${i < 0 ? '' : `<button type="button" class="btn btn-outline btn-xs" onclick="ExtUI.menoMisura(${i})">Togli</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="acq-aiuto">Ancora nessun avanzamento scritto.</div>';
  }
  function piuMisura() {
    const v = id => $(id)?.value.trim() || '', data = v('exMData'), q = Acq.num(v('exMQta')), p = Acq.num(v('exMPerc')); if (!data || data > oggi()) return errore('Controlla il giorno.'), false;
    if ((q == null) === (p == null)) return errore(q == null ? 'Scrivi quanto è stato fatto.' : 'Scrivi la quantità oppure la percentuale, non tutte e due.'), false; if (Number.isNaN(q) || Number.isNaN(p) || q === 0 || (p != null && !(p >= 0 && p <= 100))) return errore('Controlla il numero.'), false;
    if (p != null && !(Number(M.c.quantita) > 0) && p % 1) return errore('Questo lavoro è a corpo: usa una percentuale intera, per esempio 45. Con i decimali PriMus arrotonda e l\'importo cambia.'), false;
    M.mm.push({ data, ...(q != null ? { qta: q } : { perc: p }), nota: v('exMNota'), chi: K.io().nome }); ['exMQta', 'exMPerc', 'exMNota'].forEach(id => { if ($(id)) $(id).value = ''; }); misure(); return true;
  }
  function leggiMisure() {
    if (($('exMQta')?.value.trim() || $('exMPerc').value.trim()) && !piuMisura()) return null;
    const c = { ...M.c, misure: M.mm }, s = M.mm.length ? Ext.storia(c) : []; if (s.some(m => m.totale < -0.005)) { errore('Il totale diventa negativo: controlla le quantità.'); return null; }
    return { ...CmpUI.pulisci(M.c), misure: M.mm, ...(M.c.finito_il ? { avanzamento: 100, avanzamento_il: M.c.finito_il } : M.mm.length ? Ext.avanzamento(c) : { avanzamento: null, avanzamento_il: '' }) };
  }

  /* ---------- lavoro extra ---------- */
  let X = null;
  const sett = () => (DB_DATA.settori || []).find(s => Ext.eExtra(s)) || 'EXTRA';
  function apri(uid, cantiere, base) {
    const tutti = CmpUI.computi(), v = valori(), c = trova(uid) || { uid: crypto.randomUUID(), versione: 0, extra: true, cantiere: cantiere || '', codice: cantiere ? Ext.codice(tutti, cantiere) : '', extra_stato: 'Da chiedere', richiesto_il: oggi(), dal: oggi(), settore: sett(), persone: [], voci: [], ...base };
    X = { ...c, persone: [...(c.persone || [])], voci: (c.voci || []).map(x => ({ ...x })) };
    K.modulo({ tipo: 'computo', x: c, leggi }, (c.versione ? 'Lavoro extra' : 'Nuovo lavoro extra') + (c.cantiere ? ' · ' + c.cantiere : ''), `<div class="form-grid">${scelta('exCant', 'Cantiere o manutenzione *', [['', 'Scegli...'], ...new Set([c.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], c.cantiere, 'onchange="ExtUI.cambia()"')}${campo('exCod', 'Codice', c.codice)}${scelta('exStato', 'Richiesta alla commessa', Ext.STATI, c.extra_stato || 'Da chiedere')}${campo('exDesc', 'Lavoro extra *', c.descrizione, 'placeholder="Es. Scavo del pozzo"', 'span-2')}
      ${campo('exChi', 'Chi lo ha chiesto', c.richiesto_da, 'placeholder="Es. direttore lavori"')}${scelta('exCome', 'Come', [['', 'Scegli...'], 'Telefono', 'Email', 'WhatsApp', 'Di persona'], c.richiesto_come)}${campo('exIl', 'Chiesto il', c.richiesto_il, 'type="date"')}${campo('exDal', 'Iniziato il', c.dal, 'type="date" onchange="ExtUI.cambia()"')}${campo('exFin', 'Finito il', c.finito_il, 'type="date" onchange="ExtUI.cambia()"')}</div>
      <div class="acq-ddt"><strong>Chi ci lavora</strong> <span class="acq-aiuto">le ore arrivano da sole quando nel rapporto scelgono il settore EXTRA</span><div id="exGente" class="sq-scelta"></div></div>
      <div class="acq-ddt"><strong>⏱️ Ore e giornate</strong><div id="exOre" style="margin:10px 0"></div><div class="form-grid" style="margin:0">${campo('exUsa', 'Ore totali, se vuoi correggerle', nIn(c.ore_usate), 'inputmode="decimal" placeholder="Vuoto = dai rapporti" onchange="ExtUI.cambia()"')}${v ? campo('exTar', 'Tariffa per ora €', nIn(c.tariffa_ora), 'inputmode="decimal" placeholder="Quanto paga la commessa" onchange="ExtUI.cambia()"') : ''}</div></div>
      <div class="acq-ddt"><strong>📦 Materiali e attrezzature</strong><div id="exVoci" style="margin-top:10px"></div></div><div id="exTot"></div>${campo('exNote', 'Note', c.note)}`,
      c.versione && !c._attesa ? `<button type="button" class="btn btn-outline" onclick="ExtUI.elimina('${c.uid}')">Elimina</button>` : '');
    disegna();
  }
  function raccogli() { const v = id => $(id).value.trim(); Object.assign(X, { cantiere: v('exCant'), dal: v('exDal'), finito_il: v('exFin'), ore_usate: Acq.num(v('exUsa')) ?? '', ...($('exTar') ? { tariffa_ora: Acq.num(v('exTar')) ?? '' } : {}) }); }
  const ordini = () => puo('prezzi') ? K.ordini().filter(o => o.cantiere === X.cantiere && o.stato !== 'Annullato') : [];
  function disegna() {
    const gente = [...new Set([...X.persone, ...(DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^admin$/i.test(d.ruolo || '')).map(d => d.nome).sort()])];
    $('exGente').innerHTML = gente.map(n => { const si = X.persone.includes(n); return `<button type="button" class="${si ? 'all-squadra' : ''}" aria-pressed="${si}" data-n="${attr(n)}" onclick="ExtUI.persona(this.dataset.n)">${si ? '✓ ' : '+ '}${attr(n)}</button>`; }).join('');
    const o = X.cantiere ? Ext.ore(X, lavoro(X.cantiere, [...CmpUI.computi().filter(c => c.uid !== X.uid), X])) : { ore: 0, persone: [], giornate: 0, giornoPiuLungo: 0 }, g = Number(X.giornata) || 0, v = valori();
    $('exOre').innerHTML = `<div class="sq-scelta" style="margin:0 0 10px" role="group" aria-label="Come contare le ore">${[[0, 'Ore'], [8, 'Giornate da 8 h'], [11, 'Giornate da 11 h']].map(([n, t]) => `<button type="button" class="${g === n ? 'all-squadra' : ''}" aria-pressed="${g === n}" onclick="ExtUI.giornata(${n})">${g === n ? '✓ ' : ''}${t}</button>`).join('')}</div>
      ${o.ore ? `<div class="ext-conv"><span>Alla commessa</span><strong>${g ? `${Ext.it(o.giornate)} giornate da ${g} h` : h(o.ore)}</strong><small>${o.corretto ? 'ore corrette a mano' : 'ore vere dei rapporti'}: ${h(o.ore)}${o.giornoPiuLungo > 8.005 && !o.corretto ? ` · giornata più lunga ${h(o.giornoPiuLungo)}` : ''}</small></div>${o.persone.length ? `<div class="table-wrap"><table><thead><tr><th>Persona</th><th class="num">Giorni in cantiere</th><th class="num">Ore</th><th class="num">Giornate da 8 h</th><th class="num">Giornate da 11 h</th></tr></thead><tbody>${o.persone.map(p => `<tr><td>${attr(p.nome)}</td><td class="num">${p.giorni}</td><td class="num"><strong>${h(p.ore)}</strong></td><td class="num">${Ext.it(Ext.giornate(p.ore, 8))}</td><td class="num">${Ext.it(Ext.giornate(p.ore, 11))}</td></tr>`).join('')}</tbody></table></div>` : ''}` : '<div class="acq-aiuto">Ancora nessuna ora nel settore EXTRA per queste persone e queste date.</div>'}`;
    const oo = ordini(); $('exVoci').innerHTML = (X.voci.length ? `<div class="table-wrap"><table class="acq-righe"><thead><tr><th>Tipo</th><th style="min-width:180px">Cosa</th><th>U.M.</th><th class="num">Quantità</th>${v ? '<th class="num">Prezzo €</th>' : ''}<th></th></tr></thead><tbody>${X.voci.map((x, i) => { const inp = (k, et, extra = '') => `<input aria-label="${et}" value="${attr(['qta', 'prezzo'].includes(k) ? nIn(x[k]) : x[k] || '')}" onchange="ExtUI.voce(${i},'${k}',this.value)" ${extra}>`; return `<tr><td><select aria-label="Tipo" onchange="ExtUI.voce(${i},'tipo',this.value)">${['Materiale', 'Attrezzatura'].map(t => `<option ${t === x.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></td><td>${inp('descrizione', 'Cosa')}${picc(x.ordine ? 'dall\'ordine ' + attr(x.ordine) : '')}</td><td>${inp('unita', 'Unità', 'style="width:70px"')}</td><td class="num">${inp('qta', 'Quantità', 'inputmode="decimal" style="width:90px"')}</td>${v ? `<td class="num">${inp('prezzo', 'Prezzo', 'inputmode="decimal" style="width:100px"')}</td>` : ''}<td><button type="button" class="btn btn-outline btn-xs" onclick="ExtUI.menoVoce(${i})">Togli</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="acq-aiuto" style="margin-bottom:8px">Aggiungi quello che si compra per questo lavoro e le attrezzature già concordate.</div>') + `<div class="acq-az" style="justify-content:flex-start;margin-top:8px"><button type="button" class="btn btn-outline btn-xs" onclick="ExtUI.piuVoce('Materiale')">+ Materiale</button><button type="button" class="btn btn-outline btn-xs" onclick="ExtUI.piuVoce('Attrezzatura')">+ Attrezzatura</button>${oo.length ? `<select aria-label="Prendi i materiali da un ordine" style="max-width:280px" onchange="ExtUI.daOrdine(this.value)"><option value="">Prendi da un ordine...</option>${oo.map(y => `<option value="${y.uid}">${attr([y.numero, y.oggetto].filter(Boolean).join(' · '))}</option>`).join('')}</select>` : ''}</div>`;
    const t = importo(X, o); $('exTot').innerHTML = v ? `<div class="cmp-tot" style="margin-bottom:14px"><div><span>Manodopera</span><strong>${t.man == null ? 'manca la tariffa' : formatEuroIT(t.man)}</strong></div><div><span>Materiali e attrezzature</span><strong>${formatEuroIT(t.voci)}</strong></div><div><span>Totale da chiedere, senza IVA</span><strong>${formatEuroIT(t.tot)}</strong></div></div>` : '';
  }
  const tocca = () => { K.sporca(); disegna(); };
  function leggi(F) {
    raccogli(); const v = id => $(id).value.trim(), no = t => { errore(t); return null; };
    const d = { ...CmpUI.pulisci(F.x), extra: true, settore: F.x.settore || sett(), cantiere: X.cantiere, codice: v('exCod'), descrizione: v('exDesc'), extra_stato: v('exStato'), richiesto_da: v('exChi'), richiesto_come: v('exCome'), richiesto_il: v('exIl'), dal: X.dal, finito_il: X.finito_il, persone: X.persone, giornata: X.giornata || null, ore_usate: X.ore_usate === '' ? null : X.ore_usate, note: v('exNote'), voci: X.voci.map(({ id, tipo, descrizione, unita, qta, prezzo, ordine }) => ({ id, tipo, descrizione: (descrizione || '').trim(), unita: unita || '', qta, ordine: ordine || '', ...(valori() ? { prezzo: prezzo === '' ? null : prezzo ?? null } : {}) })) };
    if (valori()) d.tariffa_ora = X.tariffa_ora === '' ? null : X.tariffa_ora ?? null;
    if (!d.cantiere) return no('Scegli il cantiere.'); if (!d.descrizione) return no('Scrivi il lavoro extra.'); if (d.finito_il > oggi()) return no('La data di fine è nel futuro.'); if (d.finito_il && d.dal && d.finito_il < d.dal) return no('La fine è prima dell\'inizio.');
    if (Number.isNaN(d.ore_usate) || d.ore_usate < 0 || Number.isNaN(d.tariffa_ora) || d.tariffa_ora < 0) return no('Controlla ore e tariffa.'); if (d.voci.some(x => !x.descrizione || !(x.qta > 0) || Number.isNaN(x.prezzo) || x.prezzo < 0)) return no('Per ogni materiale o attrezzatura scrivi cosa è e la quantità.');
    if (d.codice && CmpUI.computi().some(c => c.uid !== d.uid && c.cantiere === d.cantiere && Acq.chiave(c.codice || '') === Acq.chiave(d.codice))) return no('Questo codice esiste già nel cantiere.');
    return d;
  }
  function daOrdine(uid) { const o = ordini().find(x => x.uid === uid); if (!o) return; raccogli(); X.voci.push(...o.righe.map(r => ({ id: crypto.randomUUID(), tipo: 'Materiale', descrizione: r.descrizione, unita: r.unita, qta: Number(r.qta), prezzo: r.prezzo == null ? null : Math.round(r.prezzo / (r.moltiplicatore || 1) * (1 - (r.sconto || 0) / 100) * 100) / 100, ordine: o.numero || '' }))); tocca(); }
  function elimina(uid) { if (!confirm('Eliminare questo lavoro extra?')) return; const c = trova(uid); K.chiudi(); K.accoda('computo', { ...CmpUI.pulisci(c), annullata: true }); }

  // Scheda degli extra dentro un cantiere.
  function scheda(cantiere) {
    const ll = lavoro(cantiere), ee = CmpUI.computi().filter(c => c.extra && c.cantiere === cantiere), da = Ext.daRegistrare(ll), v = valori(), c = attr(cantiere);
    return `<div class="card"><div class="card-head"><h3>➕ Lavori extra · ${c}</h3><button class="btn btn-ok btn-xs no-print" data-c="${c}" onclick="ExtUI.apri('', this.dataset.c)">+ Lavoro extra</button></div>${da ? `<div class="spe-manca" style="margin:12px 16px 0"><span>${h(da.ore)} scritte nel settore EXTRA da ${da.persone.map(attr).join(', ')} non hanno ancora un lavoro extra.</span><button class="btn btn-primary btn-xs no-print" data-c="${c}" onclick="ExtUI.registra(this.dataset.c)">Crea già compilato</button></div>` : ''}
      ${ee.length ? `<div class="table-wrap"><table><thead><tr><th style="min-width:180px">Lavoro</th><th>Chi e quante ore</th><th class="num">Giornate da 8 h</th><th class="num">Alla commessa</th>${v ? '<th class="num">Da chiedere</th>' : ''}<th>Richiesta</th><th></th></tr></thead><tbody>${ee.map(x => { const o = Ext.ore(x, ll), g = Number(x.giornata) || 0, t = importo(x, o); return `<tr><td><strong>${attr([x.codice, x.descrizione].filter(Boolean).join(' · '))}</strong>${K.segno(x)}${picc([x.richiesto_da && 'chiesto da ' + attr(x.richiesto_da), x.richiesto_come && attr(x.richiesto_come.toLowerCase()), x.richiesto_il && formatDateIT(x.richiesto_il)].filter(Boolean).join(' · '))}${picc((x.voci || []).map(y => `${Ext.it(y.qta)} ${attr(y.unita)} ${attr(y.descrizione)}`).join(', '))}</td><td>${o.persone.map(p => `${attr(p.nome)} ${h(p.ore)}`).join('<br>') || '-'}${picc(x.finito_il ? 'finito il ' + formatDateIT(x.finito_il) : 'in corso')}</td><td class="num">${Ext.it(Ext.giornate(o.ore, 8))}</td><td class="num"><strong>${g ? `${Ext.it(o.giornate)} gg da ${g} h` : h(o.ore)}</strong></td>${v ? `<td class="num"><strong>${formatEuroIT(t.tot)}</strong>${t.man == null && o.ore ? picc('manca la tariffa') : ''}</td>` : ''}<td><span class="badge ${COL[x.extra_stato || 'Da chiedere']}" style="white-space:normal">${x.extra_stato || 'Da chiedere'}</span></td><td><button class="btn btn-outline btn-xs no-print" onclick="ExtUI.apri('${x.uid}')">Apri</button></td></tr>`; }).join('')}</tbody></table></div>` : '<div class="card-body" style="color:var(--muted)">Nessun lavoro extra registrato.</div>'}</div>`;
  }
  function registra(cantiere) { const d = Ext.daRegistrare(lavoro(cantiere)); apri('', cantiere, { persone: d.persone, dal: d.dal, richiesto_il: '', descrizione: (d.testi[0] || '').slice(0, 120), note: d.testi.slice(1).join(' / ').slice(0, 400) }); }

  /* ---------- relazione per la commessa ---------- */
  let sc = '', sm = null;
  const cliente = c => (K.dati().contratti || []).find(x => x.cantiere === c && x.cliente)?.cliente || '';
  const daInizio = c => Ext.righe({ cantiere: c, computi: CmpUI.computi(), lavoro: lavoro(c), mese: '' });
  const calcola = () => Ext.righe({ cantiere: sc, computi: CmpUI.computi(), lavoro: lavoro(sc), mese: sm });
  function render() {
    const box = $('relLista'); if (!puo('commessa')) { box.innerHTML = ''; return; } if (CURRENT_TAB !== 'relazione') return; sm ??= oggi().slice(0, 7);
    const ll = [...new Set(CmpUI.computi().map(c => c.cantiere))].sort(); if (!ll.includes(sc)) sc = ll[0] || '';
    $('relCant').innerHTML = ll.map(c => `<option ${c === sc ? 'selected' : ''}>${attr(c)}</option>`).join('') || '<option value="">Nessun computo</option>'; $('relMese').value = sm; $('relTasti').style.display = sc ? 'flex' : 'none'; $('relSal').style.display = puo('salTecnico') ? '' : 'none'; $('relStampe').style.display = sc ? 'flex' : 'none'; $('relInt').style.display = puo('offerte') ? '' : 'none';
    if (!sc) { box.innerHTML = '<div class="card" style="padding:22px;color:var(--muted)">Ancora nessun cantiere con computi o lavori extra.</div>'; return; }
    const R = calcola(); updatePrintMeta('Relazione lavori · ' + sc + (sm ? ' · ' + formatMonthIT(sm) : ' · da inizio lavori'));
    box.innerHTML = (R.avvisi.length ? `<div class="card no-print"><div class="card-head"><h3>⚠️ Da controllare prima di inviare</h3></div><div class="card-body">${R.avvisi.map(a => `<div style="padding:4px 0">${attr(a)}</div>`).join('')}</div></div>` : '') + tabella(R) + '<div class="no-print" style="margin-top:16px">' + scheda(sc) + '</div>';
  }
  function tabella(R) {
    const E = n => n == null ? '<span class="badge b-warn">manca</span>' : formatEuroIT(n), q = n => n ? Ext.it(n) : '-';
    const parte = (t, tipo, tot) => { const l = R.righe.filter(r => r.tipo === tipo); return !l.length ? '' : `<tr class="acq-tot"><td colspan="${sm ? 8 : 6}"><strong>${t}</strong></td></tr>${l.map(r => `<tr><td>${attr(r.codice || '-')}</td><td><strong>${attr(r.descrizione)}</strong>${picc(attr(r.nota || ''))}</td><td>${attr(r.unita)}</td>${sm ? `<td class="num">${q(r.prima)}</td>` : ''}<td class="num"><strong>${q(r.qta)}</strong></td>${sm ? `<td class="num">${q(r.totale)}</td>` : ''}<td class="num">${E(r.prezzo)}</td><td class="num"><strong>${E(r.importo)}</strong></td></tr>`).join('')}<tr><td colspan="${sm ? 7 : 5}" style="text-align:right">Totale ${t.toLowerCase()}</td><td class="num"><strong>${formatEuroIT(tot)}</strong></td></tr>`; };
    return `<div class="card"><div class="card-head"><h3>📄 ${attr(sc)}${cliente(sc) ? ' · ' + attr(cliente(sc)) : ''} · ${sm ? formatMonthIT(sm) : 'da inizio lavori'}</h3></div><div class="table-wrap"><table><thead><tr><th>Codice</th><th style="min-width:200px">Lavoro</th><th>U.M.</th>${sm ? '<th class="num">Prima</th>' : ''}<th class="num">${sm ? 'Nel mese' : 'Fatto'}</th>${sm ? '<th class="num">Totale</th>' : ''}<th class="num">Prezzo</th><th class="num">Importo</th></tr></thead><tbody>${parte('Lavori a computo', 'Computo', R.lavori)}${parte('Lavori extra', 'Extra', R.extra)}${R.righe.length ? `<tr class="acq-tot"><td colspan="${sm ? 7 : 5}" style="text-align:right"><strong>Totale senza IVA</strong></td><td class="num"><strong>${formatEuroIT(R.totale)}</strong></td></tr>` : `<tr><td colspan="8">Nessun lavoro in questo periodo.</td></tr>`}</tbody></table></div></div>`;
  }
  function salvaFile(tipo, nome, t) {
    const a = document.createElement('a'), u = URL.createObjectURL(new Blob([t], { type: tipo === 'xpwe' ? 'application/xml' : 'text/csv' }));
    a.href = u; a.download = nome.replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim() + '.' + tipo; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000);
  }
  function scarica(tipo) {
    const R = calcola(), nome = ('Relazione ' + sc + ' ' + (sm || 'totale')).replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim(); if (!R.righe.some(r => r.qta)) { showAlert('relAlert', 'Nessun lavoro in questo periodo.', 'alert-warn'); return; }
    if (R.avvisi.length && !confirm('Attenzione:\n\n• ' + R.avvisi.join('\n• ') + '\n\nCreare il file lo stesso?')) return;
    const t = tipo === 'xpwe' ? Ext.xpwe({ R, cantiere: sc, cliente: cliente(sc), oggetto: sc + (sm ? ' - ' + formatMonthIT(sm) : ''), oggi: oggi() }) : Ext.csv(R);
    salvaFile(tipo, nome, t); showAlert('relAlert', tipo === 'xpwe' ? 'File per PriMus creato. In PriMus aprilo come documento XPWE e controlla i totali prima di inviarlo.' : 'File per Excel creato.', 'alert-ok');
  }
  return { avanza, piuMisura, menoMisura(i) { M.mm.splice(i, 1); K.sporca(); misure(); }, apri, cambia() { raccogli(); if (!$('exCod').value && X.cantiere) $('exCod').value = Ext.codice(CmpUI.computi(), X.cantiere); tocca(); }, persona(n) { raccogli(); X.persone = X.persone.includes(n) ? X.persone.filter(x => x !== n) : [...X.persone, n]; tocca(); }, giornata(n) { raccogli(); X.giornata = n || null; tocca(); },
    voce(i, k, v) { raccogli(); X.voci[i][k] = ['qta', 'prezzo'].includes(k) ? Acq.num(v) : v; tocca(); }, piuVoce(tipo) { raccogli(); X.voci.push({ id: crypto.randomUUID(), tipo, descrizione: '', unita: 'cad', qta: 1, prezzo: null }); tocca(); }, menoVoce(i) { raccogli(); X.voci.splice(i, 1); tocca(); }, daOrdine, elimina, scheda, registra, conversione,
    render, scegli() { sc = $('relCant').value; sm = $('relMese').value; render(); }, tutto() { sm = ''; render(); }, scarica, salvaFile, daInizio, sal() { const c = sc; document.getElementById('nav-sal').click(); SalUI.nuovo(c); } };
})();
