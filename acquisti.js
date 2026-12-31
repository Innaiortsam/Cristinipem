// Acquisti: fornitori, preventivi e prezzi. Solo ufficio; i dati arrivano dal server già filtrati per permesso.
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
  // Dati del server + modifiche non ancora inviate.
  unisci(lista, coda, tipo) {
    const m = new Map(lista.map(x => [x.uid, x]));
    coda.filter(c => c.tipo === tipo).forEach(c => m.set(c.dati.uid, { ...m.get(c.dati.uid), ...c.dati, versione: c.dati.versione + 1, _attesa: true, _errore: c.errore || m.get(c.dati.uid)?._errore }));
    return [...m.values()];
  }
};
if (typeof module !== 'undefined') module.exports = Acq;
else (() => {
  const VUOTO = { fornitori: [], prodotti: [], prezzi: [], preventivi: [] };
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
    db.transaction('store', 'readwrite').objectStore('store').put({ chi: io()?.nome, dati: D }, 'acquisti');
  }
  async function carica() {
    const db = await openDB();
    const x = await new Promise(r => { const q = db.transaction('store').objectStore('store').get('acquisti'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
    if (x && x.chi === io()?.nome) { D = x.dati; render(); }
  }
  // Una sola spedizione alla volta. Ogni operazione ha un codice: se riparte due volte il server la registra una volta sola.
  function sync() { return invio ||= spedisci().catch(() => {}).finally(() => { invio = null; render(); }); }
  async function spedisci() {
    await pronto;
    const a = io();
    if (!a || !navigator.onLine) return;
    if (!puo('prezzi')) { D = { ...VUOTO }; await scriviLocale(); return; }
    const fermi = new Set(), auth = { operaio: a.nome, pin: a.pin };
    for (const c of coda()) {
      if (c.errore || fermi.has(c.dati.uid) || fermi.has(c.dati.fornitore_uid)) { fermi.add(c.dati.uid); continue; }
      const j = await postApi({ type: 'acquisti_scrivi', ...auth, op: c.op, tipo: c.tipo, dati: c.dati });
      if (j.status === 'success') salva(tutta().filter(x => x.op !== c.op));
      else if (j.status === 'rifiutato') { salva(tutta().map(x => x.op === c.op ? { ...x, errore: j.message } : x)); fermi.add(c.dati.uid); }
      else break;
    }
    const j = await postApi({ type: 'acquisti_leggi', ...auth });
    if (j.status === 'success') { D = j.dati; await scriviLocale(); }
  }
  async function accoda(tipo, dati) {
    let c = tutta();
    const chi = io().nome, sue = c.filter(x => x.chi === chi && x.dati.uid === dati.uid);
    if (sue.some(x => x.errore)) {
      c = c.filter(x => !sue.includes(x));
      dati.versione = (tipo === 'fornitore' ? D.fornitori : D.preventivi).find(x => x.uid === dati.uid)?.versione || 0;
    }
    c.push({ op: crypto.randomUUID(), tipo, dati, chi });
    salva(c); render();
    const box = tipo === 'fornitore' ? 'fornAlert' : 'prevAlert';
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
  function render() {
    if (!puo('acquisti')) ['tbFornitori', 'tbPreventivi'].forEach(x => { $(x).innerHTML = ''; });
    if (!puo('prezzi')) { $('azLista').innerHTML = ''; return; }
    const cerca = id => Acq.chiave($(id).value), o = oggi();
    if (puo('acquisti')) {
      const q = cerca('afCerca'), ff = fornitori().filter(f => !q || Acq.chiave([f.ragione_sociale, f.referente, f.categoria].join(' ')).includes(q));
      $('tbFornitori').innerHTML = ff.map(f => `<tr><td><strong>${attr(f.ragione_sociale)}</strong>${segno(f)}${f.attivo === false ? ' <span class="badge b-gray">Non attivo</span>' : ''}</td><td>${attr(f.categoria || '-')}</td><td>${attr(f.referente || '-')}</td><td>${attr(f.email_ordini || '-')}</td><td>${attr(f.whatsapp || f.telefono || '-')}</td><td>${f.ordini_diretti ? '<span class="badge b-cyan">Sì</span>' : 'No'}</td><td><button class="btn btn-outline btn-xs" onclick="AcqUI.fornitore('${f.uid}')">Apri</button></td></tr>`).join('') || '<tr><td colspan="7">Nessun fornitore. Premi «Nuovo fornitore» per iniziare.</td></tr>';
      const sel = $('apForn'), v = sel.value;
      sel.innerHTML = '<option value="">Tutti</option>' + fornitori().map(f => `<option value="${f.uid}">${attr(f.ragione_sociale)}</option>`).join(''); sel.value = v;
      const qp = cerca('apCerca'), st = $('apStato').value;
      const pp = preventivi().filter(p => (!st || Acq.stato(p, o) === st) && (!sel.value || p.fornitore_uid === sel.value) && (!qp || Acq.chiave([p.oggetto, p.numero, p.cantiere, ...p.righe.map(r => r.descrizione)].join(' ')).includes(qp)));
      const col = { Richiesto: 'b-warn', Ricevuto: 'b-cyan', Accettato: 'b-ok', Rifiutato: 'b-err', Scaduto: 'b-gray' };
      $('tbPreventivi').innerHTML = pp.map(p => { const s = Acq.stato(p, o), t = Acq.totali(p.righe, Number(p.trasporto)), senza = p.righe.some(r => r.prezzo == null); return `<tr><td>${formatDateIT(p.data)}</td><td><strong>${attr(nomeForn(p.fornitore_uid))}</strong></td><td>${attr(p.oggetto)}${segno(p)}<div style="font-size:11.5px;color:var(--muted)">${attr(p.numero ? 'N. ' + p.numero + ' · ' : '')}${p.righe.length} ${p.righe.length === 1 ? 'materiale' : 'materiali'}</div></td><td>${attr(p.cantiere || '-')}</td><td><span class="badge ${col[s]}">${s}</span></td><td>${formatDateIT(p.valido_fino)}</td><td>${formatDateIT(p.consegna_prevista)}</td><td class="num">${senza ? 'da completare' : formatEuroIT(t.imponibile)}</td><td><button class="btn btn-outline btn-xs" onclick="AcqUI.preventivo('${p.uid}')">Apri</button></td></tr>`; }).join('') || '<tr><td colspan="9">Nessun preventivo trovato.</td></tr>';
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
  function apri(titolo, corpo, x, pie = '') {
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
    F = { tipo: 'preventivo', x: p, righe: p.righe.map(r => ({ ...r, qta: nIn(r.qta), prezzo: nIn(r.prezzo), sconto: r.sconto ? nIn(r.sconto) : '', iva: nIn(r.iva) })) };
    if (!F.righe.length) F.righe.push(nuova());
    const cant = [...new Set([p.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], ff = fornitori().filter(f => f.attivo !== false || f.uid === p.fornitore_uid);
    apri(p.versione ? 'Preventivo' : 'Nuovo preventivo', `<div class="form-grid">
      ${scelta('xForn', 'Fornitore *', [['', '-- Scegli --'], ...ff.map(f => [f.uid, f.ragione_sociale])], p.fornitore_uid, 'onchange="AcqUI.cambiaForn()"')}${campo('xOgg', 'Oggetto *', p.oggetto, 'placeholder="Oggetto dell\'email"', 'span-2')}
      ${scelta('xStato', 'Stato', [['Richiesto', 'Richiesto (in attesa dei prezzi)'], ['Ricevuto', 'Ricevuto'], ['Accettato', 'Accettato'], ['Rifiutato', 'Rifiutato']], p.stato)}${campo('xNum', 'Numero del preventivo', p.numero)}${scelta('xCant', 'Cantiere', [['', 'Nessuno / Magazzino'], ...cant], p.cantiere)}
      ${campo('xData', 'Data *', p.data, 'type="date"')}${campo('xVal', 'Valido fino al', p.valido_fino, 'type="date"')}${campo('xCons', 'Consegna prevista', p.consegna_prevista, 'type="date"')}
      ${scelta('xLuogo', 'Consegna in', [['Cantiere', 'Cantiere'], ['Ufficio', 'Ufficio'], ['Ritiro', 'Ritiro dal fornitore']], p.luogo_consegna)}${campo('xPag', 'Pagamento', p.pagamento, 'placeholder="Es. RIBA 90 gg f.m."')}${campo('xTras', 'Trasporto € (senza IVA)', p.trasporto ? nIn(p.trasporto) : '', 'inputmode="decimal" oninput="AcqUI.calcola()"')}
      </div><h4 style="margin:6px 0 10px">Materiali</h4><datalist id="xProd">${D.prodotti.map(x => `<option value="${attr(x.descrizione)}">`).join('')}</datalist>
      <div class="table-wrap"><table class="acq-righe"><thead><tr><th style="min-width:230px">Materiale *</th><th>Codice</th><th>Unità</th><th class="num">Quantità</th><th class="num">Prezzo €</th><th>Prezzo per</th><th class="num">Sconto %</th><th class="num">IVA %</th><th class="num">Totale</th><th></th></tr></thead><tbody id="xRighe"></tbody></table></div>
      <button type="button" class="btn btn-outline btn-xs" style="margin:10px 0 16px" onclick="AcqUI.aggiungi()">＋ Aggiungi materiale</button>
      ${campo('xNote', 'Note', p.note)}`, p, '<span id="xTot"></span>');
    disegna();
  }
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
    if (F.tipo === 'fornitore') {
      const tel = v('xWa').replace(/[\s().\/-]/g, '');
      dati = { uid: x.uid, versione: x.versione, ragione_sociale: v('xNome').replace(/\s+/g, ' '), categoria: v('xCat'), referente: v('xRef'), email_ordini: v('xMail'), whatsapp: tel, telefono: v('xTel'), partita_iva: v('xPiva'), pagamento: v('xPag'), indirizzo: v('xInd'), note: v('xNote'), attivo: v('xAtt') === '1', ordini_diretti: $('xDir').checked };
      if (dati.ragione_sociale.length < 2) return errore('Scrivi il nome del fornitore.');
      if (dati.email_ordini && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(dati.email_ordini)) return errore('Email non valida.');
      if (tel && !/^\+?\d{8,15}$/.test(tel)) return errore('Numero WhatsApp non valido.');
      if (fornitori().some(f => f.uid !== x.uid && Acq.chiave(f.ragione_sociale) === Acq.chiave(dati.ragione_sociale))) return errore('Esiste già un fornitore con questo nome.');
    } else {
      const righe = F.righe.filter(r => r.descrizione.trim() || r.qta || r.prezzo).map(riga), tras = Acq.num(v('xTras')) ?? 0;
      dati = { uid: x.uid, versione: x.versione, fornitore_uid: v('xForn'), oggetto: v('xOgg'), stato: v('xStato'), numero: v('xNum'), cantiere: v('xCant'), data: v('xData'), valido_fino: v('xVal'), consegna_prevista: v('xCons'), luogo_consegna: v('xLuogo'), pagamento: v('xPag'), trasporto: tras, note: v('xNote'), righe };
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
        if (['Ricevuto', 'Accettato'].includes(dati.stato) && !(r.prezzo > 0)) return errore(n + 'manca il prezzo. Senza prezzi lascia lo stato «Richiesto».');
      }
    }
    const tipo = F.tipo; F.sporco = false; $('acqDialog').close(); accoda(tipo, dati);
  }
  const togliUsa = e => { const b = e.target.closest('[data-usa]'); if (!b) return; const r = F.righe[b.dataset.usa]; r.descrizione = b.dataset.nome; r.unita = b.dataset.un; F.sporco = true; disegna(); };
  function cambia(e) {
    if (!F) return; F.sporco = true;
    const { i, k } = e.target.dataset; if (!k) return;
    F.righe[i][k] = e.target.value;
    if (k === 'descrizione' || k === 'unita') aiuto(i);
    calcola();
  }
  $('acqCorpo').addEventListener('input', cambia); $('acqCorpo').addEventListener('click', togliUsa);
  $('acqDialog').addEventListener('cancel', e => { e.preventDefault(); chiudi(); });
  $('acqForm').addEventListener('submit', e => { e.preventDefault(); conferma(); });
  const pronto = carica().catch(() => {});
  window.AcqUI = { sync, render, fornitore, preventivo, chiudi, calcola,
    aggiungi() { F.righe.push(nuova()); F.sporco = true; disegna(); $('xRighe').lastElementChild.querySelector('input').focus(); },
    togli(i) { F.righe.splice(i, 1); if (!F.righe.length) F.righe.push(nuova()); F.sporco = true; disegna(); },
    cambiaForn() { const f = fornitori().find(x => x.uid === $('xForn').value); if (f?.pagamento && !$('xPag').value) $('xPag').value = f.pagamento; } };
})();
