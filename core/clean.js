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

  /* awalan ' (atau kutip lengkung) sebelum angka = penanda teks di Excel/Word/PDF: dibuang, yang dibaca angkanya saja */
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().replace(/^['‘’ʼ`´]+\s*(?=\d)/, '');
  const pad2 = (n) => String(n).padStart(2, '0');

  // Pola header kolom (setelah huruf kecil + rapikan spasi).
  const HEADERS = [
    ['ortu', /(orang\s*tua|ortu)/],
    ['ibuNama', /^nama\s*(ibu|bunda|mama|istri)/],
    ['rtrw', /^rt\s*\/\s*rw$/],
    ['rt', /^rt\.?$/],
    ['rw', /^rw\.?$/],
    ['ket', /^keterangan$/],
    ['ketRow', /^ket\.?$/],
    ['nikIbu', /^nik\s*(ibu|bunda|istri)/],
    ['tl', /^((tempat|tmpt|tpt)?\s*[,\/&]?\s*(dan\s*)?(tgl|tanggal)\.?\s*(lahir|lhr)|ttl|date\s*of\s*birth)$/],
    ['jk', /^(l\s*[\/-]\s*p|j\.?\s*k\.?|jen(is)?\.?\s*k[a-z]*min\.?|jns\.?\s*kel(amin)?\.?|kelamin|gender|sex)(\s*\(.*\))?$/],
    ['nik', /^(nik(\s*(balita|anak|bayi))?|identity\s*code|no(mor)?\.?\s*(nik|identitas))$/],
    ['alamat', /^alamat/],
    ['posy', /^(nama\s*)?posyandu$/],
    ['nama', /^nama(\s*(lengkap|balita|anak|bayi|baduta|ananda|penerima))?$/],
    ['no', /^n[o0]\.?$/],
    ['bulanUkur', /^bulan(\s*(ukur|pengukuran))?$/],
  ];

  const BULAN = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, jun: 6, jul: 7, agu: 8, sep: 9, okt: 10, nov: 11, des: 12 };
  const BULAN_NAMA = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  /** Header kolom hasil ukur ("BB Agu (kg)", "TB Sep", "LiLA", ...) → { field: bb|tb|lila|lk|abaikan, month: 1-12|null } */
  function parseUkurHeader(text) {
    const t = norm(text).toLowerCase();
    if (!t || /lahir|z-?score|\bz\b|usia|umur/.test(t)) return null;
    let field = null;
    if (/^(status\s*gizi|(bb|tb|pb)\s*\/)/.test(t)) field = 'abaikan';
    else if (/^(bb|berat)/.test(t)) field = 'bb';
    else if (/^(tb|pb|tinggi|panjang)/.test(t)) field = 'tb';
    else if (/^(lila|lingkar\s*lengan)/.test(t)) field = 'lila';
    else if (/^(lk|lingkar\s*kepala)/.test(t)) field = 'lk';
    if (!field) return null;
    const m = t.match(/\b(jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)[a-z]*/);
    return { field, month: m ? BULAN[m[1]] : null };
  }
  const toNum = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  function bulanDariTeks(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v >= 1 && v <= 12 ? v : null;
    const t = norm(v).toLowerCase();
    if (/^\d{1,2}$/.test(t)) { const n = +t; return n >= 1 && n <= 12 ? n : null; }
    const m = t.match(/(jan|feb|mar|apr|mei|jun|jul|agu|sep|okt|nov|des)/);
    return m ? BULAN[m[1]] : null;
  }

  function headerKey(text) {
    const t = norm(text).toLowerCase().replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    for (const [key, re] of HEADERS) if (re.test(t)) return key;
    if (parseUkurHeader(t)) return 'ukur';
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
    let mt = s.match(/^(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{2,4})$/);
    if (!mt && /[a-z]/i.test(s)) {
      // "Palembang, 05/08/2022", "Plg 08/ 02/2024"  → ambil tanggal numeriknya (tempat lahir dibuang)
      const n = s.match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})(?!\d)/);
      if (n) mt = n;
      else {
        // "19 Juni 2022", "07 Nov 2023", "11-Jul-2023": bulan ditulis dengan huruf
        const BLN = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
        const t = s.match(/(\d{1,2})\s*[-/.]?\s*([a-z]{3,10})\.?\s*[-/.,]?\s*(\d{4})(?!\d)/i);
        const bm = t && BLN[t[2].slice(0, 3).toLowerCase()];
        if (bm) mt = [t[0], t[1], String(bm), t[3]];
      }
    }
    if (!mt) return { error: 'format tanggal tidak dikenali (' + s + ')' };
    let d = +mt[1], m = +mt[2], y = +mt[3];
    if (mt[3].length === 2) return { error: 'tahun 2 digit, perlu dicek (' + s + ')' };
    if (!validYMD(y, m, d) && m > 12 && d <= 12 && validYMD(y, d, m)) { const t = d; d = m; m = t; }   // 10/26/2022: angka kedua >12 pasti tanggal, jadi format bulan/tanggal/tahun
    if (!validYMD(y, m, d)) return { error: 'tanggal tidak valid (' + s + ')' };
    const dmy = pad2(d) + '-' + pad2(m) + '-' + y;
    return { dmy, y, m, d, changed: dmy !== s, note: dmy !== s ? 'format ' + s : null };
  }

  /* ---------- NIK ---------- */

  function nikToText(raw) {
    if (raw === null || raw === undefined) return '';
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw.toFixed(0) : '';
    return String(raw).replace(/\s+/g, '').replace(/^['‘’ʼ`´]+/, '');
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
    const t = norm(raw).toUpperCase();
    if (!t) return '';
    const s = t.replace(/[^A-Z]/g, '');   // "(L)", "L.", "Laki - laki", "laki2" → huruf saja
    if (!s) return '?';
    if (s === 'L' || s === 'LK' || s === 'LAKI' || s.startsWith('LAKILAKI') || s.startsWith('LAKI') || s === 'PRIA' || s === 'COWOK' || s === 'COWO' || s === 'MALE' || s === 'M') return 'L';
    if (s === 'P' || s === 'PR' || s === 'PRP' || s === 'PRM' || s.startsWith('PEREMPUAN') || s === 'WANITA' || s === 'W' || s === 'CEWEK' || s === 'CEWE' || s === 'FEMALE') return 'P';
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

  const stripZero = (d) => String(d).replace(/^0+(?=\d)/, '');
  /** RT/RW dari teks bebas: "RT 64", "RT. 05 RW. 02", "064/002". */
  function parseRtRw(text) {
    const t = String(text == null ? '' : text).toLowerCase();
    const out = { rt: '', rw: '' };
    let m = t.match(/\brt\.?\s*[:\-]?\s*0*(\d+)/); if (m) out.rt = m[1];
    m = t.match(/\brw\.?\s*[:\-]?\s*(\d+)/); if (m) out.rw = m[1];
    if (!out.rt && !out.rw) { m = t.match(/^\s*(\d+)\s*\/\s*(\d+)\s*$/); if (m) { out.rt = stripZero(m[1]); out.rw = m[2]; } }
    return out;
  }
  function rtFromSheetName(name) {
    const p = parseRtRw(name);
    if (p.rt) return p.rt;
    // angka tanpa kata "RT" hanya dipakai bila nama sheet berupa angka saja (mis. "64"); "Sheet1", "(2026)" diabaikan
    const m = String(name).trim().match(/^(\d{1,3})$/);
    return m ? m[1] : '';
  }
  /** Nama posyandu dari teks: "POSYANDU DELIMA RT 05" -> "DELIMA". */
  function parsePosyName(text) {
    const t = norm(text);
    if (/^alamat/i.test(t)) return '';
    const m = t.match(/posyandu\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9 .'\-]*?)(?=\s+(?:rt|rw|kel|kelurahan|desa|kec|kecamatan|puskesmas)\b|\s+jl|\s*[,()]|\s*$)/i);
    if (!m) return '';
    let n = norm(m[1]).replace(/[.\-]+$/, '');
    n = n.replace(/^(posyandu|ilp)\s+/i, '').replace(/^(posyandu|ilp)\s+/i, '');
    return n;
  }
  /** Nama posyandu dari nama file: buang kata umum, tanggal, ekstensi. */
  function posyFromFileName(fileName) {
    const base = String(fileName || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
    const bulan = /\b(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|20\d\d)\b/gi;
    const p = norm(parsePosyName(base).replace(bulan, ' ').replace(/\b(data|baru|mbg|penerima|nama|file|final|revisi)\b/gi, ' '));
    if (p) return p;
    const rest = base.replace(/\(\d+\)/g, ' ')
      .replace(/\b(data|daftar|balita|bersih|posyandu|kms|laporan|rekap|excel|salinan|copy|file|final|revisi|tester|rt|rw|sako|baru|mbg|pm|penerima|nama|ilp)\b/gi, ' ')
      .split(/[\s\-]+/).filter((w) => w && !/^[\d.]+$/.test(w)).join(' ');
    return norm(rest);
  }
  function rwFromSheetName(name) { return parseRtRw(name).rw; }
  /** Jenis sheet dari namanya: 'balita' | 'ibu' | null */
  function sheetKind(name) {
    const n = String(name).toLowerCase();
    if (/balita|bayi|baduta|anak/.test(n)) return 'balita';
    if (/\bibu\b|bumil|hamil|menyusui|busui/.test(n)) return 'ibu';
    return null;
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
      let rt = g.rt || parseRtRw(g.name).rt;
      let rw = g.rw || parseRtRw(g.name).rw;
      let byTitle = false;
      let ukurHeads = [];
      let ukurCols = [];
      let posyG = parsePosyName(g.name);
      let posySrc = posyG ? 'nama sheet' : '';
      const kindName = sheetKind(g.name);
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
        if (filled.length <= 2 && (/(data\s+balita|daftar\s+balita)/.test(first) || /^(balita|bayi)\b/.test(first))) {
          section = 'balita'; byTitle = true; cols = null; prev = null; info.sawBalita = true;
          { const p = parseRtRw(first); if (p.rt && (g.rtFromTitles || !rt)) rt = p.rt; if (p.rw) rw = p.rw; }
          continue;
        }
        if (filled.length <= 2 && (/(data|daftar)\s+ibu/.test(first) || /^ibu\s+(hamil|menyusui|nifas)/.test(first))) {
          section = 'ibu'; byTitle = true; cols = null; prev = null; info.sawIbu = true;
          { const p = parseRtRw(first); if (p.rt && (g.rtFromTitles || !rt)) rt = p.rt; if (p.rw) rw = p.rw; }
          continue;
        }
        if (filled.length <= 2 && /\b(rt|rw)\.?\s*[:\-]?\s*\d+/.test(first) && !cols) {
          const p = parseRtRw(first); if (p.rt && (g.rtFromTitles || !rt)) rt = p.rt; if (p.rw) rw = p.rw;
        }

        if (filled.length <= 2 && /posyandu/.test(first) && !cols) { const pn = parsePosyName(asText(filled[0][0])); if (pn) { posyG = pn; posySrc = 'judul tabel'; } }

        // baris header
        const hits = [];
        for (const [v, c] of filled) { const k = typeof v === 'string' ? headerKey(v) : null; if (k) hits.push([k, c]); }
        const hasNama = hits.some(([k]) => k === 'nama');
        const hasIbuNama = hits.some(([k]) => k === 'ibuNama');
        // Header tabel ibu ("Nama Ibu ...", "NIK Ibu"): bagian ini bukan balita, jangan pakai kolom tabel sebelumnya.
        if (!hasNama && hits.length >= 2 && hits.some(([k]) => k === 'ibuNama' || k === 'nikIbu')) {
          section = 'ibu'; byTitle = false; cols = null; prev = null; info.sawIbu = true; info.sawHeader = true;
          continue;
        }
        if (hits.length >= 3 && (hasNama || hasIbuNama) && hits.some(([k]) => k === 'tl')) {
          cols = {};
          for (const [k, c] of hits) if (cols[k] === undefined) cols[k] = c;
          cols._used = new Set(hits.map(([, c]) => c));
          cols._all = {};
          for (const [k, c] of hits) (cols._all[k] = cols._all[k] || []).push(c);
          // Kolom jenis kelamin tidak dikenali dari header: cari kolom yang isinya L/P, LK/PR, Laki-laki/Perempuan
          if (cols.jk === undefined) {
            const stat = {};
            for (let q = r + 1; q < Math.min(g.rows.length, r + 400); q++) {
              (g.rows[q] || []).forEach((v, c) => {
                if (cols._used.has(c) || isEmpty(v) || typeof v !== 'string') return;
                const o = stat[c] = stat[c] || { n: 0, jk: 0 };
                o.n++; if (normJK(v) === 'L' || normJK(v) === 'P') o.jk++;
              });
            }
            const best = Object.entries(stat).filter(([, o]) => o.jk >= 2 && o.jk / o.n >= 0.7).sort((x, y) => y[1].jk - x[1].jk)[0];
            if (best) { const c = +best[0]; cols.jk = c; cols._all.jk = [c]; cols._used.add(c); info.jkDariIsi = true; }
          }
          ukurHeads = filled.filter(([v]) => typeof v === 'string' && headerKey(v) === 'ukur').map(([v]) => norm(v));
          ukurCols = filled.map(([v, c]) => ({ c, h: typeof v === 'string' ? parseUkurHeader(v) : null })).filter((x) => x.h && x.h.field !== 'abaikan').map((x) => ({ c: x.c, field: x.h.field, month: x.h.month }));
          info.sawHeader = true;
          prev = null;
          // Header hanya "Nama Ibu ..." (tanpa kolom nama balita) → ini tabel ibu, bukan balita.
          if (!hasNama) { section = 'ibu'; info.sawIbu = true; continue; }
          // "Nama Ibu" di tabel balita dipakai sebagai nama orang tua bila tidak ada kolom orang tua.
          if (cols.ortu === undefined && cols.ibuNama !== undefined) cols.ortu = cols.ibuNama;
          // Penentu jenis tabel: judul bagian > header > nama sheet > default balita.
          if (!byTitle) section = cols.ket !== undefined ? 'ibu' : kindName === 'ibu' ? 'ibu' : 'balita';
          if (section === 'ibu') { info.sawIbu = true; continue; }
          if (section === 'balita') { info.sawBalita = true; info.hasJk = info.hasJk === true || cols.jk !== undefined; }
          continue;
        }

        if (section !== 'balita' || !cols) continue;

        const get = (k) => {
          for (const c of (cols._all && cols._all[k]) || (cols[k] === undefined ? [] : [cols[k]])) if (!isEmpty(cells[c])) return cells[c];
          return null;
        };
        const nama = asText(get('nama'));
        if (/^(tuliskan|klik dropdown|contoh|petunjuk)\b/i.test(nama)) continue;           // baris petunjuk template
        if (/\b(busui|bumil|hamil|menyusui)\b/i.test(asText(get('tl')))) { info.ibuRows = (info.ibuRows || 0) + 1; continue; }   // "(busui)" / "(bumil 6 bln)" di kolom tgl lahir
        if (/ibu|bumil|busui|hamil|menyusui/i.test(asText(get('ketRow')))) { info.ibuRows = (info.ibuRows || 0) + 1; continue; }   // kolom KET menandai ibu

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
        let rowRt = rt, rowRw = rw;
        { const vRt = get('rt'), vRw = get('rw'), vBoth = get('rtrw');
          if (vBoth !== null) { const p = parseRtRw(asText(vBoth)); if (p.rt) rowRt = p.rt; if (p.rw) rowRw = p.rw; }
          if (vRt !== null) { const t = asText(vRt); const p = parseRtRw(t); const d = (p.rt || t.replace(/\D/g, '')); if (d) rowRt = stripZero(d); if (p.rw) rowRw = p.rw; }
          if (vRt === null && vBoth === null) { const am = parseRtRw(asText(get('alamat'))); if (am.rt) rowRt = am.rt; if (am.rw && vRw === null) rowRw = am.rw; }
          if (vRw !== null) { const t = asText(vRw); const p = parseRtRw(t); const d = (p.rw || t.replace(/\D/g, '')); if (d) rowRw = d; } }
        const vPosy = asText(get('posy'));
        // Kolom jenis kelamin tidak dikenali dari header: cari dari isinya ("Laki-laki", "Perempuan", "LK", "PR") di kolom yang belum dipakai
        let jkVal = get('jk');
        if (jkVal === null && cols.jk === undefined) {
          for (let c = 0; c < cells.length; c++) {
            if (cols._used && cols._used.has(c)) continue;
            if (typeof cells[c] === 'string' && /^(laki[\s-]*laki|perempuan|pria|wanita|lk|pr)$/i.test(norm(cells[c]))) { jkVal = cells[c]; break; }
          }
        }
        const rec = {
          dropped: ukurHeads.length ? ukurHeads.slice() : null,
          ukurRaw: ukurCols.map((u) => ({ field: u.field, month: u.month, val: cells[u.c] })).filter((u) => !isEmpty(u.val)),
          posyandu: vPosy || posyG, posySumber: vPosy ? 'header kolom' : posySrc,
          sheet: g.name, baris: String(r + 1), rt: rowRt, rw: rowRw,
          nama, jk: jkVal, tl: get('tl'), nik: get('nik'),
          alamat: asText(get('alamat')), ortu: asText(get('ortu')),
          hasCols: { nik: cols.nik !== undefined, alamat: cols.alamat !== undefined, ortu: cols.ortu !== undefined, jk: cols.jk !== undefined || jkVal !== null },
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
    const grid = { name, rows: [], rt: rtFromSheetName(name), rw: rwFromSheetName(name), kind: 'xlsx' };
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
        'no kk': 'x_noKK', 'nik orang tua': 'x_nikOrtu', 'hp orang tua': 'x_hpOrtu', 'rt': 'rt', 'rw': 'rw', 'posyandu': 'posyandu', 'sumber posyandu': 'posySumber', 'status input': 'statusIn', 'pesan input': 'pesanIn', 'sheet asal': 'sheet', 'baris asal': 'baris',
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
          sheet, baris: asText(g('baris')) || String(r + 1), rt: asText(g('rt')), rw: asText(g('rw')), posyandu: asText(g('posyandu')), posySumber: asText(g('posySumber')),
          nama, jk: g('jk'), tl: g('tl'), nik: g('nik'),
          alamat: asText(g('alamat')), ortu: asText(g('ortu')), jkSumber: asText(g('jkSumber')), fromClean: true, statusImport: asText(g('statusIn')).toLowerCase(), pesanImport: asText(g('pesanIn')),
          extra: (() => { const e = {}; ['anakKe', 'usiaHamil', 'bb', 'pb', 'lk', 'noKK', 'nikOrtu', 'hpOrtu'].forEach((k) => { const v = asText(g('x_' + k)); if (v) e[k] = v; }); return Object.keys(e).length ? e : null; })(),
        });
        perSheet[sheet] = (perSheet[sheet] || 0) + 1;
      }
      if (wb.SheetNames.includes('Data Ukur')) {
        const wu = wb.Sheets['Data Ukur'];
        const ru = XLSX.utils.decode_range(wu['!ref'] || 'A1:A1');
        const hc = {};
        for (let c = ru.s.c; c <= ru.e.c; c++) hc[norm(cellValue(wu, ru.s.r, c, XLSX)).toLowerCase()] = c;
        const byId = {};
        records.forEach((rec) => { byId[rec.sheet + '#' + rec.baris] = rec; });
        for (let r = ru.s.r + 1; r <= ru.e.r; r++) {
          const v = (h) => (hc[h] === undefined ? null : cellValue(wu, r, hc[h], XLSX));
          const rec = byId[asText(v('id baris'))];
          if (!rec) continue;
          const mo = bulanDariTeks(v('bulan'));
          const o = {};
          [['bb', 'bb (kg)'], ['tb', 'tb (cm)'], ['lila', 'lila (cm)'], ['lk', 'lk (cm)']].forEach(([f, h]) => { const n = toNum(v(h)); if (n !== null) o[f] = n; });
          if (Object.keys(o).length) { rec.ukurMap = rec.ukurMap || {}; rec.ukurMap[mo ? String(mo) : 'any'] = o; }
        }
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
   * @param {{refDate?:string, lahirMulai?:string}} opts refDate 'YYYY-MM-DD' untuk hitung usia; lahirMulai 'YYYY-MM-DD' = anak yang lahir sebelum tanggal ini tidak diambil
   */
  /** [{field,month,val}] → { '8': {bb,tb,lila,lk}, 'any': {...} } */
  function ukurMapFromRaw(raw) {
    const out = {};
    (raw || []).forEach((u) => {
      const k = u.month ? String(u.month) : 'any';
      const n = toNum(u.val);
      if (n === null) return;
      (out[k] = out[k] || {})[u.field] = n;
    });
    return Object.keys(out).length ? out : null;
  }

  /**
   * Anak yang sama (nama + tgl lahir sama) di beberapa baris/sheet digabung jadi satu rekaman:
   * kolom yang kosong di salinan pertama dilengkapi dari salinan lain; nilai yang berbeda tidak dibuang (masuk log).
   * Tidak ada informasi yang dihapus atau diubah: yang sudah terisi di salinan pertama dipertahankan.
   */
  function gabungDuplikat(records, log) {
    const kosongNilai = (v) => v === null || v === undefined || String(v).trim() === '';
    const lokasi = (r) => r.sheet + ' baris ' + r.baris;
    const urut = [], peta = new Map();
    const catat = (base, kolom, dari, ke, alasan) => log.push({ sheet: base.sheet, baris: base.baris, kolom, dari: String(dari), ke: String(ke), alasan });
    for (const rec of records) {
      const tg = parseTanggal(rec.tl);
      const nm = norm(rec.nama == null ? '' : rec.nama).toLowerCase().replace(/[^a-z0-9]/g, '');
      const key = nm && tg && !tg.error ? nm + '|' + tg.dmy : null;
      if (!key) { urut.push(rec); continue; }
      const base = peta.get(key);
      if (!base) {
        const c = Object.assign({}, rec, { ukurRaw: (rec.ukurRaw || []).slice(), catatan: [], digabung: [] });
        peta.set(key, c); urut.push(c); continue;
      }
      base.digabung.push(lokasi(rec));
      catat(base, 'Baris ganda', lokasi(rec), 'digabung ke ' + lokasi(base), 'anak yang sama (nama + tgl lahir); kolom yang kosong dilengkapi dari baris ini');
      // NIK: yang valid 16 digit menang atas yang kosong/tidak valid
      { const a = nikToText(base.nik), b = nikToText(rec.nik);
        if (!b) { /* tidak ada yang bisa dilengkapi */ }
        else if (!a) { base.nik = rec.nik; catat(base, 'NIK', '(kosong)', b, 'dilengkapi dari ' + lokasi(rec)); }
        else if (a !== b) {
          if (analyzeNik(a).status !== 'ok' && analyzeNik(b).status === 'ok') { base.nik = rec.nik; catat(base, 'NIK', a, b, 'NIK di baris pertama tidak valid; dipakai NIK valid dari ' + lokasi(rec)); }
          else { catat(base, 'NIK', a, b, 'berbeda di ' + lokasi(rec) + '; yang dipakai NIK baris pertama'); if (analyzeNik(a).status === 'ok' && analyzeNik(b).status === 'ok') base.catatan.push('NIK berbeda di data ganda: ' + a + ' vs ' + b + ' (' + lokasi(rec) + ')'); }
        } }
      // jenis kelamin
      { const a = normJK(base.jk), b = normJK(rec.jk);
        if ((b === 'L' || b === 'P') && !(a === 'L' || a === 'P')) { base.jk = rec.jk; base.jkSumber = 'Dari data ganda (' + lokasi(rec) + ')'; catat(base, 'L/P', '(kosong)', b, 'dilengkapi dari ' + lokasi(rec)); }
        else if ((a === 'L' || a === 'P') && (b === 'L' || b === 'P') && a !== b) base.catatan.push('L/P berbeda di data ganda: ' + a + ' vs ' + b + ' (' + lokasi(rec) + ')'); }
      // kolom lain: dilengkapi bila kosong, bila berbeda hanya dicatat di log
      for (const [f, label] of [['alamat', 'Alamat'], ['ortu', 'Nama Orang Tua'], ['rt', 'RT'], ['rw', 'RW'], ['posyandu', 'Posyandu']]) {
        const a = base[f], b = rec[f];
        if (kosongNilai(b)) continue;
        if (kosongNilai(a)) { base[f] = b; if (f === 'posyandu') base.posySumber = rec.posySumber; catat(base, label, '(kosong)', b, 'dilengkapi dari ' + lokasi(rec)); }
        else if (norm(String(a)).toLowerCase() !== norm(String(b)).toLowerCase() && f !== 'rw') catat(base, label, a, b, 'berbeda di ' + lokasi(rec) + '; yang dipakai nilai baris pertama');
      }
      // hasil ukur, kolom tambahan, penanda kolom L/P
      base.ukurRaw = base.ukurRaw.concat(rec.ukurRaw || []);
      if (rec.ukurMap) { base.ukurMap = Object.assign({}, rec.ukurMap, base.ukurMap || {}); }
      if (rec.extra) base.extra = Object.assign({}, rec.extra, base.extra || {});
      if (rec.hasCols) base.hasCols = Object.assign({}, base.hasCols || {}, Object.fromEntries(Object.entries(rec.hasCols).map(([k, v]) => [k, !!(v || (base.hasCols && base.hasCols[k]))])));
    }
    return urut;
  }

  function analyze(records, opts) {
    opts = opts || {};
    const rm = String(opts.refDate || '2026-08-31').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const ref = rm ? { y: +rm[1], m: +rm[2], d: +rm[3] } : { y: 2026, m: 8, d: 31 };
    const lm = String(opts.lahirMulai || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const lahirMulai = lm ? { y: +lm[1], m: +lm[2], d: +lm[3] } : null;
    const log = [];
    const rows = [];
    const fnPosy = posyFromFileName(opts.fileName);
    const fileDef = fnPosy ? { nama: fnPosy, sumber: 'nama file' } : { nama: 'xxxxx', sumber: 'tidak ditemukan (xxxxx)' };

    records = gabungDuplikat(records, log);
    for (const rec of records) {
      const row = {
        id: rec.sheet + '#' + rec.baris,
        sheet: rec.sheet, baris: rec.baris, rt: rec.rt, rw: rec.rw || '000',
        posyandu: rec.posyandu || fileDef.nama, posySumber: rec.posyandu ? (rec.posySumber || 'file') : fileDef.sumber,
        nama: '', jk: '', jkSumber: '', jkSaran: '', tl: '', nik: '', nikStatus: 'kosong',
        alamat: rec.alamat || '', ortu: rec.ortu || '',
        kosong: [], cek: (rec.catatan || []).slice(), digabung: rec.digabung || [],
        adaKolomJK: rec.hasCols ? !!rec.hasCols.jk : true,
        extraFile: rec.extra || null,
        statusImport: rec.statusImport || '', pesanImport: rec.pesanImport || '',
        ukur: rec.ukurMap || ukurMapFromRaw(rec.ukurRaw),
      };
      const addLog = (kolom, dari, ke, alasan) =>
        log.push({ sheet: rec.sheet, baris: rec.baris, kolom, dari: String(dari), ke: String(ke), alasan });

      if (rec.dropped) addLog('BB/TB', rec.dropped.join(', '), 'dipindahkan', 'kolom ukur badan dipindahkan ke data hasil ukur (fitur Tambah Pengukuran); input balita memakai nilai bawaan BB/PB/LK lahir');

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
        if (lahirMulai && (tg.y * 10000 + tg.m * 100 + tg.d) < (lahirMulai.y * 10000 + lahirMulai.m * 100 + lahirMulai.d)) {
          row.luarRentang = true;
          row.cek.push('Lahir sebelum ' + pad2(lahirMulai.d) + '-' + pad2(lahirMulai.m) + '-' + lahirMulai.y + ' (tidak diambil)');
        }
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
      if (r.nama && r.tl) { const k = r.nama.toLowerCase().replace(/[^a-z0-9]/g, '') + '|' + r.tl; (byKey[k] = byKey[k] || []).push(r); }
    }
    // Anak yang sama (nama + tgl lahir) muncul di beberapa sheet: jenis kelamin dari salinan yang punya dipakai untuk semua salinan
    for (const g of Object.values(byKey)) {
      if (g.length < 2) continue;
      const donor = g.find((r) => r.jk === 'L' || r.jk === 'P');
      if (!donor) continue;
      g.forEach((r) => {
        if (r.jk === 'L' || r.jk === 'P') return;
        r.jk = donor.jk; r.jkSaran = ''; r.jkSumber = 'Dari data ganda (' + donor.sheet + ' baris ' + donor.baris + ')';
        r.cek = r.cek.filter((c) => c !== 'Nilai L/P tidak dikenali');
      });
    }
    // duplikat: orang yang sama (nama + tgl lahir sama) → yang pertama dipakai, sisanya ditandai agar tidak diinput dua kali (datanya tidak diubah)
    const markDup = (g) => g.slice(1).forEach((r) => { if (!r.dupDari) r.dupDari = g[0].sheet + ' baris ' + g[0].baris; });
    for (const g of Object.values(byKey)) if (g.length > 1) markDup(g);
    // NIK sama tetapi anaknya berbeda: anak pertama memakai NIK itu, anak berikutnya dianggap "belum punya NIK"
    for (const g of Object.values(byNik)) {
      if (g.length < 2) continue;
      const pemilik = g.find((r) => !r.dupDari) || g[0];
      g.forEach((r) => {
        if (r === pemilik || r.dupDari) return;
        r.nikStatus = 'ganda';
        r.jkSaran = '';   // NIK ini milik anak lain, tidak dipakai untuk menebak jenis kelamin
        r.cek = r.cek.filter((c) => !/^NIK tidak cocok tgl lahir|^L\/P \(.\) tidak cocok dengan NIK/.test(c));
        r.cek.push('NIK sama dengan ' + pemilik.nama + ' (' + pemilik.sheet + ' baris ' + pemilik.baris + '); anak ini diinput dengan "belum punya NIK"');
      });
    }
    for (const g of Object.values(byKey)) if (g.length > 1) g.forEach((r) => r.cek.push('Nama + tgl lahir sama dengan ' + g.filter((x) => x !== r).map((x) => x.sheet + ' baris ' + x.baris).join(', ')));

    for (const r of rows) {
      r.kualitas = r.cek.length ? 'Perlu dicek' : r.kosong.length ? 'Ada yang kosong' : 'Lengkap';
    }
    return { rows, log };
  }

  /* ---------- ekspor ke workbook bersih ---------- */

  function buildCleanWorkbook(XLSX, rows, log, meta) {
    const head = ['No', 'Nama', 'L/P', 'Tgl Lahir', 'NIK', 'Alamat', 'Nama Orang Tua', 'RT', 'RW', 'Sheet Asal', 'Baris Asal',
      'Status Data', 'Catatan', 'Sumber L/P', 'Status Input', 'Pesan Input',
      'Anak Ke', 'Usia Kehamilan (minggu)', 'BB Lahir (kg)', 'PB Lahir (cm)', 'LK Lahir (cm)', 'No KK', 'NIK Orang Tua', 'HP Orang Tua', 'Posyandu', 'Sumber Posyandu'];
    const toLine = (r, i) => [
      String(i + 1), r.nama, r.jk, r.tl, r.nik, r.alamat, r.ortu, r.rt, r.rw || '000', r.sheet, r.baris,
      r.kualitas, r.cek.concat(r.kosong.length ? ['Kosong: ' + r.kosong.join(', ')] : []).join('; '),
      r.jkSumber, r.statusInput || '', r.pesan || '',
      ...['anakKe', 'usiaHamil', 'bb', 'pb', 'lk', 'noKK', 'nikOrtu', 'hpOrtu'].map((k) => (r.extra && r.extra[k] != null ? String(r.extra[k]) : '')),
      r.posyandu || '', r.posySumber || '',
    ];
    const ws1 = XLSX.utils.aoa_to_sheet([head].concat(rows.map(toLine)));
    ws1['!cols'] = [5, 28, 5, 12, 18, 30, 24, 5, 6, 10, 8, 16, 50, 20, 14, 40, 8, 12, 10, 10, 10, 18, 18, 14, 18, 16].map((w) => ({ wch: w }));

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
    const ukurLines = [];
    rows.forEach((r) => {
      Object.entries(r.ukur || {}).forEach(([k, v]) => ukurLines.push([r.id, r.nik, r.nama, r.tl, k === 'any' ? '' : BULAN_NAMA[+k], v.bb == null ? '' : v.bb, v.tb == null ? '' : v.tb, v.lila == null ? '' : v.lila, v.lk == null ? '' : v.lk]));
    });
    if (ukurLines.length) {
      const ws4 = XLSX.utils.aoa_to_sheet([['ID Baris', 'NIK', 'Nama', 'Tgl Lahir', 'Bulan', 'BB (kg)', 'TB (cm)', 'LiLA (cm)', 'LK (cm)']].concat(ukurLines));
      XLSX.utils.book_append_sheet(wb, ws4, 'Data Ukur');
    }
    return wb;
  }

  /* ---------- hasil ukur dari file terpisah ---------- */

  /** Baca file hasil ukur: kolom NIK/Nama/Tgl Lahir (+ Bulan) dan BB/TB/LiLA/LK, bentuk panjang atau lebar ("BB Agu", "TB Sep"). */
  function readUkurFile(XLSX, wb) {
    const entries = [];
    const notes = [];
    for (const name of wb.SheetNames) {
      const grid = sheetToGrid(XLSX, name, wb.Sheets[name]);
      let hdr = -1, cols = null;
      for (let r = 0; r < Math.min(grid.rows.length, 25); r++) {
        const cells = grid.rows[r] || [];
        const c = {}; const uk = [];
        cells.forEach((v, i) => {
          if (isEmpty(v) || typeof v !== 'string') return;
          const t = norm(v).toLowerCase();
          const key = headerKey(v);
          if (key && key !== 'ukur' && c[key] === undefined) c[key] = i;
          const u = parseUkurHeader(t);
          if (u && u.field !== 'abaikan') uk.push({ i, field: u.field, month: u.month });
        });
        if ((c.nik !== undefined || c.nama !== undefined) && uk.length) { hdr = r; cols = { c, uk }; break; }
      }
      if (hdr < 0) { notes.push('Sheet "' + name + '" dilewati: tidak ada kolom NIK/Nama dan BB/TB.'); continue; }
      for (let r = hdr + 1; r < grid.rows.length; r++) {
        const cells = grid.rows[r] || [];
        const g = (k) => (cols.c[k] === undefined || isEmpty(cells[cols.c[k]]) ? null : cells[cols.c[k]]);
        const nik = analyzeNikText(g('nik'));
        const nama = asText(g('nama'));
        if (!nik && !nama) continue;
        const rowMonth = cols.c.bulanUkur !== undefined ? bulanDariTeks(cells[cols.c.bulanUkur]) : null;
        const per = {};
        cols.uk.forEach((u) => {
          const n = toNum(cells[u.i]);
          if (n === null) return;
          const mo = u.month || rowMonth || null;
          const k = mo ? String(mo) : 'any';
          (per[k] = per[k] || {})[u.field] = n;
        });
        const tl = g('tl') === null ? '' : ((parseTanggal(g('tl')) || {}).dmy || '');
        Object.entries(per).forEach(([k, v]) => entries.push({ nik, nama, tl, month: k, ukur: v, sheet: name, baris: r + 1 }));
      }
    }
    return { entries, notes };
  }
  function analyzeNikText(v) { const t = nikToText(v); return /^\d{16}$/.test(t) ? t : ''; }

  const keyNama = (n, tl) => norm(n).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + '|' + (tl || '');

  /** Tempel hasil ukur ke baris balita: cocokkan lewat NIK, lalu Nama + Tgl Lahir. */
  function matchUkur(rows, entries) {
    const byNik = {}, byNama = {}, byNamaOnly = {};
    rows.forEach((r) => {
      if (r.nik && /^\d{16}$/.test(r.nik)) byNik[r.nik] = r;
      byNama[keyNama(r.nama, r.tl)] = r;
      (byNamaOnly[keyNama(r.nama, '')] = byNamaOnly[keyNama(r.nama, '')] || []).push(r);
    });
    let matched = 0; const unmatched = [];
    entries.forEach((e) => {
      let r = (e.nik && byNik[e.nik]) || (e.tl && byNama[keyNama(e.nama, e.tl)]) || null;
      if (!r && !e.tl && e.nama) { const l = byNamaOnly[keyNama(e.nama, '')]; if (l && l.length === 1) r = l[0]; }
      if (!r) { unmatched.push(e.nama || e.nik); return; }
      r.ukur = r.ukur || {};
      r.ukur[e.month] = Object.assign({}, r.ukur[e.month] || {}, e.ukur);
      matched++;
    });
    return { matched, unmatched: [...new Set(unmatched)] };
  }

  /** Template hasil ukur: satu baris per anak, kolom kosong untuk diisi setelah menimbang/mengukur. */
  function buildUkurTemplate(XLSX, rows, months) {
    const nm = (m) => BULAN_NAMA[m].slice(0, 3);
    const head = ['NIK', 'Nama', 'Tgl Lahir', 'Posyandu'];
    months.forEach((m) => { head.push('BB ' + nm(m) + ' (kg)', 'TB ' + nm(m) + ' (cm)'); });
    const lines = rows.map((r) => [r.nik, r.nama, r.tl, r.posyandu || ''].concat(months.flatMap((m) => {
      const u = (r.ukur || {})[String(m)] || {};
      return [u.bb == null ? '' : u.bb, u.tb == null ? '' : u.tb];
    })));
    const ws = XLSX.utils.aoa_to_sheet([head].concat(lines));
    ws['!cols'] = [18, 28, 12, 18].concat(months.flatMap(() => [11, 11])).map((w) => ({ wch: w }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hasil Ukur');
    return wb;
  }

  const api = { headerKey, parseUkurHeader, readUkurFile, matchUkur, buildUkurTemplate, BULAN_NAMA, parsePosyName, posyFromFileName, extract, extractGrids, analyze, buildCleanWorkbook, parseTanggal, analyzeNik, nikToText, normJK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
