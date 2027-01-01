// Piano dei cantieri: prima il cantiere, poi le persone. Schede, cronogramma e cose da preparare.
const Pia = ((A, Q) => ({
  manutenzione: c => /manutenz/i.test(c || ''),
  lunedi: d => { const g = new Date(d + 'T00:00:00Z').getUTCDay() || 7; return A.piuGiorni(d, 1 - g); },
  // Periodo di n settimane: dal giorno scelto al venerdì dell'ultima. Di sabato o domenica si parte dal lunedì dopo.
  periodo(dal, n) {
    const g = new Date(dal + 'T00:00:00Z').getUTCDay(), d = g === 6 ? A.piuGiorni(dal, 2) : g === 0 ? A.piuGiorni(dal, 1) : dal;
    return { dal: d, al: A.piuGiorni(Pia.lunedi(d), 7 * (n - 1) + 4) };
  },
  // Un cantiere alla volta: squadre in corso e prossime, visite, ore recenti.
  cantieri({ nomi, squadre, ore = {}, oggi }) {
    const con = new Set([...nomi, ...squadre.filter(s => !s.al || s.al >= oggi).map(s => s.cantiere)]);
    return [...con].map(c => {
      const ss = squadre.filter(s => s.cantiere === c && (!s.al || s.al >= oggi)).sort((a, b) => a.dal.localeCompare(b.dal) || String(a.ora_dal || '').localeCompare(b.ora_dal || '')), qui = ss.filter(s => Q.attiva(s, oggi)), dopo = ss.filter(s => s.dal > oggi);
      const fine = qui.length && !qui.some(s => !s.al) ? qui.map(s => s.al).sort().at(-1) : '', manutenzione = Pia.manutenzione(c);
      const finisce = fine && !manutenzione && !dopo.length && fine <= A.piuGiorni(oggi, 4);
      const stato = qui.length ? finisce ? ['Finisce il', 'b-warn'] : ['Con squadra', 'b-ok'] : dopo.length ? ['Programmato', 'b-cyan'] : [manutenzione ? 'Nessuna visita' : 'Senza squadra', manutenzione ? 'b-gray' : 'b-warn'];
      return { cantiere: c, manutenzione, squadre: ss, ore: ore[c] || 0, fine, stato, fermo: !ss.length && !ore[c] };
    }).sort((a, b) => a.fermo - b.fermo || b.ore - a.ore || a.cantiere.localeCompare(b.cantiere));
  },
  settimane: (oggi, n = 5) => Array.from({ length: n }, (_, i) => { const lun = A.piuGiorni(Pia.lunedi(oggi), 7 * i); return { lun, dom: A.piuGiorni(lun, 6) }; }),
  cella: (squadre, c, w) => squadre.filter(s => s.cantiere === c && s.dal <= w.dom && (!s.al || s.al >= w.lun)),
  // Quello che manca a una squadra prima di partire.
  preparare(s, soggiorni, oggi) {
    const visita = !!s.ora_dal, r = [], da = s.dal > oggi ? s.dal : oggi;
    if (!s.veicolo) r.push(['Veicolo da scegliere', 'b-warn']);
    if (!s.carta) r.push(['Carta da scegliere', 'b-gray']);
    if (!visita && !s.telepass) r.push(['Telepass da scegliere', 'b-gray']);
    if (!visita) {
      const sg = soggiorni.filter(x => !x.annullata && x.cantiere === s.cantiere && Q.insieme({ dal: da, al: s.al }, x)), dentro = new Set(sg.flatMap(x => x.persone || []).filter(p => !p.al || p.al > da).map(p => Q.nome(p.nome)));
      const senza = s.persone.filter(p => !(p.al && p.al < da) && !dentro.has(Q.nome(p.nome))).map(p => p.nome); if (senza.length) r.push(['Senza alloggio: ' + senza.join(', '), 'b-gray']);
      if (Q.daStampare(s, oggi)) r.push([s.stampata_versione ? 'Cambiata: foglio da ristampare' : 'Foglio da stampare', 'b-warn']);
    }
    return r;
  }
}))(...(typeof module !== 'undefined' ? [require('./acquisti.js'), require('./squadre.js')] : [Acq, Sq]));
if (typeof module !== 'undefined') module.exports = Pia;
else window.PiaUI = (() => {
  const K = AcqUI.kit, { oggi } = K, picc = t => t ? `<div style="font-size:12px;color:var(--muted)">${t}</div>` : '', h = n => Math.round(n).toLocaleString('it-IT') + ' h';
  let fermi = false;
  function dati(squadre) {
    const o = oggi(), da = Acq.piuGiorni(o, -30), quote = Regole.quote(DB_DATA.rapporti), ore = {};
    DB_DATA.rapporti.forEach(r => { if (r.data >= da && r.cantiere) ore[r.cantiere] = (ore[r.cantiere] || 0) + ((quote.get(r) || {}).ore || 0); });
    return Pia.cantieri({ nomi: (DB_DATA.cantieri || []).filter(c => Bil.dove(c) !== Bil.UFFICIO), squadre, ore, oggi: o }).filter(x => Bil.dove(x.cantiere) !== Bil.UFFICIO);
  }
  const quando = s => s.ora_dal ? `${formatDateIT(s.dal)} · ${s.ora_dal}-${s.ora_al}` : s.al ? `${formatDateIT(s.dal)} → ${formatDateIT(s.al)}` : 'dal ' + formatDateIT(s.dal);
  function scheda(x, restano) {
    const c = attr(x.cantiere), [t, col] = x.stato;
    return `<div class="card sq-card pia-card"><div class="sq-testa"><div><strong>${c}</strong><div>${restano != null ? `restano ${h(restano)} · ` : ''}${x.ore ? h(x.ore) + ' negli ultimi 30 giorni' : 'nessuna ora negli ultimi 30 giorni'}</div></div><span class="badge ${col}">${t}${t === 'Finisce il' ? ' ' + formatDateIT(x.fine) : ''}</span></div>
      ${x.squadre.map(s => `<div class="pia-riga"><div><strong>${s.ora_dal ? '🔧' : '👷'} ${quando(s)}</strong>${K.segno(s)}${picc(s.persone.map(p => attr(p.nome)).join(', '))}${picc([s.veicolo && '🚐 ' + attr(s.veicolo), s.carta && '💳 ' + attr(s.carta)].filter(Boolean).join(' · '))}</div><button class="btn btn-outline btn-xs" onclick="SqUI.squadra('${s.uid}')">Modifica</button></div>`).join('')}
      <div class="acq-az">${x.manutenzione ? `<button class="btn btn-primary btn-xs" data-c="${c}" onclick="SqUI.visita(null, this.dataset.c)">+ Visita</button><button class="btn btn-outline btn-xs" data-c="${c}" onclick="SqUI.squadra(null, {cantiere: this.dataset.c})">+ Più giorni</button>` : `<button class="btn ${x.squadre.length ? 'btn-outline' : 'btn-primary'} btn-xs" data-c="${c}" onclick="SqUI.squadra(null, {cantiere: this.dataset.c})">${x.squadre.length ? '+ Altra squadra' : 'Scegli la squadra'}</button>`}</div></div>`;
  }
  function schede(squadre) {
    const tt = dati(squadre), vivi = tt.filter(x => fermi || !x.fermo), nf = tt.filter(x => x.fermo).length, resta = {};
    if (puo('ore')) OreUI.tutti().forEach(y => { if (y.piano) resta[y.cantiere] = y.restano; });
    const gruppo = (et, l) => l.length ? `<div class="bil-testa" style="grid-column:1/-1;margin:6px 0 0"><h3>${et} (${l.length})</h3></div>${l.map(x => scheda(x, resta[x.cantiere])).join('')}` : '';
    return gruppo('🏗️ Cantieri', vivi.filter(x => !x.manutenzione)) + gruppo('🔧 Manutenzioni', vivi.filter(x => x.manutenzione)) + (nf ? `<div style="grid-column:1/-1"><button class="btn btn-outline" onclick="PiaUI.fermi()">${fermi ? 'Nascondi quelli fermi' : `Mostra anche quelli fermi (${nf})`}</button></div>` : '');
  }
  function cronogramma(squadre, da) {
    const ww = Pia.settimane(da), o = oggi(), tt = dati(squadre).filter(x => !x.fermo || ww.some(w => Pia.cella(squadre, x.cantiere, w).length)), gg = d => d.slice(8) + '/' + d.slice(5, 7);
    const riga = x => `<tr><td><strong>${x.manutenzione ? '🔧 ' : ''}${attr(x.cantiere)}</strong></td>${ww.map(w => { const l = Pia.cella(squadre, x.cantiere, w), passata = w.dom < o;
      return `<td>${l.map(s => `<button class="pia-pez${s.ora_dal ? ' pia-vis' : ''}" onclick="SqUI.squadra('${s.uid}')">${s.ora_dal ? gg(s.dal) + ' ' + s.ora_dal + ' · ' + s.persone.map(p => attr(p.nome.split(' ')[0])).join(', ') : s.persone.length + (s.persone.length === 1 ? ' persona' : ' persone') + (s.veicolo ? ' · ' + attr(s.veicolo) : '')}</button>`).join('') || (passata || x.manutenzione ? '' : `<button class="pia-pez pia-vuo" data-c="${attr(x.cantiere)}" onclick="SqUI.squadra(null, {cantiere: this.dataset.c, dal: '${w.lun < o ? o : w.lun}'})">senza squadra</button>`)}</td>`; }).join('')}</tr>`;
    return `<div class="card table-wrap" style="grid-column:1/-1"><table class="pia-cron"><thead><tr><th style="min-width:150px">Cantiere</th>${ww.map(w => `<th>${gg(w.lun)} - ${gg(w.dom)}</th>`).join('')}</tr></thead><tbody>${tt.sort((a, b) => a.manutenzione - b.manutenzione).map(riga).join('')}</tbody></table></div>`;
  }
  const daPreparare = squadre => squadre.filter(s => !s.al || s.al >= oggi()).map(s => ({ s, m: Pia.preparare(s, K.dati().soggiorni || [], oggi()) })).filter(x => x.m.length).sort((a, b) => a.s.dal.localeCompare(b.s.dal));
  function preparare(squadre) {
    return daPreparare(squadre).map(({ s, m }) => `<div class="card sq-card"><div class="sq-testa"><div><strong>${attr(s.cantiere)}</strong><div>${quando(s)} · ${s.persone.length} ${s.persone.length === 1 ? 'persona' : 'persone'}${s.aggiornato_da ? ' · scritta da ' + attr(s.aggiornato_da) : ''}</div></div></div><div>${m.map(([t, c]) => `<div style="padding:4px 0"><span class="badge ${c}" style="white-space:normal">${attr(t)}</span></div>`).join('')}</div>
      <div class="acq-az"><button class="btn btn-primary btn-xs" onclick="SqUI.squadra('${s.uid}')">Completa</button>${puo('alloggi') && m.some(x => /alloggio/.test(x[0])) ? `<button class="btn btn-outline btn-xs" onclick="document.getElementById('nav-alloggi').click()">Apri Alloggi</button>` : ''}${m.some(x => /oglio/.test(x[0])) ? `<button class="btn btn-ok btn-xs" onclick="SqUI.stampa('${s.uid}')">🖨️ Stampa foglio</button>` : ''}</div></div>`).join('') || '<div class="card" style="padding:22px;color:var(--muted)">Tutto pronto. 👍</div>';
  }
  // Nella pagina delle ore: le visite in programma, che anche la Produzione può segnare.
  function visite(squadre) {
    const l = squadre.filter(s => s.ora_dal && s.dal >= oggi()).sort((a, b) => (a.dal + a.ora_dal).localeCompare(b.dal + b.ora_dal));
    return `<div class="card"><div class="card-head"><h3>🔧 Manutenzioni in programma</h3><span><button class="btn btn-ok btn-xs" onclick="ExtUI.apri('')">+ Lavoro extra</button> <button class="btn btn-primary btn-xs no-print" onclick="SqUI.visita()">+ Visita di manutenzione</button></span></div>${l.length ? `<div class="table-wrap"><table><thead><tr><th>Quando</th><th>Dove</th><th>Chi</th><th>Veicolo</th><th></th></tr></thead><tbody>${l.map(s => `<tr><td style="white-space:nowrap"><strong>${formatDateIT(s.dal)}</strong> ${s.ora_dal}-${s.ora_al}</td><td>${attr(s.cantiere)}${K.segno(s)}${picc(attr(s.note || ''))}</td><td>${s.persone.map(p => attr(p.nome)).join(', ')}</td><td>${attr(s.veicolo || '-')}</td><td><button class="btn btn-outline btn-xs" onclick="SqUI.squadra('${s.uid}')">Modifica</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="card-body" style="color:var(--muted)">Nessuna visita in programma.</div>'}</div>`;
  }
  return { schede, cronogramma, preparare, visite, quanti: ss => daPreparare(ss).length, fermi() { fermi = !fermi; SqUI.render(); } };
})();
