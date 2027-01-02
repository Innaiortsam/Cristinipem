// Spese e scadenze: conti dell'ufficio, trasferte e carte. Usa la stessa coda offline degli acquisti.
const Spe = ((A, Q) => ({
  CATEGORIE: {
    Ufficio: [['💡', 'Energia elettrica'], ['💧', 'Acqua'], ['🔥', 'Gas'], ['📞', 'Telefono e internet'], ['🏢', 'Affitto'], ['🧹', 'Pulizie'], ['📎', 'Cancelleria'], ['💻', 'Software e abbonamenti'], ['🛡️', 'Assicurazioni'], ['🏛️', 'Tasse e F24'], ['📚', 'Consulenti'], ['📦', 'Altro ufficio']],
    Trasferta: [['🏨', 'Hotel'], ['🍽️', 'Pasti e ristoranti'], ['🛣️', 'Telepass e pedaggi'], ['⛽', 'Carburante'], ['🔧', 'Manutenzione veicoli'], ['🏗️', 'Noleggi'], ['💳', 'Estratto conto carta di credito'], ['🎫', 'Estratto conto carta carburante'], ['🧾', 'Estratto conto Telepass'], ['🧳', 'Altro trasferta']]
  },
  sezione: c => Object.keys(Spe.CATEGORIE).find(s => Spe.CATEGORIE[s].some(x => x[1] === c)),
  icona: c => c === 'Casa in affitto' ? '🏠' : Object.values(Spe.CATEGORIE).flat().find(x => x[1] === c)?.[0] || '📦',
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
    return { ...x, uid, versione: 0, scadenza, data: Spe.piuMesi(s.data, s.ripete), importo: s.importo_fisso ? s.importo : null, pagata_il: '', fattura_numero: '', allegato: null, successiva_uid: null, soggiorno_uid: null, noleggio_uid: null, voce: null, periodo_dal: null, periodo_al: null };
  },
  // Dove va una spesa: la squadra che quel giorno aveva la carta (o il telepass), altrimenti quella con il veicolo.
  destinazione({ carta, veicolo, data }, squadre) {
    if (!data) return null;
    const quel = squadre.filter(s => !s.annullata && Q.attiva(s, data)), n = A.chiave, per = f => { const l = quel.filter(f); return l.length ? l : null; };
    const l = (carta && per(s => [s.carta, s.telepass].some(x => x && n(x) === n(carta)))) || (veicolo && per(s => s.veicolo && n(s.veicolo) === n(veicolo)));
    if (!l) return null;
    // Due cantieri nello stesso giorno: decide chi registra la spesa.
    if (new Set(l.map(s => s.cantiere)).size > 1) return { dubbio: [...new Set(l.map(s => s.cantiere))] };
    const pp = Q.presenti(l[0], data);
    return { cantiere: l[0].cantiere, veicolo: l[0].veicolo || '', dipendente: (pp.find(p => p.guida) || pp[0])?.nome || '', persone: pp.map(p => p.nome) };
  },
  senzaCantiere: s => !s.annullata && s.sezione === 'Trasferta' && !Spe.estratto(s) && !s.cantiere,
  riepilogo(spese, mese) {
    const cantieri = {}, veicoli = {}, gruppi = ['Hotel', 'Casa in affitto', 'Pasti e ristoranti', 'Telepass e pedaggi', 'Carburante', 'Noleggi'];
    spese.filter(s => !s.annullata && !Spe.estratto(s) && s.importo != null && (!mese || s.data.startsWith(mese))).forEach(s => {
      const k = s.cantiere || (s.sezione === 'Trasferta' ? 'Da assegnare' : 'Ufficio'), c = cantieri[k] ||= { Altro: 0, Totale: 0 }, g = gruppi.includes(s.categoria) ? s.categoria : 'Altro', n = Number(s.importo);
      c[g] = (c[g] || 0) + n; c.Totale += n;
      if (s.veicolo) { const v = veicoli[s.veicolo] ||= { Carburante: 0, 'Telepass e pedaggi': 0, Altro: 0, Totale: 0 }; v[s.categoria in v && s.categoria !== 'Totale' ? s.categoria : 'Altro'] += n; v.Totale += n; }
    });
    return { cantieri, veicoli, gruppi };
  }
}))(typeof module !== 'undefined' ? require('./acquisti.js') : Acq, typeof module !== 'undefined' ? require('./squadre.js') : Sq);
if (typeof module !== 'undefined') module.exports = Spe;
else window.SpeUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, io, foto, errore } = K;
  const VISTE = { scadenze: '📅 Scadenze', Ufficio: '🏢 Ufficio', Trasferta: '🚗 Trasferta', riepilogo: '🏗️ Costi per cantiere', carte: '💳 Carte e Telepass' };
  const METODI = ['Bonifico', 'RIBA', 'Addebito automatico', 'Contanti', 'Carta aziendale', 'Carta carburante', ['Carta Telepass', 'Telepass']];
  let vista = 'scadenze', filtro = 'aperte', soloSenza = false, dett = '';
  const squadre = () => Sq.unisci(K.dati().squadre, K.coda(), Acq.unisci), UFF = ['Ufficio', 'Ufficio (nessun cantiere)'];
  const spese = () => Acq.unisci(K.dati().spese, K.coda(), 'spesa').filter(s => !s.annullata).sort((a, b) => b.data.localeCompare(a.data));
  // I conti degli alloggi arrivano da soli da quello che ha scritto lo Sviluppo.
  const conti = () => { const st = new Map(AllUI.strutture().map(x => [x.uid, x])), ss = spese(); return AllUI.soggiorni().flatMap(s => All.conti(s, st.get(s.struttura_uid), ss, oggi())).map(c => ({ ...c, tipo: 'alloggio', cosa: All.CATEGORIA[c.voce], chi: st.get(c.struttura_uid)?.nome, struttura: st.get(c.struttura_uid), tra: Spe.giorni(oggi(), c.scadenza), nota: notaConto(c) + (c.importo == null ? ' · il prezzo lo scrive lo Sviluppo' : c.inCorso ? ` · fino a oggi ${formatEuroIT(c.finora)}, può ancora cambiare` : '') })).concat(contiNoleggi(ss)); };
  // Il conto di un noleggio ha la stessa forma di quello di un hotel.
  const ditta = n => ({ nome: n.fornitore, ragione_sociale: n.fornitore, iban: n.iban, metodo: n.metodo, telefono: n.telefono });
  const contiNoleggi = ss => NolUI.noleggi().flatMap(n => Nol.conti(n, ss, oggi()).map(c => ({ ...c, tipo: 'alloggio', cosa: 'Noleggi', chi: n.fornitore, struttura: ditta(n), tra: Spe.giorni(oggi(), c.scadenza), nome: [n.tipo, n.descrizione].filter(Boolean).join(' · ') }))).map(c => ({ ...c, nota: notaConto(c) + (c.inCorso ? ` · fino a oggi ${formatEuroIT(c.finora)}, può ancora cambiare` : '') }));
  const notaConto = c => c.noleggio_uid ? `${c.nome} · dal ${formatDateIT(c.periodo_dal)} al ${formatDateIT(Acq.piuGiorni(c.periodo_al, -1))}` : `${c.persone} ${c.persone === 1 ? 'persona' : 'persone'} · ${All.quante(c.voce, c.notti)} · dal ${formatDateIT(c.periodo_dal)} al ${formatDateIT(c.periodo_al)}`;
  const agenda = () => [...Spe.agenda(spese(), K.ordini(), oggi()).map(v => v.fornitore_uid ? { ...v, chi: K.nomeForn(v.fornitore_uid) } : v), ...conti()].sort((a, b) => a.scadenza.localeCompare(b.scadenza));
  const conAlloggi = m => { const ss = spese(); return [...ss.filter(s => !s.soggiorno_uid && !s.noleggio_uid), ...All.costi(AllUI.soggiorni(), AllUI.strutture(), ss, m, oggi()), ...Nol.costi(NolUI.noleggi(), ss, m, oggi())]; };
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
    $('spMeseF').style.display = vista === 'scadenze' ? 'none' : ''; $('spCercaF').style.display = $('spCantF').style.display = ['riepilogo', 'carte'].includes(vista) ? 'none' : '';
    const q = Acq.chiave($('spCerca').value), va = x => (!c.value || x.cantiere === c.value) && (!q || Acq.chiave([x.categoria, x.cosa, x.descrizione, x.nota, x.beneficiario, x.chi, x.cantiere, x.veicolo, x.carta, x.dipendente, x.fattura_numero].join(' ')).includes(q));
    $('spKpi').innerHTML = vista !== 'scadenze' ? '' : [['Scaduto', ag.filter(v => v.tra < 0), 'warn'], ['Scade entro 5 giorni', ag.filter(v => v.tra >= 0 && v.tra <= 5), 'warn'], ['Ancora da pagare in totale', ag, ''], ['Spese pagate questo mese', tutte.filter(s => (s.pagata_il || '').startsWith(mese)), 'ok']].map(([a, l, k]) => `<div class="kpi ${k}"><div class="k-label">${a}</div><div class="k-val" style="font-size:21px">${formatEuroIT(somma(l))}</div><div class="k-sub">${l.length} ${l.length === 1 ? 'voce' : 'voci'}</div></div>`).join('');
    $('spTasti').innerHTML = ''; const m = $('spMese').value;
    if (vista === 'scadenze') {
      const F = [['vedere', 'Da vedere', Spe.daVedere], ['aperte', 'Da pagare', () => true], ['scadute', 'Scadute', v => v.tra < 0], ['senza', 'Importo da inserire', v => v.importo == null]];
      const pagate = tutte.filter(s => s.pagata_il && va(s)).sort((a, b) => b.pagata_il.localeCompare(a.pagata_il)), base = ag.filter(va);
      $('spTasti').innerHTML = [...F.map(([k, et, f]) => [k, et, base.filter(f).length]), ['pagate', 'Pagate', pagate.length]].map(([k, et, n]) => `<button class="btn btn-xs ${k === filtro ? 'btn-dark' : 'btn-outline'}" onclick="SpeUI.filtro('${k}')">${et} (${n})</button>`).join('');
      $('spLista').innerHTML = filtro === 'pagate' ? elenco(pagate) : tab(['Scadenza', 'Cosa', 'A chi si paga', 'Cantiere', '#Importo con IVA', 'Stato', ''], base.filter(F.find(x => x[0] === filtro)[2]).map(v => `<tr><td style="white-space:nowrap"><strong>${formatDateIT(v.scadenza)}</strong></td><td>${v.tipo === 'ordine' ? '🚚' : Spe.icona(v.cosa)} <strong>${attr(v.cosa)}</strong>${v.s ? K.segno(v.s) : ''}${picc(attr(v.nota || ''))}</td><td>${attr(v.chi || '-')}</td><td>${attr(v.cantiere || '-')}</td><td class="num">${euro(v.importo)}</td><td>${quando(v.tra)}</td><td>${v.tipo === 'spesa' ? azioni(v.uid, true) : v.tipo === 'alloggio' ? `<div class="acq-az"><button class="btn btn-ok btn-xs" onclick="SpeUI.conto('${v.chiave}')">Registra o paga</button></div>` : `<button class="btn btn-outline btn-xs" onclick="AcqUI.pagamento('${v.uid}')">Apri ordine</button>`}</td></tr>`), 'Niente in questo elenco. 👍');
    } else if (vista === 'carte') {
      const del = tutte.filter(s => Spe.conCarta(s) && (!m || s.data.startsWith(m))), di = x => del.filter(s => Acq.chiave(s.carta || '') === Acq.chiave(x.etichetta));
      $('spTasti').innerHTML = `<button class="btn btn-primary" onclick="SpeUI.usi()">+ Registra spese di una carta</button><div style="flex-basis:100%;font-size:12.5px;color:var(--muted);margin-top:6px">Oppure aggiungi una carta nuova. Quelle attive si possono scegliere nelle squadre:</div>` + TIPI.map(([ic, t]) => `<button class="spe-tasto" onclick="SpeUI.carta(null,'${t}')"><span>${ic}</span>${t}</button>`).join('');
      $('spLista').innerHTML = tab(['Carta', 'Tipo', 'Veicolo abituale', 'Scade', 'Stato', m ? '#Spese del mese' : '#Spese', ''], K.carte().map(x => { const l = di(x); return `<tr${x.attiva ? '' : ' style="opacity:.6"'}><td><strong>${attr(x.nome)}</strong>${K.segno(x)}${picc([x.cifre && '…' + attr(x.cifre), attr(x.gestore || ''), attr(x.note || '')].filter(Boolean).join(' · '))}</td><td>${TIPI.find(t => t[1] === x.tipo)[0]} ${x.tipo}</td><td>${attr(x.veicolo || '-')}</td><td>${x.scadenza ? formatDateIT(x.scadenza) : '-'}</td><td>${!x.attiva ? bdg('Non attiva', 'b-gray') : x.scadenza && x.scadenza < g ? bdg('Scaduta', 'b-err') : x.scadenza && Spe.giorni(g, x.scadenza) <= 30 ? bdg('Scade presto', 'b-warn') : bdg('Attiva', 'b-ok')}</td><td class="num"><strong>${formatEuroIT(somma(l))}</strong>${picc(l.length + (l.length === 1 ? ' spesa' : ' spese'))}</td><td><div class="acq-az"><button class="btn btn-ok btn-xs" onclick="SpeUI.usi('${x.uid}')">+ Spese</button><button class="btn btn-outline btn-xs" onclick="SpeUI.carta('${x.uid}')">Modifica</button></div></td></tr>`; }), 'Nessuna carta registrata.') + `<h4 style="margin:18px 0 10px">Spese registrate con le carte</h4>` + elenco(del);
    } else if (vista === 'riepilogo') {
      const cc = conAlloggi(m), r = Spe.riepilogo(cc, m), blocco = (tit, o, col) => { const kk = Object.keys(o).sort((a, b) => o[b].Totale - o[a].Totale), tot = col.map(x => kk.reduce((t, k) => t + (o[k][x] || 0), 0)); return `<h4 style="margin:18px 0 10px">${tit}</h4>` + tab([tit === 'Per veicolo' ? 'Veicolo' : 'Cantiere', ...col.map(x => '#' + x)], kk.length ? [...kk.map(k => `<tr${tit === 'Per cantiere' ? ` style="cursor:pointer" title="Vedi le spese" data-c="${attr(k)}" onclick="SpeUI.dettaglio(this.dataset.c)"` : ''}><td><strong>${k === 'Da assegnare' ? '⚠️ ' : ''}${attr(k)}</strong>${tit === 'Per cantiere' ? ' <span style="color:var(--cyan-dark)">›</span>' : ''}</td>${col.map(x => `<td class="num">${x === 'Totale' ? '<strong>' : ''}${o[k][x] ? formatEuroIT(o[k][x]) : '-'}${x === 'Totale' ? '</strong>' : ''}</td>`).join('')}</tr>`), `<tr class="acq-tot"><td><strong>Totale</strong></td>${tot.map(x => `<td class="num"><strong>${formatEuroIT(x)}</strong></td>`).join('')}</tr>`] : [], 'Nessuna spesa in questo periodo.'); };
      $('spLista').innerHTML = `<div style="font-size:12.5px;color:var(--muted)">Premi un cantiere per vedere le sue spese. Conta la data della spesa. Gli estratti conto delle carte non si sommano, perché le singole spese ci sono già. Hotel, cene, affitti e noleggi si contano giorno per giorno, fino a oggi. Il materiale degli ordini non è compreso.</div>` + blocco('Per cantiere', r.cantieri, [...r.gruppi, 'Altro', 'Totale']) + (dett && r.cantieri[dett] ? `<h4 style="margin:18px 0 10px">Spese di: ${attr(dett)}</h4>` + elenco(cc.filter(s => !Spe.estratto(s) && s.importo != null && (!m || s.data.startsWith(m)) && (s.cantiere || (s.sezione === 'Trasferta' ? 'Da assegnare' : 'Ufficio')) === dett)) : '') + blocco('Per veicolo', r.veicoli, ['Carburante', 'Telepass e pedaggi', 'Altro', 'Totale']);
    } else {
      const senza = tutte.filter(Spe.senzaCantiere).length; if (!senza) soloSenza = false;
      $('spTasti').innerHTML = `<div style="flex-basis:100%;font-size:12.5px;color:var(--muted)">Premi una voce per aggiungere una spesa:</div>` + (vista === 'Trasferta' && senza ? `<div class="spe-manca"><span>⚠️ ${senza === 1 ? '1 spesa non ha' : senza + ' spese non hanno'} ancora un cantiere</span><button class="btn btn-outline btn-xs" onclick="SpeUI.senza()">${soloSenza ? 'Mostra tutte' : 'Mostra'}</button></div>` : '') + Spe.CATEGORIE[vista].map(([ic, n]) => `<button class="spe-tasto" onclick="SpeUI.nuova('${n}')"><span>${ic}</span>${n}</button>`).join('');
      $('spLista').innerHTML = elenco(tutte.filter(s => s.sezione === vista && va(s) && (soloSenza && vista === 'Trasferta' ? Spe.senzaCantiere(s) : !m || s.data.startsWith(m) || (s.scadenza || '').startsWith(m))));
    }
    avviso(ag);
  }
  const elenco = ss => tab(['Data', 'Spesa', 'A chi si paga', 'Cantiere', '#Importo con IVA', 'Scadenza', 'Stato', ''], ss.map(s => `<tr><td>${formatDateIT(s.data)}</td><td>${Spe.icona(s.categoria)} <strong>${attr(s.categoria)}</strong>${K.segno(s)}${picc([attr(s.descrizione || ''), attr(s.veicolo || ''), attr(s.dipendente || ''), s.fattura_numero ? 'Fatt. ' + attr(s.fattura_numero) : '', s.ripete ? '🔁 ' + attr(RIPETE.find(x => x[0] === String(s.ripete))[1].toLowerCase()) : '', foto(s.allegato).replace(' · ', '')].filter(Boolean).join(' · '))}</td><td>${attr(s.beneficiario || '-')}</td><td>${Spe.senzaCantiere(s) ? bdg('Da assegnare', 'b-warn') : attr(s.cantiere || '-')}</td><td class="num">${euro(s.importo)}</td><td>${formatDateIT(s.scadenza)}</td><td>${s.calcolata ? bdg('Calcolata', 'b-gray') : stato(s)}</td><td>${s.calcolata ? '' : azioni(s.uid, !s.pagata_il && !Spe.conCarta(s))}</td></tr>`), 'Nessuna spesa in questo periodo.');

  const RIPETE = [['0', 'No'], ['1', 'Ogni mese'], ['2', 'Ogni 2 mesi'], ['3', 'Ogni 3 mesi'], ['6', 'Ogni 6 mesi'], ['12', 'Ogni anno']];
  function spesa(uid, categoria, base) {
    const s = spese().find(x => x.uid === uid) || base || { uid: crypto.randomUUID(), versione: 0, categoria, data: oggi(), metodo: 'Bonifico', ripete: 0 }, sez = Spe.sezione(s.categoria), valori = k => [...new Set(spese().map(x => x[k]).filter(Boolean))].sort();
    const lista = (id, v) => `<datalist id="${id}">${v.map(x => `<option value="${attr(x)}">`).join('')}</datalist>`, con = (k, l) => [['', 'Nessuno'], ...new Set([s[k], ...(l || [])].filter(Boolean))];
    K.modulo({ tipo: 'spesa', x: s, allegato: s.allegato, per: 'spesa', leggi }, (s.versione ? '' : 'Nuova spesa · ') + Spe.icona(s.categoria) + ' ' + s.categoria, `${lista('xBenL', [...new Set([...valori('beneficiario'), ...K.dati().fornitori.map(f => f.ragione_sociale)])])}${lista('xCartaL', [...new Set([...K.carte().filter(c => c.attiva).map(c => c.etichetta), ...valori('carta')])])}
      <div class="form-grid">${scelta('xCat', 'Categoria *', Spe.CATEGORIE[sez].map(x => x[1]), s.categoria)}${campo('xImp', 'Importo con IVA €', nIn(s.importo), 'inputmode="decimal" placeholder="Anche dopo, se non lo sai ancora"')}${campo('xBen', 'A chi si paga', s.beneficiario, 'list="xBenL" placeholder="Es. Enel, TIM, Hotel Roma"')}
      ${campo('xData', 'Data della spesa o fattura *', s.data, 'type="date" onchange="SpeUI.proponi()"')}${scelta('xMet', 'Come si paga', METODI, s.metodo, 'onchange="SpeUI.cambia()"')}<div id="xScadF">${campo('xScad', 'Scadenza *', s.scadenza, 'type="date"')}</div><div id="xCartaF">${campo('xCarta', 'Quale carta', s.carta, 'list="xCartaL" placeholder="Es. Q8 furgone 1" onchange="SpeUI.proponi()"')}</div>
      ${scelta('xCant', 'Cantiere', [['', sez === 'Trasferta' ? 'Da assegnare' : 'Nessuno'], ...(sez === 'Trasferta' ? [UFF] : []), ...cantieri(s.cantiere)], s.cantiere, 'onchange="this.dataset.mio=1"')}${sez === 'Trasferta' ? scelta('xVeic', 'Veicolo', con('veicolo', DB_DATA.veicoli), s.veicolo, 'onchange="this.dataset.mio=1;SpeUI.proponi()"') + scelta('xDip', 'Dipendente', [['', 'Nessuno'], ...gente(s.dipendente)], s.dipendente, 'onchange="this.dataset.mio=1"') : ''}${campo('xDesc', 'Descrizione', s.descrizione, 'placeholder="Facoltativa"')}</div>
      ${s.noleggio_uid ? `<div class="acq-ddt">🔗 Collegata al noleggio: dal ${formatDateIT(s.periodo_dal)} al ${formatDateIT(Acq.piuGiorni(s.periodo_al, -1))}. Se la fattura ha un importo diverso, correggilo qui: nei costi vale quello della fattura.${daPagare(s)}</div>` : s.soggiorno_uid ? `<div class="acq-ddt">🔗 Collegata all'alloggio: ${s.voce === 'Cena' ? 'cene' : 'notti'} dal ${formatDateIT(s.periodo_dal)} al ${formatDateIT(s.periodo_al)}. Se la fattura ha un importo diverso, correggilo qui: nei costi vale quello della fattura.${daPagare(s)}</div>` : ['Hotel', 'Pasti e ristoranti', 'Noleggi'].includes(s.categoria) && !s.versione && conti().length ? '<div class="acq-ddt">⚠️ Se l\'hotel, il ristorante o il noleggio è stato scritto dallo Sviluppo, il conto è già in «Scadenze»: registralo da lì, altrimenti si conta due volte.</div>' : ''}
      <div id="xProposta" class="acq-aiuto" style="margin:-6px 0 12px"></div><div id="xCartaN" class="acq-ddt">Questa spesa entra nei costi del cantiere, ma non nelle scadenze: si paga con l'estratto conto della carta.</div>
      <div class="acq-ddt"><strong>Fattura</strong> <span class="acq-aiuto">facoltativa</span><div class="form-grid" style="margin:10px 0 0">${campo('xFat', 'Numero', s.fattura_numero)}<div class="field"><label for="xFile">Foto o PDF</label><input id="xFile" type="file" accept="image/*,application/pdf" onchange="AcqUI.allega(this)"><div id="xVediF" class="acq-aiuto">${s.allegato ? 'Allegata' + foto(s.allegato) : ''}</div></div></div></div>
      <div class="form-grid" id="xPagF">${campo('xPagata', 'Pagata il', s.pagata_il, 'type="date"')}${scelta('xRip', 'Si ripete', RIPETE, String(s.ripete), 'onchange="SpeUI.cambia()"')}<div class="field" id="xFissoF"><label>Importo della prossima</label><label style="display:flex;gap:9px;align-items:center;justify-content:flex-start;cursor:pointer;padding-top:8px;text-transform:none;font-weight:500"><input type="checkbox" id="xFisso" style="width:auto;flex:none;margin:0" ${s.importo_fisso ? 'checked' : ''}> È sempre uguale</label></div></div>${campo('xNote', 'Note', s.note)}`,
      s.versione && !s._attesa ? `<button type="button" class="btn btn-outline" onclick="SpeUI.elimina('${s.uid}')">Elimina</button>` : '');
    cambia();
  }
  const cantieri = v => [...new Set([v, ...(DB_DATA.cantieri || [])])].filter(x => x && x !== UFF[0]);
  const gente = (v, prima = []) => [...new Set([...prima, v, ...(DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^admin$/i.test(d.ruolo || '')).map(d => d.nome).sort()])].filter(Boolean);
  // Propone cantiere, veicolo e dipendente dalla squadra di quel giorno, senza toccare quello che è stato scelto a mano.
  function proponi() {
    if (!$('xVeic')) return;
    const carta = /^Carta/.test($('xMet').value), d = Spe.destinazione({ carta: carta && $('xCarta').value, veicolo: $('xVeic').value, data: $('xData').value }, squadre());
    $('xProposta').textContent = !d ? '' : d.dubbio ? `Quel giorno risultano due cantieri (${d.dubbio.join(', ')}): scegli tu.` : `Dalla squadra di quel giorno: ${d.cantiere}${d.dipendente ? ' · ' + d.dipendente : ''}`;
    [['xCant', d?.cantiere], ['xVeic', d?.veicolo], ['xDip', d?.dipendente]].forEach(([id, v]) => { const e = $(id); if (e.dataset.mio || (e.value && !e.dataset.auto)) return; if (id === 'xVeic' && !v) return; if (v && ![...e.options].some(o => o.value === v)) e.add(new Option(v, v)); e.value = v || ''; e.dataset.auto = v ? '1' : ''; });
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
    const d = { ...base, sezione: Spe.sezione(v('xCat')), categoria: v('xCat'), descrizione: v('xDesc'), beneficiario: v('xBen'), cantiere: v('xCant'), veicolo: v('xVeic'), dipendente: v('xDip'), importo, data: v('xData'), metodo: v('xMet'), carta: carta ? v('xCarta') : '', scadenza, pagata_il: carta ? '' : v('xPagata'), fattura_numero: v('xFat'), allegato: F.allegato || null, ripete: carta ? 0 : Number(v('xRip')), importo_fisso: $('xFisso').checked, giorno: !scadenza ? null : scadenza === s.scadenza && s.giorno ? s.giorno : Number(scadenza.slice(8)), note: v('xNote') };
    if (!d.data) return no('Scrivi la data della spesa.');
    if (!carta && !scadenza) return no('Scrivi la scadenza: serve per avvisarti in tempo.');
    if (importo == null && (carta || d.pagata_il)) return no('Scrivi l\'importo.');
    if (carta && !d.carta) return no('Scegli quale carta.');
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
  /* Più spese della stessa carta in una volta, come sull'estratto conto. */
  const METODO = { 'Carta carburante': ['Carta carburante', 'Carburante'], 'Carta di credito': ['Carta aziendale', ''], Telepass: ['Carta Telepass', 'Telepass e pedaggi'] };
  let U = null;
  function usi(uid) {
    const cc = K.carte().filter(c => c.attiva || c.uid === uid); if (!cc.length) return showAlert('speAlert', 'Prima aggiungi una carta o un Telepass.', 'alert-warn');
    U = { tipo: 'spesa', x: { uid: crypto.randomUUID(), versione: 0 }, leggi: leggiUsi, righe: [] };
    K.modulo(U, 'Spese di una carta', `<div class="form-grid">${scelta('uCarta', 'Carta o Telepass *', cc.map(c => [c.uid, c.etichetta]), uid || cc[0].uid, 'onchange="SpeUI.cambiaCarta()"')}</div><div class="acq-aiuto" style="margin:-4px 0 10px">Scrivi data e importo: cantiere, veicolo e dipendente si propongono dalla squadra che aveva la carta quel giorno. Puoi sempre cambiarli.</div><div class="table-wrap"><table class="acq-righe spe-carta"><thead><tr><th style="width:15%">Data</th><th style="width:11%">Importo €</th><th style="width:19%">Spesa</th><th style="width:20%">Cantiere</th><th style="width:15%">Veicolo</th><th style="width:17%">Dipendente</th><th></th></tr></thead><tbody id="uRighe"></tbody></table></div><div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px"><button type="button" class="btn btn-outline" onclick="SpeUI.piuUso()">+ Aggiungi riga</button><strong id="uTot"></strong></div>`);
    piuUso();
  }
  const laCarta = () => K.carte().find(c => c.uid === $('uCarta').value);
  function posto(r) {
    const c = laCarta(), d = Spe.destinazione({ carta: c.etichetta, veicolo: c.veicolo, data: r.data }, squadre()); r.dubbio = d?.dubbio; r.persone = d?.persone || [];
    if (!r.mio.cantiere) r.cantiere = d?.cantiere || ''; if (!r.mio.veicolo) r.veicolo = d?.veicolo || c.veicolo || ''; if (!r.mio.dipendente) r.dipendente = d?.dipendente || '';
  }
  function piuUso() { const u = U.righe.at(-1), r = { data: u?.data || oggi(), importo: '', categoria: METODO[laCarta().tipo][1], mio: {} }; posto(r); U.righe.push(r); if (U.righe.length > 1) U.sporco = true; disegnaUsi(); $('uRighe').lastElementChild.querySelector(u ? 'input[inputmode]' : 'input').focus(); }
  function disegnaUsi() {
    const op = (l, v) => l.map(x => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${attr(a)}" ${a === (v || '') ? 'selected' : ''}>${attr(b)}</option>`; }).join(''), cat = Object.values(Spe.CATEGORIE).reverse().flat().map(x => x[1]).filter(x => !/^Estratto/.test(x));
    $('uRighe').innerHTML = U.righe.map((r, i) => { const s = (k, et, l, manca) => `<td><select aria-label="${et}" class="${manca ? 'manca' : ''}" onchange="SpeUI.uso(${i},'${k}',this.value)">${op(l, r[k])}</select></td>`;
      return `<tr><td><input type="date" aria-label="Data" value="${attr(r.data)}" onchange="SpeUI.uso(${i},'data',this.value)"></td><td><input inputmode="decimal" aria-label="Importo" value="${attr(r.importo)}" oninput="SpeUI.uso(${i},'importo',this.value)"></td>${s('categoria', 'Spesa', [['', 'Scegli...'], ...cat])}${s('cantiere', 'Cantiere', [['', r.dubbio ? 'Due cantieri: scegli' : 'Scegli...'], UFF, ...cantieri(r.cantiere)], !r.cantiere)}${s('veicolo', 'Veicolo', [['', 'Nessuno'], ...new Set([r.veicolo, ...(DB_DATA.veicoli || [])].filter(Boolean))])}${s('dipendente', 'Dipendente', [['', 'Nessuno'], ...gente(r.dipendente, r.persone)])}<td><button type="button" class="btn btn-outline btn-xs" aria-label="Togli riga" onclick="SpeUI.menoUso(${i})">✕</button></td></tr>`; }).join('');
    totUsi();
  }
  const totUsi = () => { $('uTot').textContent = 'Totale ' + formatEuroIT(U.righe.reduce((t, r) => t + (Acq.num(r.importo) || 0), 0)); };
  function uso(i, k, v) {
    const r = U.righe[i]; r[k] = v; U.sporco = true;
    if (k === 'importo') return totUsi();
    if (k === 'data') posto(r); else if (k !== 'categoria') r.mio[k] = true;
    disegnaUsi();
  }
  function cambiaCarta() { U.righe.forEach(r => { r.categoria = METODO[laCarta().tipo][1] || r.categoria; r.mio = {}; posto(r); }); disegnaUsi(); }
  function leggiUsi() {
    const c = laCarta(), rr = U.righe.filter((r, i) => r.importo.trim() || i === 0), no = t => { errore(t); return null; };
    for (const [i, r] of rr.entries()) {
      const n = Acq.num(r.importo), q = rr.length > 1 ? `Riga ${i + 1}: ` : '';
      if (!r.data) return no(q + 'scrivi la data.'); if (!(n > 0)) return no(q + 'scrivi l\'importo.'); if (!r.categoria) return no(q + 'scegli il tipo di spesa.'); if (!r.cantiere) return no(q + 'scegli il cantiere.');
    }
    const [primo, ...altri] = rr.map((r, i) => ({ uid: i ? crypto.randomUUID() : U.x.uid, versione: 0, sezione: Spe.sezione(r.categoria), categoria: r.categoria, descrizione: '', beneficiario: '', cantiere: r.cantiere, veicolo: r.veicolo, dipendente: r.dipendente, importo: Acq.num(r.importo), data: r.data, metodo: METODO[c.tipo][0], carta: c.etichetta, scadenza: '', pagata_il: '', fattura_numero: '', allegato: null, ripete: 0, importo_fisso: false, giorno: null, note: '' }));
    U.altre = altri; return primo;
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
  function daPagare(s) {
    const nol = s.noleggio_uid && NolUI.noleggi().find(n => n.uid === s.noleggio_uid), g = AllUI.soggiorni().find(x => x.uid === s.soggiorno_uid), x = nol ? ditta(nol) : g && AllUI.strutture().find(y => y.uid === (s.voce === 'Cena' ? g.ristorante_uid : g.struttura_uid));
    return x ? `<div style="margin-top:8px"><strong>${attr(x.ragione_sociale || x.nome)}</strong> · ${x.iban ? 'IBAN <strong>' + attr(x.iban.replace(/(.{4})(?=.)/g, '$1 ')) + '</strong>' : 'IBAN non ancora scritto dallo Sviluppo'}${x.partita_iva ? ' · P.IVA ' + attr(x.partita_iva) : ''}${x.telefono ? ' · Tel. ' + attr(x.telefono) : ''}</div>` : '';
  }
  function conto(chiave) {
    const c = conti().find(x => x.chiave === chiave); if (!c) return render();
    spesa(null, c.cosa, { uid: crypto.randomUUID(), versione: 0, categoria: c.cosa, data: oggi(), metodo: METODI.includes(c.struttura?.metodo) ? c.struttura.metodo : 'Bonifico', ripete: 0, importo: c.importo, beneficiario: c.struttura?.ragione_sociale || c.chi, cantiere: c.cantiere, scadenza: c.scadenza, descrizione: notaConto(c), soggiorno_uid: c.soggiorno_uid || null, noleggio_uid: c.noleggio_uid || null, voce: c.voce || null, periodo_dal: c.periodo_dal, periodo_al: c.periodo_al });
    if (c.inCorso && c.importo != null) errore(`Il periodo non è finito: ${formatEuroIT(c.importo)} è il totale previsto fino al ${formatDateIT(c.periodo_al)}. Se lo registri ora, i cambi dello Sviluppo non lo aggiornano più.`);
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
  return { render, agenda, spese, conAlloggi, conto, carta, usi, uso, piuUso, cambiaCarta, proponi, menoUso(i) { if (U.righe.length > 1) { U.righe.splice(i, 1); disegnaUsi(); } }, senza() { soloSenza = !soloSenza; render(); }, dettaglio(c) { dett = dett === c ? '' : c; render(); }, spesa, nuova: c => spesa(null, c), cambia, pagata, elimina, visto, vista(v) { vista = v; render(); }, filtro(f) { filtro = f; render(); } };
})();
