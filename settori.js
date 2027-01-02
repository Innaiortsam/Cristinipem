// Menu a schede, Dashboard di ogni settore, «Chi è dove», «Veicoli e cantieri» e stampa per settore.
const Casa = ((A, Q, O, R) => ({
  // Ultimo giorno di lavoro prima di oggi: niente sabato, domenica e festivi.
  ultimoLavorativo(oggi, festivo = () => false) { let d = A.piuGiorni(oggi, -1); for (let i = 0; i < 15 && ([0, 6].includes(new Date(d + 'T00:00:00Z').getUTCDay()) || festivo(d)); i++) d = A.piuGiorni(d, -1); return d; },
  // Operai attivi che in quel giorno non hanno un rapporto e non sono in ferie, malattia o riposo.
  senzaRapporto({ dipendenti, rapporti, assenze = [], giorno }) {
    const n = Q.nome, ci = new Set(rapporti.filter(r => r.data === giorno).map(r => n(r.dipendente))), via = new Set(assenze.filter(a => /approvat/i.test(a.stato || '') && a.inizio <= giorno && (a.fine || a.inizio) >= giorno).map(a => n(a.dipendente)));
    return dipendenti.filter(d => /^attivo$/i.test(d.stato || '') && !/^(admin|ufficio)$/i.test(d.ruolo || '') && !(d.dataAssunzione && d.dataAssunzione > giorno) && !ci.has(n(d.nome)) && !via.has(n(d.nome))).map(d => d.nome).sort();
  },
  // Un giorno, un cantiere per riga: chi era previsto nelle squadre e chi ha scritto il rapporto.
  chiDove({ squadre, rapporti, giorno }) {
    const m = {}, x = (c, p) => { const k = A.chiave(c), q = (m[k] ||= { cantiere: c, persone: new Map() }).persone; if (!q.has(Q.nome(p))) q.set(Q.nome(p), { nome: p, settore: '', orario: '', previsto: false, rapporto: false }); return q.get(Q.nome(p)); };
    squadre.filter(s => Q.attiva(s, giorno)).forEach(s => Q.presenti(s, giorno).forEach(p => { const r = x(s.cantiere, p.nome); r.previsto = true; r.settore ||= p.settore || ''; if (s.ora_dal) r.orario = `${s.ora_dal}-${s.ora_al}`; }));
    rapporti.filter(r => r.data === giorno && r.presenza === 'Presente' && r.cantiere).forEach(r => { const p = x(r.cantiere, r.dipendente); p.rapporto = true; p.settore = r.settore || p.settore; p.orario = [r.inizio, r.fine].filter(Boolean).join('-') || p.orario; });
    return Object.values(m).map(c => ({ cantiere: c.cantiere, persone: [...c.persone.values()].sort((a, b) => a.nome.localeCompare(b.nome)) })).sort((a, b) => a.cantiere.localeCompare(b.cantiere));
  },
  // Dove è andato ogni veicolo: dalle squadre, più i giorni scritti nei rapporti che nessuna squadra spiega.
  veicoli({ squadre, rapporti, spese = [], dal, al }) {
    const dentro = (a, b) => a <= al && (b || '9999') >= dal, righe = squadre.filter(s => s.veicolo && dentro(s.dal, s.al)).map(s => ({ veicolo: s.veicolo, cantiere: s.cantiere, dal: s.dal, al: s.al || '', guida: (s.persone.find(p => p.guida) || {}).nome || '', persone: s.persone.length, carta: s.carta || '', telepass: s.telepass || '', visita: s.ora_dal ? `${s.ora_dal}-${s.ora_al}` : '', fonte: 'Squadra' }));
    const k = (v, c) => A.chiave(v) + '|' + A.chiave(c), altri = {};
    rapporti.filter(r => r.veicolo && r.veicolo !== 'Nessuno' && r.cantiere && r.data >= dal && r.data <= al && !righe.some(x => x.fonte === 'Squadra' && k(x.veicolo, x.cantiere) === k(r.veicolo, r.cantiere) && x.dal <= r.data && (!x.al || x.al >= r.data))).forEach(r => {
      const o = altri[k(r.veicolo, r.cantiere)] ||= { veicolo: r.veicolo, cantiere: r.cantiere, giorni: new Set(), nomi: new Set() }; o.giorni.add(r.data); o.nomi.add(r.dipendente); });
    Object.values(altri).forEach(o => { const g = [...o.giorni].sort(); righe.push({ veicolo: o.veicolo, cantiere: o.cantiere, dal: g[0], al: g.at(-1), giorni: g.length, guida: '', persone: o.nomi.size, nomi: [...o.nomi].sort(), carta: '', telepass: '', visita: '', fonte: 'Rapporti' }); });
    const pagate = spese.filter(s => s.veicolo && s.importo != null && s.data >= dal && s.data <= al);
    righe.forEach(r => { r.spese = A.cent(pagate.filter(s => k(s.veicolo, s.cantiere) === k(r.veicolo, r.cantiere) && s.data >= r.dal && (!r.al || s.data <= r.al)).reduce((t, s) => t + Number(s.importo), 0)); });
    return righe.sort((a, b) => a.veicolo.localeCompare(b.veicolo) || b.dal.localeCompare(a.dal));
  },
  // Stampa per la cartella del cantiere: un blocco per settore, e chi ha fatto lo stesso lavoro nello stesso giorno sta su una riga sola.
  perSettore(righe) {
    const m = new Map();
    righe.forEach(r => { const s = (r.settore || '').trim() || 'Senza settore', k = A.chiave(s); if (!m.has(k)) m.set(k, { settore: s, ore: 0, righe: new Map(), persone: new Set() }); const g = m.get(k), t = (r.descrizione || '').replace(/\s+/g, ' ').trim(), kk = [r.data, A.chiave(r.cantiere), A.chiave(t)].join('|');
      if (!g.righe.has(kk)) g.righe.set(kk, { data: r.data, cantiere: r.cantiere, descrizione: t, chi: new Map(), ore: 0 }); const x = g.righe.get(kk); x.chi.set(r.dipendente, (x.chi.get(r.dipendente) || 0) + r.ore); x.ore += r.ore; g.ore += r.ore; g.persone.add(r.dipendente); });
    return [...m.values()].map(g => ({ settore: g.settore, ore: A.cent(g.ore), persone: g.persone.size, righe: [...g.righe.values()].map(x => { const oo = [...x.chi.values()], pari = oo.every(o => Math.abs(o - oo[0]) < 0.005); return { ...x, ore: A.cent(x.ore), chi: [...x.chi].sort((a, b) => a[0].localeCompare(b[0])).map(([nome, ore]) => ({ nome, ore: A.cent(ore) })), pari }; }).sort((a, b) => a.data.localeCompare(b.data)) })).sort((a, b) => b.ore - a.ore);
  },
  // I cantieri di una settimana: ore di ogni giorno, chi ha lavorato e le ore che le squadre potevano dare.
  settimana({ lun, rapporti, quote, squadre, assenze = [], escludi = () => false }) {
    const gg = O.settimana(lun), m = {}, riga = c => m[c] ||= { cantiere: c, giorni: Object.fromEntries(gg.map(g => [g, 0])), persone: new Set(), ore: 0 };
    rapporti.filter(r => r.cantiere && gg.includes(r.data) && !escludi(r.cantiere)).forEach(r => { const o = (quote.get(r) || {}).ore || 0; if (!o) return; const x = riga(r.cantiere); x.giorni[r.data] += o; x.ore += o; x.persone.add(r.dipendente); });
    squadre.filter(s => !s.annullata && s.dal <= gg[6] && (!s.al || s.al >= gg[0]) && !escludi(s.cantiere)).forEach(s => riga(s.cantiere));
    return Object.values(m).map(x => ({ ...x, ore: A.cent(x.ore), giorni: gg.map(g => ({ data: g, ore: A.cent(x.giorni[g]) })), persone: [...x.persone].sort(), squadra: O.disponibili(x.cantiere, lun, squadre, assenze) })).filter(x => x.ore || x.squadra.ore).sort((a, b) => b.ore - a.ore || b.squadra.ore - a.squadra.ore);
  },
  // Il traguardo di un computo. Ritmo: le ore degli ultimi 14 giorni divise per i giorni feriali. «x» è una riga di Cmp.situazione.
  traguardo({ x, lavoro, oggi, consegna = '', feriale = R.feriale }) {
    const c = x.c, mie = lavoro.filter(l => l.uid === c.uid && l.data <= oggi), ultimo = mie.reduce((m, l) => l.data > m ? l.data : m, ''), da = A.piuGiorni(oggi, -13), gg = Array.from({ length: 14 }, (_, i) => A.piuGiorni(da, i)).filter(feriale).length, recenti = mie.filter(l => l.data >= da).reduce((t, l) => t + l.ore, 0), ritmo = gg && recenti ? A.cent(recenti / gg) : 0;
    const av = x.finito ? 100 : c.avanzamento == null || c.avanzamento === '' ? null : Number(c.avanzamento), manca = x.finito ? 0 : x.fine == null ? null : A.cent(Math.max(0, x.fine - x.usate));
    const fra = ore => { if (!ritmo || ore == null || ore < 0) return ''; let n = Math.ceil(ore / ritmo - 1e-9), d = oggi; if (n > 260) return ''; while (n > 0) { d = A.piuGiorni(d, 1); if (feriale(d)) n--; } return d; };
    const t = { x, av, manca, ritmo, ultimo, fine: x.finito ? c.finito_il : fra(manca), limite: x.finito ? '' : fra(x.restano), ore: x.ore, euro: x.euro, avvisi: [] }, w = (l, s) => t.avvisi.push({ l, s }), n = v => Math.abs(v).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' h', iniziato = x.usate > 0 || av > 0;
    if (x.finito) w(x.ore < 0 ? 'err' : 'ok', x.ore < 0 ? `Finito con ${n(x.ore)} in più` : x.ore ? `Finito con ${n(x.ore)} di anticipo` : 'Finito nelle ore previste');
    else if (!iniziato) w('no', 'Da iniziare');
    else {
      if (x.restano < 0) w('err', `Ore superate di ${n(x.restano)}`); else if (x.ore != null && x.ore < 0) w('err', `Le ore non bastano: ne serviranno circa ${n(x.ore)} in più`);
      else if (x.ore == null) w(x.uso >= 80 ? 'err' : 'warn', `Scrivi quanto lavoro è fatto: usato il ${x.uso}% delle ore`);
      else if (x.ore < x.previste * 0.1) w('warn', `Margine stretto: avanzano solo ${n(x.ore)}`); else w('ok', `In anticipo di ${n(x.ore)}`);
      if (consegna && t.fine && t.fine > consegna) w('err', 'A questo ritmo finisce dopo la consegna del cantiere');
      if (ultimo && ultimo < da) w('warn', 'Nessuna ora negli ultimi 14 giorni');
      if (x.ore != null && c.avanzamento_il && c.avanzamento_il < A.piuGiorni(oggi, -7) && ultimo > c.avanzamento_il) w('warn', 'Avanzamento vecchio: la previsione può cambiare');
    }
    t.livello = ['err', 'warn', 'ok', 'no'].find(l => t.avvisi.some(a => a.l === l)); return t;
  },
  // Quanto resta all'azienda se per finire bastano ancora «ore» ore di lavoro.
  seBastano: (x, ore) => ({ ore: A.cent(x.previste - x.usate - ore), euro: x.costoOra == null ? null : A.cent((x.previste - x.usate - ore) * x.costoOra) }),
  // Gruppi di menu che questa persona può davvero aprire.
  gruppi: (menu, ok) => (menu || []).map(([icona, nome, pagine]) => ({ icona, nome, pagine: pagine.filter(ok) })).filter(g => g.pagine.length)
}))(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./squadre.js'), require('./ore.js'), globalThis.Regole] : [Acq, Sq, Ore, Regole]));
if (typeof module !== 'undefined') module.exports = Casa;
else {
  /* ---------- menu: un tasto per gruppo, le pagine diventano schede ---------- */
  window.MenuUI = (() => {
    const $ = id => document.getElementById(id), ultima = {}; let firma = '', gg = [];
    const ok = p => { const b = $('nav-' + p); return b && (!b.dataset.permesso || puo(b.dataset.permesso)) && b.style.display !== 'none'; };
    function gruppi() {
      const p = DB_DATA.permessi || {};
      if (p.menu) return Casa.gruppi(p.menu, ok);
      // Dati salvati prima di questa versione: ogni pagina permessa da sola, fino alla prossima sincronizzazione.
      return [...document.querySelectorAll('#schede .nav-btn')].map(b => b.id.slice(4)).filter(ok).map(x => ({ icona: '', nome: $('nav-' + x).firstChild.textContent.trim(), pagine: [x] }));
    }
    const conta = b => { const c = b.querySelector('.pill-cnt'); return c && c.style.display !== 'none' ? Number(c.textContent) || 0 : 0; };
    function aggiorna() {
      if (!window.AcqUI) return;
      gg = gruppi(); const qui = gg.findIndex(g => g.pagine.includes(CURRENT_TAB));
      if (CURRENT_TAB !== 'dashboard' && qui < 0) return $('nav-dashboard').click();
      const f = JSON.stringify(gg); if (f !== firma) { firma = f; $('menuGruppi').innerHTML = gg.map((g, i) => `<button class="nav-btn nav-gruppo" onclick="MenuUI.apri(${i})">${g.icona} ${attr(g.nome)} <span class="pill-cnt" style="display:none"></span></button>`).join(''); }
      if (qui >= 0) ultima[gg[qui].nome] = CURRENT_TAB;
      const mie = qui >= 0 ? gg[qui].pagine : [];
      $('schede').hidden = mie.length < 2;
      document.querySelectorAll('#schede .nav-btn').forEach(b => { const i = mie.indexOf(b.id.slice(4)); b.hidden = i < 0; b.style.order = i; });
      document.querySelectorAll('.nav-gruppo').forEach((b, i) => b.classList.toggle('active', i === qui)); numeri();
    }
    // I numeri rossi delle schede si sommano sul menu.
    function numeri() { document.querySelectorAll('.nav-gruppo').forEach((b, i) => { const n = (gg[i]?.pagine || []).reduce((t, p) => t + conta($('nav-' + p)), 0), c = b.querySelector('.pill-cnt'); if (c.textContent !== String(n)) c.textContent = n; c.style.display = n ? '' : 'none'; }); }
    new MutationObserver(numeri).observe($('schede'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    return { aggiorna, pagine: () => gg.flatMap(g => g.pagine), apri(i) { const g = gg[i]; $('nav-' + (g.pagine.includes(ultima[g.nome]) ? ultima[g.nome] : g.pagine[0])).click(); } };
  })();

  /* ---------- Dashboard di ogni settore e pagine nuove ---------- */
  window.CasaUI = (() => {
    const K = AcqUI.kit, $ = id => document.getElementById(id), { oggi } = K, D = () => K.dati(), E = n => formatEuroIT(n), picc = t => t ? `<div style="font-size:12px;color:var(--muted)">${t}</div>` : '', h = n => Math.round(n).toLocaleString('it-IT') + ' h', fra = (n, uno, piu) => `${n} ${n === 1 ? uno : piu}`, elenco = (l, n = 4) => l.slice(0, n).join(', ') + (l.length > n ? ` e altri ${l.length - n}` : '');
    const chi = () => { const p = DB_DATA.permessi || {}; return p.admin || p.totale ? 'Direzione' : p.sottoSettore || ''; };
    let azioni = [], aperti = new Set();
    const apri = p => $('nav-' + p).click();
    // Un gruppo di cose da fare: le prime tre si vedono subito, le altre con un tasto.
    const voce = (icona, titolo, col, l) => ({ icona, titolo, col, l });
    const mancaSquadra = () => { const ss = SqUI.tutte(), o = oggi(), da = Acq.piuGiorni(o, -14), vivi = new Set(DB_DATA.rapporti.filter(r => r.data >= da && r.cantiere && Regole.ore(r) > 0).map(r => r.cantiere)); return [...vivi].filter(c => Bil.dove(c) !== Bil.UFFICIO && !Pia.manutenzione(c) && !ss.some(s => s.cantiere === c && (!s.al || s.al >= o))).sort(); };
    const assenze = () => voce('🏖️', 'Assenze da approvare', 'warn', (DB_DATA.assenze || []).filter(a => a.stato === 'In Attesa').map(a => ({ t: a.dipendente, n: `${a.tipo} dal ${formatDateIT(a.inizio)} al ${formatDateIT(a.fine)}`, b: 'Rispondi', f: () => apri('assenze') })));
    const orePerse = () => voce('⏱️', 'Cantieri da controllare', 'err', OreUI.tutti().filter(x => x.avvisi.length).sort((a, b) => b.avvisi.some(z => z[0] === 'b-err') - a.avvisi.some(z => z[0] === 'b-err')).map(x => ({ t: x.cantiere, n: x.avvisi.map(a => a[1]).join(' · '), b: 'Apri', f: () => OreUI.vai(x.cantiere) })));
    const ordini = () => K.ordini().filter(o => o.stato !== 'Annullato'), forn = o => K.nomeForn(o.fornitore_uid);

    const SETTORI = {
      'Sviluppo'() {
        const o = oggi(), ss = SqUI.tutte(), via = ss.filter(s => Sq.attiva(s, o)), pp = new Set(via.flatMap(s => Sq.presenti(s, o).map(p => Sq.nome(p.nome)))), cons = ordini().filter(x => x.stato !== 'Consegnato' && (x.stato !== 'Ordinato' || x.consegna_prevista)), sette = Acq.piuGiorni(o, 7);
        const vive = ss.filter(s => !s.al || s.al >= o).map(s => ({ s, m: Pia.preparare(s, D().soggiorni || [], o).map(x => x[0]) })), manca = vive.map(x => ({ ...x, m: x.m.filter(t => !/oglio/.test(t)) })).filter(x => x.m.length), fogli = vive.filter(x => !x.s.ora_dal && Sq.daStampare(x.s, o));
        return { numeri: [['Persone in cantiere oggi', pp.size, fra(via.length, 'squadra fuori', 'squadre fuori')], ['Squadre da completare', manca.length, 'veicolo, carta, telepass o alloggio', manca.length ? 'warn' : 'ok'], ['Consegne entro 7 giorni', cons.filter(x => x.consegna_prevista && x.consegna_prevista <= sette).length, fra(cons.filter(x => Acq.inRitardo(x, o)).length, 'in ritardo', 'in ritardo')]],
          fare: [voce('🚐', 'Squadre da completare', 'warn', manca.map(({ s, m }) => ({ t: s.cantiere, n: `dal ${formatDateIT(s.dal)} · ${m.join(' · ')}`, b: 'Completa', f: () => { apri('squadre'); SqUI.squadra(s.uid); } }))),
            voce('🖨️', 'Fogli da stampare', 'warn', fogli.map(({ s }) => ({ t: s.cantiere, n: `${fra(s.persone.length, 'persona', 'persone')}, dal ${formatDateIT(s.dal)}`, b: 'Stampa', f: () => SqUI.stampa(s.uid) }))),
            voce('🚚', 'Consegne da seguire', 'cyan', cons.filter(x => Acq.daVedere(x, 'consegne', o)).map(x => ({ t: x.oggetto, n: `${forn(x)} · ${x.consegna_prevista ? (Acq.inRitardo(x, o) ? 'in ritardo, era per il ' : 'prevista il ') + formatDateIT(x.consegna_prevista) : 'chiedere la data di consegna'}${x.cantiere ? ' · ' + x.cantiere : ''}`, b: 'Registra arrivo', f: () => { apri('ordini'); AcqUI.arrivo(x.uid); } }))), assenze()] };
      },
      'Area Tecnica'() {
        const g = oggi(), oo = OffUI.offerte(), ss = SalUI.tutti(), cc = CmpUI.computi(), conto = o => Off.conto(o, Number(o.netto || o.prezzo_chiesto || o.originale)), senza = oo.filter(o => o.stato !== 'Accettata' && !conto(o).pronto), att = ss.filter(s => s.stato !== 'Approvato');
        const daChiedere = [...new Set(oo.filter(o => o.stato === 'Accettata').map(o => o.cantiere))].map(c => { const fatto = Acq.cent(cc.filter(x => x.offerta_uid && x.cantiere === c).reduce((t, x) => t + OffUI.fatto(x).euro, 0)), gia = Acq.cent(ss.filter(s => s.cantiere === c).reduce((t, s) => t + Number(s.importo), 0)); return { c, resta: Acq.cent(fatto - gia) }; }).filter(x => x.resta > 1);
        const ex = cc.filter(c => c.extra && ['Da chiedere', 'Chiesto alla commessa'].includes(c.extra_stato)), prop = OffUI.daValutare(), ch = Sal.chiusura(D().impostazioni?.sal_periodi, g);
        return { numeri: [['Lavoro fatto da chiedere', E(daChiedere.reduce((t, x) => t + x.resta, 0)), fra(daChiedere.length, 'cantiere', 'cantieri'), daChiedere.length ? 'warn' : 'ok'], ['Attende il cliente', E(att.reduce((t, s) => t + Number(s.importo), 0)), fra(att.length, 'SAL senza risposta', 'SAL senza risposta')], ['Computi senza costi', senza.length, senza.length ? 'l\'utile non si vede ancora' : 'tutti completi', senza.length ? 'warn' : 'ok']],
          fare: [voce('📅', ch?.avvisa ? `SAL da preparare · il periodo chiude ${ch.giorni ? 'il ' + formatDateIT(ch.data) : 'oggi'}` : 'SAL da preparare', 'warn', daChiedere.map(x => ({ t: x.c, n: `${E(x.resta)} di lavoro fatto non ancora chiesto`, b: 'Prepara', f: () => { apri('sal'); SalUI.nuovo(x.c); } }))),
            voce('🔁', 'Materiali alternativi proposti dal Commerciale', 'cyan', prop.map(({ c, p }) => ({ t: p.prodotto, n: `${c.cantiere} · al posto di: ${c.titolo} · risparmio ${E(Off.risparmio(c, p))}`, b: 'Valuta', f: () => { apri('offerte'); OffUI.valuta(c.uid, p.id); } }))),
            voce('📐', 'Computi da completare', 'warn', [...senza.map(o => ({ t: o.cantiere, n: 'mancano i costi previsti', b: 'Scrivi i costi', f: () => { apri('offerte'); OffUI.costi(o.uid); } })), ...oo.filter(o => o.stato === 'Da rivedere').map(o => ({ t: o.cantiere, n: 'la Direzione chiede una revisione: ' + ((o.decisioni || []).at(-1)?.motivo || ''), b: 'Apri', f: () => { apri('offerte'); OffUI.apri(o.uid); } }))]),
            voce('📨', 'Risposte del cliente da registrare', 'cyan', att.map(s => ({ t: s.cantiere, n: `SAL${s.numero ? ' n. ' + s.numero : ''} di ${E(s.importo)}, chiesto il ${formatDateIT(s.richiesto_il)}`, b: 'Registra', f: () => { apri('sal'); SalUI.esito(s.uid); } }))),
            voce('📄', 'BEF mancanti', 'cyan', ss.filter(s => s.stato === 'Approvato' && !s.saldato && !/^BEF/.test(s.bef_stato || '')).map(s => ({ t: s.cantiere, n: `SAL${s.numero ? ' n. ' + s.numero : ''}: ${s.bef_stato || 'nessun documento'}`, b: 'Aggiorna', f: () => { apri('sal'); SalUI.esito(s.uid); } }))),
            voce('➕', 'Lavori extra da confermare', 'warn', ex.map(c => ({ t: c.descrizione, n: `${c.cantiere} · ${c.extra_stato.toLowerCase()}`, b: 'Apri', f: () => ExtUI.apri(c.uid) })))] };
      },
      'Commerciale'() {
        const g = oggi(), mm = (DB_DATA.materiali || []).filter(m => m.stato === 'In Attesa'), pr = AcqUI.preventivi().filter(p => p.stato === 'Richiesto'), oo = ordini(), rit = oo.filter(o => Acq.inRitardo(o, g)), nuovi = OffUI.nuovi();
        return { numeri: [['Richieste dai cantieri', mm.length, 'aspettano una risposta', mm.length ? 'warn' : 'ok'], ['Preventivi senza risposta', pr.length, 'chiesti ai fornitori'], ['Ordini in arrivo', oo.filter(o => o.stato !== 'Consegnato').length, fra(rit.length, 'in ritardo', 'in ritardo'), rit.length ? 'warn' : '']],
          fare: [voce('🛒', 'Richieste di materiale', 'warn', mm.sort((a, b) => /urg/i.test(b.urgenza) - /urg/i.test(a.urgenza)).map(m => ({ t: m.cantiere, n: `${m.urgenza}${m.dataNecessaria ? ' · serve il ' + formatDateIT(m.dataNecessaria) : ''} · ${m.materiali.replace(/\n/g, ', ').slice(0, 90)}`, b: 'Apri', f: () => apri('materiali') }))),
            voce('📐', 'Computi nuovi da guardare', 'cyan', nuovi.map(o => ({ t: o.cantiere, n: `${o.titolo ? o.titolo + ' · ' : ''}scrivi dove sono i materiali e proponi alternative`, b: 'Apri', f: () => { apri('offerte'); OffUI.apri(o.uid); } }))),
            voce('📦', 'Ordini in ritardo', 'err', rit.map(o => ({ t: o.oggetto, n: `${forn(o)} · era previsto il ${formatDateIT(o.consegna_prevista)}`, b: 'Apri', f: () => { apri('ordini'); AcqUI.ordine(o.uid); } }))),
            voce('🧾', 'Ordini da passare allo Sviluppo', 'warn', oo.filter(o => o.stato === 'Ordinato').map(o => ({ t: o.oggetto, n: forn(o), b: 'Apri', f: () => { apri('ordini'); AcqUI.ordine(o.uid); } }))),
            voce('📑', 'Preventivi senza risposta', 'cyan', pr.map(p => ({ t: p.oggetto, n: `${K.nomeForn(p.fornitore_uid)} · chiesto il ${formatDateIT(p.data)}`, b: 'Apri', f: () => { apri('preventivi'); AcqUI.preventivo(p.uid); } }))),
            voce('✅', 'Materiale arrivato', 'ok', oo.filter(o => Acq.nonVisti(o).length).map(o => ({ t: o.oggetto, n: forn(o), b: 'Guarda', f: () => apri('ordini') })))] };
      },
      'Amministrazione Finanziaria'() {
        const g = oggi(), ag = SpeUI.agenda(), ved = ag.filter(Spe.daVedere), ss = SalUI.tutti(), st = s => Bil.stato(s, g), fat = ss.filter(s => st(s) === 'Da fatturare'), scad = ss.filter(s => st(s) === 'Scaduto'), inc = Acq.cent(ss.filter(s => s.stato === 'Approvato').reduce((t, s) => t + Bil.conti(s).daIncassare, 0)), som = l => l.reduce((t, x) => t + Number(x.importo || 0), 0);
        const senzaT = (DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^admin$/i.test(d.ruolo || '') && !(Number(d.tariffaOrdinaria) > 0)), senzaC = SpeUI.spese().filter(Spe.senzaCantiere), ord = ordini().filter(o => Acq.daVedere(o, 'pagamenti', g));
        const all = ved.filter(v => v.tipo === 'alloggio'), altre = ved.filter(v => v.tipo === 'spesa');
        return { numeri: [['Da pagare entro 5 giorni', E(som(ved)), fra(ved.filter(v => v.tra < 0).length, 'già scaduta', 'già scadute'), ved.length ? 'warn' : 'ok'], ['SAL da fatturare', E(som(fat)), fra(fat.length, 'SAL', 'SAL'), fat.length ? 'warn' : ''], ['Da incassare', E(inc), fra(scad.length, 'SAL scaduto', 'SAL scaduti'), scad.length ? 'warn' : '']],
          fare: [voce('📅', 'Scadenze', 'err', altre.map(v => ({ t: `${v.cosa}${v.chi ? ' · ' + v.chi : ''}`, n: `${v.tra < 0 ? 'scaduta il' : 'scade il'} ${formatDateIT(v.scadenza)} · ${v.importo == null ? 'importo da inserire' : E(v.importo)}`, b: 'Apri', f: () => { apri('spese'); SpeUI.spesa(v.uid); } }))),
            voce('🏨', 'Conti di alloggi e noleggi senza fattura', 'warn', all.map(v => ({ t: v.chi || v.cosa, n: `${v.cantiere} · scade il ${formatDateIT(v.scadenza)} · ${v.importo == null ? 'prezzo da scrivere' : E(v.importo)}`, b: 'Apri', f: () => { SpeUI.vista('scadenze'); apri('spese'); } }))),
            voce('💶', 'SAL da fatturare', 'warn', fat.map(s => ({ t: s.cantiere, n: `SAL${s.numero ? ' n. ' + s.numero : ''} · ${E(s.importo)} · ${s.bef_stato || ''}`, b: 'Fattura', f: () => { apri('sal'); SalUI.incasso(s.uid); } }))),
            voce('⏰', 'Incassi scaduti', 'err', scad.map(s => ({ t: s.cantiere, n: `Fatt. ${s.fattura_numero || '-'} · mancano ${E(Bil.conti(s).daIncassare)} · scadeva il ${formatDateIT(s.scadenza)}`, b: 'Registra', f: () => { apri('sal'); SalUI.incasso(s.uid); } }))),
            voce('🧾', 'Ordini da pagare', 'warn', ord.map(o => ({ t: o.oggetto, n: forn(o), b: 'Apri', f: () => { apri('ordini'); AcqUI.pagamento(o.uid); } }))),
            voce('🚗', 'Spese dei veicoli senza cantiere', 'cyan', senzaC.map(s => ({ t: s.categoria, n: `${formatDateIT(s.data)} · ${[s.veicolo, s.importo != null && E(s.importo)].filter(Boolean).join(' · ')}`, b: 'Scegli', f: () => { apri('spese'); SpeUI.spesa(s.uid); } }))),
            voce('👤', 'Dipendenti senza tariffa', 'warn', senzaT.map(d => ({ t: d.nome, n: 'scrivi la tariffa per calcolare le ore', b: 'Completa', f: () => { apri('dipendenti'); caricaDipendentePerModifica(d.id, d.nome); } }))), assenze()] };
      },
      'Produzione'() {
        const g = oggi(), lun = Acq.piuGiorni(g, -((new Date(g + 'T00:00:00Z').getUTCDay() + 6) % 7)), dove = Casa.chiDove({ squadre: SqUI.tutte(), rapporti: DB_DATA.rapporti, giorno: g }).filter(c => Bil.dove(c.cantiere) !== Bil.UFFICIO), ieri = Casa.ultimoLavorativo(g, Regole.festivo), senza = Casa.senzaRapporto({ dipendenti: DB_DATA.dipendenti || [], rapporti: DB_DATA.rapporti, assenze: DB_DATA.assenze, giorno: ieri });
        const q = Regole.quote(DB_DATA.rapporti), sett = DB_DATA.rapporti.filter(r => r.data >= lun && r.data <= g && r.cantiere && Bil.dove(r.cantiere) !== Bil.UFFICIO).reduce((t, r) => t + (q.get(r)?.ore || 0), 0), tt = OreUI.tutti(), fermo = Acq.piuGiorni(g, -7);
        const vecchi = tt.filter(x => x.piano && (!x.piano.avanzamento_il || x.piano.avanzamento_il < fermo) && DB_DATA.rapporti.some(r => r.cantiere === x.cantiere && r.data > (x.piano.avanzamento_il || '') && r.data >= fermo)), ch = Sal.chiusura(D().impostazioni?.sal_periodi, g);
        return { produzione: { oggi: new Set(dove.flatMap(c => c.persone.map(p => Sq.nome(p.nome)))).size, dove: dove.length, senza: senza.length, ieri }, numeri: [['Persone in cantiere oggi', new Set(dove.flatMap(c => c.persone.map(p => Sq.nome(p.nome)))).size, fra(dove.length, 'cantiere', 'cantieri')], ['Ore di questa settimana', h(sett), 'nei cantieri, fino a oggi'], ['Rapporti mancanti', senza.length, 'del ' + formatDateIT(ieri), senza.length ? 'warn' : 'ok']],
          fare: [voce('✍️', 'Rapporti mancanti del ' + formatDateIT(ieri), 'warn', senza.length ? [{ t: fra(senza.length, 'operaio', 'operai'), n: elenco(senza, 8), b: 'Guarda', f: () => { $('fGiorno').value = ieri; apri('rapporti'); setSingleDay(); } }] : []), orePerse(),
            voce('📈', 'Avanzamento da aggiornare' + (ch?.avvisa ? ` · il SAL chiude ${ch.giorni ? 'il ' + formatDateIT(ch.data) : 'oggi'}` : ''), 'warn', vecchi.map(x => ({ t: x.cantiere, n: x.piano.avanzamento_il ? 'ultimo aggiornamento il ' + formatDateIT(x.piano.avanzamento_il) : 'mai scritto', b: 'Aggiorna', f: () => OreUI.vai(x.cantiere) }))),
            voce('🔧', 'Da sistemare dopo la vistoria', 'err', CmpUI.controlli().map(x => ({ t: x.c.titolo || x.c.descrizione, n: `${x.c.cantiere} · ${x.c.vistoria_note || ''}`, b: 'Apri', f: () => OreUI.vai(x.c.cantiere) }))), assenze(),
            voce('🛒', 'Richieste di materiale', 'cyan', (DB_DATA.materiali || []).filter(m => m.stato === 'In Attesa').map(m => ({ t: m.cantiere, n: m.materiali.replace(/\n/g, ', ').slice(0, 90), b: 'Apri', f: () => apri('materiali') })))] };
      },
      'Direzione'() {
        const g = oggi(), dec = OffUI.offerte().filter(o => o.stato === 'Da decidere'), ms = mancaSquadra(), ss = SalUI.tutti(), inc = Acq.cent(ss.filter(s => s.stato === 'Approvato').reduce((t, s) => t + Bil.conti(s).daIncassare, 0)), fermi = ss.filter(s => Sal.avvisi(s, g).length);
        return { numeri: [['Computi da decidere', dec.length, 'aspettano il tuo prezzo', dec.length ? 'warn' : 'ok'], ['Cantieri senza squadra', ms.length, 'con lavoro negli ultimi 14 giorni', ms.length ? 'warn' : 'ok'], ['Da incassare', E(inc), 'SAL autorizzati, esclusa la ritenuta']],
          fare: [voce('📐', 'Prezzi da decidere', 'warn', dec.map(o => { const c = Off.conto(o, Number(o.prezzo_chiesto || o.originale)); return { t: o.cantiere, n: `${E(c.prezzo)} · ${c.pronto ? 'utile ' + Off.perc(c.perc) + (c.sotto ? ', sotto l\'obiettivo' : '') : 'mancano i costi'}`, b: 'Decidi', f: () => { apri('offerte'); OffUI.apri(o.uid); } }; })), orePerse(),
            voce('👷', 'Cantieri senza squadra', 'warn', ms.map(c => ({ t: c, n: 'nessuno è assegnato da oggi in poi', b: 'Scegli la squadra', f: () => { apri('squadre'); SqUI.squadra(null, { cantiere: c }); } }))),
            voce('🔎', 'Vistorie da fare', 'cyan', CmpUI.controlli().map(x => ({ t: x.c.titolo || x.c.descrizione, n: `${x.c.cantiere} · ${x.vistoria.toLowerCase()}`, b: 'Apri', f: () => OreUI.vai(x.c.cantiere) }))),
            voce('💶', 'SAL fermi', 'warn', fermi.map(s => ({ t: s.cantiere, n: Sal.avvisi(s, g).join(' · '), b: 'Apri', f: () => apri('sal') }))), assenze()] };
      }
    };
    const FATTO = { fornitore: 'Fornitore', preventivo: 'Preventivo', ordine: 'Ordine', ordine_stato: 'Ordine aggiornato', arrivo: 'Consegna registrata', arrivo_visto: 'Arrivo visto', consegna_data: 'Data di consegna', pagamento: 'Pagamento', spesa: 'Spesa', carta: 'Carta', squadra: 'Squadra', squadra_stampata: 'Foglio stampato', visita: 'Visita', struttura: 'Alloggio o ristorante', soggiorno: 'Soggiorno', noleggio: 'Noleggio', sal: 'SAL', sal_esito: 'Risposta del cliente', sal_rinvio: 'SAL rinviato', sal_incasso: 'Fattura e incassi', sal_vecchio: 'SAL dal vecchio foglio', sal_periodi: 'Giorni di chiusura del SAL', offerta: 'Computo e costi', offerta_decisione: 'Decisione sul prezzo', contratto: 'Contratto', piano_ore: 'Ore previste', computo: 'Avanzamento o computo', voce_disegno: 'Posizioni nel disegno', proposta: 'Materiale alternativo', proposta_risposta: 'Risposta a una proposta' };
    const quando = t => new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    function render() {
      MenuUI.aggiorna(); chiDove(); veicoli(); const box = $('casa'); if (CURRENT_TAB !== 'dashboard') return;
      const s = chi(), F = SETTORI[s]; $('topTitle').textContent = s === 'Direzione' ? 'Dashboard Direzionale' : s === 'Produzione' ? 'Dashboard Produzione' : 'La mia Dashboard'; if (s !== 'Direzione') updatePrintMeta('Dashboard · ' + s);
      const ordine = ORDINE[s] || ORDINE.altri; if (ordine !== disposto) { $('tab-dashboard').append(...ordine.map($)); disposto = ordine; }
      if (!F) { box.innerHTML = '<div class="card" style="padding:22px">Il tuo sotto-settore non è ancora assegnato: chiedi all\'Amministrazione di completare la tua scheda.</div>'; return; }
      const x = F(), fare = x.fare.filter(v => v.l.length), tot = fare.reduce((t, v) => t + v.l.length, 0), att = D().attivita || []; azioni = [];
      const riga = r => { azioni.push(r.f); return `<div class="casa-riga"><div><strong>${attr(r.t)}</strong>${picc(attr(r.n))}</div><button class="btn btn-outline btn-xs no-print" onclick="CasaUI.fai(${azioni.length - 1})">${r.b}</button></div>`; };
      box.innerHTML = `${s === 'Direzione' ? '' : s === 'Produzione' ? produzione(x.produzione) : `<div class="kpi-grid">${x.numeri.map(([a, b, c, k]) => `<div class="kpi ${k || ''}"><div class="k-label">${a}</div><div class="k-val">${b}</div><div class="k-sub">${c}</div></div>`).join('')}</div>`}
        <div class="casa-due"><div class="card"><div class="card-head"><h3>📌 Da fare${tot ? ` (${tot})` : ''}</h3></div><div class="card-body">${fare.map(v => { const tutti = aperti.has(v.titolo), l = tutti ? v.l : v.l.slice(0, 3); return `<div class="casa-gruppo casa-${v.col}"><h4>${v.icona} ${v.titolo} <span>${v.l.length}</span></h4>${l.map(riga).join('')}${v.l.length > 3 ? `<button class="btn btn-outline btn-xs no-print" data-t="${attr(v.titolo)}" onclick="CasaUI.altri(this.dataset.t)">${tutti ? 'Mostra meno' : `Mostra altri ${v.l.length - 3}`}</button>` : ''}</div>`; }).join('') || '<div style="color:var(--muted)">Niente in sospeso. 👍</div>'}</div></div>
        <div class="card"><div class="card-head"><h3>🕒 Le tue ultime attività</h3></div><div class="card-body">${att.map(a => `<div class="casa-att"><span>${quando(a.quando)}</span><div><strong>${FATTO[a.tipo] || a.tipo}</strong>${a.annullata ? ' (eliminato)' : ''}${picc(attr(a.cosa || ''))}</div></div>`).join('') || '<div style="color:var(--muted)">Qui compare quello che salvi nel gestionale.</div>'}</div></div></div>`;
    }

    // L'ordine dei blocchi della Dashboard. Direzione: ore e compensi, bilancio, costi per settore, poi il resto.
    const ORDINE = { Direzione: ['dashToolbar', 'dashKpi', 'dashBilancio', 'casa', 'dashRisultati', 'dashOre', 'dashUltimi'], Produzione: ['casa', 'dashToolbar', 'dashKpi', 'dashUltimi', 'dashOre', 'dashBilancio', 'dashRisultati'], altri: ['casa', 'dashToolbar', 'dashOre', 'dashBilancio', 'dashRisultati', 'dashKpi', 'dashUltimi'] };
    let disposto = null, lunedi = '', finiti = false;

    /* ---------- Produzione: la settimana, i traguardi e il guadagno extra ---------- */
    const TINTA = { err: 'var(--err)', warn: '#B45309', ok: 'var(--ok)', no: '#94A3B8' }, GG = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'], h1 = n => n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) + ' h', segno = n => n == null ? '-' : `<span style="color:${n < 0 ? 'var(--err)' : n > 0 ? 'var(--ok)' : 'inherit'}">${n > 0 ? '+' : n < 0 ? '−' : ''}${E(Math.abs(n))}</span>`, segnoH = n => `${n > 0 ? '+' : n < 0 ? '−' : ''}${h1(Math.abs(n))}`, corta = d => d.slice(8) + '/' + d.slice(5, 7);
    let traguardi = [];
    function produzione(p) {
      const g = oggi(), lun = lunedi || Ore.lunedi(g), dom = Acq.piuGiorni(lun, 6), quote = Regole.quote(DB_DATA.rapporti), ss = Casa.settimana({ lun, rapporti: DB_DATA.rapporti, quote, squadre: SqUI.tutte(), assenze: DB_DATA.assenze || [], escludi: c => Bil.dove(c) === Bil.UFFICIO }), cant = OreUI.tutti(), tt = CmpUI.tutti(), som = f => Acq.cent(tt.reduce((t, s) => t + f(s), 0));
      traguardi = tt.flatMap(s => s.righe.map(x => Casa.traguardo({ x, lavoro: s.lavoro, oggi: g, consegna: cant.find(c => c.cantiere === s.cantiere)?.piano?.fine_prevista || '' })));
      const ordine = ['err', 'warn', 'ok', 'no'], aperti = traguardi.filter(t => !t.x.finito).sort((a, b) => ordine.indexOf(a.livello) - ordine.indexOf(b.livello) || Math.abs(b.euro || 0) - Math.abs(a.euro || 0)), chiusi = traguardi.filter(t => t.x.finito).sort((a, b) => b.fine.localeCompare(a.fine)), corso = aperti.filter(t => t.livello !== 'no'), male = aperti.filter(t => t.livello === 'err').length;
      const oreS = Acq.cent(ss.reduce((t, x) => t + x.ore, 0)), dispS = Acq.cent(ss.reduce((t, x) => t + x.squadra.ore, 0)), ott = som(s => s.ottenuto), ottH = som(s => s.ottenutoOre), poss = som(s => s.possibile), risc = som(s => s.rischio), tot = Acq.cent(ott + poss + risc), kpi = (a, b, c, k = '') => `<div class="kpi ${k}"><div class="k-label">${a}</div><div class="k-val">${b}</div><div class="k-sub">${c}</div></div>`, questa = lun === Ore.lunedi(g);
      const senzaOre = cant.filter(c => c.piano && !c.piano.daComputi && ss.some(s => s.cantiere === c.cantiere) && !tt.some(s => s.cantiere === c.cantiere && s.righe.length)).map(c => c.cantiere);
      return `<div class="pr-testa"><h3>📅 ${questa ? 'Questa settimana' : 'Settimana'} · dal ${corta(lun)} al ${formatDateIT(dom)}</h3><span class="no-print"><button class="btn btn-outline btn-xs" onclick="CasaUI.settimana(-7)">← Prima</button> ${questa ? '' : '<button class="btn btn-outline btn-xs" onclick="CasaUI.settimana(0)">Questa settimana</button> <button class="btn btn-outline btn-xs" onclick="CasaUI.settimana(7)">Dopo →</button>'}</span></div>
        <div class="kpi-grid">${kpi('Ore della settimana', h1(oreS), dispS ? `le squadre ne hanno ${h1(dispS)}` : 'nei cantieri')}${kpi('Cantieri della settimana', ss.length, `${ss.filter(x => x.ore).length} con ore registrate`, 'ok')}${kpi('Persone in cantiere oggi', p.oggi, `in ${fra(p.dove, 'cantiere', 'cantieri')}`, 'dark')}${kpi('Computi in corso', corso.length, male ? `<span style="color:var(--err)">${fra(male, 'da recuperare', 'da recuperare')}</span>` : 'tutti nei tempi', male ? 'warn' : 'ok')}${kpi('Rapporti mancanti', p.senza, 'del ' + formatDateIT(p.ieri), p.senza ? 'warn' : 'ok')}</div>
        <div class="kpi-grid">${kpi('Ore risparmiate finora', segnoH(ottH), `${fra(chiusi.length, 'computo finito', 'computi finiti')}`)}${kpi('Extra già guadagnato', segno(ott), 'dai computi finiti', 'ok')}${kpi('Extra ancora possibile', segno(poss), 'se si continua così')}${kpi('A rischio', segno(risc), risc ? 'computi che usano troppe ore' : 'nessun computo in perdita', risc ? 'warn' : 'ok')}${kpi(tot < 0 ? 'Perdita prevista' : 'Guadagno extra previsto', segno(tot), 'guadagnato + possibile − rischio', tot < 0 ? 'warn' : 'ok')}</div>
        <div class="card"><div class="card-head"><h3>🏗️ Cantieri della settimana</h3><span class="pr-mini">ore di ogni giorno</span></div><div class="table-wrap"><table class="pr-sett"><thead><tr><th style="min-width:170px">Cantiere</th>${GG.map((n, i) => { const d = Acq.piuGiorni(lun, i); return `<th class="g${d === g ? ' oggi' : ''}">${n}<br>${corta(d)}</th>`; }).join('')}<th class="num">Totale</th><th style="min-width:150px">Ore usate delle squadre</th><th>Stato del cantiere</th></tr></thead><tbody>${ss.map(x => { const c = cant.find(y => y.cantiere === x.cantiere), q = x.squadra.ore ? Math.round(x.ore / x.squadra.ore * 100) : null, av = c?.avvisi || []; return `<tr style="cursor:pointer" data-c="${attr(x.cantiere)}" onclick="OreUI.vai(this.dataset.c)"><td><strong>${attr(x.cantiere)}</strong>${picc(x.persone.length ? elenco(x.persone.map(attr), 3) : 'nessun rapporto ancora')}</td>${x.giorni.map(d => { const f = Math.min(1, d.ore / 40); return `<td class="g">${d.ore ? `<span style="background:rgba(0,149,217,${(0.12 + f * 0.6).toFixed(2)});color:${f > 0.7 ? '#fff' : 'inherit'}">${d.ore.toLocaleString('it-IT', { maximumFractionDigits: 1 })}</span>` : '<span style="color:#CBD5E1">·</span>'}</td>`; }).join('')}<td class="num"><strong>${h1(x.ore)}</strong></td><td>${q == null ? picc('nessuna squadra') : `<div class="bil-barra" role="img" aria-label="${q}%"><div style="width:${Math.min(100, q)}%;background:${q > 110 ? '#D97706' : 'var(--cyan)'}"></div></div>${picc(`${q}% di ${h1(x.squadra.ore)} · ${fra(x.squadra.persone, 'persona', 'persone')}`)}`}</td><td>${av.length ? av.map(a => `<span class="badge ${a[0]}" style="white-space:normal">${attr(a[1])}</span>`).join(' ') : c?.piano ? '<span class="badge b-ok">Nei tempi</span>' : '<span class="badge b-gray">Ore previste da scrivere</span>'}</td></tr>`; }).join('') || '<tr><td colspan="11">Nessuna squadra e nessuna ora in questa settimana.</td></tr>'}${ss.length > 1 ? `<tr class="acq-tot"><td><strong>Totale</strong></td>${GG.map((_, i) => { const n = ss.reduce((t, x) => t + x.giorni[i].ore, 0); return `<td class="g"><strong>${n ? n.toLocaleString('it-IT', { maximumFractionDigits: 1 }) : '·'}</strong></td>`; }).join('')}<td class="num"><strong>${h1(oreS)}</strong></td><td colspan="2"></td></tr>` : ''}</tbody></table></div></div>
        <div class="pr-testa"><h3>🏁 Traguardo dei computi</h3><span class="pr-mini">prima quelli da recuperare · guadagno = ore risparmiate × costo medio di un'ora</span></div>
        ${senzaOre.length ? `<div class="acq-aiuto" style="margin:-6px 0 14px">${senzaOre.map(attr).join(', ')}: qui ci sono solo le ore di tutto il cantiere. Per vedere il guadagno di ogni lavoro servono i computi con le ore previste.</div>` : ''}
        <div class="pr-griglia">${aperti.map(cartaComputo).join('') || '<div class="card" style="padding:22px;margin:0;color:var(--muted)">Nessun computo aperto con le ore previste.</div>'}</div>
        ${chiusi.length ? `<div class="card"><div class="card-head"><h3>🏆 Computi finiti</h3><strong>${segno(ott)}</strong></div><div class="card-body">${(finiti ? chiusi : chiusi.slice(0, 5)).map(t => `<div class="casa-riga"><div><strong>${attr(titolo(t))}</strong>${picc(`${attr(t.x.c.cantiere)} · finito il ${formatDateIT(t.fine)} · ${h1(t.x.usate)} usate su ${h1(t.x.previste)}`)}</div><div style="text-align:right"><strong>${segno(t.euro)}</strong>${picc(t.avvisi[0].s)}</div></div>`).join('')}${chiusi.length > 5 ? `<button class="btn btn-outline btn-xs no-print" onclick="CasaUI.finiti()">${finiti ? 'Mostra meno' : `Mostra tutti i ${chiusi.length}`}</button>` : ''}</div></div>` : ''}`;
    }
    const titolo = t => [t.x.c.codice, t.x.c.descrizione].filter(Boolean).join(' · ');
    function cartaComputo(t) {
      const x = t.x, i = traguardi.indexOf(t), barra = (n, v, c) => `<div class="pr-barra"><span>${n}</span><div role="img" aria-label="${n} ${v == null ? 'non scritto' : v + '%'}"><i style="width:${Math.min(100, v || 0)}%;background:${c}"></i></div><b>${v == null ? '?' : Math.round(v) + '%'}</b></div>`, iniziato = t.livello !== 'no', max = Math.max(1, Math.ceil(Math.max(t.manca || 0, x.restano, 0) * 1.25));
      return `<div class="pr-card" style="--c:${TINTA[t.livello]}"><div class="pr-su"><div><h4>${attr(titolo(t))}</h4>${picc(`${attr(x.c.cantiere)}${x.c.settore ? ' · ' + attr(x.c.settore) : ''}${x.chi.length ? ' · 👷 ' + elenco(x.chi.map(p => attr(p.nome)), 3) : ''}`)}</div><div class="pr-soldi">${t.euro == null ? `<strong style="color:var(--muted)">-</strong><span>${iniziato ? 'manca l\'avanzamento' : 'da iniziare'}</span>` : `<strong>${segno(t.euro)}</strong><span>${t.euro < 0 ? 'perdita prevista' : 'guadagno extra previsto'}</span>`}</div></div>
        ${t.avvisi.map((a, k) => `<div class="pr-avviso" style="--c:${TINTA[a.l]};${k ? 'margin-top:-4px;font-weight:600;font-size:12.5px' : ''}">${{ err: '🔴', warn: '🟠', ok: '🟢', no: '⚪' }[a.l]} ${a.s}</div>`).join('')}
        ${barra('Lavoro fatto', iniziato ? t.av : 0, 'var(--cyan)')}${barra('Ore usate', x.uso, x.restano < 0 || x.ore < 0 ? 'var(--err)' : 'var(--ok)')}
        ${!iniziato ? picc(`${h1(x.previste)} previste`) : `<div class="pr-date"><div>Il lavoro finisce il<strong>${t.fine ? formatDateIT(t.fine) : t.av == null ? 'serve l\'avanzamento' : 'nessun ritmo recente'}</strong>${t.manca == null ? '' : `ancora ${h1(t.manca)} di lavoro`}</div><div>Le ore previste bastano fino al<strong>${x.restano < 0 ? 'già finite' : t.limite ? formatDateIT(t.limite) : '-'}</strong>${x.restano < 0 ? `usate ${h1(x.usate)} su ${h1(x.previste)}` : `restano ${h1(x.restano)} su ${h1(x.previste)}`}</div></div>
        ${x.costoOra == null || t.manca == null ? '' : `<div class="pr-prova no-print"><label for="prS${i}">E se per finire bastano ancora <strong id="prN${i}">${h1(Math.round(t.manca))}</strong>? <span id="prE${i}">${esito(x, t.manca)}</span></label><input type="range" id="prS${i}" min="0" max="${max}" step="1" value="${Math.round(t.manca)}" oninput="CasaUI.prova(${i}, this.value)">${picc(`ogni ora risparmiata vale ${E(x.costoOra)}`)}</div>`}`}
        <div class="pr-piede no-print"><button class="btn btn-outline btn-xs" data-c="${attr(x.c.cantiere)}" onclick="OreUI.vai(this.dataset.c)">Apri</button><button class="btn btn-primary btn-xs" onclick="ExtUI.avanza('${x.c.uid}')">Aggiorna avanzamento</button></div></div>`;
    }
    const esito = (x, ore) => { const r = Casa.seBastano(x, ore); return `<strong>${segno(r.euro)}</strong> <span class="pr-mini">(${segnoH(r.ore)})</span>`; };

    /* ---------- chi è dove ---------- */
    function chiDove() {
      if (!puo('ore')) { $('cdLista').innerHTML = ''; return; } if (CURRENT_TAB !== 'chidove') return;
      const g = $('cdGiorno').value || ($('cdGiorno').value = oggi()), passato = g < oggi(), cc = Casa.chiDove({ squadre: SqUI.tutte(), rapporti: DB_DATA.rapporti, giorno: g }), dentro = new Set(cc.flatMap(c => c.persone.map(p => Sq.nome(p.nome))));
      const ass = (DB_DATA.assenze || []).filter(a => /approvat/i.test(a.stato || '') && a.inizio <= g && (a.fine || a.inizio) >= g), via = new Map([...ass.map(a => [Sq.nome(a.dipendente), a.tipo]), ...DB_DATA.rapporti.filter(r => r.data === g && r.presenza !== 'Presente').map(r => [Sq.nome(r.dipendente), r.presenza])]);
      const op = (DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^(admin|ufficio)$/i.test(d.ruolo || '') && !dentro.has(Sq.nome(d.nome))).map(d => d.nome).sort(), fuori = op.filter(n => via.has(Sq.nome(n))), liberi = op.filter(n => !via.has(Sq.nome(n)));
      const bdg = p => p.rapporto ? p.previsto ? '<span class="badge b-ok">Rapporto scritto</span>' : '<span class="badge b-warn">Non era in squadra</span>' : passato ? '<span class="badge b-err">Rapporto mancante</span>' : '<span class="badge b-cyan">Previsto</span>';
      updatePrintMeta('Chi è dove · ' + formatDateIT(g));
      $('cdLista').innerHTML = `<div class="sq-griglia">${cc.map(c => `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(c.cantiere)}</strong><div>${fra(c.persone.length, 'persona', 'persone')}</div></div></div>${c.persone.map(p => `<div class="casa-riga"><div><strong>${attr(p.nome)}</strong>${picc([attr(p.settore), attr(p.orario)].filter(Boolean).join(' · '))}</div>${bdg(p)}</div>`).join('')}</div>`).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Nessuna squadra e nessun rapporto in questo giorno.</div>'}</div>
        <div class="grid-2"><div class="card"><div class="card-head"><h3>Senza cantiere (${liberi.length})</h3></div><div class="card-body">${liberi.map(attr).join(', ') || 'Nessuno'}</div></div><div class="card"><div class="card-head"><h3>Assenti (${fuori.length})</h3></div><div class="card-body">${fuori.map(n => `${attr(n)} (${attr(via.get(Sq.nome(n)))})`).join(', ') || 'Nessuno'}</div></div></div>`;
    }

    /* ---------- veicoli e cantieri ---------- */
    function veicoli() {
      if (!puo('pagamenti')) { $('veLista').innerHTML = ''; return; } if (CURRENT_TAB !== 'veicoli') return;
      const g = oggi(), m = $('veMese').value || ($('veMese').value = g.slice(0, 7)), dal = m + '-01', al = Acq.piuGiorni(Acq.piuGiorni(dal, 31).slice(0, 7) + '-01', -1), ss = SqUI.tutte(), vv = [...new Set([...(DB_DATA.veicoli || []), ...ss.map(s => s.veicolo).filter(Boolean)])].sort(), sel = $('veVeic'), v = sel.value, sp = SpeUI.spese();
      sel.innerHTML = '<option value="">Tutti</option>' + vv.map(x => `<option>${attr(x)}</option>`).join(''); sel.value = v;
      const rr = Casa.veicoli({ squadre: ss, rapporti: DB_DATA.rapporti, spese: sp, dal, al }).filter(r => !v || r.veicolo === v), ora = Casa.veicoli({ squadre: ss, rapporti: DB_DATA.rapporti, dal: g, al: g });
      updatePrintMeta('Veicoli e cantieri · ' + formatMonthIT(m));
      $('veLista').innerHTML = `<div class="kpi-grid">${vv.map(x => { const qui = ora.filter(r => r.veicolo === x); return `<div class="kpi ${qui.length ? '' : 'dark'}"><div class="k-label">🚐 ${attr(x)}</div><div class="k-val" style="font-size:17px">${qui.map(r => attr(r.cantiere)).join(' · ') || 'Libero oggi'}</div><div class="k-sub">${qui.map(r => attr(r.guida)).filter(Boolean).join(', ') || '&nbsp;'}</div></div>`; }).join('')}</div>
        <div class="card"><div class="card-head"><h3>🗓️ Dove sono andati · ${formatMonthIT(m)}</h3></div><div class="table-wrap"><table><thead><tr><th>Veicolo</th><th>Cantiere</th><th>Dal</th><th>Al</th><th>Chi guida</th><th>Carta e Telepass</th><th class="num">Spese registrate</th><th>Da dove viene</th></tr></thead><tbody>${rr.map(r => `<tr><td><strong>${attr(r.veicolo)}</strong></td><td>${attr(r.cantiere)}${picc(r.visita ? 'visita ' + r.visita : '')}</td><td>${formatDateIT(r.dal)}</td><td>${r.al ? formatDateIT(r.al) : 'ancora lì'}</td><td>${attr(r.guida || '-')}${picc(r.nomi ? attr(r.nomi.join(', ')) : '')}</td><td>${[r.carta, r.telepass].filter(Boolean).map(attr).join('<br>') || '-'}</td><td class="num">${r.spese ? E(r.spese) : '-'}</td><td>${r.fonte === 'Squadra' ? '<span class="badge b-ok">Squadra</span>' : `<span class="badge b-warn">Solo nei rapporti</span>${picc(fra(r.giorni, 'giorno', 'giorni'))}`}</td></tr>`).join('') || '<tr><td colspan="8">Nessun veicolo usato in questo mese.</td></tr>'}</tbody></table></div><div class="card-body" style="font-size:12.5px;color:var(--muted)">«Solo nei rapporti» vuol dire che gli operai hanno scritto quel veicolo, ma nessuna squadra lo prevedeva in quel cantiere.</div></div>`;
    }

    /* ---------- stampa del Riepilogo Cantiere, divisa per settore ---------- */
    function stampaCantiere(righe, cant, periodo) {
      const gg = Casa.perSettore(righe), tutti = !cant, n = x => x.toLocaleString('it-IT', { maximumFractionDigits: 2 }), ore = gg.reduce((t, g) => t + g.ore, 0), nomi = new Set(righe.map(r => r.dipendente)).size, giorni = new Set(righe.map(r => r.data)).size;
      const gente = x => x.chi.map(p => attr(p.nome) + (x.pari || x.chi.length === 1 ? '' : ` ${n(p.ore)}`)).join(', ');
      $('rcStampa').innerHTML = `<div class="rc-testa"><strong>${attr(cant || 'Tutti i cantieri')}</strong><span>${attr(periodo)} · ${n(ore)} ore · ${fra(giorni, 'giorno', 'giorni')} di lavoro · ${fra(nomi, 'persona', 'persone')}</span></div><table class="rc-tab"><thead><tr><th style="width:74px">Data</th>${tutti ? '<th style="width:17%">Cantiere</th>' : ''}<th style="width:${tutti ? 24 : 29}%">Chi</th><th>Lavoro fatto</th><th class="num" style="width:62px">Ore</th></tr></thead>${gg.map(g => `<tbody><tr class="rc-set"><td colspan="${tutti ? 4 : 3}">${attr(g.settore)} · ${fra(g.persone, 'persona', 'persone')}</td><td class="num">${n(g.ore)}</td></tr>${g.righe.map((x, i) => `<tr><td>${g.righe[i - 1]?.data === x.data ? '' : formatDateIT(x.data)}</td>${tutti ? `<td>${attr(x.cantiere)}</td>` : ''}<td>${gente(x)}</td><td>${attr(x.descrizione || '-')}</td><td class="num">${x.pari && x.chi.length > 1 ? `<small>${x.chi.length}×${n(x.chi[0].ore)}</small> ` : ''}${n(x.ore)}</td></tr>`).join('')}</tbody>`).join('')}<tbody><tr class="rc-set"><td colspan="${tutti ? 4 : 3}">Totale</td><td class="num">${n(Acq.cent(ore))}</td></tr></tbody></table>`;
    }
    return { render, stampaCantiere, settimana(n) { lunedi = n ? Acq.piuGiorni(lunedi || Ore.lunedi(oggi()), n) : ''; if (lunedi >= Ore.lunedi(oggi())) lunedi = ''; render(); }, finiti() { finiti = !finiti; render(); }, prova(i, v) { $('prN' + i).textContent = h1(Number(v)); $('prE' + i).innerHTML = esito(traguardi[i].x, Number(v)); }, fai(i) { azioni[i]?.(); }, altri(t) { aperti.has(t) ? aperti.delete(t) : aperti.add(t); render(); }, giorno(n) { const e = $('cdGiorno'); e.value = n ? Acq.piuGiorni(e.value || oggi(), n) : oggi(); chiDove(); } };
  })();
}
