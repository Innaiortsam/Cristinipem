// Squadre: chi va in quale cantiere, con quale veicolo, carta e telepass, e il foglio da lasciare nel furgone.
const Sq = {
  nome: t => String(t || '').trim().toLowerCase(),
  attiva: (s, g) => s.dal <= g && (!s.al || s.al >= g),
  // Una persona senza date proprie segue quelle della squadra.
  periodo: (s, p) => ({ dal: p.dal && p.dal > s.dal ? p.dal : s.dal, al: [p.al, s.al].filter(Boolean).sort()[0] || '' }),
  presenti: (s, g) => s.persone.filter(p => Sq.attiva(Sq.periodo(s, p), g)),
  insieme: (a, b) => a.dal <= (b.al || '9999') && b.dal <= (a.al || '9999'),
  // Il giorno del cambio (esce da una, entra nell'altra) non è un doppione.
  cambio: (a, b) => (a.al === b.dal && a.dal < a.al) || (b.al === a.dal && b.dal < b.al),
  daStampare: (s, g) => (!s.al || s.al >= g) && (s.stampata_versione || 0) < s.versione,
  // Visita di manutenzione: un giorno solo, con l'ora di inizio e di fine.
  visita: s => !!s.ora_dal,
  scontro: (a, b) => Sq.visita(a) && Sq.visita(b) ? a.ora_dal < b.ora_al && b.ora_dal < a.ora_al : !Sq.visita(a) && !Sq.visita(b),
  unisci(lista, coda, unisci) {
    coda = coda.map(c => c.tipo === 'visita' ? { ...c, tipo: 'squadra' } : c);
    const m = new Map(unisci(lista, coda, 'squadra').map(s => [s.uid, s]));
    coda.filter(c => c.tipo === 'squadra_stampata' && m.has(c.dati.uid)).forEach(c => m.set(c.dati.uid, { ...m.get(c.dati.uid), stampata_versione: c.dati.versione }));
    return [...m.values()].filter(s => !s.annullata);
  },
  assenza: (nome, x, assenze) => assenze.find(a => Sq.nome(a.dipendente) === Sq.nome(nome) && !/^(rifiut|annull)/i.test(a.stato) && Sq.insieme(x, { dal: a.inizio, al: a.fine || a.inizio })),
  altrove: (nome, x, uid, tutte) => tutte.find(t => t.uid !== uid && Sq.scontro(t, x) && t.persone.some(p => Sq.nome(p.nome) === Sq.nome(nome) && Sq.insieme(Sq.periodo(t, p), x) && !Sq.cambio(Sq.periodo(t, p), x))),
  avvisi(s, tutte, assenze, oggi = '') {
    const r = [], daOggi = x => ({ ...x, dal: x.dal > oggi ? x.dal : oggi });
    s.persone.forEach(p => {
      const x = { ...Sq.periodo(s, p), ora_dal: s.ora_dal, ora_al: s.ora_al }; if (x.al && x.al < oggi) return;
      const t = Sq.altrove(p.nome, x, s.uid, tutte.filter(q => !q.al || q.al >= oggi)), a = Sq.assenza(p.nome, daOggi(x), assenze);
      if (t) r.push(Sq.visita(t) ? `${p.nome} ha già una visita alla stessa ora: ${t.cantiere}` : `${p.nome} è già in un'altra squadra: ${t.cantiere}`);
      if (a) r.push(`${p.nome}: ${a.tipo} (${a.stato})`);
    });
    [['veicolo', 'Il veicolo'], ['carta', 'La carta'], ['telepass', 'Il telepass']].forEach(([k, et]) => {
      const t = s[k] && tutte.find(t => t.uid !== s.uid && Sq.nome(t[k]) === Sq.nome(s[k]) && (!t.al || t.al >= oggi) && Sq.insieme(t, s) && !Sq.cambio(t, s) && (Sq.visita(t) !== Sq.visita(s) ? !t.persone.some(a => s.persone.some(b => Sq.nome(a.nome) === Sq.nome(b.nome))) : Sq.scontro(t, s))); if (t) r.push(`${et} ${s[k]} è già assegnato a: ${t.cantiere}`);
    });
    return r;
  }
};
if (typeof module !== 'undefined') module.exports = Sq;
else window.SqUI = (() => {
  const K = AcqUI.kit, $ = id => document.getElementById(id), { campo, scelta, oggi, errore } = K;
  let filtro = 'cantieri', F = null;
  const tutte = () => Sq.unisci(K.dati().squadre, K.coda(), Acq.unisci).sort((a, b) => a.cantiere.localeCompare(b.cantiere) || a.dal.localeCompare(b.dal));
  const assenze = () => DB_DATA.assenze || [], trova = uid => tutte().find(s => s.uid === uid);
  const ufficio = d => /^(admin|ufficio)$/i.test(d.ruolo || '');
  const gente = () => (DB_DATA.dipendenti || []).filter(d => /^attivo$/i.test(d.stato || '') && !/^admin$/i.test(d.ruolo || '')).sort((a, b) => ufficio(a) - ufficio(b) || a.nome.localeCompare(b.nome));
  const periodo = s => Sq.visita(s) ? `${formatDateIT(s.dal)}, dalle ${s.ora_dal} alle ${s.ora_al}` : s.al === s.dal ? 'solo ' + formatDateIT(s.dal) : 'dal ' + formatDateIT(s.dal) + (s.al ? ' al ' + formatDateIT(s.al) : ' · senza data di fine');
  // Operai ancora senza settore, tra quelli che devono lavorare da oggi in poi.
  const senzaSettore = s => s.persone.filter(p => !p.settore && !(s.al && s.al < oggi()) && !(p.al && p.al < oggi()) && !(DB_DATA.dipendenti || []).some(d => Sq.nome(d.nome) === Sq.nome(p.nome) && ufficio(d))).map(p => p.nome);
  const bdg = (t, c) => `<span class="badge ${c}">${t}</span>`, giorno = () => $('sqGiorno').value || oggi();

  function render() {
    const b = $('sqBadge');
    if (!puo('squadre')) { ['sqTasti', 'sqLista', 'sqLiberi'].forEach(x => { $(x).innerHTML = ''; }); b.style.display = 'none'; return; }
    const ss = tutte(), o = oggi(), g = giorno(), n = ss.filter(s => Sq.daStampare(s, o)).length;
    b.textContent = n; b.style.display = n ? '' : 'none';
    const P = { cantieri: ['🏗️ Scegli il cantiere', () => PiaUI.schede(ss)], cronogramma: ['📅 Cronogramma', () => PiaUI.cronogramma(ss, g)], preparare: [`🧰 Da preparare (${PiaUI.quanti(ss)})`, () => PiaUI.preparare(ss)] };
    const V = { giorno: ['Nel giorno scelto', s => Sq.attiva(s, g)], stampa: ['Foglio da stampare', s => Sq.daStampare(s, o)], future: ['Prossime', s => s.dal > o], finite: ['Concluse', s => s.al && s.al < o] };
    $('sqTasti').innerHTML = Object.entries(P).map(([k, [et]]) => `<button class="btn ${k === filtro ? 'btn-primary' : 'btn-outline'}" onclick="SqUI.filtro('${k}')">${et}</button>`).join('') + '<span style="flex-basis:100%;height:0"></span>' + Object.entries(V).map(([k, [et, f]]) => `<button class="btn btn-xs ${k === filtro ? 'btn-dark' : 'btn-outline'}" onclick="SqUI.filtro('${k}')">${et} (${ss.filter(f).length})</button>`).join('');
    if (P[filtro]) { $('sqLista').innerHTML = P[filtro][1](); $('sqLiberi').innerHTML = ''; $('sqTutti').style.display = 'none'; return; }
    const l = ss.filter(V[filtro][1]); $('sqTutti').style.display = l.length && filtro !== 'finite' ? '' : 'none'; $('sqTutti').textContent = `🖨️ Stampa questi fogli (${l.length})`;
    $('sqLista').innerHTML = l.map(s => {
      const pp = filtro === 'giorno' ? Sq.presenti(s, g) : s.persone, av = s.al && s.al < o ? [] : Sq.avvisi(s, ss, assenze(), o), sett = senzaSettore(s); if (sett.length) av.push('Settore da scegliere: ' + sett.join(', '));
      return `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(s.cantiere)}</strong>${K.segno(s)}<div>${periodo(s)}${s.partenza ? ' · partenza ' + attr(s.partenza) : ''}</div></div>${s.al && s.al < o ? bdg('Conclusa', 'b-gray') : Sq.daStampare(s, o) ? bdg(s.stampata_versione ? 'Cambiata: ristampa' : 'Da stampare', 'b-warn') : bdg('Foglio stampato', 'b-ok')}</div>
        <div class="sq-dati"><span>🚐 ${attr(s.veicolo || 'nessun veicolo')}</span><span>💳 ${attr(s.carta || 'nessuna carta')}</span><span>🛣️ ${attr(s.telepass || 'nessun telepass')}</span></div>
        <div class="sq-pers">${pp.map(p => `<span>${p.guida ? '🔑 ' : ''}${attr(p.nome)}${p.settore ? ` <small>${attr(p.settore)}</small>` : ''}${p.al ? ` <small>fino al ${formatDateIT(p.al)}</small>` : ''}</span>`).join('') || '<em>Nessuno in questo giorno</em>'}</div>
        ${av.length ? `<div class="sq-avvisi">⚠️ ${av.map(attr).join('<br>⚠️ ')}</div>` : ''}${s.note ? `<div class="sq-note">${attr(s.note)}</div>` : ''}
        <div class="acq-az"><button class="btn btn-ok btn-xs" onclick="SqUI.stampa('${s.uid}')">🖨️ Stampa foglio</button><button class="btn btn-outline btn-xs" onclick="SqUI.squadra('${s.uid}')">Modifica</button><button class="btn btn-outline btn-xs" onclick="SqUI.copia('${s.uid}')">Copia</button></div></div>`;
    }).join('') || `<div class="card" style="padding:22px;color:var(--muted)">Nessuna squadra in questo elenco.</div>`;
    const via = new Set(ss.flatMap(s => Sq.presenti(s, g)).map(p => Sq.nome(p.nome))), lib = gente().filter(d => !ufficio(d) && !via.has(Sq.nome(d.nome)));
    $('sqLiberi').innerHTML = filtro !== 'giorno' ? '' : `<div class="card sq-card"><div class="sq-testa"><div><strong>Senza squadra il ${formatDateIT(g)}</strong></div>${bdg(lib.length, lib.length ? 'b-warn' : 'b-ok')}</div><div class="sq-pers">${lib.map(d => { const a = Sq.assenza(d.nome, { dal: g, al: g }, assenze()); return `<span${a ? ' class="sq-no"' : ''}>${attr(d.nome)}${a ? ` <small>${attr(a.tipo)}</small>` : ''}</span>`; }).join('') || 'Tutti gli operai hanno una squadra. 👍'}</div></div>`;
  }

  // Visita di manutenzione: la segnano la Direzione e la Produzione.
  const visita = (uid, cantiere) => squadra(uid, { cantiere, visita: true, dal: oggi(), ora_dal: '08:00', ora_al: '12:00' });
  const libero = (nome, b) => { const t = tutte().filter(t => t.uid !== b.uid && !Sq.visita(t) && Sq.insieme(t, b) && t.persone.some(p => Sq.nome(p.nome) === Sq.nome(nome) && Sq.insieme(Sq.periodo(t, p), b)))[0]; return t && t.cantiere; };
  function squadra(uid, base) {
    const s = trova(uid) || { uid: crypto.randomUUID(), versione: 0, dal: giorno(), persone: [], ...base };
    const con = (k, l) => [['', k === 'cantiere' ? 'Scegli...' : 'Nessuno'], ...new Set([s[k], ...(l || [])].filter(Boolean))];
    const vis = Sq.visita(s), car = puo('squadre');
    F = { tipo: vis ? 'visita' : 'squadra', vis, x: s, leggi, persone: s.persone.map(p => ({ ...p })) };
    K.modulo(F, (vis ? 'Visita di manutenzione' : s.versione ? 'Squadra' : 'Nuova squadra') + (s.cantiere ? ' · ' + s.cantiere : ''), `<div class="form-grid">${scelta('qCant', 'Cantiere *', con('cantiere', vis ? [...(DB_DATA.cantieri || [])].sort((a, b) => Pia.manutenzione(b) - Pia.manutenzione(a)) : DB_DATA.cantieri), s.cantiere, 'onchange="SqUI.luogo()"')}${campo('qLuogo', 'Indirizzo del cantiere', s.luogo, 'placeholder="Facoltativo: appare sul foglio"', 'span-2')}
      ${vis ? '' : `<div class="field span-2" style="grid-column:1/-1"><label>Per quanto tempo</label><div class="sq-scelta" style="margin:0">${[[1, '1 settimana'], [2, '2 settimane'], [4, '1 mese (4 settimane)']].map(([n, t]) => `<button type="button" data-sett="${n}" onclick="SqUI.durata(${n})">${t}</button>`).join('')}<span class="acq-aiuto" style="align-self:center">oppure scrivi le date qui sotto</span></div></div>`}
      ${campo('qDal', vis ? 'Giorno *' : 'Dal *', s.dal, 'type="date" onchange="SqUI.date()"')}${vis ? campo('qOraDal', 'Dalle *', s.ora_dal, 'type="time" onchange="SqUI.date()"') + campo('qOraAl', 'Alle *', s.ora_al, 'type="time" onchange="SqUI.date()"') : campo('qAl', 'Al (vuoto = senza fine)', s.al, 'type="date" onchange="SqUI.date()"') + campo('qOra', 'Ora di partenza', s.partenza, 'type="time"')}
      ${scelta('qVeic', 'Veicolo', con('veicolo', DB_DATA.veicoli), s.veicolo, 'onchange="SqUI.veicolo()"')}${!car ? '' : scelta('qCarta', 'Carta', con('carta', attive(false).map(c => c.etichetta)), s.carta) + scelta('qTele', 'Telepass', con('telepass', attive(true).map(c => c.etichetta)), s.telepass)}</div>
      <div class="acq-aiuto" style="margin:-4px 0 14px">${car ? '' : 'Carta e Telepass li aggiunge chi prepara le squadre. '}Carte e Telepass li registra l'Amministrazione Finanziaria in «Spese e Scadenze».${attive(false).length + attive(true).length ? '' : ' <strong>Per ora non ce n\'è nessuno.</strong>'}</div>
      <div class="acq-ddt"><strong>Chi va in cantiere</strong> <span class="acq-aiuto">premi un nome per aggiungerlo</span><div id="qGente" class="sq-scelta"></div><div id="qPers"></div></div>${campo('qNote', 'Note per la squadra', s.note, 'placeholder="Es. portare la scala lunga"')}`,
      s.versione && !s._attesa ? `<button type="button" class="btn btn-outline" onclick="SqUI.elimina('${s.uid}')">Elimina</button>` : '');
    disegna();
  }
  const attive = tele => K.carte().filter(c => c.attiva && (c.tipo === 'Telepass') === tele && (!c.scadenza || c.scadenza >= oggi()));
  // Il veicolo propone la sua carta e il suo telepass, se sono ancora da scegliere.
  function veicolo() { [['qCarta', false], ['qTele', true]].forEach(([id, t]) => { const c = attive(t).find(c => c.veicolo && c.veicolo === $('qVeic').value); if (c && $(id) && !$(id).value) $(id).value = c.etichetta; }); }
  const bozza = () => F.vis ? { uid: F.x.uid, dal: $('qDal').value || oggi(), al: $('qDal').value || oggi(), ora_dal: $('qOraDal').value, ora_al: $('qOraAl').value } : { uid: F.x.uid, dal: $('qDal').value || oggi(), al: $('qAl').value };
  function disegna() {
    document.querySelectorAll('[data-sett]').forEach(x => { const p = Pia.periodo($('qDal').value || oggi(), Number(x.dataset.sett)); x.classList.toggle('all-squadra', p.al === $('qAl').value); });
    const b = bozza(), ss = tutte(), dentro = new Set(F.persone.map(p => Sq.nome(p.nome)));
    $('qGente').innerHTML = gente().filter(d => !dentro.has(Sq.nome(d.nome))).map(d => { const t = Sq.altrove(d.nome, b, b.uid, ss), a = Sq.assenza(d.nome, b, assenze()); return `<button type="button" class="${t || a ? 'sq-occ' : ''}" data-nome="${attr(d.nome)}" onclick="SqUI.aggiungi(this.dataset.nome)">+ ${attr(d.nome)}${a ? `<small>${attr(a.tipo)}</small>` : t ? `<small>${attr(t.cantiere)}</small>` : F.vis && libero(d.nome, b) ? `<small>esce da ${attr(libero(d.nome, b))}</small>` : ufficio(d) ? '<small>ufficio</small>' : ''}</button>`; }).join('');
    $('qPers').innerHTML = F.persone.length ? `<div class="table-wrap"><table class="acq-righe"><thead><tr><th>Persona</th><th>Settore</th><th>Guida</th><th>Entra il</th><th>Esce il</th><th></th></tr></thead><tbody>${F.persone.map((p, i) => `<tr><td><strong>${attr(p.nome)}</strong></td><td><select aria-label="Settore di ${attr(p.nome)}" onchange="SqUI.data(${i},'settore',this.value)"><option value="">Scegli...</option>${[...new Set([p.settore, ...(DB_DATA.settori || [])])].filter(Boolean).map(t => `<option ${t === p.settore ? 'selected' : ''}>${attr(t)}</option>`).join('')}</select></td><td><input type="radio" name="qGuida" style="width:auto" aria-label="Guida ${attr(p.nome)}" ${p.guida ? 'checked' : ''} onchange="SqUI.guida(${i})"></td><td><input type="date" aria-label="Entra il" value="${attr(p.dal || '')}" onchange="SqUI.data(${i},'dal',this.value)"></td><td><input type="date" aria-label="Esce il" value="${attr(p.al || '')}" onchange="SqUI.data(${i},'al',this.value)"></td><td><button type="button" class="btn btn-outline btn-xs" onclick="SqUI.togli(${i})">Togli</button></td></tr>`).join('')}</tbody></table></div><div class="acq-aiuto">Lascia vuote le date se la persona resta per tutto il periodo. Quando salvi, chi ha un cantiere nuovo o cambiato riceve una notifica con cantiere e settore.</div>` : '';
  }
  const tocca = () => { F.sporco = true; disegna(); };
  function togli(i) {
    const p = F.persone[i], era = F.x.versione && F.x.persone.some(x => x.nome === p.nome) && Sq.periodo(F.x, p).dal < oggi();
    // Chi ha già lavorato resta scritto con la data di uscita: serve per i costi del cantiere.
    if (era && !p.al) { p.al = oggi(); errore(`${p.nome} esce oggi: se è un altro giorno, cambia la data in «Esce il».`); }
    else if (era && !confirm(`Togliere ${p.nome} del tutto, anche dai giorni passati?`)) return;
    else F.persone.splice(i, 1);
    tocca();
  }
  function leggi() {
    const v = id => $(id).value.trim(), no = t => { errore(t); return null; }, s = F.x;
    const { _attesa, _errore, creato_da, aggiornato_da, stampata_versione, stampata_da, stampata_il, ...base } = s;
    const d = { ...base, cantiere: v('qCant'), luogo: v('qLuogo'), dal: v('qDal'), al: F.vis ? v('qDal') : v('qAl'), ora_dal: F.vis ? v('qOraDal') : '', ora_al: F.vis ? v('qOraAl') : '', partenza: F.vis ? v('qOraDal') : v('qOra'), veicolo: v('qVeic'), carta: $('qCarta') ? v('qCarta') : s.carta || '', telepass: $('qTele') ? v('qTele') : s.telepass || '', note: v('qNote'), persone: F.persone.map(p => ({ nome: p.nome, settore: p.settore || '', guida: Boolean(p.guida), dal: p.dal || '', al: p.al || '' })) };
    if (!d.cantiere) return no('Scegli il cantiere.');
    if (!d.dal) return no('Scrivi da quando.');
    if (F.vis && !(d.ora_dal && d.ora_al > d.ora_dal)) return no('Controlla l\'ora di inizio e di fine.');
    if (d.al && d.al < d.dal) return no('La data di fine è prima dell\'inizio.');
    if (!d.persone.length) return no('Scegli almeno una persona.');
    const male = d.persone.find(p => p.al && p.al < (p.dal || d.dal)); if (male) return no(`Controlla le date di ${male.nome}.`);
    const av = Sq.avvisi(d, tutte(), assenze(), oggi()), sett = senzaSettore(d); if (sett.length) av.push('Settore da scegliere: ' + sett.join(', '));
    if (av.length && !confirm('Attenzione:\n\n• ' + av.join('\n• ') + '\n\nSalvare lo stesso?')) return null;
    return d;
  }
  function luogo() { const u = tutte().filter(s => s.cantiere === $('qCant').value && s.luogo).pop(); if (u && !$('qLuogo').value) $('qLuogo').value = u.luogo; }
  function copia(uid) {
    const { cantiere, luogo, veicolo, carta, telepass, partenza, note, persone, al } = trova(uid), dal = Acq.piuGiorni(al && al >= oggi() ? al : oggi(), 1);
    squadra(null, { cantiere, luogo, veicolo, carta, telepass, partenza, note, dal, persone: persone.filter(p => !p.al).map(({ nome, guida, settore }) => ({ nome, guida, settore })) });
  }
  function elimina(uid) {
    if (!confirm('Eliminare questa squadra? Se il lavoro è finito, scrivi invece la data di fine.')) return;
    const { _attesa, _errore, creato_da, aggiornato_da, stampata_versione, stampata_da, stampata_il, ...d } = trova(uid); K.chiudi(); K.accoda(Sq.visita(d) ? 'visita' : 'squadra', { ...d, annullata: true });
  }
  function foglio(s) {
    const lh = document.querySelector('.letterhead').cloneNode(true), g = s.dal > oggi() ? s.dal : oggi(); lh.querySelector('.lh-meta')?.remove(); lh.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    const pp = s.persone.filter(p => !p.al || p.al >= g).sort((a, b) => Boolean(b.guida) - Boolean(a.guida)), box = (a, b) => `<div><span>${a}</span><strong>${attr(b || '-')}</strong></div>`;
    return `<section class="sq-foglio">${lh.outerHTML}<div class="sq-cant"><span>Cantiere</span>${attr(s.cantiere)}${s.luogo ? `<small>${attr(s.luogo)}</small>` : ''}</div><div class="sq-box">${box('Veicolo', s.veicolo)}${box('Periodo', periodo(s))}${box('Partenza', s.partenza)}${box('Carta', s.carta)}${box('Telepass', s.telepass)}</div>
      <ol>${pp.map(p => `<li>${attr(p.nome)}${p.guida ? ' <b>AUTISTA</b>' : ''}${p.settore ? ` <small>${attr(p.settore)}</small>` : ''}${p.dal && p.dal > g ? ` <small>dal ${formatDateIT(p.dal)}</small>` : ''}${p.al ? ` <small>fino al ${formatDateIT(p.al)}</small>` : ''}</li>`).join('')}</ol>${s.note ? `<p class="sq-nota"><strong>Note:</strong> ${attr(s.note)}</p>` : ''}</section>`;
  }
  function stampaFogli(l) {
    if (!l.length) return;
    $('acqStampa').innerHTML = l.map(foglio).join(''); document.body.classList.add('stampa-ordine');
    window.addEventListener('afterprint', () => document.body.classList.remove('stampa-ordine'), { once: true }); window.print();
    l.filter(s => Sq.daStampare(s, oggi())).forEach(s => K.accoda('squadra_stampata', { uid: s.uid, versione: s.versione }));
  }
  function stampaTutti() { const o = oggi(), g = giorno(); stampaFogli(tutte().filter(s => filtro === 'giorno' ? Sq.attiva(s, g) : filtro === 'stampa' ? Sq.daStampare(s, o) : s.dal > o)); }
  function sposta(n) { $('sqGiorno').value = Acq.piuGiorni(n == null ? oggi() : giorno(), n || 0); filtro = 'giorno'; render(); }
  $('sqGiorno').value = oggi();
  // Durata scelta con un tasto: riempie le due date.
  function durata(n) { const p = Pia.periodo($('qDal').value || oggi(), n); $('qDal').value = p.dal; $('qAl').value = p.al; F.sporco = true; disegna(); }
  return { render, squadra, visita, durata, tutte, copia, elimina, luogo, veicolo, togli, stampaTutti, sposta, stampa: uid => stampaFogli([trova(uid)]), filtro(f) { filtro = f; render(); }, date: () => disegna(),
    aggiungi(nome) { F.persone.push({ nome, guida: !F.persone.length, dal: '', al: '' }); tocca(); }, guida(i) { F.persone.forEach((p, j) => { p.guida = i === j; }); F.sporco = true; }, data(i, k, v) { F.persone[i][k] = v; F.sporco = true; } };
})();
