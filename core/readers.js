/*
 * core/readers.js
 * Mengubah berkas Word (.docx) dan PDF menjadi "grid" (baris x kolom) yang sama bentuknya
 * dengan sheet Excel, lalu diproses oleh GiziCore.extractGrids().
 * Semua pustaka (JSZip, pdf.js, DOMParser) diberikan dari luar agar modul ini bisa dipakai
 * di browser maupun di Node untuk pengujian.
 */
(function (root) {
  'use strict';

  /* awalan ' (atau kutip lengkung) sebelum angka = penanda teks di Excel/Word/PDF: dibuang, yang dibaca angkanya saja */
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().replace(/^['‘’ʼ`´]+\s*(?=\d)/, '');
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
  // Satu sumber kebenaran untuk kata header: GiziCore.headerKey (clean.js harus dimuat lebih dulu).
  const coreKey = () => root.GiziCore || (typeof require !== 'undefined' ? require('./clean.js') : null);
  const headerKey = (t) => { const c = coreKey(); if (c && c.headerKey) return c.headerKey(t); const s = norm(t).toLowerCase(); for (const [k, re] of HEADER_WORDS) if (re.test(s)) return k; return null; };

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
      const out = cells.filter((c) => c.text !== '');
      out.y = ln.y;
      out.h = Math.max(...ln.items.map((i) => i.h), 8);
      return out;
    }).filter((cells) => cells.length);
  }

  /**
   * Teks yang terlipat ke beberapa baris sering diletakkan di tengah tinggi baris: sebagian baris lanjutan
   * muncul SEBELUM baris bernomor ("Rana Aqila" / [3 ... NIK ...] / "Humairoh"). Baris lanjutan dipindah
   * ke baris bernomor yang paling dekat secara vertikal, supaya penggabungan berikutnya benar.
   */
  function reorderPrefixLines(rows) {
    const isMain = (r) => r._data && /^\d+\.?$/.test(String(r[0] || '').trim());
    const seq = [];            // { r } baris biasa | { b } blok (baris bernomor + lanjutannya)
    let lastBlock = null;      // blok terakhir (juga dari halaman sebelumnya)
    let i = 0;
    while (i < rows.length) {
      if (!rows[i]._data) { seq.push({ r: rows[i] }); lastBlock = null; i++; continue; }
      let j = i;
      while (j < rows.length && rows[j]._data && rows[j]._p === rows[i]._p) j++;
      const seg = rows.slice(i, j);
      const blocks = [];
      seg.forEach((r, k) => { if (isMain(r)) blocks.push({ main: r, k, pre: [], post: [] }); });
      seg.forEach((r, k) => {
        if (isMain(r)) return;
        let prevB = null, nextB = null;
        blocks.forEach((b) => { if (b.k < k) prevB = b; if (b.k > k && !nextB) nextB = b; });
        // Baris lanjutan ikut baris bernomor SESUDAHNYA hanya bila nyaris sejajar (sel rata tengah);
        // selain itu ia lanjutan dari baris bernomor SEBELUMNYA (termasuk di halaman sebelumnya).
        const dekatNext = nextB && (r._y - nextB.main._y) < 0.8 * (r._h || 10);
        if (dekatNext) nextB.pre.push(r);
        else if (prevB) prevB.post.push(r);
        else if (lastBlock) lastBlock.post.push(r);
        else if (nextB) nextB.pre.push(r);
        else seq.push({ r });
      });
      blocks.forEach((b) => { seq.push({ b }); lastBlock = b; });
      i = j;
    }
    const out = [];
    seq.forEach((e) => {
      if (e.r) out.push(e.r);
      else { out.push(e.b.main); e.b.pre.forEach((r) => out.push(r)); e.b.post.forEach((r) => out.push(r)); }
    });
    rows.length = 0;
    out.forEach((r) => rows.push(r));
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
    let firstIsNo = false;

    const place = (cells) => {
      cells = cells.slice();
      // batas kolom = titik tengah antara akhir header kiri dan awal header kanan
      const n = anchors.length;
      const bounds = [-Infinity];
      for (let i = 1; i < n; i++) bounds.push((anchors[i - 1].x1 + anchors[i].x0) / 2);
      bounds.push(Infinity);
      const row = new Array(n).fill(null);
      // "2 Dini anjani": nomor urut dan nama menyatu di satu sel karena celahnya sempit → pisahkan nomor ke kolom NO.
      if (firstIsNo && n > 1) {
        const out = [];
        for (const c of cells) {
          const m = !out.length && c.x0 < bounds[1] && /^(\d{1,3})\.?\s+(\S.*)$/.exec(c.text);
          if (m) {
            const frac = (c.text.length - m[2].length) / c.text.length;
            const x0 = c.x0 + (c.x1 - c.x0) * frac;
            out.push({ text: m[1], x0: c.x0, x1: c.x0 + 4 }, { text: m[2], x0: x0, x1: c.x1, forceNotFirst: true });
          } else out.push(c);
        }
        cells = out;
      }
      for (const c of cells) {
        let idx = 0;
        const cx = (c.x0 + c.x1) / 2;   // titik tengah sel: tahan terhadap header yang rata tengah sementara datanya rata kiri
        for (let i = 0; i < n; i++) if (cx >= bounds[i] && cx < bounds[i + 1]) { idx = i; break; }
        if (idx === 0 && firstIsNo && n > 1 && (c.forceNotFirst || !/^\d{1,3}\.?$/.test(c.text))) idx = 1;   // kolom NO hanya berisi nomor; nama rata kiri bisa jatuh di kiri batas
        row[idx] = row[idx] ? row[idx] + ' ' + c.text : c.text;
      }
      return row;
    };

    const isHeader = (cells) => {
      const keys = cells.map((c) => headerKey(c.text));
      return keys.filter(Boolean).length >= 3 && keys.includes('nama') && keys.includes('tl');
    };
    // Header yang terpotong ke 2 baris ("Nama Orang" / "Tua"): gabungkan baris kedua ke sel header yang bertumpuk.
    const looksLikeHeaderCont = (cells, head) => cells.every((c) => c.text.length <= 14 && !/\d/.test(c.text)) && (!head || (head.y - cells.y) <= 1.7 * (head.h || 10));   // harus rapat di bawah header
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
        else if (li + 1 < lines.length && looksLikeHeaderCont(lines[li + 1], cells)) {
          const m = mergeHeader(cells, lines[li + 1]);
          if (m && isHeader(m)) { head = m; li++; }
        }
        if (head) {
          // baris kedua header juga bisa ada walau baris pertama sudah lolos sendiri
          if (head === cells && li + 1 < lines.length && looksLikeHeaderCont(lines[li + 1], cells)) {
            const m = mergeHeader(cells, lines[li + 1]);
            if (m) { head = m; li++; }
          }
          anchors = head.map((c) => ({ x0: c.x0, x1: c.x1 }));
          firstIsNo = headerKey(head[0].text) === 'no';
          rows.push(head.map((c) => c.text));
          continue;
        }

        const isTitle = cells.length <= 2 && /(data|daftar)\s+(balita|ibu)|\brt\.?\s*\d+/i.test(joined) && !/^\d+\s/.test(joined);
        if (isTitle || !anchors) { rows.push([joined]); if (isTitle && /(data|daftar)\s+(balita|ibu)/i.test(joined)) anchors = null; continue; }
        const prow = place(cells);
        prow._y = cells.y; prow._h = cells.h; prow._p = p; prow._data = true;
        rows.push(prow);
      }
    }
    reorderPrefixLines(rows);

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
