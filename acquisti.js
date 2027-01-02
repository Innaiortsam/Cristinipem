// Acquisti: fornitori, preventivi, prezzi e ordini. Solo ufficio; i dati arrivano dal server già filtrati per permesso.
const Acq = {
  // "1.234,56" · "11,90" · "11.90" · "1.250" (punto delle migliaia) → numero; vuoto → null; non valido → NaN
  num(t) {
    let s = String(t ?? '').replace(/[€\s]/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  },
  unitario: r => r.prezzo == null ? null : Math.round(r.prezzo / (r.moltiplicatore || 1) * (1 - (r.sconto || 0) / 100) * 1e6) / 1e6,
  cent: n => Math.round((n + Number.EPSILON) * 100) / 100,
  // Trasporto con IVA al 22%.
  totali(righe, trasporto) {
    let imponibile = trasporto || 0, iva = (trasporto || 0) * 0.22;
    righe.forEach(r => { const t = Acq.cent((Acq.unitario(r) || 0) * (r.qta || 0)); imponibile += t; iva += t * (r.iva ?? 22) / 100; });
    imponibile = Acq.cent(imponibile); iva = Acq.cent(iva);
    return { imponibile, iva, totale: Acq.cent(imponibile + iva) };
  },
  chiave: s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase(),
  simili(nome, prodotti) {
    const parole = s => new Set(Acq.chiave(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean));
    const a = parole(nome), k = Acq.chiave(nome);
    if (k.length < 3 || prodotti.some(p => Acq.chiave(p.descrizione) === k)) return [];
    return prodotti.map(p => { const b = parole(p.descrizione), c = [...a].filter(x => b.has(x)).length; return { p, v: c / (a.size + b.size - c) }; })
      .filter(x => x.v >= 0.4).sort((x, y) => y.v - x.v).slice(0, 2).map(x => x.p);
  },
  // Confronta solo prezzi validi e nella stessa unità.
  migliore: (prezzi, unita) => prezzi.filter(p => !p.scaduto && p.unita === unita).sort((a, b) => a.prezzo - b.prezzo)[0] || null,
  stato: (p, oggi) => ['Richiesto', 'Ricevuto'].includes(p.stato) && p.valido_fino && p.valido_fino < oggi ? 'Scaduto' : p.stato,
  /* ---------- ordini ---------- */
  ricevuta: (o, pos) => (o.arrivi || []).filter(a => !a.annullato).reduce((s, a) => s + a.righe.filter(r => r.posizione === pos).reduce((t, r) => t + Number(r.qta), 0), 0),
  // Dopo la consegna conta quello che è arrivato davvero.
  totaleOrdine: o => Acq.totali(o.righe.map((r, i) => ({ ...r, qta: o.stato === 'Consegnato' ? Acq.ricevuta(o, r.posizione ?? i + 1) : r.qta })), Number(o.trasporto) || 0),
  nomeDdt: a => a.ddt ? 'DDT ' + a.ddt.replace(/^ddt[\s.:-]*/i, '') : a.ddt_cantiere ? 'DDT dal cantiere' : a.allegato ? 'DDT in foto' : 'Chiusura senza merce',
  // Ogni DDT con la sua cifra: quella della fattura se c'è, altrimenti calcolata da quello che è arrivato. Il trasporto va su un DDT solo: uno già fatturato, o il primo.
  daPagare(o) {
    const aa = (o.arrivi || []).filter(a => !a.annullato && a.righe.some(r => Number(r.qta) > 0)), conTrasporto = aa.find(a => a.fattura_importo) || aa[0];
    return aa.map(a => {
      const calcolato = Acq.totali(o.righe.map((r, i) => ({ ...r, qta: a.righe.filter(x => x.posizione === (r.posizione ?? i + 1)).reduce((t, x) => t + Number(x.qta), 0) })), a === conTrasporto ? Number(o.trasporto) || 0 : 0).totale;
      return { a, calcolato, importo: a.fattura_importo ? Number(a.fattura_importo) : calcolato };
    });
  },
  // Si deve quello che è arrivato fin qui; prima della consegna, solo l'anticipo concordato.
  pagamento(o, oggi) {
    const ddt = Acq.daPagare(o), arrivato = Acq.cent(ddt.reduce((t, x) => t + x.importo, 0)), rate = o.rate || [], tutto = o.anticipo_tipo === 'Totale';
    const anticipo = tutto ? Number(o.fattura_importo) || Acq.totali(o.righe, Number(o.trasporto) || 0).totale : o.anticipo_tipo === 'Acconto' ? Number(o.anticipo_importo) || 0 : 0;
    const totale = tutto && o.fattura_importo ? anticipo : o.stato === 'Consegnato' ? arrivato : Math.max(arrivato, anticipo);
    const somma = f => Acq.cent(rate.filter(f).reduce((s, r) => s + Number(r.importo), 0));
    const pagato = somma(r => r.pagata_il), aperte = somma(r => !r.pagata_il), manca = Math.max(0, Acq.cent(totale - pagato)), daProgrammare = Math.max(0, Acq.cent(manca - aperte));
    const prossima = rate.filter(r => !r.pagata_il).map(r => r.scadenza).sort()[0] || null, senzaPrezzo = totale === 0 && ddt.length > 0;
    const stato = pagato > 0 && manca < 0.01 ? 'Pagato' : pagato > 0 ? 'Pagato in parte' : aperte > 0 ? 'Programmato' : totale > 0 || senzaPrezzo ? 'Da programmare' : 'Niente da pagare';
    return { totale, pagato, manca, daProgrammare, prossima, senzaPrezzo, inPiu: Math.max(0, Acq.cent(pagato - totale)), scaduta: !!prossima && prossima < oggi, stato };
  },
  // DDT non ancora coperti da una rata, con la scadenza scritta da chi li ha ricevuti.
  scoperti(o, oggi) {
    let resto = Acq.pagamento(o, oggi).daProgrammare;
    return Acq.daPagare(o).filter(x => x.a.scadenza_pagamento).map(({ a, importo }) => {
      const n = Math.min(resto, Math.max(0, Acq.cent(importo - (o.rate || []).filter(r => r.arrivo_uid === a.arrivo_uid).reduce((t, r) => t + Number(r.importo), 0)))); resto = Acq.cent(resto - n);
      return { a, importo: n, scadenza: a.scadenza_pagamento };
    }).filter(x => x.importo > 0.009);
  },
  nonVisti: o => o.stato === 'Annullato' ? [] : (o.arrivi || []).filter(a => !a.visto_da && a.righe.some(r => Number(r.qta) > 0)),
  piuGiorni: (g, n) => new Date(Date.parse(g + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10),
  // Quello che chiede di fare qualcosa: è il numero nel palloncino rosso.
  daVedere(o, vista, oggi) {
    if (o.stato === 'Annullato') return false;
    if (vista === 'ordini') return o.stato === 'Ordinato';
    if (vista === 'consegne') return o.stato !== 'Consegnato' && (!o.consegna_prevista || o.consegna_prevista <= oggi);
    const p = Acq.pagamento(o, oggi); return p.daProgrammare > 0.009 || p.senzaPrezzo || (!!p.prossima && p.prossima <= Acq.piuGiorni(oggi, 5));
  },
  inRitardo: (o, oggi) => ['Ordinato', 'In consegna', 'Consegna parziale'].includes(o.stato) && !!o.consegna_prevista && o.consegna_prevista < oggi,
  // Rate uguali: i centesimi che avanzano vanno sull'ultima. Se il mese è corto si usa l'ultimo giorno.
  dividi(importo, n, prima) {
    const base = Math.floor(importo * 100 / n + 1e-6) / 100, [a, m, g] = prima.split('-').map(Number);
    return Array.from({ length: n }, (_, i) => { const ult = new Date(Date.UTC(a, m + i, 0)); return { importo: i === n - 1 ? Acq.cent(importo - base * (n - 1)) : base, scadenza: new Date(Date.UTC(ult.getUTCFullYear(), ult.getUTCMonth(), Math.min(g, ult.getUTCDate()))).toISOString().slice(0, 10), pagata_il: '' }; });
  },
  // Stesse regole del server, per mostrare subito le modifiche non ancora inviate.
  applica(o, tipo, d) {
    if (tipo === 'arrivo_visto') return { ...o, arrivi: o.arrivi.map(a => d.arrivi.includes(a.arrivo_uid) ? { ...a, visto_da: a.visto_da || 'io' } : a) };
    const n = { stato: 'Ordinato', arrivi: [], rate: [], ...o, versione: (o?.versione || 0) + 1 };
    if (tipo === 'ordine') { const { passa, versione, ...resto } = d; Object.assign(n, resto, { righe: d.righe.map((r, i) => ({ ...r, posizione: i + 1 })) }); if (passa) n.stato = 'In consegna'; }
    if (tipo === 'ordine_stato') n.stato = d.azione === 'annulla' ? 'Annullato' : 'In consegna';
    if (tipo === 'arrivo') {
      n.righe = n.righe.map(r => { const x = d.righe.find(y => y.posizione === r.posizione); return x ? { ...r, prezzo: x.prezzo, moltiplicatore: x.moltiplicatore, sconto: x.sconto } : r; });
      const { uid, versione, annullato, consegna_prevista, righe, ...campi } = d, prima = n.arrivi.find(a => a.arrivo_uid === d.arrivo_uid);
      n.arrivi = [...n.arrivi.filter(a => a.arrivo_uid !== d.arrivo_uid), ...(annullato ? [] : [{ ...prima, ...campi, righe: righe.map(({ posizione, qta }) => ({ posizione, qta })) }])].sort((a, b) => a.data.localeCompare(b.data));
      if (consegna_prevista !== undefined) n.consegna_prevista = consegna_prevista;
      n.stato = !n.arrivi.length ? 'In consegna' : n.arrivi.some(a => a.chiude) || n.righe.every(r => Acq.ricevuta(n, r.posizione) >= r.qta) ? 'Consegnato' : 'Consegna parziale';
    }
    if (tipo === 'consegna_data') n.consegna_prevista = d.consegna_prevista;
    if (tipo === 'pagamento') n.arrivi = n.arrivi.map(a => { const f = (d.fatture || []).find(x => x.arrivo_uid === a.arrivo_uid); return f ? { ...a, fattura_numero: f.numero, fattura_data: f.data, fattura_importo: f.importo } : a; });
    if (tipo === 'pagamento') ['fattura_numero', 'fattura_data', 'fattura_importo', 'note_pagamento', 'rate'].forEach(k => { n[k] = d[k]; });
    return n;
  },
  TIPI_ORDINE: ['ordine', 'ordine_stato', 'arrivo', 'consegna_data', 'pagamento', 'arrivo_visto'],
  unisciOrdini(lista, coda) {
    const m = new Map(lista.map(x => [x.uid, x]));
    coda.filter(c => Acq.TIPI_ORDINE.includes(c.tipo)).forEach(c => {
      const o = m.get(c.dati.uid); if (!o && c.tipo !== 'ordine') return;
      m.set(c.dati.uid, { ...Acq.applica(o, c.tipo, c.dati), _attesa: c.tipo !== 'arrivo_visto' || o?._attesa, _errore: c.errore || o?._errore });
    });
    return [...m.values()];
  },
  // Dati del server + modifiche non ancora inviate.
  unisci(lista, coda, tipo) {
    const m = new Map(lista.map(x => [x.uid, x]));
    coda.filter(c => c.tipo === tipo).forEach(c => m.set(c.dati.uid, { ...m.get(c.dati.uid), ...c.dati, versione: c.dati.versione + 1, _attesa: true, _errore: c.errore || m.get(c.dati.uid)?._errore }));
    return [...m.values()];
  }
};
if (typeof module !== 'undefined') module.exports = Acq;
else (() => {
  const VUOTO = { fornitori: [], prodotti: [], prezzi: [], preventivi: [], ordini: [], spese: [], squadre: [], carte: [], strutture: [], soggiorni: [], sal: [], contratti: [], piani: [], noleggi: [], computi: [], offerte: [], attivita: [], impostazioni: {} };
  let D = { ...VUOTO }, F = null, invio = null;
  const $ = id => document.getElementById(id), CODA = 'cristiniAcquistiOutbox';
  const io = () => JSON.parse(localStorage.getItem('cristiniUfficioAuth') || 'null');
  const tutta = () => JSON.parse(localStorage.getItem(CODA) || '[]');
  const coda = () => tutta().filter(c => c.chi === io()?.nome);
  const salva = c => localStorage.setItem(CODA, JSON.stringify(c));
  const oggi = () => new Date().toLocaleDateString('sv-SE');
  const it = (n, d = 2) => n == null ? '' : Number(n).toLocaleString('it-IT', { minimumFractionDigits: d, maximumFractionDigits: 5 });
  const nIn = n => n == null ? '' : String(n).replace('.', ',');
  const fornitori = () => Acq.unisci(D.fornitori, coda(), 'fornitore').sort((a, b) => a.ragione_sociale.localeCompare(b.ragione_sociale));
  const preventivi = () => Acq.unisci(D.preventivi, coda(), 'preventivo').sort((a, b) => b.data.localeCompare(a.data));
  const nomeForn = uid => fornitori().find(f => f.uid === uid)?.ragione_sociale || '-';
  const segno = x => x._errore ? ` <span class="badge b-err" title="${attr(x._errore)}">Da correggere</span>` : x._attesa ? ' <span class="badge b-warn">Da inviare</span>' : '';

  async function scriviLocale() {
    const db = await openDB();
    db.transaction('store', 'readwrite').objectStore('store').put({ chi: io()?.nome, vista: vistaSettore(), dati: D }, 'acquisti');
  }
  async function carica() {
    const db = await openDB();
    const x = await new Promise(r => { const q = db.transaction('store').objectStore('store').get('acquisti'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
    if (x && x.chi === io()?.nome && (x.vista || '') === vistaSettore()) { D = { ...VUOTO, ...x.dati }; render(); }
  }
  // Una sola spedizione alla volta. Ogni operazione ha un codice: se riparte due volte il server la registra una volta sola.
  function sync() { return invio ||= spedisci().catch(() => {}).finally(() => { invio = null; render(); }); }
  async function spedisci() {
    await pronto;
    const a = io();
    if (!a || !navigator.onLine) return;
    if (!puo('prezzi') && !puo('vedeOre')) { D = { ...VUOTO }; await scriviLocale(); return; }
    const fermi = new Set(), auth = { operaio: a.nome, pin: a.pin }, mia = vistaSettore();
    for (const c of coda()) {
      if (c.errore || ['uid', 'fornitore_uid', 'struttura_uid', 'ristorante_uid', 'soggiorno_uid', 'noleggio_uid'].some(k => fermi.has(c.dati[k]))) { fermi.add(c.dati.uid); continue; }
      const j = await postApi({ type: 'acquisti_scrivi', ...auth, vista: c.vista || '', op: c.op, tipo: c.tipo, dati: c.dati });
      if (j.status === 'success') salva(tutta().filter(x => x.op !== c.op));
      else if (j.status === 'rifiutato') { salva(tutta().map(x => x.op === c.op ? { ...x, errore: j.message } : x)); fermi.add(c.dati.uid); }
      else break;
    }
    const j = await postApi({ type: 'acquisti_leggi', ...auth, vista: mia });
    if (j.status === 'success' && mia === vistaSettore()) { D = { ...VUOTO, ...j.dati }; await scriviLocale(); }
  }
  async function accoda(tipo, dati) {
    const c = tutta(), chi = io().nome, mia = x => x.chi === chi && x.dati.uid === dati.uid, op = { op: crypto.randomUUID(), tipo, dati, chi, vista: vistaSettore() }; // parte con i permessi di quando è stata scritta
    const SENZA_VERSIONE = ['arrivo_visto', 'squadra_stampata', 'voce_disegno', 'proposta', 'proposta_risposta'], i = c.findIndex(x => mia(x) && x.errore && x.tipo === tipo && (x.dati.id || '') === (dati.id || ''));
    if (i < 0) c.push(op);
    else {
      c[i] = op;
      let v = SENZA_VERSIONE.includes(tipo) ? 0 : (tipo === 'fornitore' ? D.fornitori : tipo === 'preventivo' ? D.preventivi : tipo === 'spesa' ? D.spese : /^(squadra|visita)$/.test(tipo) ? D.squadre : tipo === 'carta' ? D.carte : tipo === 'struttura' ? D.strutture : tipo === 'soggiorno' ? D.soggiorni : /^sal/.test(tipo) ? D.sal : tipo === 'contratto' ? D.contratti : tipo === 'piano_ore' ? D.piani : tipo === 'noleggio' ? D.noleggi : tipo === 'computo' ? D.computi : /^offerta/.test(tipo) ? D.offerte : D.ordini).find(x => x.uid === dati.uid)?.versione || 0;
      if (!SENZA_VERSIONE.includes(tipo)) c.filter(x => mia(x) && !SENZA_VERSIONE.includes(x.tipo)).forEach(x => { x.dati.versione = v++; });
    }
    salva(c); render();
    const box = { fornitore: 'fornAlert', preventivo: 'prevAlert', spesa: 'speAlert', carta: 'speAlert', squadra: 'sqAlert', visita: CURRENT_TAB === 'ore' ? 'oreAlert' : 'sqAlert', squadra_stampata: 'sqAlert', struttura: 'allAlert', soggiorno: 'allAlert', sal: 'salAlert', sal_esito: 'salAlert', sal_rinvio: 'salAlert', sal_incasso: 'salAlert', sal_vecchio: 'salAlert', sal_periodi: 'salAlert', offerta: 'offAlert', offerta_decisione: 'offAlert', voce_disegno: 'offAlert', proposta: 'offAlert', proposta_risposta: 'offAlert', contratto: 'salAlert', piano_ore: 'oreAlert', noleggio: 'allAlert', computo: CURRENT_TAB === 'relazione' ? 'relAlert' : 'oreAlert' }[tipo] || 'ordAlert';
    if (invio) await invio;
    await sync();
    const resta = coda().find(x => x.dati.uid === dati.uid);
    if (!resta) showAlert(box, 'Salvato.', 'alert-ok');
    else if (resta.errore) showAlert(box, 'Non salvato: ' + resta.errore, 'alert-err');
    else showAlert(box, 'Salvato su questo PC: verrà inviato appena torna la connessione.', 'alert-warn');
  }
  function scarta(uid) {
    if (!confirm('Eliminare le modifiche non inviate? I dati già registrati restano.')) return;
    salva(tutta().filter(x => !(x.chi === io().nome && x.dati.uid === uid)));
    $('acqDialog').close(); sync();
  }

  /* ---------- elenchi ---------- */
  function render() { elenchi(); window.SpeUI?.render(); window.SqUI?.render(); window.AllUI?.render(); window.SalUI?.render(); window.OffUI?.render(); window.BilUI?.render(); window.OreUI?.render(); window.ExtUI?.render(); window.CasaUI?.render(); }
  function elenchi() {
    if (!puo('acquisti')) ['tbFornitori', 'tbPreventivi'].forEach(x => { $(x).innerHTML = ''; });
    if (!puo('prezzi')) { $('azLista').innerHTML = ''; renderOrdini(); return; }
    renderOrdini();
    const cerca = id => Acq.chiave($(id).value), o = oggi();
    if (puo('acquisti')) {
      const q = cerca('afCerca'), ff = fornitori().filter(f => !q || Acq.chiave([f.ragione_sociale, f.referente, f.categoria].join(' ')).includes(q));
      $('tbFornitori').innerHTML = ff.map(f => `<tr><td><strong>${attr(f.ragione_sociale)}</strong>${segno(f)}${f.attivo === false ? ' <span class="badge b-gray">Non attivo</span>' : ''}</td><td>${attr(f.categoria || '-')}</td><td>${attr(f.referente || '-')}</td><td>${attr(f.email_ordini || '-')}</td><td>${attr(f.whatsapp || f.telefono || '-')}</td><td>${f.ordini_diretti ? '<span class="badge b-cyan">Sì</span>' : 'No'}</td><td><button class="btn btn-outline btn-xs" onclick="AcqUI.fornitore('${f.uid}')">Apri</button></td></tr>`).join('') || '<tr><td colspan="7">Nessun fornitore. Premi «Nuovo fornitore» per iniziare.</td></tr>';
      const sel = $('apForn'), v = sel.value;
      sel.innerHTML = '<option value="">Tutti</option>' + fornitori().map(f => `<option value="${f.uid}">${attr(f.ragione_sociale)}</option>`).join(''); sel.value = v;
      const qp = cerca('apCerca'), st = $('apStato').value;
      const pp = preventivi().filter(p => (!st || Acq.stato(p, o) === st) && (!sel.value || p.fornitore_uid === sel.value) && (!qp || Acq.chiave([p.oggetto, p.numero, p.cantiere, ...p.righe.map(r => r.descrizione)].join(' ')).includes(qp)));
      const inOrdine = new Set(ordini().filter(x => x.stato !== 'Annullato').map(x => x.preventivo_uid));
      const col = { Richiesto: 'b-warn', Ricevuto: 'b-cyan', Accettato: 'b-ok', Rifiutato: 'b-err', Scaduto: 'b-gray' };
      $('tbPreventivi').innerHTML = pp.map(p => { const s = Acq.stato(p, o), t = Acq.totali(p.righe, Number(p.trasporto)), senza = p.righe.some(r => r.prezzo == null); return `<tr><td>${formatDateIT(p.data)}</td><td><strong>${attr(nomeForn(p.fornitore_uid))}</strong></td><td>${attr(p.oggetto)}${segno(p)}<div style="font-size:11.5px;color:var(--muted)">${attr(p.numero ? 'N. ' + p.numero + ' · ' : '')}${p.righe.length} ${p.righe.length === 1 ? 'materiale' : 'materiali'}</div></td><td>${attr(p.cantiere || '-')}</td><td><span class="badge ${col[s]}">${s}</span>${inOrdine.has(p.uid) ? ' <span class="badge b-ok">Ordinato</span>' : ''}</td><td>${formatDateIT(p.valido_fino)}</td><td>${formatDateIT(p.consegna_prevista)}</td><td class="num">${senza ? 'da completare' : formatEuroIT(t.imponibile)}</td><td><button class="btn btn-outline btn-xs" onclick="AcqUI.preventivo('${p.uid}')">Apri</button></td></tr>`; }).join('') || '<tr><td colspan="9">Nessun preventivo trovato.</td></tr>';
    }
    const q = cerca('azCerca').split(' ').filter(Boolean), gruppi = new Map();
    D.prezzi.forEach(x => gruppi.set(x.prodotto_uid, [...(gruppi.get(x.prodotto_uid) || []), x]));
    const pr = D.prodotti.filter(p => gruppi.has(p.uid) && q.every(w => Acq.chiave(p.descrizione + ' ' + gruppi.get(p.uid).map(x => x.fornitore + ' ' + (x.codice || '')).join(' ')).includes(w)));
    const aperti = new Set([...document.querySelectorAll('#azLista details[open]')].map(d => d.dataset.uid));
    $('azLista').innerHTML = pr.slice(0, 100).map(p => {
      const xx = gruppi.get(p.uid).slice().sort((a, b) => b.data.localeCompare(a.data)), m = Acq.migliore(xx, p.unita);
      return `<details class="card acq-pz" data-uid="${p.uid}" ${aperti.has(p.uid) || pr.length === 1 ? 'open' : ''}><summary><span class="n">${attr(p.descrizione)}</span><span class="p">${m ? `<strong>€ ${it(m.prezzo)}</strong> / ${attr(p.unita)} · ${attr(m.fornitore)}` : 'nessun prezzo valido'}</span><span class="c">${xx.length} ${xx.length === 1 ? 'fornitore' : 'fornitori'}</span></summary><div class="table-wrap"><table><thead><tr><th>Fornitore</th><th class="num">Prezzo senza IVA</th><th class="num">Con IVA</th><th>Tipo</th><th>Data</th><th>Riferimento</th><th>Cantiere</th></tr></thead><tbody>${xx.map(x => `<tr${x === m ? ' class="meglio"' : ''}><td><strong>${attr(x.fornitore)}</strong>${x === m && xx.length > 1 ? ' <span class="badge b-ok">Migliore</span>' : ''}${x.codice ? `<div style="font-size:11.5px;color:var(--muted)">Cod. ${attr(x.codice)}</div>` : ''}</td><td class="num"><strong>€ ${it(x.prezzo)}</strong> / ${attr(x.unita)}</td><td class="num">€ ${it(Math.round(x.prezzo * (100 + Number(x.iva)) * 1000) / 1e5)}</td><td><span class="badge ${x.fonte === 'Acquisto' ? 'b-ok' : 'b-cyan'}">${x.fonte}</span>${x.scaduto ? ' <span class="badge b-gray">Scaduto</span>' : ''}</td><td>${formatDateIT(x.data)}</td><td>${attr(x.riferimento || '-')}</td><td>${attr(x.cantiere || '-')}</td></tr>`).join('')}</tbody></table></div></details>`;
    }).join('') || `<div class="card"><div class="card-body">${q.length ? 'Nessun materiale trovato.' : 'Ancora nessun prezzo registrato.'}</div></div>`;
    $('azNota').textContent = pr.length > 100 ? `Mostrati i primi 100 di ${pr.length}: scrivi qualcosa nella ricerca.` : '';
  }

  /* ---------- moduli ---------- */
  const campo = (id, et, v, extra = '', cls = '') => `<div class="field ${cls}"><label for="${id}">${et}</label><input id="${id}" value="${attr(v)}" ${extra}></div>`;
  const scelta = (id, et, voci, v, extra = '') => `<div class="field"><label for="${id}">${et}</label><select id="${id}" ${extra}>${voci.map(x => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${attr(a)}" ${a === (v ?? '') ? 'selected' : ''}>${attr(b)}</option>`; }).join('')}</select></div>`;
  function apri(titolo, corpo, x, pie = '', salvabile = true) {
    $('acqSalva').style.display = salvabile ? '' : 'none';
    $('acqTitolo').textContent = titolo;
    $('acqMsg').style.display = x._errore ? 'block' : 'none'; $('acqMsg').className = 'alert-box alert-err';
    $('acqMsg').textContent = x._errore ? 'Non registrato: ' + x._errore + (/nel frattempo/.test(x._errore) ? '. Se salvi, i tuoi dati sostituiscono quelli dell\'altra persona.' : '') : '';
    $('acqCorpo').innerHTML = corpo; $('acqPie').innerHTML = pie;
    $('acqScarta').style.display = x._errore ? '' : 'none'; $('acqScarta').onclick = () => scarta(x.uid);
    F.sporco = false;
    if (!$('acqDialog').open) $('acqDialog').showModal();
    $('acqDialog').scrollTop = 0;
  }
  const errore = t => { $('acqMsg').className = 'alert-box alert-err'; $('acqMsg').textContent = t; $('acqMsg').style.display = 'block'; $('acqMsg').scrollIntoView({ block: 'nearest' }); };
  const chiudi = () => { if (!F?.sporco || confirm('Chiudere senza salvare?')) $('acqDialog').close(); };

  function fornitore(uid) {
    const f = fornitori().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, attivo: true, ragione_sociale: '' };
    F = { tipo: 'fornitore', x: f };
    apri(f.versione ? 'Fornitore' : 'Nuovo fornitore', `<div class="form-grid">
      ${campo('xNome', 'Nome del fornitore *', f.ragione_sociale, 'placeholder="Es. Sonepar Italia"', 'span-2')}${campo('xCat', 'Categoria', f.categoria, 'placeholder="Es. Elettrico"')}
      ${campo('xRef', 'Rappresentante', f.referente)}${campo('xMail', 'Email per gli ordini', f.email_ordini, 'type="email"')}${campo('xWa', 'WhatsApp', f.whatsapp, 'placeholder="+39..." inputmode="tel"')}
      ${campo('xTel', 'Telefono', f.telefono, 'inputmode="tel"')}${campo('xPiva', 'Partita IVA', f.partita_iva)}${campo('xPag', 'Pagamento abituale', f.pagamento, 'placeholder="Es. RIBA 90 gg f.m."')}
      ${campo('xInd', 'Indirizzo', f.indirizzo, '', 'span-2')}${scelta('xAtt', 'Stato', [['1', 'Attivo'], ['0', 'Non attivo']], f.attivo === false ? '0' : '1')}
      ${campo('xNote', 'Note', f.note, '', 'span-3')}
      <label class="span-3" style="display:flex;gap:9px;align-items:center;cursor:pointer"><input type="checkbox" id="xDir" ${f.ordini_diretti ? 'checked' : ''}> Gli operai autorizzati possono ordinare direttamente da questo fornitore</label></div>`, f);
  }
  function preventivo(uid) {
    const p = preventivi().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, data: oggi(), stato: 'Richiesto', luogo_consegna: 'Cantiere', trasporto: 0, righe: [] };
    F = { tipo: 'preventivo', x: p, righe: perModulo(p.righe) };
    if (!F.righe.length) F.righe.push(nuova());
    apri(p.versione ? 'Preventivo' : 'Nuovo preventivo', testaDoc(p, `${scelta('xStato', 'Stato', [['Richiesto', 'Richiesto (in attesa dei prezzi)'], ['Ricevuto', 'Ricevuto'], ['Accettato', 'Accettato'], ['Rifiutato', 'Rifiutato']], p.stato)}${campo('xNum', 'Numero del preventivo', p.numero)}${campo('xData', 'Data *', p.data, 'type="date"')}${campo('xVal', 'Valido fino al', p.valido_fino, 'type="date"')}${campo('xCons', 'Consegna prevista', p.consegna_prevista, 'type="date"')}`) + tabellaRighe(p), p,
      `<div id="xTot" style="flex:1;min-width:240px"></div>${p.versione && !p._errore && p.stato !== 'Rifiutato' ? `<button type="button" class="btn btn-ok" onclick="AcqUI.daPreventivo('${p.uid}')">Trasforma in ordine →</button>` : ''}`);
    disegna();
  }
  const perModulo = righe => righe.map(r => ({ ...r, qta: nIn(r.qta), prezzo: nIn(r.prezzo), sconto: Number(r.sconto) ? nIn(r.sconto) : '', iva: nIn(r.iva) }));
  function testaDoc(p, mezzo) {
    const cant = [...new Set([p.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], ff = fornitori().filter(f => f.attivo !== false || f.uid === p.fornitore_uid);
    return `<div class="form-grid">${scelta('xForn', 'Fornitore *', [['', '-- Scegli --'], ...ff.map(f => [f.uid, f.ragione_sociale])], p.fornitore_uid, 'onchange="AcqUI.cambiaForn()"')}${campo('xOgg', 'Oggetto *', p.oggetto, 'placeholder="Oggetto dell\'email"', 'span-2')}
      ${mezzo}${scelta('xCant', 'Cantiere', [['', 'Nessuno / Magazzino'], ...cant], p.cantiere)}
      ${scelta('xLuogo', 'Consegna in', [['Cantiere', 'Cantiere'], ['Ufficio', 'Ufficio'], ['Ritiro', 'Ritiro dal fornitore']], p.luogo_consegna)}${campo('xPag', 'Pagamento', p.pagamento, 'placeholder="Es. RIBA 90 gg f.m."')}${campo('xTras', 'Trasporto € (senza IVA)', Number(p.trasporto) ? nIn(p.trasporto) : '', 'inputmode="decimal" oninput="AcqUI.calcola()"')}</div>`;
  }
  const tabellaRighe = p => `<h4 style="margin:6px 0 10px">Materiali</h4><datalist id="xProd">${D.prodotti.map(x => `<option value="${attr(x.descrizione)}">`).join('')}</datalist>
      <div class="table-wrap"><table class="acq-righe"><thead><tr><th style="min-width:230px">Materiale *</th><th>Codice</th><th>Unità</th><th class="num">Quantità</th><th class="num">Prezzo €</th><th>Prezzo per</th><th class="num">Sconto %</th><th class="num">IVA %</th><th class="num">Totale</th><th></th></tr></thead><tbody id="xRighe"></tbody></table></div>
      <button type="button" class="btn btn-outline btn-xs" style="margin:10px 0 16px" onclick="AcqUI.aggiungi()">＋ Aggiungi materiale</button>
      ${campo('xNote', 'Note', p.note)}`;
  const nuova = () => ({ descrizione: '', codice_fornitore: '', unita: 'PZ', qta: '', prezzo: '', moltiplicatore: 1, sconto: '', iva: '22' });
  const UNITA = ['PZ', 'M', 'KG', 'L', 'MQ', 'MC', 'CONF', 'ROT', 'SET'];
  function disegna() {
    const c = (i, k, w, e = '') => `<input data-i="${i}" data-k="${k}" value="${attr(F.righe[i][k])}" style="width:${w}" aria-label="${k} riga ${i + 1}" ${e}>`, dec = 'inputmode="decimal" class="num"';
    $('xRighe').innerHTML = F.righe.map((r, i) => `<tr><td>${c(i, 'descrizione', '100%', 'list="xProd"')}<div class="acq-aiuto" id="xAiuto${i}"></div></td><td>${c(i, 'codice_fornitore', '90px')}</td><td><select data-i="${i}" data-k="unita" aria-label="unità riga ${i + 1}">${[...new Set([...UNITA, r.unita])].map(u => `<option ${u === r.unita ? 'selected' : ''}>${attr(u)}</option>`).join('')}</select></td><td>${c(i, 'qta', '75px', dec)}</td><td>${c(i, 'prezzo', '85px', dec)}</td><td><select data-i="${i}" data-k="moltiplicatore" aria-label="prezzo per, riga ${i + 1}">${[1, 100, 1000].map(m => `<option value="${m}" ${m === Number(r.moltiplicatore) ? 'selected' : ''}>${m === 1 ? '1' : m + ' unità'}</option>`).join('')}</select></td><td>${c(i, 'sconto', '60px', dec)}</td><td>${c(i, 'iva', '50px', dec)}</td><td class="num" id="xRt${i}"></td><td><button type="button" class="btn btn-outline btn-xs" title="Togli" aria-label="Togli riga ${i + 1}" onclick="AcqUI.togli(${i})">✕</button></td></tr>`).join('');
    F.righe.forEach((_, i) => aiuto(i)); calcola();
  }
  function aiuto(i) {
    const r = F.righe[i], el = $('xAiuto' + i), p = D.prodotti.find(x => Acq.chiave(x.descrizione) === Acq.chiave(r.descrizione));
    if (p) { const m = Acq.migliore(D.prezzi.filter(x => x.prodotto_uid === p.uid), r.unita); el.textContent = m ? `Miglior prezzo: € ${it(m.prezzo)} / ${r.unita} · ${m.fornitore} (${formatDateIT(m.data)})` : 'Già registrato, senza prezzi validi in questa unità'; return; }
    const s = Acq.simili(r.descrizione, D.prodotti);
    el.innerHTML = s.length ? 'Simile già registrato: ' + s.map(x => `<button type="button" data-usa="${i}" data-nome="${attr(x.descrizione)}" data-un="${attr(x.unita)}">${attr(x.descrizione)}</button>`).join(' · ') : Acq.chiave(r.descrizione).length > 2 ? 'Materiale nuovo: si registra da solo' : '';
  }
  const riga = r => ({ descrizione: r.descrizione.trim(), codice_fornitore: r.codice_fornitore || '', unita: r.unita, qta: Acq.num(r.qta), prezzo: Acq.num(r.prezzo), moltiplicatore: Number(r.moltiplicatore), sconto: Acq.num(r.sconto) ?? 0, iva: Acq.num(r.iva) ?? 22 });
  function calcola() {
    const rr = F.righe.map(riga), t = Acq.totali(rr, Acq.num($('xTras').value) || 0);
    rr.forEach((r, i) => { const u = Acq.unitario(r), ok = u != null && !isNaN(u) && r.qta; $('xRt' + i).innerHTML = ok ? `<strong>${formatEuroIT(u * r.qta)}</strong><div style="font-size:11px;color:var(--muted)">€ ${it(u)} / ${attr(r.unita)}</div>` : '-'; });
    $('xTot').innerHTML = isNaN(t.totale) ? 'Controlla i numeri inseriti' : `Senza IVA <strong style="font-size:17px;color:var(--cyan-dark)">${formatEuroIT(t.imponibile)}</strong> &nbsp;·&nbsp; IVA ${formatEuroIT(t.iva)} &nbsp;·&nbsp; Con IVA ${formatEuroIT(t.totale)}`;
  }
  function conferma() {
    const v = id => $(id).value.trim(), x = F.x;
    let dati;
    if (F.leggi) { dati = F.leggi(F); if (!dati) return; }
    else if (F.tipo === 'arrivo' || F.tipo === 'pagamento') {
      dati = F.tipo === 'arrivo' ? datiArrivo(false) : datiPagamento();
      if (!dati) return;
    } else if (F.tipo === 'fornitore') {
      const tel = v('xWa').replace(/[\s().\/-]/g, '');
      dati = { uid: x.uid, versione: x.versione, ragione_sociale: v('xNome').replace(/\s+/g, ' '), categoria: v('xCat'), referente: v('xRef'), email_ordini: v('xMail'), whatsapp: tel, telefono: v('xTel'), partita_iva: v('xPiva'), pagamento: v('xPag'), indirizzo: v('xInd'), note: v('xNote'), attivo: v('xAtt') === '1', ordini_diretti: $('xDir').checked };
      if (dati.ragione_sociale.length < 2) return errore('Scrivi il nome del fornitore.');
      if (dati.email_ordini && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(dati.email_ordini)) return errore('Email non valida.');
      if (tel && !/^\+?\d{8,15}$/.test(tel)) return errore('Numero WhatsApp non valido.');
      if (fornitori().some(f => f.uid !== x.uid && Acq.chiave(f.ragione_sociale) === Acq.chiave(dati.ragione_sociale))) return errore('Esiste già un fornitore con questo nome.');
    } else {
      const righe = F.righe.filter(r => r.descrizione.trim() || r.qta || r.prezzo).map(riga), tras = Acq.num(v('xTras')) ?? 0;
      const prev = F.tipo === 'preventivo';
      dati = { uid: x.uid, versione: x.versione, fornitore_uid: v('xForn'), oggetto: v('xOgg'), cantiere: v('xCant'), data: v('xData'), consegna_prevista: v('xCons'), luogo_consegna: v('xLuogo'), pagamento: v('xPag'), trasporto: tras, note: v('xNote'), righe };
      if (prev) Object.assign(dati, { stato: v('xStato'), numero: v('xNum'), valido_fino: v('xVal') });
      else Object.assign(dati, { anticipo_tipo: v('xAnt'), anticipo_importo: v('xAnt') === 'Acconto' ? Acq.num(v('xAntImp')) : null, preventivo_uid: x.preventivo_uid || null, passa: !!F.passa });
      F.passa = false;
      if (dati.anticipo_tipo === 'Acconto' && !(dati.anticipo_importo > 0)) return errore('Scrivi l\'importo dell\'acconto.');
      if (!prev && dati.consegna_prevista && dati.consegna_prevista < dati.data) return errore('La consegna prevista è prima della data dell\'ordine.');
      if (!dati.fornitore_uid) return errore('Scegli il fornitore.');
      if (!dati.oggetto) return errore('Scrivi l\'oggetto.');
      if (!dati.data) return errore('Inserisci la data.');
      if (dati.valido_fino && dati.valido_fino < dati.data) return errore('«Valido fino al» è prima della data del preventivo.');
      if (isNaN(tras)) return errore('Trasporto: numero non valido.');
      if (!righe.length) return errore('Aggiungi almeno un materiale.');
      for (const [i, r] of righe.entries()) {
        const n = `Materiale ${i + 1}${r.descrizione ? ' (' + r.descrizione + ')' : ''}: `;
        if (!r.descrizione) return errore(n + 'scrivi il nome.');
        if (!(r.qta > 0)) return errore(n + 'quantità non valida.');
        if (Number.isNaN(r.prezzo)) return errore(n + 'prezzo non valido.');
        if (!(r.sconto >= 0 && r.sconto < 100) || !(r.iva >= 0 && r.iva <= 100)) return errore(n + 'sconto o IVA non validi.');
        if (prev && ['Ricevuto', 'Accettato'].includes(dati.stato) && !(r.prezzo > 0)) return errore(n + 'manca il prezzo. Senza prezzi lascia lo stato «Richiesto».');
      }
    }
    const tipo = F.tipo; F.sporco = false; $('acqDialog').close(); [dati, ...(F.altre || [])].forEach(d => accoda(tipo, d));
  }
  const togliUsa = e => { const b = e.target.closest('[data-usa]'); if (!b) return; const r = F.righe[b.dataset.usa]; r.descrizione = b.dataset.nome; r.unita = b.dataset.un; F.sporco = true; disegna(); };
  function cambia(e) {
    if (!F) return; F.sporco = true; if (/^aq\d/.test(e.target.id)) F.toccate = true;
    const { i, k, r } = e.target.dataset; if (!k) return;
    if (r !== undefined) { F.rate[r][k] = e.target.value; if (k === 'pagata_il') disegnaRate(); else contaRate(); return; }
    F.righe[i][k] = e.target.value;
    if (k === 'descrizione' || k === 'unita') aiuto(i);
    calcola();
  }
  /* ---------- ordini ---------- */
  const ordini = () => Acq.unisciOrdini(D.ordini, coda()).sort((a, b) => b.data.localeCompare(a.data) || (b.numero || '').localeCompare(a.numero || ''));
  const COL = { Ordinato: 'b-warn', 'In consegna': 'b-cyan', 'Consegna parziale': 'b-warn', Consegnato: 'b-ok', Annullato: 'b-gray', 'Da programmare': 'b-warn', Programmato: 'b-cyan', 'Pagato in parte': 'b-cyan', Pagato: 'b-ok', 'Niente da pagare': 'b-gray' };
  const bdg = (t, c = COL[t]) => `<span class="badge ${c}">${t}</span>`, picc = t => `<div style="font-size:11.5px;color:var(--muted)">${t}</div>`;
  const VISTE = {
    ordini: { et: '🧾 Ordini', p: 'acquisti', filtri: [['aperti', 'Da consegnare', o => !['Consegnato', 'Annullato'].includes(o.stato)], ['nuovi', 'Da passare allo Sviluppo', o => o.stato === 'Ordinato'], ['fatti', 'Consegnati', o => o.stato === 'Consegnato'], ['annullati', 'Annullati', o => o.stato === 'Annullato'], ['', 'Tutti', () => true]] },
    consegne: { et: '🚚 Consegne', p: 'arrivi', filtri: [['vedere', 'Da seguire', (o, g) => Acq.daVedere(o, 'consegne', g)], ['aperti', 'In arrivo', o => o.stato !== 'Consegnato'], ['ritardo', 'In ritardo', (o, g) => Acq.inRitardo(o, g)], ['fatti', 'Consegnati', o => o.stato === 'Consegnato'], ['', 'Tutte', () => true]] },
    pagamenti: { et: '💳 Pagamenti', p: 'pagamenti', filtri: [['vedere', 'Da vedere', (o, g) => Acq.daVedere(o, 'pagamenti', g)], ['nuovi', 'Da programmare', (o, g) => Acq.pagamento(o, g).daProgrammare > 0.009 || Acq.pagamento(o, g).senzaPrezzo], ['aperti', 'Da pagare', (o, g) => Acq.pagamento(o, g).manca > 0.009 || Acq.pagamento(o, g).senzaPrezzo], ['fatti', 'Pagati', (o, g) => Acq.pagamento(o, g).stato === 'Pagato'], ['', 'Tutti', () => true]] }
  };
  // Admin e accesso totale vedono tutto dal server: qui si applica la stessa regola di ogni reparto.
  const nellaVista = v => ordini().filter(o => v === 'ordini' || (o.stato !== 'Annullato' && (v === 'consegne' ? o.stato !== 'Ordinato' || o.consegna_prevista : o.arrivi.length || (o.anticipo_tipo || 'No') !== 'No' || o.rate.length)));
  let vista = '', filtro = {};
  // Chi ha il controllo totale vede tutto insieme; gli altri hanno un menu proprio con la loro parte.
  const completo = () => Boolean((DB_DATA.permessi || {}).totale || (DB_DATA.permessi || {}).admin);
  const MENU = { tutto: ['🚚', 'Ordini'], ordini: ['🧾', 'Ordini ai fornitori'], consegne: ['🚚', 'Consegne materiali'], pagamenti: ['🧾', 'Fatture fornitori'] };
  function menu(mie) {
    const b = $('nav-ordini'), [ic, nome] = MENU[completo() ? 'tutto' : mie[0]] || MENU.tutto;
    $('ordNome').textContent = ic + ' ' + nome; b.setAttribute('onclick', `switchTab('ordini', '${nome}', this)`);
    if (CURRENT_TAB === 'ordini') $('topTitle').textContent = nome;
  }
  const doveArrivato = o => o.luogo_consegna === 'Ufficio' ? 'in ufficio' : o.luogo_consegna === 'Ritiro' ? 'ritirato dal fornitore' : 'in cantiere' + (o.cantiere ? ' · ' + o.cantiere : '');
  function avvisiArrivo(oo) {
    const n = oo.filter(o => Acq.nonVisti(o).length);
    return n.length ? `<div class="acq-novita"><strong>📦 Materiale arrivato</strong>${n.map(o => `<div class="acq-arr"><div><strong>${attr(o.oggetto)}</strong> · ${attr(nomeForn(o.fornitore_uid))}${picc(`${attr(o.numero || '')} · arrivato ${attr(doveArrivato(o))} il ${Acq.nonVisti(o).map(a => formatDateIT(a.data)).join(', ')}`)}</div><div class="acq-az" style="align-items:center">${o.stato === 'Consegnato' ? bdg('Completo', 'b-ok') : bdg('Solo una parte', 'b-warn')}<button class="btn btn-outline btn-xs" onclick="AcqUI.ordine('${o.uid}')">Apri</button><button class="btn btn-ok btn-xs" onclick="AcqUI.visto('${o.uid}')">Visto</button></div></div>`).join('')}</div>` : '';
  }
  function renderOrdini() {
    const mie = Object.keys(VISTE).filter(v => puo(VISTE[v].p));
    const conta = v => nellaVista(v).filter(o => Acq.daVedere(o, v, oggi()) || (v === 'ordini' && !completo() && Acq.nonVisti(o).length)), tot = new Set(mie.flatMap(conta).map(o => o.uid)).size;
    $('ordBadge').textContent = tot; $('ordBadge').style.display = tot ? '' : 'none';
    if (!mie.length) { ['aoViste', 'aoFiltri', 'aoKpi', 'aoTesta', 'tbOrdini'].forEach(x => { $(x).innerHTML = ''; }); return; }
    if (!mie.includes(vista)) vista = mie[0];
    menu(mie); const arrivi = vista === 'ordini' && !completo(), V = arrivi ? { ...VISTE.ordini, filtri: [VISTE.ordini.filtri[0], ['arrivati', 'Arrivati da vedere', o => Acq.nonVisti(o).length > 0], ...VISTE.ordini.filtri.slice(1)] } : VISTE[vista], g = oggi(), tutti = nellaVista(vista), f = filtro[vista] ?? (vista === 'consegne' ? 'aperti' : V.filtri[0][0]);
    $('aoViste').innerHTML = mie.length > 1 ? mie.map(v => `<button class="btn ${v === vista ? 'btn-primary' : 'btn-outline'}" onclick="AcqUI.vista('${v}')">${VISTE[v].et}${conta(v).length ? ` <span class="pill-cnt">${conta(v).length}</span>` : ''}</button>`).join('') : '';
    $('aoFiltri').innerHTML = V.filtri.map(([k, et, q]) => `<button class="btn btn-xs ${k === f ? 'btn-dark' : 'btn-outline'}" onclick="AcqUI.filtro('${k}')">${et} (${tutti.filter(o => q(o, g)).length})</button>`).join('');
    $('aoNuovo').style.display = vista === 'ordini' ? '' : 'none';
    const riempi = (id, voci) => { const s = $(id), v = s.value; s.innerHTML = '<option value="">Tutti</option>' + voci.map(([a, b]) => `<option value="${attr(a)}">${attr(b)}</option>`).join(''); s.value = v; if (s.selectedIndex < 0) s.value = ''; };
    riempi('aoForn', [...new Set(tutti.map(o => o.fornitore_uid))].map(u => [u, nomeForn(u)]).sort((a, b) => a[1].localeCompare(b[1])));
    riempi('aoCant', [...new Set(tutti.map(o => o.cantiere).filter(Boolean))].sort().map(c => [c, c]));
    const q = Acq.chiave($('aoCerca').value), fu = $('aoForn').value, ca = $('aoCant').value;
    const base = tutti.filter(o => (!fu || o.fornitore_uid === fu) && (!ca || o.cantiere === ca) && (!q || Acq.chiave([o.numero, o.oggetto, o.fattura_numero, nomeForn(o.fornitore_uid), ...o.arrivi.flatMap(a => [a.ddt, a.fattura_numero]), ...o.righe.map(r => r.descrizione)].join(' ')).includes(q)));
    const oo = base.filter(o => V.filtri.find(x => x[0] === f)[2](o, g));
    if (vista === 'pagamenti') {
      const p = base.map(o => Acq.pagamento(o, g)), s = k => p.reduce((t, x) => t + x[k], 0), scad = base.flatMap(o => o.rate).filter(r => !r.pagata_il && r.scadenza < g).reduce((t, r) => t + Number(r.importo), 0);
      $('aoKpi').innerHTML = [['Manca da pagare', s('manca'), ''], ['Di cui da programmare', s('daProgrammare'), 'warn'], ['Rate scadute', scad, 'warn'], ['Già pagato', s('pagato'), 'ok']].map(([a, b, c]) => `<div class="kpi ${c}"><div class="k-label">${a}</div><div class="k-val" style="font-size:21px">${formatEuroIT(b)}</div><div class="k-sub">con IVA</div></div>`).join('');
      oo.sort((a, b) => (Acq.pagamento(a, g).prossima || '9').localeCompare(Acq.pagamento(b, g).prossima || '9'));
    } else { $('aoKpi').innerHTML = arrivi ? avvisiArrivo(tutti) : ''; if (vista === 'consegne' && f !== 'fatti') oo.sort((a, b) => (a.consegna_prevista || '9').localeCompare(b.consegna_prevista || '9')); }
    const primo = o => `<td style="white-space:nowrap"><strong>${attr(o.numero || 'Numero in arrivo')}</strong>${picc(formatDateIT(o.data))}</td><td><strong>${attr(nomeForn(o.fornitore_uid))}</strong>${segno(o)}<div>${attr(o.oggetto)}</div>${picc(o.righe.length + (o.righe.length === 1 ? ' materiale' : ' materiali'))}</td><td>${attr(o.cantiere || '-')}</td>`;
    const cons = o => `${formatDateIT(o.consegna_prevista)}${Acq.inRitardo(o, g) ? '<div>' + bdg('In ritardo', 'b-err') + '</div>' : ''}`;
    const st = o => bdg(o.stato) + (o.arrivi.some(a => a.problema) ? ' ' + bdg('Problema', 'b-err') : ''), ddt = o => o.arrivi.filter(a => a.righe.some(r => Number(r.qta) > 0)).map(a => attr(Acq.nomeDdt(a).replace(/^DDT /, ''))).join(', ') || '-';
    const fatt = o => [...new Set([o.fattura_numero, ...o.arrivi.map(a => a.fattura_numero)].filter(Boolean))].map(attr).join(', ');
    const euro = o => o.righe.some(r => r.prezzo == null) ? 'prezzi da completare' : formatEuroIT(Acq.totaleOrdine(o).imponibile);
    const ant = o => (o.anticipo_tipo || 'No') !== 'No' ? ' ' + bdg(o.anticipo_tipo === 'Totale' ? 'Anticipato' : 'Acconto', 'b-warn') : '';
    const T = vista === 'ordini' ? [['Consegna', 'Stato', 'DDT', ...(arrivi ? [] : ['Pagamento']), '#Senza IVA', ''], o => `<td>${cons(o)}</td><td>${st(o)}</td><td>${ddt(o)}</td>${arrivi ? '' : `<td>${o.stato === 'Annullato' ? '-' : bdg(Acq.pagamento(o, g).stato)}${ant(o)}</td>`}<td class="num">${euro(o)}</td><td><div class="acq-az">${o.stato === 'Ordinato' ? `<button class="btn btn-ok btn-xs" onclick="AcqUI.passa('${o.uid}')">Passa allo Sviluppo →</button>` : ''}<button class="btn btn-outline btn-xs" onclick="AcqUI.ordine('${o.uid}')">Apri</button></div></td>`]
      : vista === 'consegne' ? [['Consegna', 'Dove', 'Stato', 'DDT', ''], o => `<td>${o.consegna_prevista || o.stato === 'Consegnato' ? cons(o) : bdg('Chiedere la data', 'b-warn')}</td><td>${attr(o.luogo_consegna)}</td><td>${st(o)}</td><td>${ddt(o)}</td><td><button class="btn ${o.stato === 'Consegnato' ? 'btn-outline' : 'btn-ok'} btn-xs" onclick="AcqUI.arrivo('${o.uid}')">${o.stato === 'Consegnato' ? 'Apri' : 'Registra arrivo'}</button></td>`]
      : [['DDT / Fattura', 'Stato', 'Scadenza', '#Con IVA', '#Pagato', '#Manca', ''], o => { const p = Acq.pagamento(o, g); return `<td>${ddt(o)}${picc(fatt(o) ? 'Fatt. ' + fatt(o) : 'fattura da inserire')}</td><td>${bdg(p.stato)}${ant(o)}${o.stato !== 'Consegnato' ? picc(o.arrivi.length ? 'deve arrivare il resto' : 'non ancora consegnato') : ''}</td><td>${formatDateIT(p.prossima || Acq.scoperti(o, g).map(x => x.scadenza).sort()[0])}${p.scaduta || Acq.scoperti(o, g).some(x => x.scadenza < g) ? '<div>' + bdg('Scaduta', 'b-err') + '</div>' : ''}</td><td class="num">${formatEuroIT(p.totale)}${o.righe.some(r => r.prezzo == null) && o.arrivi.some(a => !a.fattura_importo) ? picc('prezzi da completare') : ''}</td><td class="num">${formatEuroIT(p.pagato)}</td><td class="num"><strong>${formatEuroIT(p.manca)}</strong></td><td><button class="btn btn-outline btn-xs" onclick="AcqUI.pagamento('${o.uid}')">${p.stato === 'Pagato' ? 'Apri' : 'Gestisci'}</button></td>`; }];
    $('aoTesta').innerHTML = '<tr>' + ['Ordine', 'Fornitore e oggetto', 'Cantiere', ...T[0]].map(h => h[0] === '#' ? `<th class="num">${h.slice(1)}</th>` : `<th>${h}</th>`).join('') + '</tr>';
    $('tbOrdini').innerHTML = oo.map(o => `<tr>${primo(o)}${T[1](o)}</tr>`).join('') || `<tr><td colspan="10">Nessun ordine in questo elenco.</td></tr>`;
  }
  const passo = o => { const i = o.stato === 'Annullato' ? -1 : o.stato === 'Ordinato' ? 0 : o.stato !== 'Consegnato' ? 1 : Acq.pagamento(o, oggi()).stato === 'Pagato' ? 4 : o.rate.length ? 3 : 2; return `<div class="acq-passi">${['Ordinato', o.stato === 'Consegna parziale' ? 'Consegna parziale' : 'In consegna', 'Consegnato', ...(puo('pagamenti') ? ['Pagamento programmato', 'Pagato'] : [])].map((t, j) => `<span class="${j <= i ? 'ok' : ''}">${t}</span>`).join('')}</div>`; };
  const scheda = (o, prezzi = true) => `${passo(o)}<div class="acq-info">${[['Fornitore', nomeForn(o.fornitore_uid)], ['Oggetto', o.oggetto], ['Cantiere', o.cantiere || '-'], ['Consegna', formatDateIT(o.consegna_prevista) + ' · ' + o.luogo_consegna], ...(puo('pagamenti') || puo('acquisti') ? [['Pagamento', o.pagamento || '-'], ['Anticipo', (o.anticipo_tipo || 'No') === 'Acconto' ? 'Acconto ' + formatEuroIT(o.anticipo_importo) : o.anticipo_tipo === 'Totale' ? 'Pagamento anticipato totale' : 'No']] : []), ['Creato da', o.creato_da || io()?.nome], ['Note', o.note || '-']].map(([a, b]) => `<div><span>${a}</span>${attr(b)}</div>`).join('')}</div>`
    + (prezzi ? `<div class="table-wrap" style="margin-bottom:16px"><table><thead><tr><th>Materiale</th><th class="num">Ordinato</th><th class="num">Arrivato</th><th class="num">Prezzo unitario</th></tr></thead><tbody>${o.righe.map(r => `<tr><td>${attr(r.descrizione)}</td><td class="num">${it(r.qta, 0)} ${attr(r.unita)}</td><td class="num">${it(Acq.ricevuta(o, r.posizione), 0)}</td><td class="num">${r.prezzo == null ? 'da completare' : '€ ' + it(Acq.unitario(r))}</td></tr>`).join('')}</tbody></table></div>` : '');
  const foto = u => /^https:\/\//.test(u || '') ? ` · <a href="${attr(u)}" target="_blank" rel="noopener">Apri la foto</a>` : '';
  const listaArrivi = (o, mod) => o.arrivi.length ? `<h4 style="margin:0 0 8px">Consegne registrate</h4>${o.arrivi.map(a => `<div class="acq-arr"><div><strong>${attr(Acq.nomeDdt(a))}</strong> del ${formatDateIT(a.data)}${foto(a.allegato)}${a.chiude ? `<div>Consegna finita: ${attr(a.motivo || '-')}</div>` : ''}${a.problema ? `<div style="color:var(--err)">⚠️ ${attr(a.problema)}</div>` : ''}</div>${mod ? `<button type="button" class="btn btn-outline btn-xs" onclick="AcqUI.arrivo('${o.uid}','${a.arrivo_uid}')">Correggi</button>` : ''}</div>`).join('')}` : '';
  const cercaOrd = uid => ordini().find(x => x.uid === uid);

  function ordine(uid, bozza) {
    const o = cercaOrd(uid) || { uid: crypto.randomUUID(), versione: 0, data: oggi(), stato: 'Ordinato', luogo_consegna: 'Cantiere', trasporto: 0, anticipo_tipo: 'No', righe: [], arrivi: [], rate: [], ...bozza };
    const nuovo = !o.versione, bloccato = o.arrivi.length || o.stato === 'Annullato' || o.stato === 'Consegnato';
    F = { tipo: 'ordine', x: o, righe: perModulo(o.righe) };
    const stampa = nuovo || !o.numero ? '' : `<button type="button" class="btn btn-outline" onclick="AcqUI.stampa('${o.uid}')">🖨️ Stampa ordine</button>`;
    if (bloccato) { apri('Ordine ' + (o.numero || ''), scheda(o) + listaArrivi(o), o, stampa, false); return; }
    if (!F.righe.length) F.righe.push(nuova());
    apri(nuovo ? 'Nuovo ordine' : 'Ordine ' + (o.numero || ''), (nuovo ? '' : passo(o)) + testaDoc(o, `${campo('xData', 'Data *', o.data, 'type="date"')}${campo('xCons', 'Consegna prevista', o.consegna_prevista, 'type="date"')}`)
      + `<div class="form-grid">${scelta('xAnt', 'Pagamento anticipato', [['No', 'No: si paga dopo la consegna'], ['Totale', 'Sì, tutto prima'], ['Acconto', 'Sì, un acconto']], o.anticipo_tipo, 'onchange="AcqUI.cambiaAnt()"')}${campo('xAntImp', 'Importo dell\'acconto €', nIn(o.anticipo_importo), 'inputmode="decimal"')}</div>` + tabellaRighe(o),
      o, `<div id="xTot" style="flex:1;min-width:240px"></div>${stampa}${!nuovo && !o._attesa ? `<button type="button" class="btn btn-outline" onclick="AcqUI.annulla('${o.uid}')">Annulla ordine</button>` : ''}${o.stato === 'Ordinato' ? '<button type="button" class="btn btn-ok" onclick="AcqUI.salvaPassa()">Salva e passa allo Sviluppo →</button>' : ''}`);
    cambiaAnt(); disegna();
  }
  const cambiaAnt = () => { $('xAntImp').closest('.field').style.display = $('xAnt').value === 'Acconto' ? '' : 'none'; };
  function daPreventivo(uid) {
    if (F.sporco) return errore('Salva prima le modifiche del preventivo.');
    const p = preventivi().find(x => x.uid === uid), gia = ordini().filter(o => o.preventivo_uid === uid && o.stato !== 'Annullato');
    if (gia.length && !confirm(`Da questo preventivo esiste già l'ordine ${gia.map(o => o.numero || 'in attesa').join(', ')}. Crearne un altro?`)) return;
    if (Acq.stato(p, oggi()) === 'Scaduto' && !confirm('Il preventivo è scaduto: i prezzi potrebbero essere cambiati. Continuare?')) return;
    $('nav-ordini').click(); AcqUI.vista('ordini');
    const { fornitore_uid, oggetto, cantiere, consegna_prevista, luogo_consegna, pagamento, trasporto, righe } = p;
    ordine(null, { fornitore_uid, oggetto, cantiere, consegna_prevista, luogo_consegna, pagamento, trasporto: Number(trasporto), righe, preventivo_uid: uid }); F.sporco = true;
  }
  const cambiaStato = (uid, azione) => { const o = cercaOrd(uid); accoda('ordine_stato', { uid, versione: o.versione, azione }); };

  const MOTIVI = ['Merce ritirata da noi', 'Resto della merce annullato'];
  const sceltoDdt = () => { $('xVediC').innerHTML = foto(F.inviati.find(d => d.id === $('xDdtC').value)?.allegato).replace(' · ', ''); };
  // Se il resto è annullato non è arrivato niente: le quantità proposte vanno a zero, se nessuno le ha toccate.
  function cambiaMotivo() {
    const si = $('xChiude').checked; $('xMot').style.display = si ? '' : 'none';
    if (F.a || F.toccate) return;
    F.x.righe.forEach(r => { $('aq' + r.posizione).value = si && $('xMotivo').value === MOTIVI[1] ? '0' : nIn(Math.max(0, Acq.cent(r.qta - Acq.ricevuta(F.x, r.posizione)))); });
  }
  const leggiFile = f => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
  // Le foto si riducono prima dell'invio; i PDF partono come sono.
  async function preparaFile(f) {
    if (!f.type.startsWith('image/')) return leggiFile(f);
    try {
      const b = await createImageBitmap(f), k = Math.min(1, 1800 / Math.max(b.width, b.height)), c = document.createElement('canvas');
      c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return leggiFile(f); }
  }
  async function allega(el) {
    const f = el.files[0], mio = F, dico = h => { if (F === mio) $('xVediF').innerHTML = h; }; if (!f) return;
    F.sporco = true;
    if (!navigator.onLine) { el.value = ''; return dico('Senza internet la foto non parte: salva senza e allegala dopo.'); }
    if (!/^image\/|pdf$/.test(f.type) || f.size > 10e6) { el.value = ''; return dico('Usa una foto o un PDF di massimo 10 MB.'); }
    mio.carica = true; dico('Caricamento…');
    try {
      const a = io(), j = await postApi({ type: 'acquisti_allegato', operaio: a.nome, pin: a.pin, ordine: mio.x.numero || mio.x.categoria, per: mio.per, file: await preparaFile(f) });
      if (j.status !== 'success') throw new Error(j.message); mio.allegato = j.url; dico('Allegata' + foto(j.url));
    } catch (e) { el.value = ''; dico('Foto non caricata: ' + attr(e.message || 'riprova') + '.'); }
    mio.carica = false;
  }
  function arrivo(uid, auid) {
    const o = cercaOrd(uid), a = o.arrivi.find(x => x.arrivo_uid === auid), fatto = o.stato === 'Consegnato' && !a;
    F = { tipo: 'arrivo', x: o, a, allegato: a && !a.ddt_cantiere ? a.allegato : null };
    const t = 'Consegna ' + (o.numero || o.oggetto), usati = new Set(ordini().flatMap(x => x.arrivi).filter(x => x !== a).map(x => x.ddt_cantiere));
    const inviati = F.inviati = (DB_DATA.ddt || []).filter(d => /ddt/i.test(d.tipo) && d.id && (!o.cantiere || d.cantiere === o.cantiere) && !usati.has(d.id)).sort((x, y) => (y.dataDoc || '').localeCompare(x.dataDoc || ''));
    if (a?.ddt_cantiere && !inviati.some(d => d.id === a.ddt_cantiere)) inviati.push({ id: a.ddt_cantiere, dataDoc: a.data, allegato: a.allegato });
    const mot = !a?.motivo ? '' : MOTIVI.find(m => a.motivo.startsWith(m)) || 'Altro';
    if (fatto) { apri(t, scheda(o) + listaArrivi(o, true), o, '', false); return; }
    apri(a ? 'Correggi consegna · ' + Acq.nomeDdt(a) : t, scheda(o, false) + (a ? '' : listaArrivi(o, true)) + `<h4 style="margin:16px 0 10px">${a ? 'Correggi' : 'Registra quello che è arrivato'}</h4><div class="acq-ddt"><strong>DDT</strong> <span class="acq-aiuto">basta una di queste tre cose</span><div class="form-grid" style="margin:10px 0 0">
      <div class="field"><label for="xDdtC">1. Inviato dal cantiere</label><select id="xDdtC" onchange="AcqUI.sceltoDdt()"><option value="">${inviati.length ? '-- Scegli dall\'elenco --' : 'Nessun DDT da ' + attr(o.cantiere || 'questo ordine')}</option>${inviati.map(d => `<option value="${attr(d.id)}" ${d.id === a?.ddt_cantiere ? 'selected' : ''}>${attr([formatDateIT(d.dataDoc), d.dipendente, d.note].filter(Boolean).join(' · '))}</option>`).join('')}</select><div id="xVediC" class="acq-aiuto"></div></div>
      ${campo('xDdt', '2. Numero del DDT', a?.ddt)}
      <div class="field"><label for="xFile">3. Foto o scansione</label><input id="xFile" type="file" accept="image/*,application/pdf" onchange="AcqUI.allega(this)"><div id="xVediF" class="acq-aiuto">${F.allegato ? 'Allegata' + foto(F.allegato) : ''}</div></div></div></div>
      <div class="form-grid">${campo('xData', 'Data di arrivo *', a?.data || oggi(), 'type="date"')}${a ? '' : campo('xResto', 'Nuova data per quello che manca', o.consegna_prevista > oggi() ? o.consegna_prevista : '', 'type="date"')}${campo('xScadP', 'Scadenza del pagamento', a?.scadenza_pagamento, 'type="date" title="Se è scritta sul DDT o sulla fattura"')}${campo('xProb', 'Problema o mancanze', a?.problema, 'placeholder="Es. 2 pezzi rotti"')}</div>
      <div class="table-wrap"><table class="acq-righe"><thead><tr><th>Materiale</th><th class="num">Ordinato</th><th class="num">Già arrivato</th><th class="num">Arrivato ora</th><th class="num">Prezzo € (DDT)</th><th>Prezzo per</th><th class="num">Sconto %</th></tr></thead><tbody>${o.righe.map(r => { const p = r.posizione, gia = Acq.ricevuta(o, p), ora = a ? Number(a.righe.find(x => x.posizione === p)?.qta || 0) : Math.max(0, Acq.cent(r.qta - gia)); return `<tr><td>${attr(r.descrizione)}</td><td class="num">${it(r.qta, 0)} ${attr(r.unita)}</td><td class="num">${it(Acq.cent(gia - (a ? ora : 0)), 0)}</td><td class="num"><input id="aq${p}" class="num" inputmode="decimal" style="width:85px" value="${nIn(ora)}" aria-label="Arrivato ora: ${attr(r.descrizione)}"></td><td class="num"><input id="ap${p}" class="num" inputmode="decimal" style="width:95px" value="${nIn(r.prezzo)}" aria-label="Prezzo: ${attr(r.descrizione)}"></td><td><select id="am${p}" aria-label="Prezzo per: ${attr(r.descrizione)}">${[1, 100, 1000].map(m => `<option value="${m}" ${m === Number(r.moltiplicatore) ? 'selected' : ''}>${m === 1 ? '1' : m + ' unità'}</option>`).join('')}</select></td><td class="num"><input id="as${p}" class="num" inputmode="decimal" style="width:60px" value="${Number(r.sconto) ? nIn(r.sconto) : ''}" aria-label="Sconto: ${attr(r.descrizione)}"></td></tr>`; }).join('')}</tbody></table></div>
      <label style="display:flex;gap:9px;align-items:center;cursor:pointer;margin:14px 0 10px"><input type="checkbox" id="xChiude" ${a?.chiude ? 'checked' : ''} onchange="AcqUI.cambiaMotivo()"> Consegna finita: non deve arrivare altro, anche se manca qualcosa</label>
      <div class="form-grid" id="xMot">${scelta('xMotivo', 'Motivo *', [['', '-- Scegli --'], ...MOTIVI, 'Altro'], mot, 'onchange="AcqUI.cambiaMotivo()"')}${campo('xMotNota', 'Dettagli', mot === 'Altro' ? a.motivo : (a?.motivo || '').slice(mot.length).replace(/^: /, ''), 'placeholder="Es. confermato al telefono dal fornitore"', 'span-2')}</div>`, o,
      `<div style="flex:1;font-size:12.5px;color:var(--muted)">Il DDT passa da solo a chi si occupa dei pagamenti. L'ordine resta qui finché manca qualcosa.</div>${a ? '' : '<button type="button" class="btn btn-outline" onclick="AcqUI.soloData()">Salva solo la nuova data</button>'}${a ? '<button type="button" class="btn btn-outline" onclick="AcqUI.togliArrivo()">Elimina consegna</button>' : ''}`);
    sceltoDdt(); cambiaMotivo();
  }
  function datiArrivo(annullato) {
    const o = F.x, a = F.a, v = id => $(id).value.trim(), righe = [];
    for (const r of o.righe) {
      const p = r.posizione, x = { posizione: p, qta: Acq.num(v('aq' + p)) ?? 0, prezzo: Acq.num(v('ap' + p)), moltiplicatore: Number(v('am' + p)), sconto: Acq.num(v('as' + p)) ?? 0 };
      if ([x.qta, x.prezzo, x.sconto].some(Number.isNaN) || x.sconto >= 100) { errore(r.descrizione + ': numero non valido.'); return null; }
      righe.push(x);
    }
    const chiude = $('xChiude').checked, ms = v('xMotivo'), nota = v('xMotNota'), dc = v('xDdtC');
    const d = { uid: o.uid, versione: o.versione, arrivo_uid: a?.arrivo_uid || crypto.randomUUID(), ddt: v('xDdt'), ddt_cantiere: dc || null, allegato: F.allegato || F.inviati.find(x => x.id === dc)?.allegato || null, data: v('xData'), scadenza_pagamento: v('xScadP'), problema: v('xProb'), chiude, motivo: !chiude ? null : ms === 'Altro' ? nota : ms && nota ? ms + ': ' + nota : ms, annullato, righe };
    if (!a) d.consegna_prevista = v('xResto');
    if (F.carica) { errore('Aspetta: la foto si sta ancora caricando.'); return null; }
    if (!d.data) { errore('Scrivi la data.'); return null; }
    if (annullato) return d;
    if (righe.some(r => r.qta > 0) && !d.ddt && !d.ddt_cantiere && !d.allegato) { errore('Serve il DDT: scegli quello del cantiere, scrivi il numero o allega la foto.'); return null; }
    if (chiude && !d.motivo) { errore(ms ? 'Scrivi il motivo nei dettagli.' : 'Scegli il motivo della consegna finita.'); return null; }
    if (!annullato && !d.chiude && !righe.some(r => r.qta > 0)) { errore('Scrivi almeno una quantità arrivata.'); return null; }
    const doppio = d.ddt && ordini().find(y => y.fornitore_uid === o.fornitore_uid && y.arrivi.some(z => z.arrivo_uid !== d.arrivo_uid && Acq.chiave(z.ddt) === Acq.chiave(d.ddt)));
    if (!annullato && doppio && !confirm(`Il DDT ${d.ddt} di questo fornitore è già registrato nell'ordine ${doppio.numero || doppio.oggetto}. Registrarlo lo stesso?`)) return null;
    return d;
  }

  function pagamento(uid) {
    const o = cercaOrd(uid);
    F = { tipo: 'pagamento', x: o, rate: o.rate.map(r => ({ scadenza: r.scadenza, importo: nIn(r.importo), pagata_il: r.pagata_il || '', arrivo_uid: r.arrivo_uid || '' })), ddt: Acq.daPagare(o) };
    const ant = (o.anticipo_tipo || 'No') !== 'No', inp = (id, val, x, w) => `<input id="${id}" value="${attr(val)}" style="width:${w}" ${x}>`;
    apri('Pagamento ' + (o.numero || o.oggetto), scheda(o) + listaArrivi(o) + (ant ? `<h4 style="margin:16px 0 10px">Fattura dell'anticipo</h4><div class="form-grid">${campo('xFat', 'Numero', o.fattura_numero)}${campo('xFatD', 'Data', o.fattura_data, 'type="date"')}${o.anticipo_tipo === 'Totale' ? campo('xFatI', 'Importo con IVA €', nIn(o.fattura_importo), 'inputmode="decimal" oninput="AcqUI.contaRate()"') : ''}</div>` : '')
      + (F.ddt.length ? `<h4 style="margin:16px 0 10px">Fatture dei DDT arrivati</h4><div class="table-wrap" style="margin-bottom:16px"><table class="acq-righe"><thead><tr><th>DDT</th><th class="num">Valore calcolato con IVA</th><th>N. fattura</th><th>Data fattura</th><th class="num">Importo fattura con IVA €</th></tr></thead><tbody>${F.ddt.map(({ a, calcolato }, i) => `<tr><td><strong>${attr(Acq.nomeDdt(a))}</strong> del ${formatDateIT(a.data)}${a.scadenza_pagamento ? picc('da pagare entro il ' + formatDateIT(a.scadenza_pagamento)) : ''}</td><td class="num">${formatEuroIT(calcolato)}</td><td>${inp('fn' + i, a.fattura_numero, `aria-label="Numero fattura ${i + 1}"`, '130px')}</td><td>${inp('fd' + i, a.fattura_data, `type="date" aria-label="Data fattura ${i + 1}"`, '140px')}</td><td class="num">${inp('fi' + i, nIn(a.fattura_importo), `class="num" inputmode="decimal" placeholder="${nIn(calcolato)}" oninput="AcqUI.contaRate()" aria-label="Importo fattura ${i + 1}"`, '110px')}<div id="fx${i}" class="acq-aiuto"></div></td></tr>`).join('')}</tbody></table></div>` : '')
      + `<h4 style="margin:16px 0 10px">Pagamenti</h4>
      <div class="table-wrap"><table class="acq-righe"><thead><tr><th>Rata</th><th>Per</th><th>Scadenza *</th><th class="num">Importo € *</th><th>Pagata il</th><th></th></tr></thead><tbody id="xRate"></tbody></table></div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:12px 0 16px"><button type="button" class="btn btn-outline btn-xs" onclick="AcqUI.piuRata()">＋ Aggiungi rata</button><span style="color:var(--muted)">oppure dividi quello che manca in</span><input id="xN" class="acq-in" type="number" min="1" max="24" value="2" style="width:62px" aria-label="Numero di rate"><span style="color:var(--muted)">rate mensili dal</span><input id="xPrima" class="acq-in" type="date" value="${oggi()}" aria-label="Prima scadenza"><button type="button" class="btn btn-outline btn-xs" onclick="AcqUI.dividi()">Dividi</button></div>
      ${campo('xNoteP', 'Note', o.note_pagamento)}`, o, '<div id="xPagTot" style="flex:1"></div>');
    disegnaRate();
  }
  function disegnaRate() {
    $('xRate').innerHTML = F.rate.map((r, i) => `<tr><td>${i + 1}</td><td><select data-r="${i}" data-k="arrivo_uid" aria-label="Rata ${i + 1} per"><option value="">Tutto l'ordine</option>${F.ddt.map(({ a }) => `<option value="${a.arrivo_uid}" ${a.arrivo_uid === r.arrivo_uid ? 'selected' : ''}>${attr(Acq.nomeDdt(a))}</option>`).join('')}</select></td><td><input type="date" data-r="${i}" data-k="scadenza" value="${attr(r.scadenza)}" aria-label="Scadenza rata ${i + 1}"></td><td class="num"><input data-r="${i}" data-k="importo" class="num" inputmode="decimal" style="width:110px" value="${attr(r.importo)}" aria-label="Importo rata ${i + 1}"></td><td><input type="date" data-r="${i}" data-k="pagata_il" value="${attr(r.pagata_il)}" aria-label="Rata ${i + 1} pagata il"> ${r.pagata_il ? bdg('Pagata', 'b-ok') : `<button type="button" class="btn btn-ok btn-xs" onclick="AcqUI.pagata(${i})">Segna pagata oggi</button>`}</td><td><button type="button" class="btn btn-outline btn-xs" title="Togli" aria-label="Togli rata ${i + 1}" onclick="AcqUI.togliRata(${i})">✕</button></td></tr>`).join('') || '<tr><td colspan="6">Nessun pagamento programmato.</td></tr>';
    contaRate();
  }
  const rateNum = () => F.rate.map(r => ({ ...r, importo: Acq.num(r.importo) }));
  const fatture = () => F.ddt.map(({ a }, i) => ({ arrivo_uid: a.arrivo_uid, numero: $('fn' + i).value.trim(), data: $('fd' + i).value, importo: Acq.num($('fi' + i).value) }));
  const impAnt = () => $('xFatI') ? Acq.num($('xFatI').value) : null;
  const conti = () => Acq.pagamento({ ...Acq.applica(F.x, 'pagamento', { fatture: fatture() }), fattura_importo: impAnt(), rate: rateNum() }, oggi());
  // Il DDT ancora scoperto, se è uno solo.
  const scoperto = () => { const ff = fatture(), x = F.ddt.filter(({ a, calcolato }, i) => (ff[i].importo || calcolato) - rateNum().filter(r => r.arrivo_uid === a.arrivo_uid).reduce((t, r) => t + (r.importo || 0), 0) > 0.009); return x.length === 1 ? x[0].a.arrivo_uid : ''; };
  function contaRate() {
    const p = conti();
    fatture().forEach((f, i) => { const d = f.importo ? Acq.cent(f.importo - F.ddt[i].calcolato) : 0; $('fx' + i).innerHTML = d ? `<strong style="color:var(--err)">differenza ${formatEuroIT(d)}</strong>` : ''; });
    $('xPagTot').innerHTML = isNaN(p.manca) ? 'Controlla i numeri inseriti' : `Totale ${formatEuroIT(p.totale)} &nbsp;·&nbsp; Pagato ${formatEuroIT(p.pagato)} &nbsp;·&nbsp; Manca <strong style="font-size:17px;color:var(--cyan-dark)">${formatEuroIT(p.manca)}</strong>${p.daProgrammare > 0.009 ? ` <span class="badge b-warn">da programmare ${formatEuroIT(p.daProgrammare)}</span>` : ''}${p.inPiu > 0.009 ? ` <span class="badge b-err">pagato in più ${formatEuroIT(p.inPiu)}</span>` : ''}`;
  }
  function dividi() {
    const n = Number($('xN').value), prima = $('xPrima').value; F.rate = F.rate.filter(r => r.pagata_il);
    const manca = conti().manca;
    if (!(n >= 1 && n <= 24 && Number.isInteger(n)) || !prima || !(manca > 0)) { disegnaRate(); return errore('Controlla numero di rate, prima scadenza e importo.'); }
    const per = scoperto(); F.rate.push(...Acq.dividi(manca, n, prima).map(r => ({ ...r, importo: nIn(r.importo), arrivo_uid: per }))); F.sporco = true; disegnaRate();
  }
  function datiPagamento() {
    const v = id => $(id).value.trim(), rate = rateNum(), imp = impAnt(), ff = fatture();
    if ([imp, ...ff.map(f => f.importo)].some(x => Number.isNaN(x) || x === 0)) { errore('Importo della fattura non valido.'); return null; }
    for (const [i, r] of rate.entries()) if (!r.scadenza || !(r.importo > 0)) { errore(`Rata ${i + 1}: servono scadenza e importo.`); return null; }
    const p = conti(), somma = Acq.cent(rate.reduce((s, r) => s + r.importo, 0));
    if (p.totale && somma > p.totale + 0.01 && somma > p.pagato) { errore(`Le rate (${formatEuroIT(somma)}) superano il totale (${formatEuroIT(p.totale)}). Se la fattura è diversa, scrivi il suo importo.`); return null; }
    return { uid: F.x.uid, versione: F.x.versione, fattura_numero: $('xFat') ? v('xFat') : '', fattura_data: $('xFat') ? v('xFatD') : '', fattura_importo: imp, fatture: ff, note_pagamento: v('xNoteP'), rate };
  }
  function stampa(uid) {
    if (F?.sporco) return errore('Salva prima di stampare.');
    const o = cercaOrd(uid), t = Acq.totali(o.righe, Number(o.trasporto)), senza = o.righe.some(r => r.prezzo == null), lh = document.querySelector('.letterhead').cloneNode(true);
    lh.querySelector('.lh-meta')?.remove(); lh.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    $('acqStampa').innerHTML = lh.outerHTML + `<h2>Ordine d'acquisto ${attr(o.numero)}</h2><p><strong>Spett.le ${attr(nomeForn(o.fornitore_uid))}</strong><br>Data: ${formatDateIT(o.data)}<br>Oggetto: ${attr(o.oggetto)}<br>Cantiere: ${attr(o.cantiere || '-')}<br>Consegna richiesta: ${formatDateIT(o.consegna_prevista)} · ${attr(o.luogo_consegna)}<br>Pagamento: ${attr(o.pagamento || '-')}</p>
      <table><thead><tr><th>Materiale</th><th>Codice</th><th class="num">Quantità</th><th class="num">Prezzo unitario</th><th class="num">Totale</th></tr></thead><tbody>${o.righe.map(r => { const u = Acq.unitario(r); return `<tr><td>${attr(r.descrizione)}</td><td>${attr(r.codice_fornitore || '')}</td><td class="num">${it(r.qta, 0)} ${attr(r.unita)}</td><td class="num">${u == null ? '' : '€ ' + it(u)}</td><td class="num">${u == null ? '' : formatEuroIT(u * r.qta)}</td></tr>`; }).join('')}</tbody></table>
      ${senza ? '' : `<p class="num">${Number(o.trasporto) ? 'Trasporto ' + formatEuroIT(o.trasporto) + '<br>' : ''}Totale senza IVA <strong>${formatEuroIT(t.imponibile)}</strong><br>IVA ${formatEuroIT(t.iva)}<br>Totale con IVA <strong>${formatEuroIT(t.totale)}</strong></p>`}${o.note ? `<p>Note: ${attr(o.note)}</p>` : ''}`;
    $('acqDialog').close(); document.body.classList.add('stampa-ordine');
    window.addEventListener('afterprint', () => document.body.classList.remove('stampa-ordine'), { once: true }); window.print();
  }

  $('acqCorpo').addEventListener('input', cambia); $('acqCorpo').addEventListener('click', togliUsa);
  $('acqDialog').addEventListener('cancel', e => { e.preventDefault(); chiudi(); });
  $('acqForm').addEventListener('submit', e => { e.preventDefault(); conferma(); });
  const pronto = carica().catch(() => {});
  const carte = () => Acq.unisci(D.carte, coda(), 'carta').sort((a, b) => a.tipo.localeCompare(b.tipo) || a.nome.localeCompare(b.nome)).map(c => ({ ...c, etichetta: c.nome + (c.cifre ? ' · ' + c.cifre : '') }));
  const kit = { accoda, carte, coda, ordini, nomeForn, segno, campo, scelta, nIn, oggi, io, foto, errore, dati: () => D, modulo(f, titolo, corpo, pie, salva) { F = f; apri(titolo, corpo, f.x, pie, salva); }, sporca() { if (F) F.sporco = true; }, chiudi() { F.sporco = false; $('acqDialog').close(); } };
  window.AcqUI = { kit, sync, render, fornitore, preventivo, preventivi, chiudi, calcola, ordine, daPreventivo, arrivo, pagamento, stampa, dividi, contaRate, cambiaAnt, sceltoDdt, cambiaMotivo, allega,
    soloData() { const d = $('xResto').value, o = F.x; if (!d) return errore('Scrivi la nuova data comunicata dal fornitore.'); F.sporco = false; $('acqDialog').close(); accoda('consegna_data', { uid: o.uid, versione: o.versione, consegna_prevista: d }); },
    vista(v) { vista = v; renderOrdini(); }, filtro(f) { filtro[vista] = f; renderOrdini(); }, passa: uid => cambiaStato(uid, 'passa'), visto(uid) { accoda('arrivo_visto', { uid, arrivi: Acq.nonVisti(cercaOrd(uid)).map(a => a.arrivo_uid) }); },
    annulla(uid) { if (confirm('Annullare questo ordine? Resta nell\'elenco «Annullati».')) { F.sporco = false; $('acqDialog').close(); cambiaStato(uid, 'annulla'); } },
    salvaPassa() { F.passa = true; conferma(); }, togliArrivo() { if (!confirm('Eliminare questa consegna? L\'ordine torna in consegna.')) return; const d = datiArrivo(true); if (d) { F.sporco = false; $('acqDialog').close(); accoda('arrivo', d); } },
    piuRata() { const m = conti().daProgrammare, per = scoperto(); F.rate.push({ scadenza: F.ddt.find(x => x.a.arrivo_uid === per)?.a.scadenza_pagamento || '', importo: m > 0 ? nIn(m) : '', pagata_il: '', arrivo_uid: per }); F.sporco = true; disegnaRate(); },
    togliRata(i) { if (F.rate[i].pagata_il && !confirm('Questa rata risulta pagata. Toglierla lo stesso?')) return; F.rate.splice(i, 1); F.sporco = true; disegnaRate(); }, pagata(i) { F.rate[i].pagata_il = oggi(); F.sporco = true; disegnaRate(); },
    aggiungi() { F.righe.push(nuova()); F.sporco = true; disegna(); $('xRighe').lastElementChild.querySelector('input').focus(); },
    togli(i) { F.righe.splice(i, 1); if (!F.righe.length) F.righe.push(nuova()); F.sporco = true; disegna(); },
    cambiaForn() { const f = fornitori().find(x => x.uid === $('xForn').value); if (f?.pagamento && !$('xPag').value) $('xPag').value = f.pagamento; } };
})();
