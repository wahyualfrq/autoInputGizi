/*
 * core/readers.js
 * Mengubah berkas Word (.docx) dan PDF menjadi "grid" (baris x kolom) yang sama bentuknya
 * dengan sheet Excel, lalu diproses oleh GiziCore.extractGrids().
 * Semua pustaka (JSZip, pdf.js, DOMParser) diberikan dari luar agar modul ini bisa dipakai
 * di browser maupun di Node untuk pengujian.
 */
(function (root) {
  'use strict';

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const baseName = (n) => String(n || 'berkas').replace(/\.[^.]+$/, '').slice(0, 28);

  /* ================= Word (.docx) ================= */

  async function readDocx(JSZip, DOMParserCtor, buf, fileName) {
    let zip;
    try { zip = await JSZip.loadAsync(buf); }
    catch (e) { throw new Error('Berkas Word tidak bisa dibuka. Pastikan formatnya .docx (bukan .doc lama).'); }
    const f = zip.file('word/document.xml');
    if (!f) throw new Error('Bukan berkas .docx yang valid (word/document.xml tidak ada).');
    const doc = new DOMParserCtor().parseFromString(await f.async('string'), 'application/xml');
    const body = doc.getElementsByTagName('w:body')[0];
    if (!body) throw new Error('Isi dokumen Word tidak terbaca.');

    const kids = (node, name) => Array.from(node.childNodes).filter((n) => n.nodeName === name);

    function paraText(p) {
      let out = '';
      (function walk(n) {
        for (const c of Array.from(n.childNodes)) {
          if (c.nodeName === 'w:t') out += c.textContent;
          else if (c.nodeName === 'w:tab' || c.nodeName === 'w:br' || c.nodeName === 'w:cr') out += ' ';
          else if (c.childNodes && c.childNodes.length) walk(c);
        }
      })(p);
      return norm(out);
    }

    const rows = [];
    (function walkBody(node) {
      for (const el of Array.from(node.childNodes)) {
        if (el.nodeName === 'w:p') {
          const t = paraText(el);
          if (t) rows.push([t]);
        } else if (el.nodeName === 'w:tbl') {
          for (const tr of kids(el, 'w:tr')) {
            const cells = [];
            for (const tc of kids(tr, 'w:tc')) {
              const text = norm(kids(tc, 'w:p').map(paraText).filter(Boolean).join(' '));
              const pr = kids(tc, 'w:tcPr')[0];
              const gs = pr ? kids(pr, 'w:gridSpan')[0] : null;
              const span = gs ? Math.max(1, parseInt(gs.getAttribute('w:val'), 10) || 1) : 1;
              cells.push(text === '' ? null : text);
              for (let i = 1; i < span; i++) cells.push(null);
            }
            if (cells.some((c) => c !== null)) rows.push(cells);
          }
        } else if (el.nodeName === 'w:sdt' || el.nodeName === 'w:sdtContent') {
          walkBody(el);
        }
      }
    })(body);

    if (!rows.length) throw new Error('Dokumen Word kosong atau tidak berisi teks/tabel.');
    return [{ name: 'Word ' + baseName(fileName), rows, rt: '', rtFromTitles: true, kind: 'docx' }];
  }

  /* ================= PDF ================= */

  const FOOTER = /^(halaman|page|hal\.?)\s*\d+(\s*(\/|dari|of)\s*\d+)?$|^\d+\s*(\/|dari|of)\s*\d+$/i;
  const HEADER_WORDS = [
    ['ortu', /(orang\s*tua|ortu)/], ['ket', /^keterangan$/], ['tl', /^(tgl|tanggal)\.?\s*lahir$/],
    ['jk', /^(l\s*\/\s*p|jk|jenis\s*kelamin)$/], ['nik', /^nik(\s*balita)?$/], ['alamat', /^alamat/],
    ['nama', /^nama(\s*(balita|anak))?$/], ['no', /^no\.?$/],
  ];
  const headerKey = (t) => { const s = norm(t).toLowerCase(); for (const [k, re] of HEADER_WORDS) if (re.test(s)) return k; return null; };

  /** Item teks pdf.js → baris → sel (dipisah oleh celah lebar). */
  function pageLines(items) {
    const its = items
      .filter((i) => i.str !== undefined && norm(i.str) !== '')
      .map((i) => ({ s: i.str, x: i.transform[4], y: i.transform[5], w: i.width || 0, h: Math.abs(i.height || i.transform[3]) || 10 }));
    its.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of its) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - it.y) <= Math.max(2, it.h * 0.5)) last.items.push(it);
      else lines.push({ y: it.y, items: [it] });
    }
    return lines.map((ln) => {
      ln.items.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const it of ln.items) {
        const c = cells[cells.length - 1];
        if (c && it.x - c.x1 <= Math.max(5, it.h * 0.8)) { c.text += (it.x - c.x1 > it.h * 0.15 && !/\s$/.test(c.text) ? ' ' : '') + it.s; c.x1 = it.x + it.w; }
        else cells.push({ text: it.s, x0: it.x, x1: it.x + it.w });
      }
      cells.forEach((c) => { c.text = norm(c.text); });
      return cells.filter((c) => c.text !== '');
    }).filter((cells) => cells.length);
  }

  async function readPdf(pdfjsLib, buf, fileName) {
    let pdf;
    try {
      pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
    } catch (e) {
      throw new Error('PDF tidak bisa dibuka' + (e && e.name === 'PasswordException' ? ' (dilindungi kata sandi)' : '') + '.');
    }
    const rows = [];
    let totalItems = 0;
    let anchors = null; // [{x0,x1}] per kolom, dari baris header terakhir

    const place = (cells) => {
      // batas kolom = titik tengah antara akhir header kiri dan awal header kanan
      const n = anchors.length;
      const bounds = [-Infinity];
      for (let i = 1; i < n; i++) bounds.push((anchors[i - 1].x1 + anchors[i].x0) / 2);
      bounds.push(Infinity);
      const row = new Array(n).fill(null);
      for (const c of cells) {
        let idx = 0;
        for (let i = 0; i < n; i++) if (c.x0 + 2 >= bounds[i] && c.x0 + 2 < bounds[i + 1]) { idx = i; break; }
        row[idx] = row[idx] ? row[idx] + ' ' + c.text : c.text;
      }
      return row;
    };

    const isHeader = (cells) => {
      const keys = cells.map((c) => headerKey(c.text));
      return keys.filter(Boolean).length >= 3 && keys.includes('nama') && keys.includes('tl');
    };
    // Header yang terpotong ke 2 baris ("Nama Orang" / "Tua"): gabungkan baris kedua ke sel header yang bertumpuk.
    const looksLikeHeaderCont = (cells) => cells.every((c) => c.text.length <= 14 && !/\d/.test(c.text));
    const mergeHeader = (head, next) => {
      const out = head.map((c) => ({ text: c.text, x0: c.x0, x1: c.x1 }));
      for (const n of next) {
        const mid = (n.x0 + n.x1) / 2;
        const t = out.find((h) => mid >= h.x0 - 6 && mid <= h.x1 + 6);
        if (!t) return null;
        t.text = norm(t.text + ' ' + n.text);
        t.x0 = Math.min(t.x0, n.x0); t.x1 = Math.max(t.x1, n.x1);
      }
      return out;
    };

    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      totalItems += tc.items.length;
      const lines = pageLines(tc.items);
      for (let li = 0; li < lines.length; li++) {
        let cells = lines[li];
        const joined = cells.map((c) => c.text).join(' ');
        if (FOOTER.test(joined)) continue;

        // header (dengan kemungkinan terpotong 2 baris)
        let head = null;
        if (isHeader(cells)) head = cells;
        else if (li + 1 < lines.length && looksLikeHeaderCont(lines[li + 1])) {
          const m = mergeHeader(cells, lines[li + 1]);
          if (m && isHeader(m)) { head = m; li++; }
        }
        if (head) {
          // baris kedua header juga bisa ada walau baris pertama sudah lolos sendiri
          if (head === cells && li + 1 < lines.length && looksLikeHeaderCont(lines[li + 1])) {
            const m = mergeHeader(cells, lines[li + 1]);
            if (m) { head = m; li++; }
          }
          anchors = head.map((c) => ({ x0: c.x0, x1: c.x1 }));
          rows.push(head.map((c) => c.text));
          continue;
        }

        const isTitle = cells.length <= 2 && /(data|daftar)\s+(balita|ibu)|\brt\.?\s*\d+/i.test(joined) && !/^\d+\s/.test(joined);
        if (isTitle || !anchors) { rows.push([joined]); if (isTitle && /(data|daftar)\s+(balita|ibu)/i.test(joined)) anchors = null; continue; }
        rows.push(place(cells));
      }
    }

    if (totalItems < 5) {
      throw new Error('PDF ini tidak berisi teks (kemungkinan hasil scan/foto). Ekstensi belum bisa membaca gambar (tanpa OCR). Ketik ulang ke Excel atau gunakan PDF hasil ekspor Word/Excel.');
    }
    if (!rows.length) throw new Error('Tidak ada teks yang terbaca dari PDF.');
    return [{ name: 'PDF ' + baseName(fileName), rows, rt: '', rtFromTitles: true, merge: true, kind: 'pdf' }];
  }

  const api = { readDocx, readPdf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziReaders = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
