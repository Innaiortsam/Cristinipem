// Noleggi: container, piattaforme e altre attrezzature chieste dallo Sviluppo. Il costo va da solo al cantiere e i conti all'Amministrazione.
const Nol = ((A, L) => ({
  TIPI: [['📦', 'Container'], ['🚻', 'Bagno chimico'], ['🪜', 'Ponteggio'], ['🚜', 'Escavatore'], ['🏗️', 'Gru o autogru'], ['🛗', 'Piattaforma aerea'], ['⚡', 'Generatore'], ['🚚', 'Furgone o camion'], ['🧰', 'Attrezzatura'], ['📋', 'Altro noleggio']],
  TERMINI: ['Ogni settimana', 'Ogni 15 giorni', 'Ogni mese', 'Alla fine', 'Giorno preciso'],
  icona: t => Nol.TIPI.find(x => x[1] === t)?.[0] || '📋',
  vivo: n => !n.annullata && n.stato === 'Confermato',
  fine: n => n.al ? A.piuGiorni(n.al, 1) : '',   // giorno dopo l'ultimo: l'ultimo si paga
  // Quota di un giorno. A mese: il prezzo intero copre ogni mese contato dalla data di inizio.
  giorno(n, d) {
    if (d < n.dal || (n.al && d > n.al)) return 0;
    const p = Number(n.prezzo || 0), quanti = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5); let q = p;
    if (n.prezzo_per === 'Settimana') q = p / 7;
    if (n.prezzo_per === 'Mese') { let i = 0; while (L.piuMesi(n.dal, i + 1) <= d) i++; q = p / quanti(L.piuMesi(n.dal, i), L.piuMesi(n.dal, i + 1)); }
    if (n.prezzo_per === 'Tutto') q = n.al ? p / quanti(n.dal, Nol.fine(n)) : d === n.dal ? p : 0;
    return q + (d === n.dal ? Number(n.extra || 0) : 0);
  },
  somma: (n, gg) => A.cent(gg.reduce((t, d) => t + Nol.giorno(n, d), 0)),
  legate: (n, spese) => spese.filter(x => !x.annullata && x.noleggio_uid === n.uid),
  conti(n, spese, oggi) {
    if (!Nol.vivo(n)) return [];
    const l = Nol.legate(n, spese), senza = n.prezzo == null || n.prezzo === '', tutti = L.periodi({ dal: n.dal, al: Nol.fine(n), termine: n.termine === 'Alla fine' ? 'Alla partenza' : n.termine, termine_data: n.termine_data }, 'Hotel', oggi).map(p => {
      const gg = L.giorni(p.da, p.a).filter(d => !L.coperta(l, d)); if (!gg.length) return null;
      const importo = senza ? null : Nol.somma(n, gg); if (importo === 0) return null;
      return { chiave: [n.uid, 'Noleggio', gg[0]].join('|'), noleggio_uid: n.uid, cantiere: n.cantiere, periodo_dal: gg[0], periodo_al: A.piuGiorni(gg.at(-1), 1), scadenza: gg[0] < p.scadenza ? p.scadenza : p.a, importo, finora: senza ? null : Nol.somma(n, gg.filter(d => d <= oggi)), inCorso: gg.at(-1) >= oggi };
    }).filter(Boolean), primo = tutti.findIndex(c => c.periodo_dal > oggi);
    return primo < 0 ? tutti : tutti.slice(0, primo + 1);
  },
  totali: (n, oggi) => { const f = Nol.fine(n), dopo = A.piuGiorni(oggi, 1); return { finora: Nol.somma(n, L.giorni(n.dal, f && f < dopo ? f : dopo)), previsto: f ? Nol.somma(n, L.giorni(n.dal, f)) : null }; },
  // Costi per cantiere, giorno per giorno. Il periodo già registrato vale per l'importo della fattura.
  costi(noleggi, spese, mese, oggi) {
    const uno = new Map(noleggi.map(n => [n.uid, n])), nel = d => !mese || d.startsWith(mese), dopo = A.piuGiorni(oggi, 1), r = [];
    spese.filter(x => x.noleggio_uid && !x.annullata && x.importo != null).forEach(x => {
      const n = uno.get(x.noleggio_uid), gg = L.giorni(x.periodo_dal, x.periodo_al), peso = d => n ? Nol.giorno(n, d) : 0, tot = gg.reduce((t, d) => t + peso(d), 0), p = tot ? peso : () => 1, q = gg.filter(nel).reduce((t, d) => t + p(d), 0) / (tot || gg.length);
      if (q) r.push({ ...x, importo: A.cent(Number(x.importo) * q), data: gg.filter(nel).at(-1) });
    });
    noleggi.filter(Nol.vivo).forEach(n => {
      const l = Nol.legate(n, spese), f = Nol.fine(n), gg = L.giorni(n.dal, f && f < dopo ? f : dopo).filter(d => nel(d) && !L.coperta(l, d)), importo = Nol.somma(n, gg);
      if (importo) r.push({ calcolata: true, sezione: 'Trasferta', categoria: 'Noleggi', cantiere: n.cantiere, beneficiario: n.fornitore, importo, data: gg.at(-1), descrizione: [n.tipo, n.descrizione].filter(Boolean).join(' · ') + ` · ${gg.length} ${gg.length === 1 ? 'giorno' : 'giorni'}` });
    });
    return r;
  }
}))(typeof module !== 'undefined' ? require('./acquisti.js') : Acq, typeof module !== 'undefined' ? require('./alloggi.js') : All);
if (typeof module !== 'undefined') module.exports = Nol;
else window.NolUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K, PER = { Giorno: 'al giorno', Settimana: 'a settimana', Mese: 'al mese', Tutto: 'per tutto il noleggio' };
  const bdg = (t, c) => `<span class="badge ${c}">${t}</span>`, picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '';
  const noleggi = () => Acq.unisci(K.dati().noleggi, K.coda(), 'noleggio').filter(n => !n.annullata).sort((a, b) => a.cantiere.localeCompare(b.cantiere) || a.dal.localeCompare(b.dal));
  const ordine = (n, o) => n.stato === 'Richiesto' ? 0 : n.al && n.al < o ? 3 : n.dal > o ? 2 : 1;
  const tra = (n, o) => n.al ? Math.round((Date.parse(n.al) - Date.parse(o)) / 864e5) : null;
  function badge(n, o) { const t = tra(n, o); return [bdg('Richiesto', 'b-warn'), t != null && t <= 3 ? bdg(t === 0 ? 'Finisce oggi' : `Finisce tra ${t} ${t === 1 ? 'giorno' : 'giorni'}`, 'b-warn') : bdg('In corso', 'b-ok'), bdg('Prossimo', 'b-cyan'), bdg('Concluso', 'b-gray')][ordine(n, o)]; }
  // Da seguire: richieste senza conferma e noleggi che finiscono tra poco.
  const daSeguire = () => { const o = oggi(); return noleggi().filter(n => ordine(n, o) === 0 || (ordine(n, o) === 1 && tra(n, o) != null && tra(n, o) <= 3)).length; };
  function elenco() {
    const o = oggi(), l = noleggi().sort((a, b) => ordine(a, o) - ordine(b, o));
    return `<div style="font-size:12.5px;color:var(--muted);margin-bottom:12px">Il costo entra da solo nelle spese del cantiere, giorno per giorno, quando il noleggio è confermato. I conti da pagare arrivano all'Amministrazione.</div><div class="card table-wrap"><table><thead><tr><th>Cosa</th><th>Cantiere</th><th>Da chi</th><th>Periodo</th><th class="num">Prezzo con IVA</th><th class="num">Costo fino a oggi</th><th>Stato</th><th></th></tr></thead><tbody>${l.map(n => { const t = Nol.totali(n, o); return `<tr><td>${Nol.icona(n.tipo)} <strong>${attr(n.tipo)}</strong>${K.segno(n)}${picc(attr(n.descrizione || ''))}</td><td>${attr(n.cantiere)}</td><td>${attr(n.fornitore || '-')}${picc(attr(n.telefono || ''))}</td><td style="white-space:nowrap">dal ${formatDateIT(n.dal)}${picc(n.al ? 'al ' + formatDateIT(n.al) : 'senza data di fine')}</td><td class="num">${n.prezzo ? formatEuroIT(n.prezzo) : '<span style="color:var(--err)">da scrivere</span>'}${picc(PER[n.prezzo_per] + (n.extra ? ` + ${formatEuroIT(n.extra)}` : ''))}</td><td class="num">${Nol.vivo(n) ? `<strong>${formatEuroIT(t.finora)}</strong>${picc(t.previsto != null && t.previsto !== t.finora ? 'in tutto ' + formatEuroIT(t.previsto) : '')}` : '-'}</td><td>${badge(n, o)}</td><td><div class="acq-az">${n.stato === 'Richiesto' ? `<button class="btn btn-ok btn-xs" onclick="NolUI.apri('${n.uid}', true)">Conferma</button>` : ''}<button class="btn btn-outline btn-xs" onclick="NolUI.apri('${n.uid}')">Apri</button></div></td></tr>`; }).join('') || '<tr><td colspan="8">Ancora nessun noleggio. Scegli sopra cosa ti serve.</td></tr>'}</tbody></table></div>`;
  }
  const tasti = () => `<div style="font-size:12.5px;color:var(--muted);margin-bottom:8px">Premi quello che ti serve:</div><div style="display:flex;gap:8px;flex-wrap:wrap">${Nol.TIPI.map(([ic, t]) => `<button class="spe-tasto" onclick="NolUI.nuovo('${t}')"><span>${ic}</span>${t}</button>`).join('')}</div>`;
  function apri(uid, conferma, tipo) {
    const n = noleggi().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, tipo, stato: 'Richiesto', dal: oggi(), prezzo_per: 'Mese', termine: 'Ogni mese', metodo: 'Bonifico' }, ditte = [...new Set([...noleggi().map(x => x.fornitore), ...K.dati().fornitori.map(f => f.ragione_sociale)].filter(Boolean))].sort();
    K.modulo({ tipo: 'noleggio', x: n, leggi }, (n.versione ? '' : 'Nuovo noleggio · ') + Nol.icona(n.tipo) + ' ' + n.tipo, `<datalist id="nDitte">${ditte.map(x => `<option value="${attr(x)}">`).join('')}</datalist><div class="form-grid">${scelta('nCant', 'Cantiere *', [['', 'Scegli...'], ...new Set([n.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], n.cantiere)}${campo('nDesc', 'Descrizione', n.descrizione, 'placeholder="Es. container 6 metri per materiali"', 'span-2')}${campo('nDal', 'Dal *', n.dal, 'type="date"')}${campo('nAl', 'Al (vuoto = non si sa ancora)', n.al, 'type="date"')}${scelta('nStato', 'Stato', [['Richiesto', 'Richiesto, aspetto conferma'], ['Confermato', 'Confermato']], conferma ? 'Confermato' : n.stato)}</div>
      <div class="acq-ddt"><strong>Ditta</strong><div class="form-grid" style="margin:10px 0 0">${campo('nForn', 'Nome della ditta', n.fornitore, 'list="nDitte"')}${campo('nTel', 'Telefono', n.telefono, 'inputmode="tel"')}${campo('nIban', 'IBAN', n.iban, 'autocomplete="off" placeholder="Facoltativo"')}</div></div>
      <div class="acq-ddt"><strong>Prezzo e pagamento</strong><div class="form-grid" style="margin:10px 0 0">${campo('nPrezzo', 'Prezzo con IVA €', nIn(n.prezzo), 'inputmode="decimal"')}${scelta('nPer', 'Il prezzo è', Object.entries(PER), n.prezzo_per)}${campo('nExtra', 'Trasporto e altri costi una volta sola €', nIn(n.extra), 'inputmode="decimal"')}${scelta('nTerm', 'Quando si paga', Nol.TERMINI, n.termine, 'onchange="NolUI.cambia()"')}<div id="nTermG">${campo('nTermD', 'Giorno del pagamento *', n.termine_data, 'type="date"')}</div>${scelta('nMet', 'Come si paga', ['Bonifico', 'RIBA', 'Addebito automatico', 'Contanti'], n.metodo)}</div></div>${campo('nNote', 'Note', n.note)}`,
      n.versione && !n._attesa ? `<button type="button" class="btn btn-outline" onclick="NolUI.elimina('${n.uid}')">Elimina</button>` : '');
    cambia();
  }
  const cambia = () => { $('nTermG').style.display = $('nTerm').value === 'Giorno preciso' ? '' : 'none'; };
  const CAMPI = ['uid', 'versione', 'cantiere', 'tipo', 'descrizione', 'fornitore', 'telefono', 'iban', 'metodo', 'stato', 'dal', 'al', 'prezzo', 'prezzo_per', 'extra', 'termine', 'termine_data', 'note'];
  function leggi(M) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, x = M.x;
    const d = { uid: x.uid, versione: x.versione, tipo: x.tipo, cantiere: v('nCant'), descrizione: v('nDesc'), dal: v('nDal'), al: v('nAl'), stato: v('nStato'), fornitore: v('nForn'), telefono: v('nTel'), iban: v('nIban').replace(/\s/g, '').toUpperCase(), prezzo: Acq.num(v('nPrezzo')), prezzo_per: v('nPer'), extra: Acq.num(v('nExtra')) || null, termine: v('nTerm'), termine_data: v('nTerm') === 'Giorno preciso' ? v('nTermD') : '', metodo: v('nMet'), note: v('nNote') };
    if (!d.cantiere) return no('Scegli il cantiere.'); if (!d.dal) return no('Scrivi da quando.'); if (d.al && d.al < d.dal) return no('La fine è prima dell\'inizio.');
    if (Number.isNaN(d.prezzo) || (d.prezzo != null && d.prezzo <= 0)) return no('Prezzo non valido.'); if (Number.isNaN(Acq.num(v('nExtra')))) return no('Costi una volta sola non validi.');
    if (d.stato === 'Confermato' && d.prezzo == null) return no('Per confermare scrivi il prezzo: serve per i costi del cantiere.'); if (d.stato === 'Confermato' && !d.fornitore) return no('Per confermare scrivi il nome della ditta.');
    if (d.iban && !All.iban(d.iban)) return no('IBAN non valido: controlla lettere e numeri.');
    if (d.termine === 'Alla fine' && !d.al) return no('Per pagare alla fine serve la data di fine.'); if (d.termine === 'Giorno preciso' && !d.termine_data) return no('Scrivi il giorno del pagamento.');
    return d;
  }
  function elimina(uid) {
    if (!confirm('Eliminare questo noleggio? Se è già stato usato, scrivi invece la data di fine: così i giorni passati restano nei costi.')) return;
    const n = noleggi().find(x => x.uid === uid); K.chiudi(); K.accoda('noleggio', { ...Object.fromEntries(CAMPI.map(k => [k, n[k] ?? ''])), annullata: true });
  }
  return { noleggi, daSeguire, elenco, tasti, apri, cambia, elimina, nuovo: t => apri(null, false, t) };
})();
