// Alloggi: hotel, case in affitto e ristoranti; chi dorme dove, quanto costa e quando si paga.
const All = ((A, Q) => ({
  TERMINI: ['Ogni settimana', 'Ogni 15 giorni', 'Ogni mese', 'Alla partenza', 'Giorno preciso'],
  CATEGORIA: { Hotel: 'Hotel', Cena: 'Pasti e ristoranti' },
  iban: t => { const s = t.replace(/\s/g, '').toUpperCase(); if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s) || (/^IT/.test(s) && s.length !== 27)) return false; let r = 0; for (const c of s.slice(4) + s.slice(0, 4)) for (const d of String(parseInt(c, 36))) r = (r * 10 + Number(d)) % 97; return r === 1; },
  // Partita IVA italiana: 11 cifre con controllo.
  piva: t => { const s = t.replace(/^IT|\s/gi, ''); if (!/^\d{11}$/.test(s)) return false; return [...s].reduce((n, c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); return n + (d > 9 ? d - 9 : d); }, 0) % 10 === 0; },
  // Il giorno della partenza non si conta: né la notte né la cena.
  dentro: (s, p, d) => { const x = Q.periodo(s, p); return x.dal <= d && (!x.al || d < x.al); },
  // Notti della settimana: 1 = lunedì. Di solito '1234': partono lunedì e tornano venerdì. Vuoto = tutte.
  giorno: d => new Date(d + 'T00:00:00Z').getUTCDay() || 7,
  dorme: (s, p, d) => (!s.notti || s.notti.includes(All.giorno(d))) && All.dentro(s, p, d),
  ospiti: (s, d) => s.persone.filter(p => All.dorme(s, p, d)),
  voci: (s, st) => [...(st?.tipo === 'Hotel' ? ['Hotel'] : []), ...(s.cena === 'Ristorante' ? ['Cena'] : [])],
  prezzo: (s, voce) => { const p = voce === 'Hotel' ? s.prezzo : s.cena_prezzo; return p == null || p === '' ? null : Number(p); },
  notte(s, voce, d) {
    const n = All.ospiti(s, d).length, p = All.prezzo(s, voce) || 0;
    return n ? (voce === 'Hotel' && s.prezzo_per === 'Camera' ? Number(s.camere || 1) : n) * p : 0;
  },
  giorni(da, a) { const r = []; for (let d = da; d < a; d = A.piuGiorni(d, 1)) r.push(d); return r; },
  piuMesi(g, n) { const [a, m, x] = g.split('-').map(Number), u = new Date(Date.UTC(a, m + n, 0)); return new Date(Date.UTC(u.getUTCFullYear(), u.getUTCMonth(), Math.min(x, u.getUTCDate()))).toISOString().slice(0, 10); },
  // Divide il soggiorno come concordato: ogni pezzo diventa un conto con la sua scadenza.
  periodi(s, voce, oggi) {
    const [modo, preciso] = voce === 'Hotel' ? [s.termine, s.termine_data] : [s.cena_termine, s.cena_termine_data], dopo = A.piuGiorni(oggi, 1);
    if (modo === 'Alla partenza' && s.al) return [{ da: s.dal, a: s.al, scadenza: s.al }];
    if (modo === 'Giorno preciso' && preciso) return [{ da: s.dal, a: s.al || (preciso > dopo ? preciso : dopo), scadenza: preciso }];
    const r = [], passo = i => modo === 'Ogni mese' ? All.piuMesi(s.dal, i) : A.piuGiorni(s.dal, i * (modo === 'Ogni 15 giorni' ? 15 : 7));
    for (let i = 0; i < 600; i++) {
      const da = passo(i); if ((s.al && da >= s.al) || (!s.al && da > oggi && i)) break;
      const b = passo(i + 1), a = s.al && s.al < b ? s.al : b; r.push({ da, a, scadenza: a });
    }
    return r;
  },
  legate: (s, voce, spese) => spese.filter(x => !x.annullata && x.soggiorno_uid === s.uid && x.voce === voce),
  quante: (voce, n) => n + (voce === 'Cena' ? (n === 1 ? ' giorno' : ' giorni') : n === 1 ? ' notte' : ' notti'),
  coperta: (l, d) => l.some(x => x.periodo_dal <= d && d < x.periodo_al),
  // Conti ancora da pagare: quelli iniziati e il prossimo. Le notti già registrate da chi paga non si ripetono.
  conti(s, st, spese, oggi) {
    if (s.annullata) return [];
    return All.voci(s, st).flatMap(voce => {
      const l = All.legate(s, voce, spese), tutti = All.periodi(s, voce, oggi).map(p => {
        const nn = All.giorni(p.da, p.a).filter(d => !All.coperta(l, d) && All.ospiti(s, d).length); if (!nn.length) return null;
        const senza = All.prezzo(s, voce) == null, somma = x => A.cent(x.reduce((t, d) => t + All.notte(s, voce, d), 0));
        return { chiave: [s.uid, voce, nn[0]].join('|'), soggiorno_uid: s.uid, voce, struttura_uid: voce === 'Hotel' ? s.struttura_uid : s.ristorante_uid, cantiere: s.cantiere, periodo_dal: nn[0], periodo_al: A.piuGiorni(nn.at(-1), 1),
          scadenza: nn[0] < p.scadenza ? p.scadenza : p.a, importo: senza ? null : somma(nn), finora: senza ? null : somma(nn.filter(d => d <= oggi)), inCorso: nn.at(-1) >= oggi, persone: Math.max(...nn.map(d => All.ospiti(s, d).length)), notti: nn.length };
      }).filter(Boolean);
      const primo = tutti.findIndex(c => c.periodo_dal > oggi);
      return primo < 0 ? tutti : tutti.slice(0, primo + 1);
    });
  },
  // Quanto è costato fino a oggi e quanto costerà in tutto (null se non c'è la data di partenza).
  totali(s, st, oggi) {
    const vv = All.voci(s, st), somma = l => A.cent(l.reduce((t, d) => t + vv.reduce((x, v) => x + All.notte(s, v, d), 0), 0));
    return { finora: somma(All.giorni(s.dal, s.al && s.al <= oggi ? s.al : A.piuGiorni(oggi, 1))), previsto: s.al ? somma(All.giorni(s.dal, s.al)) : null, alGiorno: somma(All.giorni(...(x => [x, A.piuGiorni(x, 7)])(s.dal > oggi ? s.dal : oggi)).filter(d => All.ospiti(s, d).length).slice(0, 1)), manca: vv.filter(v => All.prezzo(s, v) == null) };
  },
  /* Costi per cantiere, notte per notte. Quello che è già registrato vale per l'importo della fattura, il resto si calcola. */
  costi(soggiorni, strutture, spese, mese, oggi) {
    const st = new Map(strutture.map(x => [x.uid, x])), sg = new Map(soggiorni.map(x => [x.uid, x])), dopo = A.piuGiorni(oggi, 1), nel = d => !mese || d.startsWith(mese), r = [];
    spese.filter(x => x.soggiorno_uid && !x.annullata && x.importo != null).forEach(x => {
      const s = sg.get(x.soggiorno_uid), nn = All.giorni(x.periodo_dal, x.periodo_al), peso = d => (s && All.notte(s, x.voce, d)) || 0, tot = nn.reduce((t, d) => t + peso(d), 0), p = tot ? peso : () => 1, q = nn.filter(nel).reduce((t, d) => t + p(d), 0) / (tot || nn.length);
      if (q) r.push({ ...x, importo: A.cent(Number(x.importo) * q), data: nn.filter(nel).at(-1) });
    });
    soggiorni.filter(s => !s.annullata).forEach(s => All.voci(s, st.get(s.struttura_uid)).forEach(voce => {
      const l = All.legate(s, voce, spese), nn = All.giorni(s.dal, s.al && s.al < dopo ? s.al : dopo).filter(d => nel(d) && !All.coperta(l, d) && All.ospiti(s, d).length), importo = A.cent(nn.reduce((t, d) => t + All.notte(s, voce, d), 0));
      if (importo) r.push({ calcolata: true, sezione: 'Trasferta', categoria: All.CATEGORIA[voce], cantiere: s.cantiere, beneficiario: st.get(voce === 'Hotel' ? s.struttura_uid : s.ristorante_uid)?.nome, importo, data: nn.at(-1), descrizione: 'Calcolata: ' + All.quante(voce, nn.length) });
    }));
    // L'affitto non cambia con il numero di persone: la quota di ogni settimana si divide tra i cantieri di chi ci dorme. Se per tutta la settimana è vuota resta all'azienda.
    strutture.filter(c => c.tipo === 'Casa' && Number(c.affitto_mensile) && c.affitto_dal).forEach(c => {
      const quote = {}, pesi = {}, qui = soggiorni.filter(s => !s.annullata && s.struttura_uid === c.uid);
      let da = c.affitto_dal; const fine = c.affitto_al && c.affitto_al < oggi ? A.piuGiorni(c.affitto_al, 1) : dopo;
      if (mese && da < mese.slice(0, 7) + '-01') da = mese.slice(0, 7) + '-01'; // mese intero o un solo giorno
      All.giorni(da, fine).filter(nel).forEach(d => {
        const [a, m] = d.split('-').map(Number), g = Number(c.affitto_mensile) / new Date(Date.UTC(a, m, 0)).getUTCDate(), lun = A.piuGiorni(d, 1 - All.giorno(d)), pp = pesi[lun] ||= All.giorni(lun, A.piuGiorni(lun, 7)).flatMap(n => qui.flatMap(s => All.ospiti(s, n).map(() => s.cantiere)));
        (pp.length ? pp : ['Azienda (case vuote)']).forEach((k, _i, l) => { const x = quote[k] ||= { importo: 0, data: d }; x.importo += g / l.length; x.data = d; });
      });
      Object.entries(quote).forEach(([cantiere, x]) => r.push({ calcolata: true, sezione: 'Trasferta', categoria: 'Casa in affitto', cantiere, beneficiario: c.nome, importo: A.cent(x.importo), data: x.data, descrizione: 'Quota dell\'affitto, divisa ogni settimana tra chi dorme in casa' }));
    });
    return r;
  },
  // Chi è in squadra e nelle prossime due settimane non ha un alloggio, né l'indicazione che torna a casa ogni sera.
  scoperti(squadre, soggiorni, oggi) {
    const vivi = soggiorni.filter(s => !s.annullata), limite = A.piuGiorni(oggi, 14);
    return squadre.filter(q => !q.annullata).map(q => ({ squadra: q, persone: q.persone.map(p => {
      const x = Q.periodo(q, p), da = All.giorni(x.dal > oggi ? x.dal : oggi, x.al && x.al < limite ? x.al : limite).find(d => !vivi.some(s => s.persone.some(y => A.chiave(y.nome) === A.chiave(p.nome) && All.dentro(s, y, d))));
      return da && { nome: p.nome, da };
    }).filter(Boolean) })).filter(x => x.persone.length);
  },
  avvisi(s, st, squadre, tutti, oggi) {
    const r = All.totali(s, st, oggi).manca.map(v => v === 'Hotel' ? 'Manca il prezzo dell\'hotel' : 'Manca il prezzo della cena');
    s.persone.forEach(p => {
      const x = Q.periodo(s, p), fine = x.al || '9999'; if (fine <= oggi) return;
      const qq = squadre.filter(q => !q.annullata && q.cantiere === s.cantiere).flatMap(q => q.persone.filter(y => A.chiave(y.nome) === A.chiave(p.nome)).map(y => Q.periodo(q, y).al || '9999')).sort(), ult = qq.at(-1);
      if (ult && ult !== '9999' && fine > A.piuGiorni(ult, 1)) r.push(`${p.nome} esce dalla squadra il ${ult.split('-').reverse().join('/')}: controlla la partenza`);
      const t = tutti.find(t => t.uid !== s.uid && !t.annullata && t.persone.some(y => { const z = Q.periodo(t, y); return A.chiave(y.nome) === A.chiave(p.nome) && x.dal < (z.al || '9999') && z.dal < fine && (z.al || '9999') > oggi; }));
      if (t) r.push(`${p.nome} ha già un alloggio negli stessi giorni: ${t.cantiere}`);
    });
    return r;
  }
}))(typeof module !== 'undefined' ? require('./acquisti.js') : Acq, typeof module !== 'undefined' ? require('./squadre.js') : Sq);
if (typeof module !== 'undefined') module.exports = All;
else window.AllUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, nIn, oggi, errore } = K;
  const VISTE = { sistemare: '⚠️ Senza alloggio', corso: '🛏️ In corso', prossimi: '📅 Prossimi', finiti: '✔️ Conclusi', Hotel: '🏨 Hotel', Casa: '🏠 Case in affitto', Ristorante: '🍽️ Ristoranti', noleggi: '🏗️ Noleggi' };
  const METODI = ['Bonifico', 'RIBA', 'Addebito automatico', 'Contanti'], ICO = { Hotel: '🏨', Casa: '🏠', Ristorante: '🍽️' };
  let vista = 'corso', F = null;
  const strutture = () => Acq.unisci(K.dati().strutture, K.coda(), 'struttura').sort((a, b) => a.nome.localeCompare(b.nome));
  const soggiorni = () => Acq.unisci(K.dati().soggiorni, K.coda(), 'soggiorno').filter(s => !s.annullata).sort((a, b) => a.cantiere.localeCompare(b.cantiere) || a.dal.localeCompare(b.dal));
  const squadre = () => Sq.unisci(K.dati().squadre, K.coda(), Acq.unisci), st = uid => strutture().find(x => x.uid === uid);
  const GG = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'], quali = n => !n || n.length === 7 ? 'tutte le notti, anche sabato e domenica' : n === '1234' ? 'da lunedì a venerdì (4 notti a settimana)' : 'notti: ' + [...n].map(x => GG[x - 1].toLowerCase()).join(', ');
  const bdg = (t, c) => `<span class="badge ${c}">${t}</span>`, picc = t => t ? `<div style="font-size:11.5px;color:var(--muted)">${t}</div>` : '';
  const link = x => /^https:\/\//.test(x?.maps || '') ? ` <a href="${attr(x.maps)}" target="_blank" rel="noopener">Maps ↗</a>` : '';
  const euroN = n => n == null ? '<span style="color:var(--err)">prezzo da scrivere</span>' : formatEuroIT(n);

  function render() {
    const b = $('allBadge');
    if (!puo('alloggi')) { ['allViste', 'allTasti', 'allLista'].forEach(x => { $(x).innerHTML = ''; }); b.style.display = 'none'; return; }
    const o = oggi(), ss = soggiorni(), qq = squadre(), sc = All.scoperti(qq, ss, o), tt = strutture(), n = sc.reduce((t, x) => t + x.persone.length, 0), nn = n + NolUI.daSeguire();
    b.textContent = nn; b.style.display = nn ? '' : 'none';
    const filtri = { corso: s => s.dal <= o && (!s.al || s.al > o), prossimi: s => s.dal > o, finiti: s => s.al && s.al <= o && s.dal <= o };
    $('allViste').innerHTML = Object.entries(VISTE).map(([k, et]) => { const m = k === 'noleggi' ? NolUI.noleggi().length : k === 'sistemare' ? n : filtri[k] ? ss.filter(filtri[k]).length : tt.filter(x => x.tipo === k && x.attiva !== false).length; return `<button class="btn ${k === vista ? 'btn-primary' : 'btn-outline'}" onclick="AllUI.vista('${k}')">${et} (${m})</button>`; }).join('');
    if (vista === 'noleggi') { $('allTasti').innerHTML = NolUI.tasti(); $('allLista').innerHTML = NolUI.elenco(); return; }
    const tipo = ICO[vista];
    $('allTasti').innerHTML = tipo ? `<button class="btn btn-primary" onclick="AllUI.struttura(null,'${vista}')">+ ${{ Hotel: 'Nuovo hotel', Casa: 'Nuova casa', Ristorante: 'Nuovo ristorante' }[vista]}</button>` : '<button class="btn btn-primary" onclick="AllUI.soggiorno()">+ Assegna alloggio</button>';
    if (tipo) $('allLista').innerHTML = elencoStrutture(tt.filter(x => x.tipo === vista), ss, o);
    else if (vista === 'sistemare') $('allLista').innerHTML = `<div style="font-size:12.5px;color:var(--muted);margin-bottom:12px">Persone in squadra che nelle prossime due settimane non hanno un alloggio. Se tornano a casa ogni sera, premi il bottone: non te lo chiede più per quel periodo.</div><div class="sq-griglia">${sc.map(x => `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(x.squadra.cantiere)}</strong><div>squadra dal ${formatDateIT(x.squadra.dal)}${x.squadra.al ? ' al ' + formatDateIT(x.squadra.al) : ''}</div></div>${bdg(x.persone.length + (x.persone.length === 1 ? ' persona' : ' persone'), 'b-warn')}</div><div class="sq-pers">${x.persone.map(p => `<span>${attr(p.nome)} <small>dal ${formatDateIT(p.da)}</small></span>`).join('')}</div><div class="acq-az"><button class="btn btn-ok btn-xs" onclick="AllUI.daSquadra('${x.squadra.uid}')">Assegna alloggio</button><button class="btn btn-outline btn-xs" onclick="AllUI.aCasa('${x.squadra.uid}')">🏡 Tornano a casa ogni sera</button></div></div>`).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Tutti hanno un posto dove dormire. 👍</div>'}</div>`;
    else $('allLista').innerHTML = `<div class="sq-griglia">${ss.filter(filtri[vista]).map(s => scheda(s, qq, ss, o)).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Nessun alloggio in questo elenco.</div>'}</div>`;
  }
  function scheda(s, qq, ss, o) {
    const x = st(s.struttura_uid), r = st(s.ristorante_uid), t = All.totali(s, x, o), av = All.avvisi(s, x, qq, ss, o), fine = s.al && s.al <= o, pp = fine || s.dal > o ? s.persone : s.persone.filter(p => (Sq.periodo(s, p).al || '9999') > o);
    const termine = (a, d) => a === 'Giorno preciso' ? 'si paga il ' + formatDateIT(d) : 'si paga ' + String(a || '').toLowerCase();
    return `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(s.cantiere)}</strong>${K.segno(s)}<div>dal ${formatDateIT(s.dal)}${s.al ? ' · partenza ' + formatDateIT(s.al) : ' · senza data di partenza'}${x ? '<br>' + quali(s.notti) : ''}</div></div>${fine ? bdg('Concluso', 'b-gray') : s.dal > o ? bdg('Prossimo', 'b-warn') : bdg('In corso', 'b-ok')}</div>
      ${!x ? '<div class="all-voce">🏡 <div><strong>Tornano a casa ogni sera</strong></div></div>' : `<div class="all-voce">${ICO[x?.tipo] || ''} <div><strong>${attr(x?.nome || '-')}</strong>${link(x)}${picc(x?.tipo === 'Casa' ? 'Affitto mensile: non cambia con il numero di persone' : `${euroN(All.prezzo(s, 'Hotel'))} ${s.prezzo_per === 'Camera' ? `a camera a notte × ${s.camere || 1}` : 'a persona a notte'} · ${termine(s.termine, s.termine_data)}`)}</div></div>
      <div class="all-voce">🍽️ <div>${s.cena === 'Ristorante' ? `<strong>${attr(r?.nome || '-')}</strong>${link(r)}${picc(`${euroN(All.prezzo(s, 'Cena'))} a persona al giorno · ${termine(s.cena_termine, s.cena_termine_data)}`)}` : s.cena === 'Inclusa' ? 'Cena inclusa nell\'hotel' : 'Cena non prevista'}</div></div>`}
      <div class="sq-pers">${pp.map(p => { const y = Sq.periodo(s, p); return `<span>${attr(p.nome)}${y.dal > o && p.dal ? ` <small>dal ${formatDateIT(y.dal)}</small>` : ''}${p.al ? ` <small>parte il ${formatDateIT(p.al)}</small>` : ''}</span>`; }).join('') || '<em>Sono partiti tutti</em>'}</div>
      ${All.voci(s, x).length ? `<div class="all-tot"><div><span>Fino a oggi</span><strong>${formatEuroIT(t.finora)}</strong></div><div><span>${t.previsto == null ? 'Al giorno, ora' : 'Totale previsto'}</span><strong>${formatEuroIT(t.previsto == null ? t.alGiorno : t.previsto)}</strong></div></div>` : ''}
      ${av.length ? `<div class="sq-avvisi">⚠️ ${av.map(attr).join('<br>⚠️ ')}</div>` : ''}${s.note ? `<div class="sq-note">${attr(s.note)}</div>` : ''}
      <div class="acq-az"><button class="btn btn-ok btn-xs" onclick="AllUI.soggiorno('${s.uid}')">Modifica</button><button class="btn btn-outline btn-xs" onclick="AllUI.copia('${s.uid}')">Copia con nuove condizioni</button></div></div>`;
  }
  function elencoStrutture(l, ss, o) {
    const col = { Hotel: ['Hotel', 'Contatti', 'Condizioni abituali', 'Ospiti oggi', ''], Casa: ['Casa', 'Contatti', 'Affitto', 'Ospiti oggi', ''], Ristorante: ['Ristorante', 'Contatti', 'Condizioni abituali', 'Persone oggi', ''] }[vista];
    return `<div class="card table-wrap"><table><thead><tr>${col.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${l.map(x => {
      const n = ss.filter(s => (x.tipo === 'Ristorante' ? s.cena === 'Ristorante' && s.ristorante_uid : s.struttura_uid) === x.uid).reduce((t, s) => t + All.ospiti(s, o).length, 0);
      return `<tr${x.attiva === false ? ' style="opacity:.6"' : ''}><td><strong>${attr(x.nome)}</strong>${K.segno(x)}${x.attiva === false ? ' ' + bdg('Non attivo', 'b-gray') : ''}${picc(attr(x.indirizzo) + link(x))}</td><td>${attr(x.telefono || '-')}${picc(attr(x.referente || ''))}</td><td>${x.tipo === 'Casa' ? (x.affitto_mensile ? formatEuroIT(x.affitto_mensile) + ' al mese' : '<span style="color:var(--err)">da scrivere</span>') + picc(x.affitto_dal ? 'dal ' + formatDateIT(x.affitto_dal) + (x.affitto_al ? ' al ' + formatDateIT(x.affitto_al) : '') : '') : (x.prezzo ? formatEuroIT(x.prezzo) + (x.prezzo_per === 'Camera' ? ' a camera' : ' a persona') : '-') + picc([x.termine, x.metodo].filter(Boolean).map(attr).join(' · '))}</td><td>${n}${x.tipo === 'Casa' && x.posti ? ' su ' + x.posti : ''}</td><td><button class="btn btn-outline btn-xs" onclick="AllUI.struttura('${x.uid}')">Apri</button></td></tr>`;
    }).join('') || `<tr><td colspan="5">Ancora niente in questo elenco.</td></tr>`}</tbody></table></div>`;
  }

  /* ---------- hotel, case, ristoranti ---------- */
  function struttura(uid, tipo) {
    const x = st(uid) || { uid: crypto.randomUUID(), versione: 0, tipo, attiva: true, prezzo: tipo === 'Ristorante' ? 30 : null, prezzo_per: 'Persona', termine: 'Ogni mese', metodo: 'Bonifico' }, R = x.tipo === 'Ristorante', q = R ? ' *' : '';
    const contatti = `${campo('aNome', 'Nome *', x.nome)}${campo('aInd', 'Indirizzo *', x.indirizzo, 'placeholder="Via, numero, città"', 'span-2')}${campo('aMaps', 'Link di Google Maps' + q, x.maps, 'placeholder="https://maps.app.goo.gl/..."', 'span-2')}${campo('aTel', 'Telefono' + q, x.telefono, 'inputmode="tel"')}${campo('aRef', x.tipo === 'Casa' ? 'Proprietario' : 'Referente', x.referente)}${campo('aMail', 'Email', x.email, 'type="email"')}${scelta('aAtt', 'Stato', [['1', 'Attivo'], ['0', 'Non attivo']], x.attiva === false ? '0' : '1')}`;
    const casa = `<div class="acq-ddt"><strong>Affitto</strong> <span class="acq-aiuto">va nei costi del cantiere, ma non nei pagamenti dell'Amministrazione</span><div class="form-grid" style="margin:10px 0 0">${campo('aAff', 'Affitto al mese €', nIn(x.affitto_mensile), 'inputmode="decimal"')}${campo('aAffDal', 'In affitto dal', x.affitto_dal, 'type="date"')}${campo('aAffAl', 'Al (vuoto = senza fine)', x.affitto_al, 'type="date"')}${campo('aPosti', 'Posti letto', x.posti, 'inputmode="numeric"')}</div></div>`;
    const paga = `<div class="acq-ddt"><strong>Condizioni abituali</strong> <span class="acq-aiuto">si propongono quando assegni; potrai sempre cambiarle</span><div class="form-grid" style="margin:10px 0 0">${campo('aPrezzo', R ? 'Cena a persona € (con IVA)' : 'Prezzo a notte € (con IVA)', nIn(x.prezzo), 'inputmode="decimal"')}${R ? '' : scelta('aPer', 'Il prezzo è', [['Persona', 'a persona'], ['Camera', 'a camera']], x.prezzo_per)}${scelta('aTerm', 'Quando si paga', All.TERMINI.slice(0, 4), x.termine)}${scelta('aMet', 'Come si paga', METODI, x.metodo)}${campo('aIban', 'IBAN' + (R ? ' (serve per il bonifico)' : ''), x.iban, 'autocomplete="off"', 'span-2')}</div></div>
      <div class="acq-ddt"><strong>Dati dell'azienda</strong>${R ? '' : ' <span class="acq-aiuto">facoltativi</span>'}<div class="form-grid" style="margin:10px 0 0">${campo('aRag', 'Ragione sociale' + q, x.ragione_sociale)}${campo('aPiva', 'Partita IVA' + q, x.partita_iva, 'inputmode="numeric"')}${campo('aCf', 'Codice fiscale', x.codice_fiscale)}${campo('aSdi', 'Codice SDI o PEC', x.sdi_pec)}${campo('aSede', 'Sede legale', x.sede_legale, 'placeholder="Se diversa dall\'indirizzo"', 'span-2')}</div></div>`;
    K.modulo({ tipo: 'struttura', x, leggi: leggiStruttura }, (x.versione ? x.nome : { Hotel: 'Nuovo hotel', Casa: 'Nuova casa', Ristorante: 'Nuovo ristorante' }[x.tipo]), `<div class="form-grid">${contatti}</div>${x.tipo === 'Casa' ? casa : paga}${campo('aNote', 'Note', x.note)}`);
  }
  const senzaExtra = ({ _attesa, _errore, creato_da, aggiornato_da, ...x }) => x;
  function doppia(d) { return strutture().some(x => x.uid !== d.uid && x.tipo === d.tipo && Acq.chiave(x.nome) === Acq.chiave(d.nome) && Acq.chiave(x.indirizzo) === Acq.chiave(d.indirizzo)); }
  function leggiStruttura(M) {
    const v = id => $(id)?.value.trim() || '', no = t => { errore(t); return null; }, x = M.x, R = x.tipo === 'Ristorante', num = id => Acq.num(v(id));
    const d = { ...senzaExtra(x), nome: v('aNome'), indirizzo: v('aInd'), maps: v('aMaps'), telefono: v('aTel'), referente: v('aRef'), email: v('aMail'), attiva: v('aAtt') === '1', note: v('aNote') };
    if (d.nome.length < 2) return no('Scrivi il nome.');
    if (d.indirizzo.length < 4) return no('Scrivi l\'indirizzo.');
    if (d.maps && !/^https:\/\/\S+$/.test(d.maps)) return no('Il link di Google Maps deve iniziare con https://');
    if (x.tipo === 'Casa') {
      Object.assign(d, { affitto_mensile: num('aAff'), affitto_dal: v('aAffDal'), affitto_al: v('aAffAl'), posti: v('aPosti') ? Number(v('aPosti')) : null, prezzo: null, termine: null, metodo: null });
      if (Number.isNaN(d.affitto_mensile) || d.affitto_mensile <= 0 && d.affitto_mensile != null) return no('Affitto non valido.');
      if (d.affitto_mensile && !d.affitto_dal) return no('Scrivi da quando è in affitto: serve per dividere il costo tra i cantieri.');
      if (d.affitto_al && d.affitto_al < d.affitto_dal) return no('La fine dell\'affitto è prima dell\'inizio.');
      if (d.posti != null && !(Number.isInteger(d.posti) && d.posti > 0)) return no('Posti letto non validi.');
    } else {
      Object.assign(d, { prezzo: num('aPrezzo'), prezzo_per: v('aPer') || 'Persona', termine: v('aTerm'), metodo: v('aMet'), iban: v('aIban').replace(/\s/g, '').toUpperCase(), ragione_sociale: v('aRag'), partita_iva: v('aPiva').replace(/\s/g, '').toUpperCase(), codice_fiscale: v('aCf').toUpperCase(), sdi_pec: v('aSdi'), sede_legale: v('aSede') });
      if (Number.isNaN(d.prezzo) || (d.prezzo != null && d.prezzo <= 0)) return no('Prezzo non valido.');
      if (R && !d.telefono) return no('Scrivi il telefono del ristorante.');
      if (R && !d.maps) return no('Incolla il link di Google Maps del ristorante.');
      if (R && !d.ragione_sociale) return no('Scrivi la ragione sociale del ristorante.');
      if (R && !d.partita_iva) return no('Scrivi la partita IVA del ristorante.');
      if (d.partita_iva && !All.piva(d.partita_iva)) return no('Partita IVA non valida: controlla le 11 cifre.');
      if (d.iban && !All.iban(d.iban)) return no('IBAN non valido: controlla lettere e numeri.');
      if (R && d.metodo === 'Bonifico' && !d.iban) return no('Per pagare con bonifico serve l\'IBAN.');
    }
    if (doppia(d)) return no('È già registrato con lo stesso nome e indirizzo.');
    return d;
  }

  /* ---------- chi dorme dove ---------- */
  function soggiorno(uid, base) {
    const s = soggiorni().find(x => x.uid === uid) || { uid: crypto.randomUUID(), versione: 0, dal: oggi(), persone: [], cena: 'Ristorante', cena_prezzo: 30, prezzo_per: 'Persona', termine: 'Ogni mese', cena_termine: 'Ogni mese', notti: '1234', ...base };
    F = { tipo: 'soggiorno', x: s, leggi: leggiSoggiorno, persone: s.persone.map(p => ({ ...p })), notti: s.notti || '1234567' };
    const tt = strutture().filter(x => x.attiva !== false || [s.struttura_uid, s.ristorante_uid].includes(x.uid)), op = t => tt.filter(x => x.tipo === t).map(x => `<option value="${x.uid}" ${[s.struttura_uid, s.ristorante_uid].includes(x.uid) ? 'selected' : ''}>${attr(x.nome)}</option>`).join('');
    const quando = (id, v, d) => scelta(id, 'Quando si paga', All.TERMINI, v, 'onchange="AllUI.cambia()"') + `<div id="${id}G">${campo(id + 'D', 'Giorno del pagamento *', d, 'type="date" onchange="AllUI.cambia()"')}</div>`;
    K.modulo(F, s.versione ? 'Alloggio · ' + s.cantiere : 'Assegna alloggio', `<div class="form-grid">${scelta('gCant', 'Cantiere *', [['', 'Scegli...'], ...new Set([s.cantiere, ...(DB_DATA.cantieri || [])].filter(Boolean))], s.cantiere, 'onchange="AllUI.cambia()"')}${campo('gDal', 'Arrivo *', s.dal, 'type="date" onchange="AllUI.cambia()"')}${campo('gAl', 'Partenza (vuoto = non si sa ancora)', s.al, 'type="date" onchange="AllUI.cambia()"')}
      <div class="field span-2"><label for="gStr">Dove dormono *</label><select id="gStr" onchange="AllUI.scelta('gStr')"><option value="">Scegli...</option><optgroup label="Case in affitto">${op('Casa')}</optgroup><optgroup label="Hotel">${op('Hotel')}<option value="nuovo">＋ Nuovo hotel...</option></optgroup><option value="nessuno" ${s.versione && !s.struttura_uid ? 'selected' : ''}>🏡 Nessun alloggio: tornano a casa ogni sera</option></select></div></div>
      <div id="gNottiF" class="acq-ddt"><strong>🛏️ Notti della settimana</strong> <span id="gNottiT" class="acq-aiuto"></span><div id="gNotti" class="sq-scelta" style="margin-bottom:0"></div></div>
      <div id="gNuovo" class="acq-ddt"><strong>Nuovo hotel</strong> <span class="acq-aiuto">bastano nome e indirizzo; il resto si completa dopo in «Hotel»</span><div class="form-grid" style="margin:10px 0 0">${campo('gnNome', 'Nome *', '')}${campo('gnInd', 'Indirizzo *', '', '', 'span-2')}${campo('gnMaps', 'Link di Google Maps', '', 'placeholder="Facoltativo"', 'span-2')}${campo('gnTel', 'Telefono', '', 'inputmode="tel"')}</div></div>
      <div id="gHotel" class="acq-ddt"><strong>🏨 Prezzo dell'hotel</strong><div class="form-grid" style="margin:10px 0 0">${campo('gPrezzo', 'Prezzo a notte € (con IVA)', nIn(s.prezzo), 'inputmode="decimal" oninput="AllUI.cambia()" placeholder="Anche dopo, se non lo sai"')}${scelta('gPer', 'Il prezzo è', [['Persona', 'a persona'], ['Camera', 'a camera']], s.prezzo_per, 'onchange="AllUI.cambia()"')}<div id="gCamF">${campo('gCam', 'Numero di camere *', s.camere, 'inputmode="numeric" oninput="AllUI.cambia()"')}</div>${quando('gTerm', s.termine, s.termine_data)}</div></div>
      <div id="gCenaB" class="acq-ddt"><strong>🍽️ Cena</strong> <span class="acq-aiuto">compresi i panini per il pranzo del giorno dopo</span><div class="form-grid" style="margin:10px 0 0">${scelta('gCena', 'Dove cenano', [['Ristorante', 'Al ristorante'], ['Inclusa', 'Inclusa nell\'hotel'], ['No', 'Non prevista']], s.cena, 'onchange="AllUI.cambia()"')}<div class="field" id="gRisF"><label for="gRis">Ristorante *</label><select id="gRis" onchange="AllUI.scelta('gRis')"><option value="">${tt.some(x => x.tipo === 'Ristorante') ? 'Scegli...' : 'Prima registralo in «Ristoranti»'}</option>${op('Ristorante')}</select></div><div id="gCenaF">${campo('gCenaP', 'A persona al giorno €', nIn(s.cena_prezzo), 'inputmode="decimal" oninput="AllUI.cambia()"')}</div><div id="gCenaT" class="all-doppio">${quando('gCTerm', s.cena_termine, s.cena_termine_data)}</div></div></div>
      <div class="acq-ddt"><strong>Chi ci va</strong> <span class="acq-aiuto">premi un nome per aggiungerlo</span><div id="gGente" class="sq-scelta"></div><div id="gPers"></div></div><div id="gConto" class="all-tot"></div>${campo('gNote', 'Note', s.note)}`,
      s.versione && !s._attesa ? `<button type="button" class="btn btn-outline" onclick="AllUI.elimina('${s.uid}')">Elimina</button>` : '');
    disegna(); cambia();
  }
  // Scelto l'hotel o il ristorante, si propongono le sue condizioni.
  function sceltaStr(id) {
    const x = st($(id).value), metti = (k, v) => { if (v != null && v !== '') $(k).value = v; };
    if (x?.tipo === 'Hotel') { $('gPrezzo').value = nIn(x.prezzo); metti('gPer', x.prezzo_per); metti('gTerm', x.termine); }
    if (x?.tipo === 'Ristorante') { metti('gCenaP', nIn(x.prezzo)); metti('gCTerm', x.termine); }
    F.sporco = true; cambia();
  }
  const hotel = () => $('gStr').value === 'nuovo' || st($('gStr').value)?.tipo === 'Hotel';
  function bozza() {
    const v = id => $(id).value.trim(), n = id => { const x = Acq.num(v(id)); return Number.isNaN(x) ? null : x; }, H = hotel(), N = v('gStr') === 'nessuno', R = !N && v('gCena') === 'Ristorante';
    return { ...senzaExtra(F.x), cantiere: v('gCant'), struttura_uid: N ? '' : v('gStr'), notti: N || F.notti.length === 7 ? '' : F.notti, dal: v('gDal'), al: v('gAl'), prezzo: H ? n('gPrezzo') : null, prezzo_per: v('gPer'), camere: H && v('gPer') === 'Camera' && v('gCam') ? Number(v('gCam')) : null, termine: H ? v('gTerm') : null, termine_data: H && v('gTerm') === 'Giorno preciso' ? v('gTermD') : '',
      cena: N ? 'No' : v('gCena'), ristorante_uid: R ? v('gRis') : '', cena_prezzo: R ? n('gCenaP') : null, cena_termine: R ? v('gCTerm') : null, cena_termine_data: R && v('gCTerm') === 'Giorno preciso' ? v('gCTermD') : '', persone: F.persone.map(p => ({ nome: p.nome, dal: p.dal || '', al: p.al || '' })), note: v('gNote') };
  }
  function cambia() {
    const m = (id, si) => { $(id).style.display = si ? '' : 'none'; }, H = hotel(), R = $('gCena').value === 'Ristorante';
    m('gNuovo', $('gStr').value === 'nuovo'); m('gHotel', H); m('gCamF', $('gPer').value === 'Camera'); m('gTermG', $('gTerm').value === 'Giorno preciso'); m('gRisF', R); m('gCenaF', R); m('gCenaT', R); m('gCTermG', $('gCTerm').value === 'Giorno preciso');
    const N = $('gStr').value === 'nessuno'; m('gNottiF', !N); m('gCenaB', !N); $('gNottiT').textContent = quali(F.notti);
    $('gNotti').innerHTML = GG.map((g, i) => { const si = F.notti.includes(i + 1); return `<button type="button" class="${si ? 'all-squadra' : ''}" aria-pressed="${si}" onclick="AllUI.notte(${i + 1})">${si ? '✓ ' : ''}${g}</button>`; }).join('');
    disegnaGente();
    const s = bozza(); if (!s.dal || !s.struttura_uid || !s.persone.length || (s.al && s.al <= s.dal)) { $('gConto').innerHTML = ''; return; }
    const t = All.totali(s, { tipo: H ? 'Hotel' : 'Casa' }, oggi());
    $('gConto').innerHTML = `<div><span>Fino a oggi</span><strong>${formatEuroIT(t.finora)}</strong></div><div><span>Al giorno</span><strong>${formatEuroIT(t.alGiorno)}</strong></div><div><span>Totale previsto</span><strong>${t.previsto == null ? 'manca la partenza' : formatEuroIT(t.previsto)}</strong></div>`;
  }
  function disegnaGente() {
    const dentro = new Set(F.persone.map(p => Acq.chiave(p.nome))), c = $('gCant').value, d = $('gDal').value || oggi(), qq = squadre().filter(q => q.cantiere === c && (!q.al || q.al >= d)), prima = new Set(qq.flatMap(q => q.persone.map(p => Acq.chiave(p.nome))));
    const gg = (DB_DATA.dipendenti || []).filter(x => /^attivo$/i.test(x.stato || '') && !/^admin$/i.test(x.ruolo || '') && !dentro.has(Acq.chiave(x.nome))).sort((a, b) => prima.has(Acq.chiave(b.nome)) - prima.has(Acq.chiave(a.nome)) || a.nome.localeCompare(b.nome));
    $('gGente').innerHTML = gg.map(x => { const q = prima.has(Acq.chiave(x.nome)); return `<button type="button" class="${q ? 'all-squadra' : ''}" data-nome="${attr(x.nome)}" onclick="AllUI.aggiungi(this.dataset.nome)">+ ${attr(x.nome)}${q ? '<small>in squadra</small>' : ''}</button>`; }).join('');
  }
  function disegna() {
    $('gPers').innerHTML = F.persone.length ? `<div class="table-wrap"><table class="acq-righe"><thead><tr><th>Persona</th><th>Arriva il</th><th>Parte il</th><th></th></tr></thead><tbody>${F.persone.map((p, i) => `<tr><td><strong>${attr(p.nome)}</strong></td><td><input type="date" aria-label="Arriva il" value="${attr(p.dal || '')}" onchange="AllUI.data(${i},'dal',this.value)"></td><td><input type="date" aria-label="Parte il" value="${attr(p.al || '')}" onchange="AllUI.data(${i},'al',this.value)">${F.parte === p.nome ? '<div style="font-size:12px;color:#92400E;margin-top:4px">Parte oggi. Se è un altro giorno, cambia la data.</div>' : ''}</td><td><button type="button" class="btn btn-outline btn-xs" onclick="AllUI.togli(${i})">Togli</button></td></tr>`).join('')}</tbody></table></div><div class="acq-aiuto">Lascia vuote le date se la persona resta per tutto il periodo. Il giorno della partenza non si paga: né la notte né la cena.</div>` : '';
  }
  const tocca = () => { F.sporco = true; disegna(); cambia(); };
  function togli(i) {
    const p = F.persone[i], era = F.x.versione && F.x.persone.some(x => x.nome === p.nome) && Sq.periodo(F.x, p).dal < oggi();
    // Chi ha già dormito lì resta scritto con la data di partenza: le notti passate si pagano.
    if (era && !p.al) { p.al = oggi(); F.parte = p.nome; }
    else if (era && !confirm(`Togliere ${p.nome} del tutto, anche dalle notti passate?`)) return;
    else F.persone.splice(i, 1);
    tocca();
  }
  function leggiSoggiorno() {
    const no = t => { errore(t); return null; }, s = bozza(), H = hotel(), R = s.cena === 'Ristorante', v = id => $(id).value.trim(); let nuovo = null;
    if (!s.cantiere) return no('Scegli il cantiere.');
    if (!s.dal) return no('Scrivi la data di arrivo.');
    if (s.al && s.al <= s.dal) return no('La partenza deve essere dopo l\'arrivo.');
    const N = v('gStr') === 'nessuno'; if (!s.struttura_uid && !N) return no('Scegli dove dormono.');
    if (!N && !F.notti) return no('Scegli almeno una notte della settimana.');
    if (s.struttura_uid === 'nuovo') {
      nuovo = { uid: crypto.randomUUID(), versione: 0, tipo: 'Hotel', nome: v('gnNome'), indirizzo: v('gnInd'), maps: v('gnMaps'), telefono: v('gnTel'), prezzo: s.prezzo, prezzo_per: s.prezzo_per, termine: s.termine === 'Giorno preciso' ? 'Ogni mese' : s.termine, metodo: 'Bonifico', attiva: true };
      if (nuovo.nome.length < 2 || nuovo.indirizzo.length < 4) return no('Scrivi nome e indirizzo del nuovo hotel.');
      if (nuovo.maps && !/^https:\/\/\S+$/.test(nuovo.maps)) return no('Il link di Google Maps deve iniziare con https://');
      if (doppia(nuovo)) return no('Questo hotel è già registrato: sceglilo dall\'elenco.');
      s.struttura_uid = nuovo.uid;
    }
    if (H && (Number.isNaN(Acq.num(v('gPrezzo'))) || (s.prezzo != null && s.prezzo <= 0))) return no('Prezzo dell\'hotel non valido.');
    if (H && s.prezzo_per === 'Camera' && !(Number.isInteger(s.camere) && s.camere > 0)) return no('Scrivi il numero di camere.');
    if (!H && !N && s.cena === 'Inclusa') return no('In casa la cena non è inclusa: scegli il ristorante o «Non prevista».');
    if (R && !s.ristorante_uid) return no('Scegli il ristorante.');
    if (R && (Number.isNaN(Acq.num(v('gCenaP'))) || (s.cena_prezzo != null && s.cena_prezzo <= 0))) return no('Prezzo della cena non valido.');
    for (const [t, d] of [[s.termine, s.termine_data], [s.cena_termine, s.cena_termine_data]]) {
      if (t === 'Alla partenza' && !s.al) return no('Per pagare alla partenza serve la data di partenza.');
      if (t === 'Giorno preciso' && !d) return no('Scrivi il giorno del pagamento.');
    }
    if (!s.persone.length) return no('Scegli almeno una persona.');
    const male = s.persone.find(p => { const x = Sq.periodo(s, p); return (x.al && x.al <= x.dal) || (p.dal && p.dal < s.dal) || (s.al && p.al > s.al); }); if (male) return no(`Controlla le date di ${male.nome}.`);
    const casa = !H && !N && st(s.struttura_uid), posti = casa && casa.posti ? soggiorni().filter(x => x.uid !== s.uid && x.struttura_uid === casa.uid).reduce((t, x) => t + All.ospiti(x, s.dal).length, 0) + All.ospiti(s, s.dal).length : 0;
    const av = All.avvisi(s, N ? null : { tipo: H ? 'Hotel' : 'Casa' }, squadre(), soggiorni(), oggi()); if (posti > casa?.posti) av.push(`La casa ha ${casa.posti} posti letto, le persone sono ${posti}`);
    if (av.length && !confirm('Attenzione:\n\n• ' + av.join('\n• ') + '\n\nSalvare lo stesso?')) return null;
    if (nuovo) K.accoda('struttura', nuovo);
    vista = s.dal > oggi() ? 'prossimi' : s.al && s.al <= oggi() ? 'finiti' : 'corso'; return s;
  }
  function daSquadra(uid) { soggiorno(null, dati(uid)); }
  // Un solo tocco: per quel periodo la squadra non ha bisogno di dormire fuori.
  function aCasa(uid) {
    const d = dati(uid); if (!confirm(`${d.cantiere}: ${d.persone.map(p => p.nome).join(', ')}\n\nTornano a casa ogni sera?`)) return;
    K.accoda('soggiorno', { uid: crypto.randomUUID(), versione: 0, struttura_uid: '', cena: 'No', ...d });
  }
  function dati(uid) {
    const x = All.scoperti(squadre(), soggiorni(), oggi()).find(x => x.squadra.uid === uid), q = x.squadra, dal = x.persone.map(p => p.da).sort()[0];
    return { cantiere: q.cantiere, dal, al: q.al || '', persone: x.persone.map(p => { const y = Sq.periodo(q, q.persone.find(z => z.nome === p.nome)); return { nome: p.nome, dal: p.da > dal ? p.da : '', al: y.al && y.al !== q.al ? y.al : '' }; }) };
  }
  function copia(uid) {
    const { uid: _u, versione, _attesa, _errore, creato_da, aggiornato_da, persone, dal, al, ...s } = soggiorni().find(x => x.uid === uid);
    if (!al) return showAlert('allAlert', 'Prima apri l\'alloggio e scrivi la data di partenza: le nuove condizioni partono da quel giorno.', 'alert-warn');
    soggiorno(null, { ...s, dal: al, al: '', persone: persone.filter(p => !p.al).map(p => ({ nome: p.nome })) });
  }
  function elimina(uid) {
    if (!confirm('Eliminare questo alloggio? Se le persone sono partite, scrivi invece la data di partenza: così le notti passate restano nei conti.')) return;
    const d = senzaExtra(soggiorni().find(x => x.uid === uid)); K.chiudi(); K.accoda('soggiorno', { ...d, annullata: true });
  }
  return { render, struttura, soggiorno, scelta: sceltaStr, cambia, togli, daSquadra, aCasa, copia, elimina, strutture, soggiorni, vista(v) { vista = v; render(); },
    notte(n) { F.notti = F.notti.includes(n) ? F.notti.replace(n, '') : [...F.notti, n].sort().join(''); F.sporco = true; cambia(); },
    aggiungi(nome) { F.persone.push({ nome, dal: '', al: '' }); tocca(); }, data(i, k, v) { F.persone[i][k] = v; F.sporco = true; cambia(); } };
})();
