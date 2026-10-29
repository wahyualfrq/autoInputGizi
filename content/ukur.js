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

  /** Apakah tanggal ukur ini sudah tercatat di halaman pengukuran anak? (beberapa format tanggal) */
  function tanggalSudahAda(dmy) {
    const m = dmy.match(/^(\d{2})-(\d{2})-(\d{4})$/);
    if (!m) return false;
    const text = document.body.innerText || '';
    const forms = [dmy, m[3] + '-' + m[2] + '-' + m[1], m[1] + '/' + m[2] + '/' + m[3]];
    // abaikan nilai di dalam form isian (input) — innerText tidak memuat nilai input
    return forms.some((f) => text.includes(f));
  }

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
    else if (POS.test(text) || (t && tanggalSudahAda(t.tanggal))) status = 'berhasil';
    if (status !== 'gagal') ss.del('gizi_u_fails');
    await updateTask(id, { status, pesan: (text || (status === 'berhasil' ? 'tanggal pengukuran tercatat di halaman anak' : 'tanpa pesan dari website')).slice(0, 300) });
    if (status === 'gagal' && (await stillRunning())) await pause('Website menolak pengukuran terakhir: ' + (text || '(tanpa pesan)') + '. Periksa lalu klik Lanjut.');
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
      const hits = [];
      (tbl ? [...tbl.querySelectorAll('tbody tr')] : []).forEach((tr) => {
        const td = tr.querySelectorAll('td');
        if (td.length <= Math.max(iNama, iTl)) return;
        if (nrm(td[iNama].textContent) === nrm(task.nama) && td[iTl].textContent.trim() === task.tl) {
          const a = tr.querySelector('a[title="Pengukuran"]');
          if (a) hits.push(a.href);
        }
      });
      if (hits.length === 1) { await updateTask(task.id, { url: hits[0] }); location.href = hits[0]; return true; }
      await updateTask(task.id, { status: 'gagal', pesan: hits.length ? 'lebih dari satu anak cocok di Daftar Balita (' + hits.length + ')' : 'anak tidak ditemukan di Daftar Balita (nama + tgl lahir)' });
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
    // 1. sudah ada?
    if (tanggalSudahAda(task.tanggal)) {
      await updateTask(task.id, { status: 'dilewati', pesan: 'pengukuran tanggal ' + task.tanggal + ' sudah ada di halaman anak' });
      return 'lewat';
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
      if (!run || run.state !== 'running') return;
      if (document.querySelector('input[type=password]')) return pause('Belum login. Login manual dulu, lalu klik Lanjut.');
      set({ ukurSeen: Date.now() });

      const tasks = (await get('ukurTasks')) || [];
      const cfg = (await get('ukurCfg')) || {};
      const delay = cfg.delay || 1500;
      const task = tasks.find((t) => t.status === 'menunggu' || t.status === 'mengisi');
      if (!task) {
        const c = (s) => tasks.filter((t) => t.status === s).length;
        const ok = c('berhasil') + c('terkirim');
        await set({ run2: { state: 'done', msg: 'Selesai. ' + ok + ' pengukuran tersimpan' + (c('dilewati') ? ', ' + c('dilewati') + ' sudah ada/dilewati' : '') + (c('gagal') ? ', ' + c('gagal') + ' gagal' : '') + '.' } });
        return;
      }
      if (task.status === 'mengisi') await updateTask(task.id, { status: 'menunggu' });   // sisa dari halaman yang terputus

      await sleep(delay);
      if (!(await stillRunning())) return;

      // alamat halaman pengukuran anak
      if (!task.url && task.nikOk && !task.noDirect) { task.url = ukurUrl(task.nik); await updateTask(task.id, { url: task.url }); }
      if (!task.url) {
        const r = await searchFlow(task);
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
