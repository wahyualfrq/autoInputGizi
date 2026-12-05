/*
 * core/ukur.js — logika fitur Tambah Pengukuran (tanpa ketergantungan ke website).
 * Berat/tinggi tidak dikarang: nilainya dari hasil ukur anak di Excel; bila bulan itu kosong, diambil acak
 * dari data acuan (Data_Pertumbuhan_Anak) dengan tahun lahir yang sama, dan dijaga agar BB/TB naik sedikit
 * dari bulan sebelumnya.
 */
(function (root) {
  'use strict';

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const pad2 = (n) => String(n).padStart(2, '0');
  const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  /** Jadwal awal dari catatan petugas (tanggal posyandu tiap bulan). Bisa diubah di panel. */
  const JADWAL_AWAL = { 'pelita hati': 17, 'sawit ceria': 25, 'bersatu': 16, 'borang indah': 20, 'sangkuriang': 11 };

  const normPosy = (t) => norm(t).toLowerCase().replace(/posyandu/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

  /** Daftar posyandu resmi per desa (dicocokkan dengan nama posyandu yang terbaca dari file). */
  const POSYANDU_DESA = {
    'SAKO': ['Permata Bunda', 'Cempaka', 'Raflesia', 'BUAH HATI', 'Padi', 'Kembang Lilin', 'Wijaya Kusuma', 'Bersatu', 'Sangkuriang',
      'Sinar Sematang', 'Borang Indah', 'Nusa Indah', 'Aster', 'Bougenvile', 'Sehat Bersama', 'Anggrek', 'KASIH GEMILANG', 'SRIKANDI', 'MITRA KELUARGA',
      'GRIYA LEMBAH HIJAU', 'SAWIT CERIA', 'PELITA HATI', 'SRIKANDI 2', 'SEHAT BERSAMA 2', 'BAMBU SERUMPUN', 'DELIMA'],
    'SAKO BARU': ['Sako Jaya', 'Melati', 'Sekar Napoli', 'Buah Manggis', 'Al Muntaha', 'Griya Sako Permai', 'At-Tazkir'],
  };

  /**
   * Posyandu di daftar desa yang cocok dengan nama terbaca → { nama, desa }, atau null bila tidak ada.
   * Cocok persis (abaikan huruf besar, spasi, tanda baca), atau nama terbaca memuat nama posyandu sebagai kata utuh
   * ("Posyandu Pelita Hati Agustus"). Bila beberapa cocok, yang terpanjang menang ("Sehat Bersama 2" bukan "Sehat Bersama").
   */
  function cariPosyandu(nama) {
    const k = normPosy(nama);
    if (!k) return null;
    const rapat = k.replace(/ /g, '');
    const daftar = [];
    Object.entries(POSYANDU_DESA).forEach(([desa, list]) => list.forEach((p) => daftar.push({ nama: p, desa, n: normPosy(p) })));
    const persis = daftar.find((d) => d.n === k || d.n.replace(/ /g, '') === rapat);
    if (persis) return { nama: persis.nama, desa: persis.desa };
    const hit = daftar.filter((d) => (' ' + k + ' ').includes(' ' + d.n + ' ')).sort((a, b) => b.n.length - a.n.length)[0];
    return hit ? { nama: hit.nama, desa: hit.desa } : null;
  }
  const cocokPosyandu = (nama) => { const c = cariPosyandu(nama); return c ? c.nama : ''; };

  /** Jadwal bawaan untuk nama posyandu hasil deteksi (header/sheet/nama file): cocok persis, atau nama itu memuat salah satu posyandu di JADWAL_AWAL. */
  function jadwalAwalUntuk(nama) {
    const k = normPosy(nama);
    if (!k) return undefined;
    if (JADWAL_AWAL[k]) return JADWAL_AWAL[k];
    const rapat = k.replace(/ /g, '');
    const hit = Object.keys(JADWAL_AWAL).find((p) => (' ' + k + ' ').includes(' ' + p + ' ') || rapat.includes(p.replace(/ /g, '')));
    return hit ? JADWAL_AWAL[hit] : undefined;
  }

  /** Tanggal ukur: hari jadwal di bulan itu; bila jatuh Minggu → Senin berikutnya. */
  function tanggalUkur(tahun, bulan, hari) {
    const last = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
    const d = new Date(Date.UTC(tahun, bulan - 1, Math.min(hari, last)));
    const geser = d.getUTCDay() === 0;             // 0 = Minggu
    if (geser) d.setUTCDate(d.getUTCDate() + 1);
    return { dmy: pad2(d.getUTCDate()) + '-' + pad2(d.getUTCMonth() + 1) + '-' + d.getUTCFullYear(), geser, d };
  }

  function parseDMY(s) {
    const m = String(s || '').match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    return m ? { d: +m[1], m: +m[2], y: +m[3] } : null;
  }

  /** Usia dalam bulan penuh pada tanggal ukur. */
  function usiaBulan(tlDmy, tglUkur) {
    const a = parseDMY(tlDmy), b = parseDMY(tglUkur);
    if (!a || !b) return null;
    let n = (b.y - a.y) * 12 + (b.m - a.m);
    if (b.d < a.d) n--;
    return n;
  }
  const sebelum = (a, b) => { const x = parseDMY(a), y = parseDMY(b); return x && y && (x.y * 10000 + x.m * 100 + x.d) < (y.y * 10000 + y.m * 100 + y.d); };

  /** Batas kewajaran input (salah ketik), BUKAN nilai ideal. */
  function cekKewajaran(u) {
    const out = [];
    if (u.bb != null && (u.bb < 1.5 || u.bb > 35)) out.push('BB ' + u.bb + ' kg tidak wajar');
    if (u.tb != null && (u.tb < 40 || u.tb > 130)) out.push('TB ' + u.tb + ' cm tidak wajar');
    if (u.lila != null && (u.lila < 8 || u.lila > 30)) out.push('LiLA ' + u.lila + ' cm tidak wajar');
    if (u.lk != null && (u.lk < 30 || u.lk > 60)) out.push('LK ' + u.lk + ' cm tidak wajar');
    return out;
  }

  /* ---------- data acuan pertumbuhan ---------- */

  /** Bulan yang tersedia di data acuan: kolom BB/TB tiap bulan (Agu, Sep, Okt, Nov). */
  const BULAN_ACUAN = { 8: /agu/i, 9: /sep/i, 10: /okt/i, 11: /nov/i };

  /** Baca workbook acuan → [{ tahun, jk:'L'|'P', m:{ 8:{bb,tb}, 9:{bb,tb}, 10:{bb,tb}, 11:{bb,tb} } }]. */
  function parseAcuan(XLSX, wb) {
    const ws = wb.Sheets[wb.SheetNames[0]];
    const grid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
    if (!grid.length) return [];
    const head = grid[0].map((h) => norm(h).toLowerCase());
    const cTahun = head.findIndex((h) => /^tahun lahir/.test(h));
    const cJk = head.findIndex((h) => /^jenis kelamin/.test(h));
    const cols = {};
    Object.entries(BULAN_ACUAN).forEach(([b, mon]) => {
      const bb = head.findIndex((h) => /^bb\b/.test(h) && mon.test(h));
      const tb = head.findIndex((h) => /^tb\b/.test(h) && mon.test(h));
      if (bb >= 0 && tb >= 0) cols[b] = { bb, tb };
    });
    if (cTahun < 0 || !Object.keys(cols).length) return [];
    const num = (v) => { const n = typeof v === 'number' ? v : parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : null; };
    const out = [];
    grid.slice(1).forEach((r) => {
      const tahun = parseInt(r[cTahun], 10);
      if (!tahun) return;
      const jkRaw = cJk >= 0 ? norm(r[cJk]).toUpperCase() : '';
      const m = {};
      Object.entries(cols).forEach(([b, c]) => { const bb = num(r[c.bb]), tb = num(r[c.tb]); if (bb != null && tb != null) m[b] = { bb, tb }; });
      if (Object.keys(m).length) out.push({ tahun, jk: jkRaw.startsWith('L') ? 'L' : jkRaw.startsWith('P') ? 'P' : '', m });
    });
    return out;
  }

  /** PRNG deterministik: hasil acak anak yang sama tetap sama tiap tabel disusun ulang, sampai "Acak ulang". */
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rngDari(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Kenaikan "sedikit" yang diizinkan dari bulan sebelumnya; makin longgar hanya bila tidak ada kandidat. */
  const JENDELA = [{ bb: 0.4, tb: 1.2 }, { bb: 0.8, tb: 2.4 }, { bb: 1.5, tb: 4 }];
  const r1 = (n) => Math.round(n * 10) / 10;

  /**
   * Pilih BB/TB acak dari data acuan untuk tiap bulan di `bulanList` (urut naik).
   * Bulan pertama: acak bebas dari anak acuan dengan tahun lahir (dan jenis kelamin, bila cukup) yang sama.
   * Bulan berikutnya: acak lagi, tetapi hanya dari nilai yang BB-nya tidak turun dan TB-nya naik sedikit.
   * `tetap` = hasil ukur asli {bulan:{bb,tb}}: tidak ditimpa, dan jadi patokan bulan sesudahnya.
   * Return { hasil:{bulan:{bb,tb}}, gagal:{bulan:alasan} }.
   */
  function isiDariAcuan(acuan, tahunLahir, jk, bulanList, tetap, rng) {
    const hasil = {}, gagal = {};
    let pool = acuan.filter((a) => a.tahun === tahunLahir);
    let tahunPakai = tahunLahir;
    if (!pool.length && acuan.length) {   // tahun lahir anak tidak ada di data acuan: pakai tahun terdekat (anak seusia paling mirip)
      tahunPakai = acuan.reduce((t, a) => (Math.abs(a.tahun - tahunLahir) < Math.abs(t - tahunLahir) ? a.tahun : t), acuan[0].tahun);
      pool = acuan.filter((a) => a.tahun === tahunPakai);
    }
    const sejenis = jk ? pool.filter((a) => a.jk === jk) : [];
    if (sejenis.length >= 5) pool = sejenis;
    let prev = null, src = null;
    bulanList.forEach((b) => {
      const asli = tetap[b];
      if (asli && asli.bb != null) { prev = { bb: asli.bb, tb: asli.tb }; src = null; return; }
      if (!BULAN_ACUAN[b]) { gagal[b] = 'tidak ada data acuan untuk bulan ini (hanya Agustus–November)'; return; }
      const cand = pool.filter((a) => a.m[b]);
      if (!cand.length) { gagal[b] = 'tidak ada data acuan tahun lahir ' + tahunLahir; return; }
      let pick = null;
      if (!prev || prev.tb == null) pick = cand[Math.floor(rng() * cand.length)];
      else {
        for (const w of JENDELA) {
          const ok = cand.filter((a) => { const v = a.m[b]; return v.bb >= prev.bb && v.bb <= prev.bb + w.bb && v.tb > prev.tb && v.tb <= prev.tb + w.tb; });
          if (ok.length) { pick = ok[Math.floor(rng() * ok.length)]; break; }
        }
        // anak acuan yang sama di bulan sebelumnya: datanya sudah naik berurutan, jadi selalu aman
        if (!pick && src && src.m[b] && src.m[b].bb >= prev.bb && src.m[b].tb >= prev.tb) pick = src;
        if (!pick) {
          const naik = cand.filter((a) => a.m[b].bb >= prev.bb && a.m[b].tb >= prev.tb);
          const jarak = (a) => (a.m[b].bb - prev.bb) + (a.m[b].tb - prev.tb) / 3;
          pick = naik.sort((x, y) => jarak(x) - jarak(y))[0] || null;
        }
        if (!pick) { gagal[b] = 'ukuran bulan sebelumnya (' + prev.bb + ' kg, ' + prev.tb + ' cm) melebihi semua data acuan'; return; }
      }
      const v = pick.m[b];
      hasil[b] = { bb: r1(v.bb), tb: r1(v.tb) };
      prev = hasil[b]; src = pick;
    });
    return { hasil, gagal, tahunPakai };
  }

  const fmt = (n) => (n == null ? '' : String(n));

  /**
   * Susun tugas pengukuran.
   * opt: { tahun, bulan:[8,9,10], jadwal:{ 'nama posyandu': hari }, kelas:'1'|'0'|'', mbg:'1'|'0'|'', vitaBulan:[8],
   *        acuan:[...] (hasil parseAcuan, opsional), seed:number }
   * Hasil ukur asli (Excel) dipakai bila ada; bila kosong dan `acuan` tersedia, BB/TB dipilih acak dari acuan
   * (lihat isiDariAcuan). Bulan yang tetap tanpa BB masuk daftar `lewat` beserta alasannya.
   */
  function buildTasks(rows, opt) {
    const tasks = [], lewat = [];
    const jadwal = {};
    Object.entries(opt.jadwal || {}).forEach(([k, v]) => { const n = parseInt(v, 10); if (n >= 1 && n <= 31) jadwal[normPosy(k)] = n; });
    const bulanList = (opt.bulan || []).slice().sort((a, b) => a - b);

    rows.forEach((r) => {
      if (r.include === false) return;
      const pk = normPosy(r.posyandu);
      const hari = jadwal[pk];
      const asli = {};
      bulanList.forEach((b) => { const u = r.ukur && (r.ukur[String(b)] || (bulanList.length === 1 ? r.ukur.any : null)); if (u && u.bb != null) asli[b] = u; });
      let lahir0 = null;
      let acak = { hasil: {}, gagal: {}, tahunPakai: null };
      if (opt.acuan && opt.acuan.length) {
        const lahir = parseDMY(r.tl); lahir0 = lahir;
        if (lahir) acak = isiDariAcuan(opt.acuan, lahir.y, r.jk, bulanList, asli, rngDari(hashSeed(r.id + '|' + (r.nik || r.nama) + '|' + (opt.seed || 1))));
        else bulanList.forEach((b) => { if (!asli[b]) acak.gagal[b] = 'tanggal lahir tidak terbaca'; });
      }
      bulanList.forEach((b) => {
        const dariAcuan = !asli[b] && !!acak.hasil[b];
        const ukur = asli[b] || acak.hasil[b] || null;
        if (!ukur || ukur.bb == null) { lewat.push({ nama: r.nama, bulan: b, alasan: acak.gagal[b] ? 'data acuan: ' + acak.gagal[b] : 'belum ada hasil ukur (BB) untuk ' + BULAN[b] }); return; }
        if (!hari) { lewat.push({ nama: r.nama, bulan: b, alasan: 'jadwal posyandu "' + (r.posyandu || '?') + '" belum diisi' }); return; }
        const t = tanggalUkur(opt.tahun, b, hari);
        if (!r.tl || sebelum(t.dmy, r.tl)) { lewat.push({ nama: r.nama, bulan: b, alasan: 'tanggal ukur ' + t.dmy + ' sebelum tanggal lahir' }); return; }
        const salah = cekKewajaran(ukur);
        if (salah.length) { lewat.push({ nama: r.nama, bulan: b, alasan: 'perlu dicek: ' + salah.join('; ') }); return; }
        const usia = usiaBulan(r.tl, t.dmy);
        const vitaBulan = (opt.vitaBulan || []).map(Number);
        tasks.push({
          id: r.id + '|' + b,
          rowId: r.id,
          nama: r.nama, nik: r.nik, nikOk: r.nikStatus === 'ok', tl: r.tl, jk: r.jk, posyandu: r.posyandu || '', ortu: r.ortu || '', alamat: r.alamat || '',
          bulan: b, tanggal: t.dmy, geser: t.geser, usia,
          bb: fmt(ukur.bb), tb: fmt(ukur.tb), lila: fmt(ukur.lila), lk: fmt(ukur.lk), sumber: dariAcuan ? 'acuan' : 'excel',
          cara: usia != null && usia >= 24 ? '1' : '2',                       // 1 = berdiri (≥ 2 tahun), 2 = terlentang
          vita: vitaBulan.includes(b) && usia != null && usia >= 6 ? '1' : '0',  // hanya bulan vitamin A, dan anak ≥ 6 bulan
          kelas: opt.kelas || '', mbg: opt.mbg || '',
          catatan: dariAcuan && acak.tahunPakai && lahir0 && acak.tahunPakai !== lahir0.y ? 'BB/TB acak dari data acuan tahun lahir ' + acak.tahunPakai + ' (acuan ' + lahir0.y + ' tidak ada)' : '',
          status: 'menunggu', pesan: '',
        });
      });
    });
    return { tasks, lewat };
  }

  /** Kunci anak + bulan ukur (nama, tgl lahir, mm-yyyy) untuk riwayat input; tidak bergantung ID baris sehingga cocok walau file clean dimuat ulang. */
  const kunciUkur = (t) => String(t.nama || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim() + '|' + t.tl + '|' + String(t.tanggal || '').slice(3);
  const api = { kunciUkur, JADWAL_AWAL, BULAN, normPosy, POSYANDU_DESA, cariPosyandu, cocokPosyandu, jadwalAwalUntuk, tanggalUkur, usiaBulan, cekKewajaran, parseAcuan, isiDariAcuan, buildTasks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziUkur = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
