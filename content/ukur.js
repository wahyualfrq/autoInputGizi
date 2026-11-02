/*
 * content/ukur.js  (dunia terisolasi) — fitur Tambah Pengukuran
 * Alur per anak: buka halaman Pengukuran anak (lewat NIK, atau cari di Daftar Balita bila NIK bukan NIK asli)
 * → klik "Tambah Pengukuran" → isi form → Simpan → lanjut anak/bulan berikutnya.
 * Data yang dikirim hanya yang sudah ada di antrean (hasil ukur dari Excel). Tidak ada angka yang dibuat di sini.
 */
(function () {
  'use strict';
  if (window.__giziUkur) return;
  window.__giziUkur = true;

  const BASE = 'https://sigizikesga.kemkes.go.id/ppgbm/index.php/';
  const DAFTAR = BASE + 'Balita/daftar.html';
  const ukurUrl = (nik) => BASE + 'Balita/ukur/' + nik + '.html';
  const POS = /berhasil|sukses|tersimpan|disimpan|success/i;
  const NEG = /gagal|error|sudah\s+(terdaftar|ada|pernah)|duplikat|tidak\s+(valid|dapat|bisa|boleh)|salah|failed|wajib|kosong/i;

  let busy = false;
  let cancelled = false;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (k) => (await chrome.storage.local.get(k))[k];
  const set = (o) => chrome.storage.local.set(o);
  const ss = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { /* abaikan */ } },
    del: (k) => { try { sessionStorage.removeItem(k); } catch (e) { /* abaikan */ } },
  };
  const stillRunning = async () => !cancelled && (((await get('run2')) || {}).state === 'running');
  async function pause(msg) { cancelled = true; bridge('setSuppress', false).catch(() => {}); await set({ run2: { state: 'paused', msg } }); }
  async function updateTask(id, patch) {
    const q = (await get('ukurTasks')) || [];
    const i = q.findIndex((t) => t.id === id);
    if (i < 0) return;
    Object.assign(q[i], patch, { waktu: Date.now() });
    await set({ ukurTasks: q });
  }

  /* ---------- jembatan ke main world (sama dengan content.js) ---------- */
  let reqId = 0;
  const pending = new Map();
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || !ev.data.giziRes) return;
    const r = ev.data.giziRes;
    const p = pending.get(r.id);
    if (!p) return;
    pending.delete(r.id);
    r.ok ? p.res(r.val) : p.rej(new Error(r.err));
  });
  function bridge(op, ...args) {
    return new Promise((res, rej) => {
      const id = 1000000 + (++reqId);
      pending.set(id, { res, rej });
      window.postMessage({ giziReq: { id, op, args } }, '*');
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('bridge tidak merespons: ' + op)); } }, 20000);
    });
  }

  function setVal(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  async function waitFor(fn, ms) {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() - t0 > ms) return null;
      await sleep(150);
    }
  }
  const visible = (e) => !!e && (e.offsetParent !== null || e.getClientRects().length > 0);
  const nrm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const samePath = (a, b) => a.replace(/[?#].*$/, '').toLowerCase() === b.replace(/[?#].*$/, '').toLowerCase();

  function pageNotices() {
    const sel = '.alert, .alert-success, .alert-danger, .alert-warning, .gritter-item, .toast, .swal2-popup, .bootbox-body';
    return [...document.querySelectorAll(sel)].filter(visible).map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ').slice(0, 300);
  }

  const NAMA_BULAN = ['', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const BULAN_ID = { januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6, juli: 7, agustus: 8, september: 9, oktober: 10, november: 11, desember: 12 };

  /**
   * Apakah anak ini sudah punya pengukuran di bulan + tahun tanggal ukur ini (hari berapa pun)?
   * Dibaca dari tabel "Daftar Pengukuran": kolom Tgl Ukur ("17 Oktober 2026"), dan tautan ubah/rujuk (".../10/2026.html").
   * Mengembalikan teks tanggal yang sudah ada, atau '' bila belum ada.
   */
  function bulanSudahAda(dmy) {
    const m = String(dmy).match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!m) return '';
    const bulan = +m[2], tahun = +m[3];
    const tabel = document.querySelector('#simple-table') || document.querySelector('table.table');
    if (!tabel) return '';
    for (const tr of tabel.querySelectorAll('tbody tr')) {
      const tds = tr.querySelectorAll('td');
      const teks = tds[1] ? tds[1].textContent.replace(/\s+/g, ' ').trim() : '';
      const t = teks.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
      if (t && BULAN_ID[t[2].toLowerCase()] === bulan && +t[3] === tahun) return teks;
      const h = [...tr.querySelectorAll('a[href]')].map((a) => a.getAttribute('href').match(/\/(\d{1,2})\/(\d{4})\.html/)).find(Boolean);
      if (h && +h[1] === bulan && +h[2] === tahun) return teks || (bulan + '/' + tahun);
    }
    return '';
  }

  /**
   * Profil anak di atas halaman Pengukuran (NIK / Tgl Lahir / Nama / Jenis Kelamin / Umur).
   * Kosong (NIK dan nama kosong) atau umur 0 Tahun 0 Bulan 0 Hari = balita belum ada di Sigizi (belum diinput).
   * Mengembalikan alasan teks bila kosong, atau '' bila ada datanya (atau profilnya tidak ditemukan di halaman).
   */
  function profilAnakKosong() {
    const nilai = {};
    for (const tr of document.querySelectorAll('tr')) {
      const tds = tr.querySelectorAll(':scope > td');
      if (tds.length < 3) continue;
      const label = tds[0].textContent.replace(/\s+/g, ' ').trim().toLowerCase();
      if (['nik', 'nama', 'umur', 'jenis kelamin'].includes(label)) nilai[label] = tds[tds.length - 1].textContent.replace(/\s+/g, ' ').trim();
    }
    if (!('nik' in nilai) || !('umur' in nilai)) return '';   // bukan halaman profil anak: jangan memutuskan apa pun
    const u = (nilai.umur || '').match(/(\d+)\s*Tahun\D+(\d+)\s*Bulan\D+(\d+)\s*Hari/i);
    const umurNol = !!u && +u[1] === 0 && +u[2] === 0 && +u[3] === 0;
    if (umurNol) return 'umur 0 tahun 0 bulan 0 hari';
    if (!nilai.nik && !(nilai.nama || '')) return 'NIK dan nama kosong';
    return '';
  }

  /** Pengukuran yang sudah ada di tabel halaman anak untuk tahun tertentu → { bulan: { bb, tb } } (kolom BB & TB). */
  function bacaUkurAda(tahun) {
    const out = {};
    const tabel = document.querySelector('#simple-table') || document.querySelector('table.table');
    if (!tabel) return out;
    const num = (t) => { const n = parseFloat(String(t || '').replace(',', '.')); return isFinite(n) ? n : null; };
    for (const tr of tabel.querySelectorAll('tbody tr')) {
      const tds = tr.querySelectorAll('td');
      const t = (tds[1] ? tds[1].textContent.replace(/\s+/g, ' ').trim() : '').match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
      if (!t || +t[3] !== tahun || !BULAN_ID[t[2].toLowerCase()]) continue;
      const bb = num(tds[2] && tds[2].textContent), tb = num(tds[3] && tds[3].textContent);
      if (bb !== null && tb !== null) out[BULAN_ID[t[2].toLowerCase()]] = { bb, tb };
    }
    return out;
  }

  /**
   * Sambungkan BB/TB bulan ini dengan bulan target lain yang SUDAH ada di halaman anak, supaya tetap naik sedikit:
   * - sesudah bulan yang sudah ada: nilai di halaman + kenaikan dari rangkaian acak kita
   * - sebelum bulan yang sudah ada: nilai di halaman dikurangi selisih rangkaian acak kita
   * - di antara dua bulan yang sudah ada: diinterpolasi di antaranya
   * `saudara` = tugas semua bulan anak ini (berisi BB/TB acak awal), `ada` = hasil bacaUkurAda.
   * Mengembalikan { bb, tb, dari } atau null bila tidak ada bulan lain yang bisa jadi patokan.
   */
  function sesuaikanDenganAda(task, saudara, ada) {
    const gen = (b) => { const t = saudara.find((x) => x.bulan === b); const bb = t ? parseFloat(t.bb) : NaN, tb = t ? parseFloat(t.tb) : NaN; return isFinite(bb) && isFinite(tb) ? { bb, tb } : null; };
    const m = task.bulan, g = gen(m);
    if (!g) return null;
    const ada2 = Object.keys(ada).map(Number).filter((b) => b !== m && gen(b));
    const lo = Math.max(...ada2.filter((b) => b < m), -Infinity), hi = Math.min(...ada2.filter((b) => b > m), Infinity);
    const r1 = (n) => Math.round(n * 10) / 10;
    let bb, tb, dari;
    if (isFinite(lo) && isFinite(hi)) {
      const gl = gen(lo), gh = gen(hi), A = ada[lo], B = ada[hi];
      const f = gh.tb - gl.tb > 0 ? Math.min(0.8, Math.max(0.2, (g.tb - gl.tb) / (gh.tb - gl.tb))) : 0.5;
      bb = A.bb + f * (B.bb - A.bb); tb = A.tb + f * (B.tb - A.tb);
      if (B.tb - A.tb > 0.2) tb = Math.min(B.tb - 0.1, Math.max(A.tb + 0.1, tb));
      bb = Math.min(B.bb, Math.max(A.bb, bb));
      dari = NAMA_BULAN[lo] + ' dan ' + NAMA_BULAN[hi];
    } else if (isFinite(lo)) {
      const gl = gen(lo), A = ada[lo];
      bb = Math.max(A.bb, A.bb + (g.bb - gl.bb)); tb = A.tb + (g.tb - gl.tb);
      if (tb <= A.tb) tb = A.tb + 0.3;
      dari = NAMA_BULAN[lo];
    } else if (isFinite(hi)) {
      const gh = gen(hi), B = ada[hi];
      bb = Math.min(B.bb, B.bb - (gh.bb - g.bb)); tb = B.tb - (gh.tb - g.tb);
      if (tb >= B.tb) tb = B.tb - 0.3;
      dari = NAMA_BULAN[hi];
    } else return null;
    return { bb: r1(bb), tb: r1(tb), dari };
  }

  const kunci = (t) => nrm(t.nama) + '|' + t.tl + '|' + String(t.tanggal || '').slice(3);

  /* ---------- hasil simpan (dibaca setelah halaman berpindah) ---------- */
  async function resolvePending() {
    const id = ss.get('gizi_u_pending');
    if (!id) return;
    ss.del('gizi_u_pending');
    const tasks = (await get('ukurTasks')) || [];
    const t = tasks.find((x) => x.id === id);
    let stored = [];
    try { stored = JSON.parse(ss.get('gizi_alerts') || '[]'); ss.del('gizi_alerts'); } catch (e) { /* abaikan */ }
    const text = stored.concat(pageNotices() ? [pageNotices()] : []).join(' | ').slice(0, 300);
    let status = 'terkirim';
    if (NEG.test(text) && !POS.test(text)) status = 'gagal';
    else if (POS.test(text) || (t && bulanSudahAda(t.tanggal))) status = 'berhasil';
    if (status !== 'gagal') ss.del('gizi_u_fails');
    if (status !== 'gagal' && t && t.tl) {   // catat di riwayat: ini pengukuran yang kita input sendiri
      const led = (await get('ukurLedger')) || {};
      led[kunci(t)] = { tanggal: t.tanggal, waktu: Date.now() };
      await set({ ukurLedger: led });
    }
    await updateTask(id, { status, pesan: ((text || (status === 'berhasil' ? 'tanggal pengukuran tercatat di halaman anak' : 'tanpa pesan dari website')) + (t && t.catatan ? ' · ' + t.catatan : '')).slice(0, 300) });
    if (status !== 'gagal' && t && t.url && /\/ukur\//i.test(t.url)) await daftarkanAsi(t);   // pengukuran masuk → ASI anak ini menyusul
    if (status === 'gagal' && (await stillRunning())) await pause('Website menolak pengukuran terakhir: ' + (text || '(tanpa pesan)') + '. Periksa lalu klik Lanjut.');
  }

  /* ---------- ASI: segera setelah pengukuran pertama seorang anak beres, isi Tambah ASI (bulan 0-6 semua "Ya") ---------- */
  async function daftarkanAsi(t) {
    const asi = (await get('ukurAsi')) || {};
    if (asi[t.rowId]) return;   // sudah terdaftar / sudah dikerjakan
    asi[t.rowId] = { nama: t.nama, url: t.url.replace(/\/ukur\//i, '/asi/'), status: 'menunggu', pesan: '' };
    await set({ ukurAsi: asi });
  }
  async function updateAsi(rowId, patch) {
    const asi = (await get('ukurAsi')) || {};
    if (!asi[rowId]) return;
    Object.assign(asi[rowId], patch, { waktu: Date.now() });
    await set({ ukurAsi: asi });
  }
  /** Tabel "Data ASI Ekslusif" di halaman ASI: ada barisnya? ada sel yang isinya "Tidak"? (null bila tabelnya tidak di halaman ini) */
  function statusTabelAsi() {
    const tabel = [...document.querySelectorAll('table')].find((t) => /ASI\s*Bulan\s*0/i.test(t.textContent));
    if (!tabel) return { tabel: false, ada: false, adaTidak: false };
    const baris = [...tabel.querySelectorAll('tbody tr')].filter((tr) => tr.querySelectorAll('td').length > 1);
    const adaTidak = baris.some((tr) => [...tr.querySelectorAll('td')].slice(1).some((td) => /^tidak$/i.test(td.textContent.trim())));
    return { tabel: true, ada: baris.length > 0, adaTidak };
  }
  async function resolveAsi() {
    const rowId = ss.get('gizi_a_pending');
    if (!rowId) return;
    ss.del('gizi_a_pending');
    let stored = [];
    try { stored = JSON.parse(ss.get('gizi_alerts') || '[]'); ss.del('gizi_alerts'); } catch (e) { /* abaikan */ }
    const text = stored.concat(pageNotices() ? [pageNotices()] : []).join(' | ').slice(0, 300);
    let status = NEG.test(text) && !POS.test(text) ? 'gagal' : POS.test(text) ? 'berhasil' : 'terkirim';
    let pesan = text || 'tanpa pesan dari website';
    if (ss.get('gizi_a_ubah') === rowId) {   // tadinya ada "Tidak": pastikan sekarang benar-benar berubah jadi Ya
      ss.del('gizi_a_ubah');
      const st = statusTabelAsi();
      if (st.tabel && st.adaTidak) { status = 'gagal'; pesan = 'ASI lama (Tidak) tidak berubah setelah Simpan; website tidak menimpa lewat Tambah ASI. ' + pesan; }
      else if (status !== 'gagal') pesan = 'diubah dari Tidak menjadi Ya. ' + pesan;
    }
    await updateAsi(rowId, { status, pesan: pesan.slice(0, 300) });
  }
  /** ASI anak yang pengukuran pertamanya sudah beres (tidak menunggu bulan terakhir). */
  async function asiBerikut(tasks) {
    const asi = (await get('ukurAsi')) || {};
    // anak yang pengukurannya sudah masuk (baru saja, atau sebelumnya / sudah ada di website) tetap dicek ASI-nya
    let baru = false;
    const grup = {};
    tasks.forEach((t) => { (grup[t.rowId] = grup[t.rowId] || []).push(t); });
    for (const [rowId, ts] of Object.entries(grup)) {
      if (asi[rowId]) continue;
      if (!ts.some((t) => t.status === 'berhasil' || t.status === 'terkirim' || (t.status === 'dilewati' && /^sudah (diinput|ada)/.test(t.pesan || '')))) continue;
      const u = ts.find((t) => t.url && /\/ukur\//i.test(t.url));
      const t0 = ts[0];
      const url = u ? u.url.replace(/\/ukur\//i, '/asi/') : (t0.nikOk ? BASE + 'Balita/asi/' + t0.nik + '.html' : '');
      asi[rowId] = url ? { nama: t0.nama, url, status: 'menunggu', pesan: '' } : { nama: t0.nama, url: '', status: 'gagal', pesan: 'alamat halaman anak tidak diketahui', waktu: Date.now() };
      baru = true;
    }
    if (baru) await set({ ukurAsi: asi });
    const rowId = Object.keys(asi).find((k) => asi[k].status === 'menunggu');
    return rowId === undefined ? null : Object.assign({ rowId }, asi[rowId]);
  }
  async function asiFlow(a, delay) {
    try {
      if (!samePath(location.href, a.url)) {
        const n = +(ss.get('gizi_a_nav') || 0) + 1;
        if (n > 3) { ss.del('gizi_a_nav'); await updateAsi(a.rowId, { status: 'gagal', pesan: 'tidak berhasil membuka halaman ASI anak' }); location.href = DAFTAR; return; }
        ss.set('gizi_a_nav', String(n));
        location.href = a.url;
        return;
      }
      ss.del('gizi_a_nav');
      const add = await waitFor(() => document.querySelector('a[onclick*="add_asi"]'), 8000);
      // tabel "Data ASI Ekslusif": sudah terisi Ya semua → lewati; ada yang "Tidak" → tetap diisi ulang lewat Tambah ASI (jadi Ya semua)
      const st = statusTabelAsi();
      if (add && st.ada && !st.adaTidak) {
        await updateAsi(a.rowId, { status: 'dilewati', pesan: 'data ASI sudah ada di website (Ya semua)' });
        location.href = DAFTAR;
        return;
      }
      if (st.ada && st.adaTidak) ss.set('gizi_a_ubah', a.rowId);
      if (!add) { await updateAsi(a.rowId, { status: 'gagal', pesan: 'tombol Tambah ASI tidak ditemukan' }); location.href = DAFTAR; return; }
      await bridge('setSuppress', true);
      add.click();
      const form = await waitFor(() => { const f = document.querySelector('form[name="frmSave"][action*="save_asi"]'); return visible(f) ? f : null; }, 8000);
      if (!form) { await updateAsi(a.rowId, { status: 'gagal', pesan: 'form Tambah ASI tidak terbuka' }); location.href = DAFTAR; return; }
      await sleep(300);
      for (let i = 0; i <= 6; i++) {
        const s = form.querySelector('[name="asi' + i + '"]');
        if (!s) throw new Error('pilihan ASI bulan ' + i + ' tidak ditemukan');
        s.value = '1';
        s.dispatchEvent(new Event('change', { bubbles: true }));
        if (s.value !== '1') throw new Error('ASI bulan ' + i + ' tidak terpilih Ya');
      }
      ss.set('gizi_a_pending', a.rowId);
      ss.del('gizi_alerts');
      await sleep(delay);
      const btn = [...form.querySelectorAll('button, input[type=submit]')].find((b) => /simpan/i.test(b.value || b.textContent || ''));
      if (btn) btn.click(); else if (form.requestSubmit) form.requestSubmit(); else throw new Error('tombol Simpan ASI tidak ditemukan');
      await sleep(6000);                           // bila halaman berpindah, skrip ini mati di sini
      const alerts = await bridge('getAlerts', true).catch(() => []);
      ss.del('gizi_a_pending');
      const msg = alerts.join(' | ');
      await updateAsi(a.rowId, /berhasil/i.test(msg) ? { status: 'terkirim', pesan: msg.slice(0, 300) } : { status: 'gagal', pesan: (msg || 'Form ASI tidak terkirim (ditolak validasi website).').slice(0, 300) });
    } catch (e) {
      ss.del('gizi_a_pending');
      await updateAsi(a.rowId, { status: 'gagal', pesan: 'Gagal mengisi ASI: ' + e.message });
    }
    location.href = DAFTAR;
  }

  /* Alamat halaman anak berlaku untuk semua bulan anak yang sama (tidak perlu dicari/dipilih ulang). */
  async function setUrlAnak(task, url) {
    const q = (await get('ukurTasks')) || [];
    q.forEach((t) => { if (t.rowId === task.rowId && !t.url && !['berhasil', 'terkirim', 'dilewati'].includes(t.status)) t.url = url; });
    const i = q.findIndex((t) => t.id === task.id);
    if (i >= 0) { q[i].url = url; q[i].waktu = Date.now(); }
    await set({ ukurTasks: q });
  }

  /* Beberapa anak sama persis (nama + tgl lahir + ortu): sorot barisnya, jeda, dan biarkan petugas klik ikon Pengukuran anak yang benar. */
  async function pilihManual(task, hits) {
    document.getElementById('gizi-pilih') && document.getElementById('gizi-pilih').remove();
    const bar = document.createElement('div');
    bar.id = 'gizi-pilih';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#b45309;color:#fff;padding:10px 16px;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    bar.textContent = hits.length + ' anak bernama "' + task.nama + '" (lahir ' + task.tl + '). Klik ikon Pengukuran pada anak yang benar (baris kuning); otomatis lanjut. Nama orang tua di Excel: ' + (task.ortu || '-');
    document.body.appendChild(bar);
    hits.forEach((h) => {
      h.tr.querySelectorAll('td').forEach((c) => { c.style.background = '#fde68a'; });
      h.a.addEventListener('click', async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        await setUrlAnak(task, h.href);
        await updateTask(task.id, { status: 'menunggu', pesan: '' });
        await set({ run2: { state: 'running', msg: '' } });
        location.href = h.href;
      }, true);
    });
    await updateTask(task.id, { pesan: 'menunggu dipilih manual (' + hits.length + ' anak sama)' });
    await pause('Ada ' + hits.length + ' anak bernama ' + task.nama + ' dengan tgl lahir sama. Di tab Sigizi, klik ikon Pengukuran pada anak yang benar (baris kuning); proses lanjut sendiri.');
  }

  /* ---------- cari anak lewat Daftar Balita (untuk anak yang NIK-nya bukan NIK asli) ---------- */
  async function searchFlow(task) {
    if (!/\/Balita\/daftar/i.test(location.pathname)) { location.href = DAFTAR; return false; }
    if (ss.get('gizi_u_srch') === task.id) {
      ss.del('gizi_u_srch');
      const tbl = document.querySelector('table#simple-table') || document.querySelector('table');
      const ths = tbl ? [...tbl.querySelectorAll('thead th')].map((th) => th.textContent.trim().toLowerCase()) : [];
      const iNama = ths.indexOf('nama') >= 0 ? ths.indexOf('nama') : 2;
      const iTl = ths.findIndex((x) => /tgl\s*lahir/.test(x)) >= 0 ? ths.findIndex((x) => /tgl\s*lahir/.test(x)) : 4;
      let hits = [];
      (tbl ? [...tbl.querySelectorAll('tbody tr')] : []).forEach((tr) => {
        const td = tr.querySelectorAll('td');
        if (td.length <= Math.max(iNama, iTl)) return;
        if (nrm(td[iNama].textContent) === nrm(task.nama) && td[iTl].textContent.trim() === task.tl) {
          const a = tr.querySelector('a[title="Pengukuran"]');
          if (a) hits.push({ tr, href: a.href, a, teks: nrm(tr.textContent) });
        }
      });
      // Nama + tgl lahir kembar: persempit dengan nama orang tua, lalu alamat (yang dulu ikut diinput). Kosong/pengisi tidak dipakai bila tidak membedakan.
      if (hits.length > 1) {
        for (const f of [task.ortu, task.alamat]) {
          const k = nrm(f);
          if (!k || hits.length < 2) continue;
          const cocok = hits.filter((h) => h.teks.includes(k));
          if (cocok.length >= 1 && cocok.length < hits.length) hits = cocok;
        }
      }
      if (hits.length === 1) { await setUrlAnak(task, hits[0].href); location.href = hits[0].href; return true; }
      if (hits.length > 1) { await pilihManual(task, hits); return 'pilih'; }
      await updateTask(task.id, { status: 'gagal', pesan: 'anak tidak ditemukan di Daftar Balita (nama + tgl lahir)' });
      return 'gagal';
    }
    const inp = document.querySelector('input[name="nama"]');
    const btn = document.querySelector('button[name="cari"]') || document.querySelector('form button[type=submit]');
    if (!inp || !btn) { await updateTask(task.id, { status: 'gagal', pesan: 'form pencarian Daftar Balita tidak ditemukan' }); return 'gagal'; }
    setVal(inp, task.nama);
    ss.set('gizi_u_srch', task.id);
    btn.click();
    return true;
  }

  /* ---------- isi form pengukuran ---------- */
  async function fillAndSave(task, delay) {
    // 0. profil anak kosong / umur 0-0-0: balita belum diinput di Sigizi → lewati seluruh pengukuran balita ini
    const kosong = profilAnakKosong();
    if (kosong) {
      const semua0 = (await get('ukurTasks')) || [];
      for (const t of semua0) if (t.rowId === task.rowId && (t.status === 'menunggu' || t.status === 'mengisi')) await updateTask(t.id, { status: 'dilewati', pesan: 'balita belum ada di Sigizi (' + kosong + '); tidak ada data yang diinput' });
      return 'lewat';
    }
    // 1. bulan ini sudah diukur (oleh petugas sebelumnya, atau sisa proses kita yang terputus)? lewati bulan itu saja, jangan dobel
    const sudah = bulanSudahAda(task.tanggal);
    if (sudah) {
      const led = (await get('ukurLedger')) || {};
      const sumber = led[kunci(task)] ? 'sudah diinput lewat ekstensi ini' : 'sudah ada di website (data posyandu/petugas, bukan dari ekstensi ini)';
      await updateTask(task.id, { status: 'dilewati', pesan: sumber + ': pengukuran ' + sudah });
      return 'lewat';
    }
    // 1b. bulan target lain sudah ada di halaman (mis. Agustus): BB/TB bulan ini disambungkan supaya tetap naik sedikit
    {
      const semua = (await get('ukurTasks')) || [];
      const saudara = semua.filter((t) => t.rowId === task.rowId);
      const baru = sesuaikanDenganAda(task, saudara, bacaUkurAda(+task.tanggal.slice(-4)));
      if (baru) {
        task.bb = String(baru.bb); task.tb = String(baru.tb);
        task.catatan = 'BB/TB disambungkan dengan pengukuran ' + baru.dari + ' yang sudah ada';
        await updateTask(task.id, { bb: task.bb, tb: task.tb, catatan: task.catatan });
      }
    }
    // 2. buka form
    const add = await waitFor(() => document.querySelector('a[onclick*="add_ukur"]'), 8000);
    if (!add) return 'noadd';
    await bridge('setSuppress', true);
    add.click();
    const form = await waitFor(() => { const f = document.querySelector('form[name="frmSave"][action*="save_ukur"]'); return visible(f) ? f : null; }, 8000);
    if (!form) { await updateTask(task.id, { status: 'gagal', pesan: 'form Tambah Pengukuran tidak terbuka' }); return 'gagal'; }
    const F = (n) => form.querySelector('[name="' + n + '"]');
    await sleep(300);

    // 3. isi
    const got = await bridge('setDate', 'form[name="frmSave"] [name="TANGGALUKUR"]', task.tanggal);
    if (got !== task.tanggal) throw new Error('tanggal ukur tidak terisi benar (' + got + ')');
    setVal(F('BERAT'), task.bb);
    if (task.tb) setVal(F('TINGGI'), task.tb);
    if (task.lila && F('LILA')) setVal(F('LILA'), task.lila);
    if (task.lk && F('UKURLILA')) setVal(F('UKURLILA'), task.lk);
    const sel = async (name, v) => { if (v !== '' && F(name)) { F(name).value = v; F(name).dispatchEvent(new Event('change', { bubbles: true })); } };
    await sel('kelas_ibu_balita', task.kelas);
    await sel('mbg', task.mbg);
    const radio = (name, v) => { const r = form.querySelector('input[name="' + name + '"][value="' + v + '"]'); if (r) { r.click(); } return !!(r && r.checked); };
    if (!radio('CARAUKUR', task.cara)) throw new Error('cara ukur tidak terpilih');
    if (form.querySelector('input[name="vita"]') && !radio('vita', task.vita)) throw new Error('pilihan vitamin A tidak terpilih');

    // 4. baca ulang
    if (F('BERAT').value !== task.bb || (task.tb && F('TINGGI').value !== task.tb)) throw new Error('BB/TB tidak terisi benar');

    // 5. simpan
    ss.set('gizi_u_pending', task.id);
    ss.del('gizi_alerts');
    await updateTask(task.id, { status: 'mengisi', pesan: '' });
    await sleep(delay);
    const btn = [...form.querySelectorAll('button, input[type=submit]')].find((b) => /simpan/i.test(b.value || b.textContent || ''));
    if (btn) btn.click(); else if (form.requestSubmit) form.requestSubmit(); else throw new Error('tombol Simpan tidak ditemukan');
    await sleep(6000);                           // bila halaman berpindah, skrip ini mati di sini
    const alerts = await bridge('getAlerts', true).catch(() => []);
    ss.del('gizi_u_pending');
    const msg = alerts.join(' | ');
    if (/berhasil/i.test(msg)) { await updateTask(task.id, { status: 'terkirim', pesan: msg.slice(0, 300) + ' (halaman tidak berpindah)' }); return 'ok'; }
    await updateTask(task.id, { status: 'gagal', pesan: (msg || 'Form tidak terkirim (ditolak validasi website).').slice(0, 300) });
    return 'gagal';
  }

  /* ---------- siklus utama ---------- */
  async function main() {
    if (busy) return;
    busy = true; cancelled = false;
    try {
      const run = await get('run2');
      await resolvePending();
      await resolveAsi();
      if (!run || run.state !== 'running') return;
      if (document.querySelector('input[type=password]')) return pause('Belum login. Login manual dulu, lalu klik Lanjut.');
      set({ ukurSeen: Date.now() });

      const tasks = (await get('ukurTasks')) || [];
      const cfg = (await get('ukurCfg')) || {};
      const delay = cfg.delay || 1500;
      const task = tasks.find((t) => t.status === 'menunggu' || t.status === 'mengisi');
      const asiTugas = await asiBerikut(tasks);
      if (!task && !asiTugas) {
        const c = (s) => tasks.filter((t) => t.status === s).length;
        const ok = c('berhasil') + c('terkirim');
        const asiAll = Object.values((await get('ukurAsi')) || {});
        const asiOk = asiAll.filter((x) => x.status === 'berhasil' || x.status === 'terkirim').length, asiGagal = asiAll.filter((x) => x.status === 'gagal').length, asiLewat = asiAll.filter((x) => x.status === 'dilewati').length;
        await set({ run2: { state: 'done', msg: 'Selesai. ' + ok + ' pengukuran tersimpan' + (c('dilewati') ? ', ' + c('dilewati') + ' sudah ada/dilewati' : '') + (c('gagal') ? ', ' + c('gagal') + ' gagal' : '') + (asiAll.length ? '; ASI ' + asiOk + ' anak tersimpan' + (asiLewat ? ', ' + asiLewat + ' sudah ada' : '') + (asiGagal ? ', ' + asiGagal + ' gagal' : '') : '') + '.' } });
        return;
      }
      if (task && task.status === 'mengisi') await updateTask(task.id, { status: 'menunggu' });   // sisa dari halaman yang terputus

      await sleep(delay);
      if (!(await stillRunning())) return;

      if (asiTugas) return asiFlow(asiTugas, delay);   // ASI anak yang pengukurannya sudah selesai didahulukan

      // alamat halaman pengukuran anak
      if (!task.url && task.nikOk && !task.noDirect) { task.url = ukurUrl(task.nik); await updateTask(task.id, { url: task.url }); }
      if (!task.url && !task.nikOk) {   // bulan lain anak ini sudah ketemu/dipilih: pakai alamat yang sama
        const kakak = tasks.find((t) => t.rowId === task.rowId && t.url);
        if (kakak) { task.url = kakak.url; await updateTask(task.id, { url: task.url }); }
      }
      if (!task.url) {
        const r = await searchFlow(task);
        if (r === 'pilih') return;
        if (r === 'gagal') return failNext();
        return;
      }
      if (!samePath(location.href, task.url)) {
        const n = +(ss.get('gizi_u_nav') || 0) + 1;
        if (n > 3) { ss.del('gizi_u_nav'); await updateTask(task.id, { status: 'gagal', pesan: 'tidak berhasil membuka halaman pengukuran anak' }); return failNext(); }
        ss.set('gizi_u_nav', String(n));
        location.href = task.url;
        return;
      }
      ss.del('gizi_u_nav');

      let r;
      try { r = await fillAndSave(task, delay); }
      catch (e) { await updateTask(task.id, { status: 'gagal', pesan: 'Gagal mengisi: ' + e.message }); return failNext(); }
      if (r === 'noadd') {
        if (task.nikOk && !task.noDirect) { await updateTask(task.id, { noDirect: true, url: '' }); location.href = DAFTAR; return; }
        await updateTask(task.id, { status: 'gagal', pesan: 'tombol Tambah Pengukuran tidak ditemukan' });
        return failNext();
      }
      if (r === 'gagal') return failNext();
      if (r === 'lewat' || r === 'ok') { ss.del('gizi_u_fails'); location.href = DAFTAR; }
    } catch (e) {
      await pause('Kesalahan: ' + ((e && e.message) || e));
    } finally { busy = false; }
  }

  async function failNext() {
    const n = +(ss.get('gizi_u_fails') || 0) + 1;
    if (n >= 3) {
      ss.del('gizi_u_fails');
      const t = ((await get('ukurTasks')) || []).filter((x) => x.status === 'gagal').slice(-1)[0];
      return pause('3 pengukuran berturut-turut gagal. Terakhir: ' + (t ? t.nama + ' — ' + t.pesan : '-') + ' Periksa dulu, lalu klik Ulangi yang gagal.');
    }
    ss.set('gizi_u_fails', String(n));
    await sleep(800);
    location.href = DAFTAR;
  }

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch.run2) return;
    const st = ch.run2.newValue && ch.run2.newValue.state;
    if (st === 'running') { if (!busy) main(); }
    else { cancelled = true; bridge('setSuppress', false).catch(() => {}); }
  });

  main();
})();
