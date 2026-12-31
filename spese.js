// Spese e scadenze: conti dell'ufficio, trasferte e carte. Usa la stessa coda offline degli acquisti.
const Spe = (A => ({
  CATEGORIE: {
    Ufficio: [['💡', 'Energia elettrica'], ['💧', 'Acqua'], ['🔥', 'Gas'], ['📞', 'Telefono e internet'], ['🏢', 'Affitto'], ['🧹', 'Pulizie'], ['📎', 'Cancelleria'], ['💻', 'Software e abbonamenti'], ['🛡️', 'Assicurazioni'], ['🏛️', 'Tasse e F24'], ['📚', 'Consulenti'], ['📦', 'Altro ufficio']],
    Trasferta: [['🏨', 'Hotel'], ['🍽️', 'Pasti e ristoranti'], ['🛣️', 'Telepass e pedaggi'], ['⛽', 'Carburante'], ['🔧', 'Manutenzione veicoli'], ['💳', 'Estratto conto carta di credito'], ['🎫', 'Estratto conto carta carburante'], ['🧳', 'Altro trasferta']]
  },
  sezione: c => Object.keys(Spe.CATEGORIE).find(s => Spe.CATEGORIE[s].some(x => x[1] === c)),
  icona: c => Object.values(Spe.CATEGORIE).flat().find(x => x[1] === c)?.[0] || '📦',
  // Le spese fatte con una carta si pagano con l'estratto conto; l'estratto conto non è un costo in più.
  conCarta: s => /^Carta/.test(s.metodo || ''),
  estratto: s => /^Estratto conto/.test(s.categoria),
  giorni: (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5),
  // Tutto quello che ha una scadenza ancora aperta: spese e rate dei fornitori.
  agenda(spese, ordini, oggi) {
    const voci = spese.filter(s => !s.annullata && !s.pagata_il && !Spe.conCarta(s) && s.scadenza).map(s => ({ tipo: 'spesa', uid: s.uid, s, cosa: s.categoria, nota: s.descrizione, chi: s.beneficiario, cantiere: s.cantiere, scadenza: s.scadenza, importo: s.importo == null ? null : Number(s.importo) }));
    ordini.filter(o => o.stato !== 'Annullato').forEach(o => o.rate.forEach((r, i) => { if (!r.pagata_il) voci.push({ tipo: 'ordine', uid: o.uid, cosa: 'Fornitore', nota: `${o.numero || 'Ordine'} · rata ${i + 1} di ${o.rate.length}`, fornitore_uid: o.fornitore_uid, cantiere: o.cantiere, scadenza: r.scadenza, importo: Number(r.importo) }); }));
    ordini.filter(o => o.stato !== 'Annullato' && o.arrivi?.length).forEach(o => A.scoperti(o, oggi).forEach(x => voci.push({ tipo: 'ordine', uid: o.uid, cosa: 'Fornitore', nota: `${o.numero || 'Ordine'} · ${A.nomeDdt(x.a)} · da programmare`, fornitore_uid: o.fornitore_uid, cantiere: o.cantiere, scadenza: x.scadenza, importo: x.importo })));
    return voci.map(v => ({ ...v, tra: Spe.giorni(oggi, v.scadenza) })).sort((a, b) => a.scadenza.localeCompare(b.scadenza));
  },
  daVedere: v => v.tra <= 5,
  piuMesi(data, n, giorno) { const [a, m, g] = data.split('-').map(Number), ult = new Date(Date.UTC(a, m - 1 + n + 1, 0)); return new Date(Date.UTC(ult.getUTCFullYear(), ult.getUTCMonth(), Math.min(giorno || g, ult.getUTCDate()))).toISOString().slice(0, 10); },
  // Pagata una spesa che si ripete, prepara la prossima. L'importo si copia solo se è sempre uguale.
  successiva(s, uid) {
    const { successiva_uid, pagata_il, fattura_numero, allegato, _attesa, _errore, creato_da, aggiornato_da, ...x } = s, scadenza = Spe.piuMesi(s.scadenza, s.ripete, s.giorno);
    return { ...x, uid, versione: 0, scadenza, data: Spe.piuMesi(s.data, s.ripete), importo: s.importo_fisso ? s.importo : null, pagata_il: '', fattura_numero: '', allegato: null, successiva_uid: null };
  },
  riepilogo(spese, mese) {
    const cantieri = {}, veicoli = {}, gruppi = ['Hotel', 'Pasti e ristoranti', 'Telepass e pedaggi', 'Carburante'];
    spese.filter(s => !s.annullata && !Spe.estratto(s) && s.importo != null && (!mese || s.data.startsWith(mese))).forEach(s => {
      const k = s.cantiere || 'Ufficio / nessun cantiere', c = cantieri[k] ||= { Altro: 0, Totale: 0 }, g = gruppi.includes(s.categoria) ? s.categoria : 'Altro', n = Number(s.importo);
      c[g] = (c[g] || 0) + n; c.Totale += n;
      if (s.veicolo) { const v = veicoli[s.veicolo] ||= { Carburante: 0, 'Telepass e pedaggi': 0, Altro: 0, Totale: 0 }; v[s.categoria in v && s.categoria !== 'Totale' ? s.categoria : 'Altro'] += n; v.Totale += n; }
    });
    return { cantieri, veicoli, gruppi };
  }
}))(typeof module !== 'undefined' ? require('./acquisti.js') : Acq);
if (typeof module !== 'undefined') module.exports = Spe;
else window.SpeUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, io, foto, errore } = K;
  const VISTE = { scadenze: '📅 Scadenze', Ufficio: '🏢 Ufficio', Trasferta: '🚗 Trasferta', riepilogo: '🏗️ Costi per cantiere', carte: '💳 Carte e Telepass' };
  const METODI = ['Bonifico', 'RIBA', 'Addebito automatico', 'Contanti', 'Carta aziendale', 'Carta carburante'];
  let vista = 'scadenze', filtro = 'aperte', cat = '';
  const spese = () => Acq.unisci(K.dati().spese, K.coda(), 'spesa').filter(s => !s.annullata).sort((a, b) => b.data.localeCompare(a.data));
  const agenda = () => Spe.agenda(spese(), K.ordini(), oggi()).map(v => v.fornitore_uid ? { ...v, chi: K.nomeForn(v.fornitore_uid) } : v);
  const bdg = (t, c) => `<span class="badge ${c}">${t}</span>`, picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '';
  const quando = n => n < -1 ? bdg(`Scaduta da ${-n} giorni`, 'b-err') : n === -1 ? bdg('Scaduta ieri', 'b-err') : n === 0 ? bdg('Scade oggi', 'b-err') : n === 1 ? bdg('Scade domani', 'b-warn') : n <= 5 ? bdg(`Scade tra ${n} giorni`, 'b-warn') : bdg('Da pagare', 'b-cyan');
  const stato = s => s.pagata_il ? bdg('Pagata', 'b-ok') + picc('il ' + formatDateIT(s.pagata_il)) : Spe.conCarta(s) ? bdg('Con carta', 'b-gray') + picc(attr(s.carta || '')) : quando(Spe.giorni(oggi(), s.scadenza));
  const euro = n => n == null ? '<span style="color:var(--err)">da inserire</span>' : `<strong>${formatEuroIT(n)}</strong>`;
  const azioni = (uid, pagabile) => `<div class="acq-az">${pagabile ? `<button class="btn btn-ok btn-xs" onclick="SpeUI.pagata('${uid}')">Segna pagata</button>` : ''}<button class="btn btn-outline btn-xs" onclick="SpeUI.spesa('${uid}')">Apri</button></div>`;
  const tab = (testa, righe, vuoto) => `<div class="card table-wrap"><table><thead><tr>${testa.map(h => h[0] === '#' ? `<th class="num">${h.slice(1)}</th>` : `<th>${h}</th>`).join('')}</tr></thead><tbody>${righe.join('') || `<tr><td colspan="${testa.length}">${vuoto}</td></tr>`}</tbody></table></div>`;

  function render() {
    if (!puo('pagamenti')) { ['spViste', 'spKpi', 'spTasti', 'spLista'].forEach(x => { $(x).innerHTML = ''; }); $('speBadge').style.display = 'none'; $('speAvvisoLista').innerHTML = ''; if ($('speAvviso').open) $('speAvviso').close(); return; }
    const ag = agenda(), g = oggi(), mese = g.slice(0, 7), nn = ag.filter(Spe.daVedere).length, somma = l => l.reduce((t, v) => t + Number(v.importo || 0), 0);
    $('speBadge').textContent = nn; $('speBadge').style.display = nn ? '' : 'none';
    $('spViste').innerHTML = Object.entries(VISTE).map(([k, et]) => `<button class="btn ${k === vista ? 'btn-primary' : 'btn-outline'}" onclick="SpeUI.vista('${k}')">${et}${k === 'scadenze' && nn ? ` <span class="pill-cnt">${nn}</span>` : ''}</button>`).join('');
    const c = $('spCant'), cv = c.value, tutte = spese();
    c.innerHTML = '<option value="">Tutti</option>' + [...new Set([...tutte, ...ag].map(s => s.cantiere).filter(Boolean))].sort().map(x => `<option>${attr(x)}</option>`).join(''); c.value = cv; if (c.selectedIndex < 0) c.value = '';
    $('spMeseF').style.display = ['scadenze', 'carte'].includes(vista) ? 'none' : ''; $('spCercaF').style.display = $('spCantF').style.display = ['riepilogo', 'carte'].includes(vista) ? 'none' : '';
    const q = Acq.chiave($('spCerca').value), va = x => (!c.value || x.cantiere === c.value) && (!q || Acq.chiave([x.categoria, x.cosa, x.descrizione, x.nota, x.beneficiario, x.chi, x.cantiere, x.veicolo, x.carta, x.fattura_numero].join(' ')).includes(q));
    $('spKpi').innerHTML = vista !== 'scadenze' ? '' : [['Scaduto', ag.filter(v => v.tra < 0), 'warn'], ['Scade entro 5 giorni', ag.filter(v => v.tra >= 0 && v.tra <= 5), 'warn'], ['Ancora da pagare in totale', ag, ''], ['Spese pagate questo mese', tutte.filter(s => (s.pagata_il || '').startsWith(mese)), 'ok']].map(([a, l, k]) => `<div class="kpi ${k}"><div class="k-label">${a}</div><div class="k-val" style="font-size:21px">${formatEuroIT(somma(l))}</div><div class="k-sub">${l.length} ${l.length === 1 ? 'voce' : 'voci'}</div></div>`).join('');
    $('spTasti').innerHTML = ''; const m = $('spMese').value;
    if (vista === 'scadenze') {
      const F = [['vedere', 'Da vedere', Spe.daVedere], ['aperte', 'Da pagare', () => true], ['scadute', 'Scadute', v => v.tra < 0], ['senza', 'Importo da inserire', v => v.importo == null]];
      const pagate = tutte.filter(s => s.pagata_il && va(s)).sort((a, b) => b.pagata_il.localeCompare(a.pagata_il)), base = ag.filter(va);
      $('spTasti').innerHTML = [...F.map(([k, et, f]) => [k, et, base.filter(f).length]), ['pagate', 'Pagate', pagate.length]].map(([k, et, n]) => `<button class="btn btn-xs ${k === filtro ? 'btn-dark' : 'btn-outline'}" onclick="SpeUI.filtro('${k}')">${et} (${n})</button>`).join('');
      $('spLista').innerHTML = filtro === 'pagate' ? elenco(pagate) : tab(['Scadenza', 'Cosa', 'A chi si paga', 'Cantiere', '#Importo con IVA', 'Stato', ''], base.filter(F.find(x => x[0] === filtro)[2]).map(v => `<tr><td style="white-space:nowrap"><strong>${formatDateIT(v.scadenza)}</strong></td><td>${v.tipo === 'spesa' ? Spe.icona(v.cosa) : '🚚'} <strong>${attr(v.cosa)}</strong>${v.s ? K.segno(v.s) : ''}${picc(attr(v.nota || ''))}</td><td>${attr(v.chi || '-')}</td><td>${attr(v.cantiere || '-')}</td><td class="num">${euro(v.importo)}</td><td>${quando(v.tra)}</td><td>${v.tipo === 'spesa' ? azioni(v.uid, true) : `<button class="btn btn-outline btn-xs" onclick="AcqUI.pagamento('${v.uid}')">Apri ordine</button>`}</td></tr>`), 'Niente in questo elenco. 👍');
    } else if (vista === 'carte') {
      $('spTasti').innerHTML = `<div style="flex-basis:100%;font-size:12.5px;color:var(--muted)">Quelle attive si possono scegliere nelle squadre. Premi una voce per aggiungerne una:</div>` + TIPI.map(([ic, t]) => `<button class="spe-tasto" onclick="SpeUI.carta(null,'${t}')"><span>${ic}</span>${t}</button>`).join('');
      $('spLista').innerHTML = tab(['Nome', 'Tipo', 'Ultime cifre', 'Gestore', 'Veicolo abituale', 'Scade', 'Stato', ''], K.carte().map(x => `<tr${x.attiva ? '' : ' style="opacity:.6"'}><td><strong>${attr(x.nome)}</strong>${K.segno(x)}${picc(attr(x.note || ''))}</td><td>${TIPI.find(t => t[1] === x.tipo)[0]} ${x.tipo}</td><td>${attr(x.cifre || '-')}</td><td>${attr(x.gestore || '-')}</td><td>${attr(x.veicolo || '-')}</td><td>${x.scadenza ? formatDateIT(x.scadenza) : '-'}</td><td>${!x.attiva ? bdg('Non attiva', 'b-gray') : x.scadenza && x.scadenza < g ? bdg('Scaduta', 'b-err') : x.scadenza && Spe.giorni(g, x.scadenza) <= 30 ? bdg('Scade presto', 'b-warn') : bdg('Attiva', 'b-ok')}</td><td><button class="btn btn-outline btn-xs" onclick="SpeUI.carta('${x.uid}')">Modifica</button></td></tr>`), 'Nessuna carta registrata.');
    } else if (vista === 'riepilogo') {
      const r = Spe.riepilogo(tutte, m), blocco = (tit, o, col) => { const kk = Object.keys(o).sort((a, b) => o[b].Totale - o[a].Totale), tot = col.map(x => kk.reduce((t, k) => t + (o[k][x] || 0), 0)); return `<h4 style="margin:18px 0 10px">${tit}</h4>` + tab([tit === 'Per veicolo' ? 'Veicolo' : 'Cantiere', ...col.map(x => '#' + x)], kk.length ? [...kk.map(k => `<tr><td><strong>${attr(k)}</strong></td>${col.map(x => `<td class="num">${x === 'Totale' ? '<strong>' : ''}${o[k][x] ? formatEuroIT(o[k][x]) : '-'}${x === 'Totale' ? '</strong>' : ''}</td>`).join('')}</tr>`), `<tr class="acq-tot"><td><strong>Totale</strong></td>${tot.map(x => `<td class="num"><strong>${formatEuroIT(x)}</strong></td>`).join('')}</tr>`] : [], 'Nessuna spesa in questo periodo.'); };
      $('spLista').innerHTML = `<div style="font-size:12.5px;color:var(--muted)">Conta la data della spesa. Gli estratti conto delle carte non si sommano, perché le singole spese ci sono già. Il materiale degli ordini non è compreso.</div>` + blocco('Per cantiere', r.cantieri, [...r.gruppi, 'Altro', 'Totale']) + blocco('Per veicolo', r.veicoli, ['Carburante', 'Telepass e pedaggi', 'Altro', 'Totale']);
    } else {
      $('spTasti').innerHTML = `<div style="flex-basis:100%;font-size:12.5px;color:var(--muted)">Premi una voce per aggiungere una spesa:</div>` + Spe.CATEGORIE[vista].map(([ic, n]) => `<button class="spe-tasto" onclick="SpeUI.nuova('${n}')"><span>${ic}</span>${n}</button>`).join('');
      $('spLista').innerHTML = elenco(tutte.filter(s => s.sezione === vista && va(s) && (!m || s.data.startsWith(m) || (s.scadenza || '').startsWith(m))));
    }
    avviso(ag);
  }
  const elenco = ss => tab(['Data', 'Spesa', 'A chi si paga', 'Cantiere', '#Importo con IVA', 'Scadenza', 'Stato', ''], ss.map(s => `<tr><td>${formatDateIT(s.data)}</td><td>${Spe.icona(s.categoria)} <strong>${attr(s.categoria)}</strong>${K.segno(s)}${picc([attr(s.descrizione || ''), attr(s.veicolo || ''), s.fattura_numero ? 'Fatt. ' + attr(s.fattura_numero) : '', s.ripete ? '🔁 ' + attr(RIPETE.find(x => x[0] === String(s.ripete))[1].toLowerCase()) : '', foto(s.allegato).replace(' · ', '')].filter(Boolean).join(' · '))}</td><td>${attr(s.beneficiario || '-')}</td><td>${attr(s.cantiere || '-')}</td><td class="num">${euro(s.importo)}</td><td>${formatDateIT(s.scadenza)}</td><td>${stato(s)}</td><td>${azioni(s.uid, !s.pagata_il && !Spe.conCarta(s))}</td></tr>`), 'Nessuna spesa in questo periodo.');

  const RIPETE = [['0', 'No'], ['1', 'Ogni mese'], ['2', 'Ogni 2 mesi'], ['3', 'Ogni 3 mesi'], ['6', 'Ogni 6 mesi'], ['12', 'Ogni anno']];
  function spesa(uid, categoria) {
    const s = spese().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, categoria, data: oggi(), metodo: 'Bonifico', ripete: 0 }, sez = Spe.sezione(s.categoria), valori = k => [...new Set(spese().map(x => x[k]).filter(Boolean))].sort();
    const lista = (id, v) => `<datalist id="${id}">${v.map(x => `<option value="${attr(x)}">`).join('')}</datalist>`, con = (k, l) => [['', 'Nessuno'], ...new Set([s[k], ...(l || [])].filter(Boolean))];
    K.modulo({ tipo: 'spesa', x: s, allegato: s.allegato, per: 'spesa', leggi }, (s.versione ? '' : 'Nuova spesa · ') + Spe.icona(s.categoria) + ' ' + s.categoria, `${lista('xBenL', [...new Set([...valori('beneficiario'), ...K.dati().fornitori.map(f => f.ragione_sociale)])])}${lista('xCartaL', [...new Set([...K.carte().filter(c => c.attiva && c.tipo !== 'Telepass').map(c => c.etichetta), ...valori('carta')])])}
      <div class="form-grid">${scelta('xCat', 'Categoria *', Spe.CATEGORIE[sez].map(x => x[1]), s.categoria)}${campo('xImp', 'Importo con IVA €', nIn(s.importo), 'inputmode="decimal" placeholder="Anche dopo, se non lo sai ancora"')}${campo('xBen', 'A chi si paga', s.beneficiario, 'list="xBenL" placeholder="Es. Enel, TIM, Hotel Roma"')}
      ${campo('xData', 'Data della spesa o fattura *', s.data, 'type="date"')}${scelta('xMet', 'Come si paga', METODI, s.metodo, 'onchange="SpeUI.cambia()"')}<div id="xScadF">${campo('xScad', 'Scadenza *', s.scadenza, 'type="date"')}</div><div id="xCartaF">${campo('xCarta', 'Quale carta', s.carta, 'list="xCartaL" placeholder="Es. Q8 furgone 1"')}</div>
      ${scelta('xCant', 'Cantiere', con('cantiere', DB_DATA.cantieri), s.cantiere)}${sez === 'Trasferta' ? scelta('xVeic', 'Veicolo', con('veicolo', DB_DATA.veicoli), s.veicolo) : ''}${campo('xDesc', 'Descrizione', s.descrizione, 'placeholder="Facoltativa"')}</div>
      <div id="xCartaN" class="acq-ddt">Questa spesa entra nei costi del cantiere, ma non nelle scadenze: si paga con l'estratto conto della carta.</div>
      <div class="acq-ddt"><strong>Fattura</strong> <span class="acq-aiuto">facoltativa</span><div class="form-grid" style="margin:10px 0 0">${campo('xFat', 'Numero', s.fattura_numero)}<div class="field"><label for="xFile">Foto o PDF</label><input id="xFile" type="file" accept="image/*,application/pdf" onchange="AcqUI.allega(this)"><div id="xVediF" class="acq-aiuto">${s.allegato ? 'Allegata' + foto(s.allegato) : ''}</div></div></div></div>
      <div class="form-grid" id="xPagF">${campo('xPagata', 'Pagata il', s.pagata_il, 'type="date"')}${scelta('xRip', 'Si ripete', RIPETE, String(s.ripete), 'onchange="SpeUI.cambia()"')}<div class="field" id="xFissoF"><label>Importo della prossima</label><label style="display:flex;gap:9px;align-items:center;justify-content:flex-start;cursor:pointer;padding-top:8px;text-transform:none;font-weight:500"><input type="checkbox" id="xFisso" style="width:auto;flex:none;margin:0" ${s.importo_fisso ? 'checked' : ''}> È sempre uguale</label></div></div>${campo('xNote', 'Note', s.note)}`,
      s.versione && !s._attesa ? `<button type="button" class="btn btn-outline" onclick="SpeUI.elimina('${s.uid}')">Elimina</button>` : '');
    cambia();
  }
  function cambia() {
    const carta = /^Carta/.test($('xMet').value), mostra = (id, si) => { $(id).style.display = si ? '' : 'none'; };
    mostra('xScadF', !carta); mostra('xCartaF', carta); mostra('xCartaN', carta); mostra('xPagF', !carta); mostra('xFissoF', $('xRip').value !== '0');
  }
  function leggi(F) {
    const v = id => $(id)?.value.trim() || '', carta = /^Carta/.test(v('xMet')), s = F.x, importo = Acq.num(v('xImp')), no = t => { errore(t); return null; };
    if (F.carica) return no('Aspetta: il file si sta ancora caricando.');
    if (Number.isNaN(importo) || importo === 0) return no('Importo non valido.');
    const { _attesa, _errore, creato_da, aggiornato_da, ...base } = s, scadenza = carta ? '' : v('xScad');
    const d = { ...base, sezione: Spe.sezione(v('xCat')), categoria: v('xCat'), descrizione: v('xDesc'), beneficiario: v('xBen'), cantiere: v('xCant'), veicolo: v('xVeic'), importo, data: v('xData'), metodo: v('xMet'), carta: carta ? v('xCarta') : '', scadenza, pagata_il: carta ? '' : v('xPagata'), fattura_numero: v('xFat'), allegato: F.allegato || null, ripete: carta ? 0 : Number(v('xRip')), importo_fisso: $('xFisso').checked, giorno: !scadenza ? null : scadenza === s.scadenza && s.giorno ? s.giorno : Number(scadenza.slice(8)), note: v('xNote') };
    if (!d.data) return no('Scrivi la data della spesa.');
    if (!carta && !scadenza) return no('Scrivi la scadenza: serve per avvisarti in tempo.');
    if (importo == null && (carta || d.pagata_il)) return no('Scrivi l\'importo.');
    if (Spe.estratto(d) && carta) return no('L\'estratto conto non si paga con una carta: scegli bonifico o addebito.');
    F.altre = prossima(d); return d;
  }
  const TIPI = [['⛽', 'Carta carburante'], ['💳', 'Carta di credito'], ['🛣️', 'Telepass']];
  function carta(uid, tipo) {
    const x = K.carte().find(c => c.uid === uid) || { uid: crypto.randomUUID(), versione: 0, tipo, attiva: true };
    K.modulo({ tipo: 'carta', x, leggi: leggiCarta }, x.versione ? x.tipo + ' · ' + x.nome : 'Nuova voce · ' + x.tipo, `<div class="form-grid">${scelta('kTipo', 'Tipo', TIPI.map(t => t[1]), x.tipo)}${campo('kNome', 'Nome *', x.nome, 'placeholder="Es. Q8 furgone 1"')}${campo('kCifre', 'Ultime cifre', x.cifre, 'inputmode="numeric" maxlength="6" placeholder="Es. 4321"')}
      ${campo('kGest', 'Gestore', x.gestore, 'placeholder="Es. Q8, Eni, banca"')}${scelta('kVeic', 'Veicolo abituale', [['', 'Nessuno'], ...new Set([x.veicolo, ...(DB_DATA.veicoli || [])].filter(Boolean))], x.veicolo)}${campo('kScad', 'Scade il', x.scadenza, 'type="date"')}${scelta('kAtt', 'Stato', [['1', 'Attiva'], ['0', 'Non attiva']], x.attiva ? '1' : '0')}</div>
      <div class="acq-ddt">Non scrivere mai il numero completo, il PIN o il codice di sicurezza: bastano il nome e le ultime cifre. Se scegli il veicolo abituale, la carta si propone da sola nella squadra.</div>${campo('kNote', 'Note', x.note)}`);
  }
  function leggiCarta(F) {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, { _attesa, _errore, creato_da, aggiornato_da, etichetta, ...base } = F.x;
    const d = { ...base, tipo: v('kTipo'), nome: v('kNome'), cifre: v('kCifre'), gestore: v('kGest'), veicolo: v('kVeic'), scadenza: v('kScad'), attiva: v('kAtt') === '1', note: v('kNote') };
    if (!d.nome) return no('Scrivi un nome, per riconoscerla nelle squadre.');
    if (d.cifre && !/^\d{1,6}$/.test(d.cifre)) return no('Scrivi solo le ultime cifre (al massimo 6).');
    if ([d.nome, d.note, d.gestore].some(t => t.replace(/\D/g, '').length > 8)) return no('Non scrivere il numero completo: bastano le ultime cifre.');
    if (K.carte().some(c => c.uid !== d.uid && c.tipo === d.tipo && Acq.chiave(c.nome) === Acq.chiave(d.nome) && (c.cifre || '') === d.cifre)) return no('Esiste già con lo stesso nome.');
    return d;
  }
  function prossima(d) {
    if (!d.pagata_il || !d.ripete || d.successiva_uid) return [];
    d.successiva_uid = crypto.randomUUID(); return [Spe.successiva(d, d.successiva_uid)];
  }
  function pagata(uid) {
    const s = spese().find(x => x.uid === uid); if (s.importo == null) { spesa(uid); return errore('Prima scrivi l\'importo, poi segna la data in «Pagata il».'); }
    if (!confirm(`Segnare come pagata oggi?\n${s.categoria} · ${s.beneficiario || ''} · ${formatEuroIT(s.importo)}`)) return;
    const { _attesa, _errore, creato_da, aggiornato_da, ...d } = s; d.pagata_il = oggi(); const altre = prossima(d);
    [d, ...altre].forEach(x => K.accoda('spesa', x));
  }
  function elimina(uid) {
    if (!confirm('Eliminare questa spesa dall\'elenco?')) return;
    const { _attesa, _errore, creato_da, aggiornato_da, ...d } = spese().find(x => x.uid === uid); K.chiudi(); K.accoda('spesa', { ...d, annullata: true });
  }
  /* Avviso al centro dello schermo: una volta al giorno, finché resta qualcosa di scaduto. */
  const VISTO = () => 'cristiniScadenzeViste_' + io()?.nome;
  function avviso(ag) {
    const p = DB_DATA.permessi || {}, rr = ag.filter(v => v.tra < 0), dlg = $('speAvviso');
    if (dlg.open && !rr.length) dlg.close();
    if (dlg.open || !rr.length || !(p.totale || p.sottoSettore === 'Amministrazione Finanziaria') || localStorage.getItem(VISTO()) === oggi() || $('acqDialog').open) return;
    $('speAvvisoLista').innerHTML = rr.slice(0, 8).map(v => `<div class="acq-arr"><div><strong>${attr(v.cosa)}</strong>${v.chi ? ' · ' + attr(v.chi) : ''}${picc(attr(v.nota || ''))}</div><div class="num"><strong>${v.importo == null ? 'importo da inserire' : formatEuroIT(v.importo)}</strong><div style="color:var(--err);font-size:12px">scaduta il ${formatDateIT(v.scadenza)}</div></div></div>`).join('') + (rr.length > 8 ? picc(`e altre ${rr.length - 8}`) : '');
    dlg.showModal();
  }
  function visto(vai) { localStorage.setItem(VISTO(), oggi()); $('speAvviso').close(); if (vai) { vista = 'scadenze'; filtro = 'scadute'; $('nav-spese').click(); } }
  $('speAvviso').addEventListener('cancel', e => e.preventDefault());
  $('spMese').value = oggi().slice(0, 7);
  return { render, carta, spesa, nuova: c => spesa(null, c), cambia, pagata, elimina, visto, vista(v) { vista = v; render(); }, filtro(f) { filtro = f; render(); } };
})();
