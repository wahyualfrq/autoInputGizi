/*
 * core/clean.js
 * Pembersihan data balita dari Excel posyandu. Tidak bergantung pada website.
 * Prinsip: hanya merapikan FORMAT. Isi data asli tidak pernah diubah atau ditebak.
 *
 * Dipakai di browser (global GiziCore) dan di Node (module.exports) untuk pengujian.
 */
(function (root) {
  'use strict';

  /* ---------- util dasar ---------- */

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const pad2 = (n) => String(n).padStart(2, '0');

  // Pola header kolom (setelah huruf kecil + rapikan spasi).
  const HEADERS = [
    ['ortu', /(orang\s*tua|ortu)/],
    ['ket', /^keterangan$/],
    ['tl', /^(tgl|tanggal)\.?\s*lahir$/],
    ['jk', /^(l\s*\/\s*p|jk|jenis\s*kelamin)$/],
    ['nik', /^nik(\s*balita)?$/],
    ['alamat', /^alamat/],
    ['nama', /^nama(\s*(balita|anak))?$/],
    ['no', /^no\.?$/],
  ];

  function headerKey(text) {
    const t = norm(text).toLowerCase();
    if (!t) return null;
    for (const [key, re] of HEADERS) if (re.test(t)) return key;
    return null;
  }

  /* ---------- tanggal ---------- */

  function serialToYMD(serial) {
    // Excel: hari ke-0 = 1899-12-30 (sudah memperhitungkan bug 1900).
    const ms = Math.round(serial) * 86400000 + Date.UTC(1899, 11, 30);
    const d = new Date(ms);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
  }

  function validYMD(y, m, d) {
    if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }

  /** @returns {{dmy:string, y:number, m:number, d:number, note:string|null, changed:boolean}|{error:string}|null} */
  function parseTanggal(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number') {
      const { y, m, d } = serialToYMD(raw);
      if (!validYMD(y, m, d)) return { error: 'tanggal tidak valid (' + raw + ')' };
      return { dmy: pad2(d) + '-' + pad2(m) + '-' + y, y, m, d, changed: true, note: 'angka serial Excel ' + raw };
    }
    const s = norm(raw);
    if (!s) return null;
    const mt = s.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2,4})$/);
    if (!mt) return { error: 'format tanggal tidak dikenali (' + s + ')' };
    let d = +mt[1], m = +mt[2], y = +mt[3];
    if (mt[3].length === 2) return { error: 'tahun 2 digit, perlu dicek (' + s + ')' };
    if (!validYMD(y, m, d)) return { error: 'tanggal tidak valid (' + s + ')' };
    const dmy = pad2(d) + '-' + pad2(m) + '-' + y;
    return { dmy, y, m, d, changed: dmy !== s, note: dmy !== s ? 'format ' + s : null };
  }

  /* ---------- NIK ---------- */

  function nikToText(raw) {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw.toFixed(0) : '';
    return String(raw).replace(/\s+/g, '').replace(/^'+/, '');
  }

  /**
   * Analisis NIK tanpa mengubah nilainya.
   * status: ok | kosong | nonangka | panjang | tgl_aneh
   */
  function analyzeNik(nik) {
    if (!nik) return { status: 'kosong', msg: 'NIK kosong' };
    if (/\D/.test(nik)) return { status: 'nonangka', msg: 'NIK mengandung selain angka' };
    if (nik.length !== 16) return { status: 'panjang', msg: 'NIK ' + nik.length + ' digit (seharusnya 16)' };
    let dd = +nik.substr(6, 2);
    const mm = +nik.substr(8, 2);
    const yy = nik.substr(10, 2);
    const jk = dd > 40 ? 'P' : 'L';
    if (dd > 40) dd -= 40;
    if (dd < 1 || dd > 31 || mm < 1 || mm > 12) {
      return { status: 'tgl_aneh', msg: 'tanggal di dalam NIK tidak masuk akal', jk: null };
    }
    return { status: 'ok', jk, dd, mm, yy };
  }

  function normJK(raw) {
    const s = norm(raw).toUpperCase();
    if (!s) return '';
    if (s === 'L' || s.startsWith('LAKI')) return 'L';
    if (s === 'P' || s.startsWith('PEREMPUAN') || s === 'W') return 'P';
    return '?';
  }

  /* ---------- tahap 1: ekstrak data mentah dari workbook ---------- */

  function cellValue(ws, r, c, XLSX) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (!cell || cell.v === undefined || cell.v === null || cell.v === '') return null;
    if (cell.t === 'n') return cell.v;
    if (cell.t === 'b') return String(cell.v);
    return norm(cell.v) === '' ? null : String(cell.v);
  }

  const asText = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? String(v) : norm(v));
  const isEmpty = (v) => v === null || v === undefined || (typeof v === 'string' && norm(v) === '');

  function rtFromSheetName(name) {
    const m = String(name).match(/(\d+)/);
    return m ? m[1] : '';
  }

  /**
   * Inti pembacaan: bekerja pada "grid" (baris x kolom) dari sumber mana pun (xlsx, docx, pdf).
   * grid = { name, rows: [[nilai|null,...],...], rt?: string, rtFromTitles?: boolean, merge?: boolean }
   *  - rt          : nomor RT tetap (xlsx: dari nama sheet)
   *  - rtFromTitles: ambil RT dari baris judul (docx/pdf)
   *  - merge       : gabungkan baris lanjutan (teks yang terpotong ke baris berikutnya, khas PDF)
   * Semua grid digabung menjadi satu daftar balita.
   */
  function extractGrids(grids) {
    const records = [];
    const claimed = {};
    const sheets = [];

    for (const g of grids) {
      const info = { name: g.name, count: 0, sawBalita: false, sawIbu: false, sawHeader: false, ringkasan: false, hasJk: null };
      let section = null;
      let cols = null;
      let rt = g.rt || '';
      let prev = null;

      for (let r = 0; r < g.rows.length; r++) {
        const cells = g.rows[r] || [];
        const filled = [];
        cells.forEach((v, c) => { if (!isEmpty(v)) filled.push([v, c]); });
        if (!filled.length) continue;
        const first = asText(filled[0][0]).toLowerCase();

        // ringkasan di sheet "2026": "Balita : 70 Orang"
        const cm = first.match(/^(balita|ibu hamil|ibu menyusui|total)\s*:\s*(\d+)/);
        if (cm) { claimed[cm[1]] = +cm[2]; info.ringkasan = true; continue; }

        // judul bagian
        if (filled.length <= 2 && /(data\s+balita|daftar\s+balita)/.test(first)) {
          section = 'balita'; cols = null; prev = null; info.sawBalita = true;
          if (g.rtFromTitles) { const m = first.match(/\brt\.?\s*0*(\d+)/); if (m) rt = m[1]; }
          continue;
        }
        if (filled.length <= 2 && /(data|daftar)\s+ibu/.test(first)) {
          section = 'ibu'; cols = null; prev = null; info.sawIbu = true;
          if (g.rtFromTitles) { const m = first.match(/\brt\.?\s*0*(\d+)/); if (m) rt = m[1]; }
          continue;
        }
        if (g.rtFromTitles && filled.length <= 2 && /\brt\.?\s*0*\d+/.test(first) && !cols) {
          const m = first.match(/\brt\.?\s*0*(\d+)/); if (m) rt = m[1];
        }

        // baris header
        const hits = [];
        for (const [v, c] of filled) { const k = typeof v === 'string' ? headerKey(v) : null; if (k) hits.push([k, c]); }
        if (hits.length >= 3 && hits.some(([k]) => k === 'nama') && hits.some(([k]) => k === 'tl')) {
          cols = {};
          for (const [k, c] of hits) if (cols[k] === undefined) cols[k] = c;
          info.sawHeader = true;
          prev = null;
          // Tanpa judul "DATA BALITA ..." : anggap tabel balita, kecuali ada kolom Keterangan (tabel ibu).
          if (section === null) section = cols.ket !== undefined ? 'ibu' : 'balita';
          if (section === 'balita') { info.sawBalita = true; info.hasJk = info.hasJk === true || cols.jk !== undefined; }
          continue;
        }

        if (section !== 'balita' || !cols) continue;

        const get = (k) => (cols[k] === undefined ? null : (isEmpty(cells[cols[k]]) ? null : cells[cols[k]]));
        const nama = asText(get('nama'));

        // baris lanjutan (PDF): kolom "No" kosong → teks milik baris sebelumnya
        if (g.merge && prev && cols.no !== undefined && get('no') === null) {
          const add = (field, v) => { const t = asText(v); if (t) { prev[field] = prev[field] ? prev[field] + ' ' + t : t; prev.merged = true; } };
          // angka (NIK, tanggal) yang terpotong disambung tanpa spasi
          const addRaw = (field, v) => { const t = asText(v); if (t) { prev[field] = prev[field] !== null && prev[field] !== undefined ? String(prev[field]) + t : t; prev.merged = true; } };
          // nama yang terpotong di tengah kata ("Muhamma" / "d Azril"): sambung tanpa spasi bila lanjutan diawali 1-2 huruf kecil
          const addName = (field, v) => {
            const t = asText(v);
            if (!t) return;
            const tok = t.split(' ')[0];
            if (prev[field] && /^[a-z]/.test(t) && tok.length <= 2) { prev[field] += t; prev.merged = true; } else add(field, v);
          };
          addName('nama', get('nama')); add('alamat', get('alamat')); addName('ortu', get('ortu'));
          addRaw('nik', get('nik')); addRaw('tl', get('tl'));
          if ((prev.jk === null || prev.jk === undefined) && get('jk') !== null) prev.jk = get('jk');
          continue;
        }

        const anyData = ['tl', 'nik', 'alamat', 'ortu', 'jk'].some((k) => get(k) !== null);
        if (!nama && !anyData) continue;
        const rec = {
          sheet: g.name, baris: String(r + 1), rt,
          nama, jk: get('jk'), tl: get('tl'), nik: get('nik'),
          alamat: asText(get('alamat')), ortu: asText(get('ortu')),
          hasCols: { nik: cols.nik !== undefined, alamat: cols.alamat !== undefined, ortu: cols.ortu !== undefined, jk: cols.jk !== undefined },
        };
        records.push(rec);
        prev = rec;
        info.count++;
      }
      sheets.push(info);
    }

    // alasan sheet/halaman yang tidak menghasilkan data
    for (const i of sheets) {
      if (i.count > 0) { i.status = 'ok'; continue; }
      i.status = 'dilewati';
      i.reason = i.ringkasan ? 'sheet ringkasan (bukan data balita)'
        : i.sawIbu && !i.sawBalita ? 'hanya tabel ibu hamil/menyusui'
        : i.sawHeader ? 'tabel balita kosong'
        : 'tidak ada tabel dengan kolom Nama dan Tgl Lahir';
    }
    const perSheet = {};
    sheets.forEach((i) => { if (i.count) perSheet[i.name] = i.count; });
    return { records, claimed, perSheet, sheets, warnings: [], fromClean: false };
  }

  function sheetToGrid(XLSX, name, ws) {
    const grid = { name, rows: [], rt: rtFromSheetName(name), kind: 'xlsx' };
    if (!ws || !ws['!ref']) return grid;
    const rng = XLSX.utils.decode_range(ws['!ref']);
    for (let r = rng.s.r; r <= rng.e.r; r++) {
      const row = [];
      for (let c = rng.s.c; c <= rng.e.c; c++) row.push(cellValue(ws, r, c, XLSX));
      grid.rows.push(row);
    }
    // nomor baris asli Excel = indeks + 1 + offset awal
    grid.rowOffset = rng.s.r;
    return grid;
  }

  /**
   * Baca workbook Excel. Mendukung 2 jenis berkas:
   *  - file asli posyandu (banyak sheet RT, tiap sheet berisi tabel balita + ibu): SEMUA sheet diperiksa dan digabung
   *  - file hasil cleaning (sheet "Data Bersih")
   */
  function extract(XLSX, wb) {
    if (wb.SheetNames.includes('Data Bersih')) {
      const ws = wb.Sheets['Data Bersih'];
      const rng = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
      const colOf = {};
      const map = {
        'nama': 'nama', 'l/p': 'jk', 'tgl lahir': 'tl', 'nik': 'nik', 'alamat': 'alamat',
        'nama orang tua': 'ortu', 'sumber l/p': 'jkSumber',
        'anak ke': 'x_anakKe', 'usia kehamilan (minggu)': 'x_usiaHamil', 'bb lahir (kg)': 'x_bb', 'pb lahir (cm)': 'x_pb', 'lk lahir (cm)': 'x_lk',
        'no kk': 'x_noKK', 'nik orang tua': 'x_nikOrtu', 'hp orang tua': 'x_hpOrtu', 'rt': 'rt', 'sheet asal': 'sheet', 'baris asal': 'baris',
      };
      for (let c = rng.s.c; c <= rng.e.c; c++) {
        const h = norm(cellValue(ws, rng.s.r, c, XLSX)).toLowerCase();
        if (map[h]) colOf[map[h]] = c;
      }
      if (colOf.nama === undefined) throw new Error('Sheet "Data Bersih" tidak punya kolom Nama.');
      const records = [];
      const perSheet = {};
      for (let r = rng.s.r + 1; r <= rng.e.r; r++) {
        const g = (k) => (colOf[k] === undefined ? null : cellValue(ws, r, colOf[k], XLSX));
        const nama = asText(g('nama'));
        if (!nama && !asText(g('nik'))) continue;
        const sheet = asText(g('sheet')) || 'Data Bersih';
        records.push({
          sheet, baris: asText(g('baris')) || String(r + 1), rt: asText(g('rt')),
          nama, jk: g('jk'), tl: g('tl'), nik: g('nik'),
          alamat: asText(g('alamat')), ortu: asText(g('ortu')), jkSumber: asText(g('jkSumber')), fromClean: true,
          extra: (() => { const e = {}; ['anakKe', 'usiaHamil', 'bb', 'pb', 'lk', 'noKK', 'nikOrtu', 'hpOrtu'].forEach((k) => { const v = asText(g('x_' + k)); if (v) e[k] = v; }); return Object.keys(e).length ? e : null; })(),
        });
        perSheet[sheet] = (perSheet[sheet] || 0) + 1;
      }
      const sheets = Object.entries(perSheet).map(([name, count]) => ({ name, count, status: 'ok', reason: '' }));
      return { records, claimed: {}, perSheet, sheets, warnings: [], fromClean: true };
    }
    const grids = wb.SheetNames.map((n) => sheetToGrid(XLSX, n, wb.Sheets[n]));
    const res = extractGrids(grids);
    // nomor baris asli (memperhitungkan offset awal sheet)
    const off = {};
    grids.forEach((g) => { off[g.name] = g.rowOffset || 0; });
    res.records.forEach((r) => { r.baris = String(+r.baris + (off[r.sheet] || 0)); });
    return res;
  }

  /* ---------- tahap 2: analisis dan status ---------- */

  function ageMonths(y, m, d, ref) {
    let mo = (ref.y - y) * 12 + (ref.m - m);
    if (ref.d < d) mo -= 1;
    return mo;
  }

  /**
   * @param {object[]} records dari extract()
   * @param {{refDate?:string}} opts refDate 'YYYY-MM-DD' untuk hitung usia
   */
  function analyze(records, opts) {
    opts = opts || {};
    const rm = String(opts.refDate || '2026-08-31').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const ref = rm ? { y: +rm[1], m: +rm[2], d: +rm[3] } : { y: 2026, m: 8, d: 31 };
    const log = [];
    const rows = [];

    for (const rec of records) {
      const row = {
        id: rec.sheet + '#' + rec.baris,
        sheet: rec.sheet, baris: rec.baris, rt: rec.rt,
        nama: '', jk: '', jkSumber: '', jkSaran: '', tl: '', nik: '', nikStatus: 'kosong',
        alamat: rec.alamat || '', ortu: rec.ortu || '',
        kosong: [], cek: [],
        adaKolomJK: rec.hasCols ? !!rec.hasCols.jk : true,
        extraFile: rec.extra || null,
      };
      const addLog = (kolom, dari, ke, alasan) =>
        log.push({ sheet: rec.sheet, baris: rec.baris, kolom, dari: String(dari), ke: String(ke), alasan });

      // nama
      const namaRaw = rec.nama == null ? '' : String(rec.nama);
      row.nama = norm(namaRaw);
      if (row.nama !== namaRaw && namaRaw !== '') addLog('Nama', JSON.stringify(namaRaw), row.nama, 'spasi berlebih dibuang');
      if (!row.nama) row.cek.push('Nama kosong');

      // tanggal lahir
      const tg = parseTanggal(rec.tl);
      let tanggal = null;
      if (!tg) {
        row.kosong.push('Tgl Lahir');
      } else if (tg.error) {
        row.cek.push('Tgl Lahir: ' + tg.error);
      } else {
        row.tl = tg.dmy;
        tanggal = tg;
        if (tg.changed && !rec.fromClean) addLog('Tgl Lahir', tg.note.replace(/^(format |angka serial Excel )/, ''), tg.dmy, 'diseragamkan ke dd-mm-yyyy');
        const am = ageMonths(tg.y, tg.m, tg.d, ref);
        if (am < 0) row.cek.push('Tgl lahir setelah tanggal acuan');
        else if (am >= 60) row.cek.push('Usia ' + am + ' bulan (di luar balita < 60 bulan)');
      }

      // NIK
      if (typeof rec.nik === 'number') addLog('NIK', rec.nik, nikToText(rec.nik), 'angka diubah ke teks agar tidak jadi notasi ilmiah');
      row.nik = nikToText(rec.nik);
      const na = analyzeNik(row.nik);
      row.nikStatus = na.status;
      if (na.status === 'kosong') row.kosong.push('NIK');
      else if (na.status !== 'ok') row.cek.push(na.msg);
      else if (tanggal) {
        const ok = na.dd === tanggal.d && na.mm === tanggal.m && na.yy === String(tanggal.y).slice(2);
        if (!ok) row.cek.push('NIK tidak cocok tgl lahir (di NIK: ' + pad2(na.dd) + '-' + pad2(na.mm) + '-' + na.yy + ')');
      }

      if (rec.merged) row.cek.push('Digabung dari beberapa baris PDF; periksa penulisannya');

      // alamat / ortu kosong
      if (!row.alamat) row.kosong.push('Alamat');
      if (!row.ortu) row.kosong.push('Nama Orang Tua');

      // jenis kelamin
      const jk = normJK(rec.jk);
      if (jk === 'L' || jk === 'P') {
        row.jk = jk;
        row.jkSumber = rec.fromClean && rec.jkSumber ? rec.jkSumber : 'Excel asli';
        if (na.status === 'ok' && na.jk && na.jk !== jk) row.cek.push('L/P (' + jk + ') tidak cocok dengan NIK (' + na.jk + ')');
      } else {
        if (jk === '?') row.cek.push('Nilai L/P tidak dikenali');
        if (na.status === 'ok' && na.jk) row.jkSaran = na.jk;
      }

      rows.push(row);
    }

    // duplikat dalam file
    const byNik = {}, byKey = {};
    for (const r of rows) {
      if (r.nikStatus === 'ok') (byNik[r.nik] = byNik[r.nik] || []).push(r);
      if (r.nama && r.tl) (byKey[r.nama.toLowerCase() + '|' + r.tl] = byKey[r.nama.toLowerCase() + '|' + r.tl] || []).push(r);
    }
    for (const g of Object.values(byNik)) if (g.length > 1) g.forEach((r) => r.cek.push('NIK sama dengan ' + g.filter((x) => x !== r).map((x) => x.sheet + ' baris ' + x.baris).join(', ')));
    for (const g of Object.values(byKey)) if (g.length > 1) g.forEach((r) => r.cek.push('Nama + tgl lahir sama dengan ' + g.filter((x) => x !== r).map((x) => x.sheet + ' baris ' + x.baris).join(', ')));

    for (const r of rows) {
      r.kualitas = r.cek.length ? 'Perlu dicek' : r.kosong.length ? 'Ada yang kosong' : 'Lengkap';
    }
    return { rows, log };
  }

  /* ---------- ekspor ke workbook bersih ---------- */

  function buildCleanWorkbook(XLSX, rows, log, meta) {
    const head = ['No', 'Nama', 'L/P', 'Tgl Lahir', 'NIK', 'Alamat', 'Nama Orang Tua', 'RT', 'Sheet Asal', 'Baris Asal',
      'Status Data', 'Catatan', 'Sumber L/P', 'Status Input', 'Pesan Input',
      'Anak Ke', 'Usia Kehamilan (minggu)', 'BB Lahir (kg)', 'PB Lahir (cm)', 'LK Lahir (cm)', 'No KK', 'NIK Orang Tua', 'HP Orang Tua'];
    const toLine = (r, i) => [
      String(i + 1), r.nama, r.jk, r.tl, r.nik, r.alamat, r.ortu, r.rt, r.sheet, r.baris,
      r.kualitas, r.cek.concat(r.kosong.length ? ['Kosong: ' + r.kosong.join(', ')] : []).join('; '),
      r.jkSumber, r.statusInput || '', r.pesan || '',
      ...['anakKe', 'usiaHamil', 'bb', 'pb', 'lk', 'noKK', 'nikOrtu', 'hpOrtu'].map((k) => (r.extra && r.extra[k] != null ? String(r.extra[k]) : '')),
    ];
    const ws1 = XLSX.utils.aoa_to_sheet([head].concat(rows.map(toLine)));
    ws1['!cols'] = [5, 28, 5, 12, 18, 30, 24, 5, 10, 8, 16, 50, 20, 14, 40, 8, 12, 10, 10, 10, 18, 18, 14].map((w) => ({ wch: w }));

    const bad = rows.filter((r) => r.kualitas !== 'Lengkap');
    const ws2 = XLSX.utils.aoa_to_sheet([['Sheet Asal', 'Baris Asal', 'Nama', 'Status Data', 'Masalah']].concat(
      bad.map((r) => [r.sheet, r.baris, r.nama, r.kualitas, r.cek.concat(r.kosong.length ? ['Kosong: ' + r.kosong.join(', ')] : []).join('; ')])));
    ws2['!cols'] = [10, 8, 28, 16, 80].map((w) => ({ wch: w }));

    const ws3 = XLSX.utils.aoa_to_sheet([['Sheet Asal', 'Baris Asal', 'Kolom', 'Nilai Asli', 'Nilai Baru', 'Alasan']].concat(
      (log || []).map((l) => [l.sheet, l.baris, l.kolom, l.dari, l.ke, l.alasan])));
    ws3['!cols'] = [10, 8, 12, 24, 24, 50].map((w) => ({ wch: w }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, 'Data Bersih');
    XLSX.utils.book_append_sheet(wb, ws2, 'Perlu Dicek');
    XLSX.utils.book_append_sheet(wb, ws3, 'Log Perubahan');
    return wb;
  }

  const api = { extract, extractGrids, analyze, buildCleanWorkbook, parseTanggal, analyzeNik, nikToText, normJK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
