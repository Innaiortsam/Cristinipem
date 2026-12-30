// Regola unica di ore e compensi (stima interna, non è una busta paga). Usata da ufficio.html e index.html.
(function (g) {
  const FISSE = ['01-01', '01-06', '04-25', '05-01', '06-02', '08-15', '11-01', '12-08', '12-25', '12-26'];
  const PAGATE = ['Ferie', 'Malattia', 'Riposo'];
  const dow = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getDay(); };

  function pasquetta(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
    const h = (19 * a + b - d - Math.floor((b - f + 1) / 3) + 15) % 30, k = c % 4;
    const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const t = new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 2);
    return `${y}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  }
  function festivo(iso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
    const y = Number(iso.slice(0, 4)), md = iso.slice(5);
    return FISSE.includes(md) || (md === '10-04' && y >= 2026) || iso === pasquetta(y); // San Francesco: dal 2026
  }
  const feriale = iso => dow(iso) !== 0 && dow(iso) !== 6 && !festivo(iso);
  function giorniLavorativi(ym) {
    const [y, m] = ym.split('-').map(Number);
    let n = 0;
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) if (feriale(`${ym}-${String(d).padStart(2, '0')}`)) n++;
    return n;
  }

  const viaggio = r => Math.max(0, Number(r.viaggio) || 0);
  // Ore lavorate, già senza pausa e senza viaggio.
  function ore(r) {
    const o = Number(r.ore);
    if (r.ore !== '' && o > 0) return o;
    if (viaggio(r) > 0 || !r.inizio || !r.fine) return 0;
    const min = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    const diff = (min(r.fine) - min(r.inizio)) / 60 - (Number(r.pausa) || 0);
    return diff > 0 ? diff : 0;
  }
  const presente = r => r.presenza === 'Presente' || ore(r) > 0;
  const assenzaPagata = r => r.assenzaPagata === true || PAGATE.includes(String(r.presenza || '').trim());

  const andataRitorno = r => { const m = String(r.trasferta || '').toLowerCase(); return m.includes('andata') && m.includes('ritorno'); };

  // Un giorno di una persona, anche con più cantieri. Accordo aziendale per chi va e torna in giornata:
  // al massimo 8 h di lavoro, più sempre 1 h di trasferta riconosciuta dall'azienda. "reali" conserva le ore registrate.
  function giorno(iso, recs) {
    const pres = recs.filter(presente);
    const reali = pres.reduce((s, r) => s + ore(r), 0), fest = festivo(iso);
    let lav = reali, via = pres.reduce((s, r) => s + viaggio(r), 0), accordo = false;
    if (pres.some(andataRitorno)) {
      accordo = reali > 8; lav = Math.min(8, reali); via = 1;
    }
    return {
      presente: pres.length > 0, reali, accordo, lavorate: lav, festivo: fest ? lav : 0,
      ord: fest ? 0 : Math.min(8, lav), str: fest ? 0 : Math.max(0, lav - 8),
      viaggio: via,
      assenza: !pres.length && feriale(iso) && recs.some(assenzaPagata) ? 8 : 0
    };
  }

  // Ore e viaggio di ogni rapporto dopo l'accordo del giorno, divisi in proporzione fra i cantieri.
  // Va passato l'elenco completo, non solo un cantiere.
  function quote(recs) {
    const gruppi = new Map(), out = new Map();
    recs.filter(presente).forEach(r => { const k = r.data + '|' + r.dipendente; gruppi.has(k) ? gruppi.get(k).push(r) : gruppi.set(k, [r]); });
    gruppi.forEach(rr => {
      const g = giorno(rr[0].data, rr), via = rr.reduce((s, r) => s + viaggio(r), 0), ar = rr.filter(andataRitorno);
      rr.forEach(r => out.set(r, {
        ore: g.reali ? ore(r) * g.lavorate / g.reali : 0,
        viaggio: via ? viaggio(r) * g.viaggio / via : (ar.includes(r) ? g.viaggio / ar.length : 0)
      }));
    });
    return out;
  }

  // Andata + ritorno in giornata: orario concordato 08:00-17:00 con 1 h di pranzo, sempre modificabile da chi compila.
  function orarioAndataRitorno(sel, idInizio, idFine, idPausa) {
    const si = sel.value === 'Andata + Ritorno', campo = id => document.getElementById(id);
    let nota = sel.parentElement.querySelector('.nota-ar');
    if (!nota) { nota = document.createElement('div'); nota.className = 'nota-ar'; nota.style.cssText = 'font-size:12px;color:#0077B3;margin-top:4px;'; sel.parentElement.appendChild(nota); }
    nota.textContent = si ? 'Orario impostato: 08:00 - 17:00, pranzo 1 h. Se è stato diverso, correggilo.' : '';
    if (si) { campo(idInizio).value = '08:00'; campo(idFine).value = '17:00'; campo(idPausa).value = '1'; setTimeout(() => { nota.textContent = ''; }, 10000); }
  }

  const isoOggi = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // Festività infrasettimanali già passate del mese, non lavorate: 8 h pagate a chi risulta in forza.
  function festivitaPagate(ym, giorni, dal, oggi) {
    const [y, m] = ym.split('-').map(Number);
    let n = 0;
    for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) {
      const iso = `${ym}-${String(d).padStart(2, '0')}`;
      if (festivo(iso) && dow(iso) % 6 !== 0 && iso <= oggi && (!dal || iso >= dal) && !(giorni[iso] || []).some(presente)) n += 8;
    }
    return n;
  }

  // Riepilogo: lo straordinario nasce solo quando il mese supera la soglia.
  function riepilogo(recs, tariffe, percFestivo, oggi) {
    const mesi = {};
    recs.forEach(r => { if (r.data) ((mesi[r.data.slice(0, 7)] ??= {})[r.data] ??= []).push(r); });
    const s = { gg: 0, ord: 0, str: 0, festivo: 0, trasf: 0, assenze: 0, festPag: 0, tot: 0, totalTarget: 0, totalGiustDays: 0 };
    Object.entries(mesi).forEach(([ym, giorni]) => {
      let normali = 0, giust = 0;
      s.festPag += festivitaPagate(ym, giorni, (tariffe || {}).dal, oggi || isoOggi());
      Object.entries(giorni).forEach(([iso, rr]) => {
        const g = giorno(iso, rr);
        if (g.presente) s.gg++;
        if (g.assenza) giust++;
        normali += g.lavorate - g.festivo;
        s.festivo += g.festivo; s.trasf += g.viaggio; s.assenze += g.assenza; s.tot += g.lavorate;
      });
      const soglia = Math.max(0, (giorniLavorativi(ym) - giust) * 8);
      s.ord += Math.min(normali, soglia); s.str += Math.max(0, normali - soglia);
      s.totalTarget += soglia; s.totalGiustDays += giust;
    });
    const t = tariffe || { tarOrd: 0, tarStr: 0, tarTrasf: 0 }, p = 1 + (Number(percFestivo) || 0) / 100;
    s.euroOrd = s.ord * t.tarOrd; s.euroStr = s.str * t.tarStr; s.euroFest = s.festivo * t.tarOrd * p;
    s.euroTrasf = s.trasf * t.tarTrasf; s.euroAss = (s.assenze + s.festPag) * t.tarOrd;
    s.euroTot = s.euroOrd + s.euroStr + s.euroFest + s.euroTrasf + s.euroAss;
    return { ...s, ...t };
  }
  g.Regole = { festivo, feriale, giorniLavorativi, ore, viaggio, giorno, quote, orarioAndataRitorno, riepilogo, assenzaPagata };
})(typeof window === 'undefined' ? globalThis : window);
