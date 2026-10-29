/*
 * core/ukur.js — logika fitur Tambah Pengukuran (tanpa ketergantungan ke website).
 * Tidak membuat angka: berat/tinggi HANYA diambil dari hasil ukur yang ada di data (Excel).
 */
(function (root) {
  'use strict';

  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const pad2 = (n) => String(n).padStart(2, '0');
  const BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  /** Jadwal awal dari catatan petugas (tanggal posyandu tiap bulan). Bisa diubah di panel. */
  const JADWAL_AWAL = { 'pelita hati': 17, 'sawit ceria': 25, 'bersatu': 16, 'borang indah': 20, 'sangkuriang': 11 };

  const normPosy = (t) => norm(t).toLowerCase().replace(/posyandu/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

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

  const fmt = (n) => (n == null ? '' : String(n));

  /**
   * Susun tugas pengukuran.
   * opt: { tahun, bulan:[8,9,10], jadwal:{ 'nama posyandu': hari }, kelas:'1'|'0'|'', mbg:'1'|'0'|'', vitaBulan:[8] }
   * Hanya anak + bulan yang PUNYA hasil ukur (BB) yang dijadikan tugas; sisanya masuk daftar `lewat` beserta alasannya.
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
      bulanList.forEach((b) => {
        const label = r.nama + ' — ' + BULAN[b];
        const ukur = (r.ukur && (r.ukur[String(b)] || (bulanList.length === 1 ? r.ukur.any : null))) || null;
        if (!ukur || ukur.bb == null) { lewat.push({ nama: r.nama, bulan: b, alasan: 'belum ada hasil ukur (BB) untuk ' + BULAN[b] }); return; }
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
          nama: r.nama, nik: r.nik, nikOk: r.nikStatus === 'ok', tl: r.tl, jk: r.jk, posyandu: r.posyandu || '',
          bulan: b, tanggal: t.dmy, geser: t.geser, usia,
          bb: fmt(ukur.bb), tb: fmt(ukur.tb), lila: fmt(ukur.lila), lk: fmt(ukur.lk),
          cara: usia != null && usia >= 24 ? '1' : '2',                       // 1 = berdiri (≥ 2 tahun), 2 = terlentang
          vita: vitaBulan.includes(b) && usia != null && usia >= 6 ? '1' : '0',  // hanya bulan vitamin A, dan anak ≥ 6 bulan
          kelas: opt.kelas || '', mbg: opt.mbg || '',
          status: 'menunggu', pesan: '',
        });
        void label;
      });
    });
    return { tasks, lewat };
  }

  const api = { JADWAL_AWAL, BULAN, normPosy, tanggalUkur, usiaBulan, cekKewajaran, buildTasks };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziUkur = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
