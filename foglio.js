// Legge un file Excel (.xlsx, o .xls salvato da PriMus) dentro il browser: nessun programma in più e il file non parte dal PC.
const Foglio = {
  async leggi(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), td = new TextDecoder();
    if (b[0] === 0xD0 && b[1] === 0xCF) throw new Error('Questo è il vecchio formato di Excel: aprilo in Excel e salvalo come «Cartella di lavoro di Excel (.xlsx)».');
    let fine = b.length - 22; while (fine >= 0 && v.getUint32(fine, true) !== 0x06054b50) fine--;
    if (fine < 0) throw new Error('Il file non è un foglio Excel.');
    const voci = new Map(); let p = v.getUint32(fine + 16, true);
    for (let i = v.getUint16(fine + 10, true); i > 0; i--) { const n = v.getUint16(p + 28, true); voci.set(td.decode(b.subarray(p + 46, p + 46 + n)), { metodo: v.getUint16(p + 10, true), lungo: v.getUint32(p + 20, true), da: v.getUint32(p + 42, true) }); p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
    const apri = async nome => {
      const e = voci.get(nome); if (!e) return ''; const da = e.da + 30 + v.getUint16(e.da + 26, true) + v.getUint16(e.da + 28, true), dati = b.subarray(da, da + e.lungo);
      const t = e.metodo ? await new Response(new Blob([dati]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : td.decode(dati);
      return t.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1');
    };
    const at = (t, n) => (new RegExp('(?:^|\\s)' + n + '="([^"]*)"').exec(t) || [])[1], testo = s => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[n] ?? m).replace(/_x000D_\r?\n?|\r\n?/g, '\n'), scritte = x => testo([...x.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''));
    const libro = await apri('xl/workbook.xml'); if (!libro) throw new Error('Il file non è un foglio Excel.');
    const comuni = [...(await apri('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(m => scritte(m[1] || '')), rel = new Map([...(await apri('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b([^>]*)>/g)].map(m => [at(m[1], 'Id'), at(m[1], 'Target')])), fogli = [];
    for (const m of libro.matchAll(/<sheet\b([^>]*)>/g)) {
      const dove = (rel.get(at(m[1], 'r:id') || at(m[1], '\\w+:id')) || '').replace(/^\//, ''), righe = {};
      for (const c of (await apri(dove.startsWith('xl/') ? dove : 'xl/' + dove)).matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const tipo = at(c[1], 't'), rif = /^([A-Z]+)(\d+)$/.exec(at(c[1], 'r') || ''), val = (/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1]; if (!rif) continue;
        const x = tipo === 'inlineStr' ? scritte(c[2] || '') : val == null ? '' : tipo === 's' ? comuni[Number(val)] ?? '' : tipo === 'str' || tipo === 'e' ? testo(val) : Number(val);
        if (x !== '') (righe[rif[2]] ||= {})[[...rif[1]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0)] = x;
      }
      fogli.push({ nome: testo(at(m[1], 'name') || ''), righe });
    }
    return fogli;
  }
};
if (typeof module !== 'undefined') module.exports = Foglio;
