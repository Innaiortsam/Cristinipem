// Dettaglio di assenze e festività e calcolo del lordo. Non cambia Regole.riepilogo.
(function (g) {
  const R = g.Regole, ORDINE = ['Malattia', 'Ferie', 'Riposo', 'Permesso', 'Assente', 'Altro'];
  const pad = n => String(n).padStart(2, '0');
  const sposta = (iso, n) => { const [y, m, d] = iso.split('-').map(Number), t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
  const giorniMese = ym => { const [y, m] = ym.split('-').map(Number); return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${ym}-${pad(i + 1)}`); };
  const presente = r => r.presenza === 'Presente' || R.ore(r) > 0;

  // recs: tutti i rapporti della persona. Ogni giorno del mese finisce in una sola casella.
  function giorni(recs, ym, dal, oggi) {
    const per = {}; recs.forEach(r => { if (r.data) (per[r.data] ??= []).push(r); });
    const primo = dal || Object.keys(per).sort()[0] || '9999';
    return giorniMese(ym).map(iso => {
      const rr = per[iso] || [], x = R.giorno(iso, rr), fest = R.festivo(iso), feriale = R.feriale(iso), nomi = rr.map(r => String(r.presenza || '').trim());
      let tipo = '';
      if (x.presente) tipo = 'Presente';
      else if (rr.length) tipo = ORDINE.find(t => nomi.includes(t)) || 'Altro';
      else if (feriale && iso < oggi && iso >= primo) tipo = 'Senza rapporto';
      let malattia = 0;
      if (tipo === 'Malattia') for (let d = iso; (per[d] || []).some(r => String(r.presenza).trim() === 'Malattia') && !(per[d] || []).some(presente); d = sposta(d, -1)) malattia++;
      return { iso, tipo, x, fest, feriale, malattia, pagata: x.assenza > 0, festDovuta: fest && iso <= oggi && (!dal || iso >= dal) };
    });
  }

  function dettaglio(recs, mesi, dal, oggi) {
    const s = { festivita: 0, festLavorate: 0, weekend: 0, 'Senza rapporto': 0, senza: [] }; ORDINE.forEach(t => { s[t] = 0; });
    mesi.forEach(ym => giorni(recs, ym, dal, oggi).forEach(d => {
      if (d.festDovuta) { s.festivita++; if (d.x.presente) s.festLavorate++; }
      if (!d.tipo || d.tipo === 'Presente') return;
      if (d.feriale) s[d.tipo]++; else if (d.tipo === 'Malattia') s.weekend++;
      if (d.tipo === 'Senza rapporto') s.senza.push(d.iso);
    }));
    return s;
  }

  // Le stesse voci e lo stesso totale di Regole.riepilogo, con le sole tariffe della scheda del dipendente.
  function righe(st, d, percFestivo) {
    const out = [], riga = (voce, q, tariffa) => { if (q > 0) out.push({ voce, q, tariffa, importo: q * tariffa }); };
    riga('Ore ordinarie', st.ord, st.tarOrd); riga('Straordinario', st.str, st.tarStr); riga(`Lavoro festivo +${percFestivo}%`, st.festivo, st.tarOrd * (1 + percFestivo / 100)); riga('Trasferta', st.trasf, st.tarTrasf);
    riga('Festività', st.festPag, st.tarOrd); riga('Ferie', d.Ferie * 8, st.tarOrd); riga('Malattia', d.Malattia * 8, st.tarOrd); riga('Riposo', d.Riposo * 8, st.tarOrd);
    riga('Altre assenze pagate', st.assenze - (d.Ferie + d.Malattia + d.Riposo) * 8, st.tarOrd);
    return out;
  }
  g.Busta = { giorni, dettaglio, righe };
})(typeof window === 'undefined' ? globalThis : window);

if (typeof document !== 'undefined') window.BustaUI = (() => {
  const $ = i => document.getElementById(i), n1 = x => String(Math.round(x * 100) / 100).replace('.', ','), euro = formatEuroIT;
  const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  function render(dip, mese, st) {
    const rr = DB_DATA.rapporti.filter(r => r.dipendente === dip), t = getDipendenteRates(dip), mesi = mese ? [mese] : [...new Set(rr.map(r => (r.data || '').slice(0, 7)).filter(Boolean))], d = Busta.dettaglio(rr, mesi, t.dal, oggi());
    const box = (nome, gg, sub, cls, pagato) => `<div class="kpi ${cls}"><div class="k-label">${nome}</div><div class="k-val">${gg} gg</div><div class="k-sub">${pagato ? `${gg * 8} h · ${t.tarOrd ? euro(gg * 8 * t.tarOrd) : 'tariffa non visibile'}` : 'Non pagati'}${sub ? '<br>' + sub : ''}</div></div>`;
    const senza = d.senza.length ? `⚠️ ${d.senza.length} gg senza rapporto da verificare: ${d.senza.slice(0, 6).map(x => x.slice(8) + '/' + x.slice(5, 7)).join(', ')}${d.senza.length > 6 ? '…' : ''}` : '';
    $('rdAssenze').innerHTML = box('🤒 Malattia', d.Malattia, d.weekend ? `+ ${d.weekend} gg di sabato, domenica o festivi` : '', '', true) + box('🎉 Festività', d.festivita, d.festLavorate ? `di cui ${d.festLavorate} ${d.festLavorate > 1 ? 'lavorate' : 'lavorata'}: le ore sono in Lavoro Festivo` : '', '', true)
      + box('🛌 Riposo', d.Riposo, '', '', true) + box('🏖️ Ferie', d.Ferie, '', '', true) + box('🕒 Permesso e altro', d.Permesso + d.Altro, '', '', false) + box('❌ Assente ingiustificato', d.Assente, senza, d.Assente || senza ? 'warn' : '', false);

    const righe = Busta.righe(st, d, Number(DB_DATA.percFestivo ?? 50));
    $('rdCalcolo').innerHTML = `<div class="card"><div class="card-head"><h3>🧮 Calcolo del lordo</h3></div><div class="table-wrap"><table><thead><tr><th>Voce</th><th class="num">Ore</th><th class="num">Tariffa</th><th class="num">Importo</th></tr></thead><tbody>
      ${righe.map(r => `<tr><td>${r.voce}</td><td class="num">${n1(r.q)} h</td><td class="num">${r.tariffa ? euro(r.tariffa) : '-'}</td><td class="num"><strong>${euro(r.importo)}</strong></td></tr>`).join('') || '<tr><td colspan="4">Nessuna registrazione nel periodo</td></tr>'}
      <tr style="background:#F0F9FF"><td colspan="3"><strong>Totale lordo</strong></td><td class="num"><strong>${euro(st.euroTot)}</strong></td></tr></tbody></table></div>
      <p style="font-size:12px;color:var(--muted);margin:0;padding:12px 20px">Tariffe della scheda del dipendente. Senza trattenute.</p></div>`;
  }
  return { render };
})();
