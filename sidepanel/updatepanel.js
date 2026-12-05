/*
 * sidepanel/updatepanel.js — tombol "Perbarui": ambil versi terbaru dari GitHub dan timpa file di folder ekstensi.
 * Klien memilih folder ekstensi satu kali (izin dari Chrome); setelah itu cukup klik Perbarui.
 */
(function () {
  'use strict';
  const U = window.GiziUpdater;
  const $ = (id) => document.getElementById(id);
  if (!U || !$('upd')) return;
  const MF = chrome.runtime.getManifest();
  const reload = () => (window.__giziReload || (() => chrome.runtime.reload()))();
  const S = { latest: null, busy: false, cek: false };

  function note(msg, kind) {
    const n = $('upd-note');
    n.hidden = !msg;
    n.className = 'notice small' + (kind ? ' ' + kind : '');
    n.textContent = msg || '';
  }
  function render() {
    const baru = S.latest && U.cmpVer(S.latest, MF.version) > 0;
    $('upd').classList.toggle('baru', !!baru);
    $('upd-badge').hidden = !baru;
    $('upd-text').textContent = baru ? 'Versi ' + S.latest + ' tersedia (terpasang ' + MF.version + ')' : 'Versi ' + MF.version + (S.cek && S.latest ? ' · sudah terbaru' : '');
    $('upd-btn').textContent = baru ? 'Perbarui' : 'Cek pembaruan';
    $('upd-btn').disabled = S.busy;
  }
  async function token() { try { return (await chrome.storage.local.get('ghToken')).ghToken || ''; } catch (e) { return ''; } }

  async function cek(manual) {
    if (S.busy) return;
    S.busy = true; render();
    try {
      S.latest = await U.create({ token: await token() }).latestVersion();
      S.cek = true;
      chrome.storage.local.set({ updLatest: S.latest, updCekWaktu: Date.now() }).catch(() => {});   // background memakainya untuk tanda di ikon
      if (manual) note(U.cmpVer(S.latest, MF.version) > 0 ? '' : 'Sudah memakai versi terbaru (' + MF.version + ').', 'ok');
    } catch (e) {
      if (manual) note(e.message, 'err');
    }
    S.busy = false; render();
  }

  /** Folder ekstensi: pakai yang tersimpan (minta izin lagi bila perlu), atau minta dipilih. */
  async function folder() {
    let h = null, alasan = '';
    try { h = await U.ambilFolder(); } catch (e) { alasan = 'folder tersimpan tidak bisa dibaca (' + (e && e.message || e) + ')'; }
    if (!h && !alasan) alasan = 'belum ada folder tersimpan';
    if (h) {
      try {
        let p = await h.queryPermission({ mode: 'readwrite' });
        if (p !== 'granted') p = await h.requestPermission({ mode: 'readwrite' });
        if (p === 'granted') { await U.cekFolder(h, MF); return h; }
        alasan = 'izin menulis ke folder tidak diberikan';
      } catch (e) {
        if (e && e.folderLebihBaru) throw e;
        // Chrome menolak meminta izin karena tidak ada klik pengguna: folder tersimpan masih benar, jangan dilupakan
        if (e && (e.name === 'SecurityError' || e.name === 'NotAllowedError')) throw new Error('Chrome meminta izin ulang untuk folder ekstensi. Klik Perbarui sekali lagi lalu pilih Izinkan.');
        alasan = (e && e.message) || (e && e.name) || 'folder tersimpan tidak berlaku lagi';
      }
      await U.lupaFolder();
      h = null;
    }
    note('Pilih folder ekstensi ini (folder yang berisi file manifest.json) di jendela yang muncul. Cukup sekali. Alasan diminta lagi: ' + alasan + '.', '');
    const pick = (window.__giziPicker || (() => window.showDirectoryPicker({ id: 'gizi-ext', mode: 'readwrite' })));
    h = await pick();
    await U.cekFolder(h, MF);
    await U.simpanFolder(h);
    return h;
  }

  async function perbarui() {
    if (S.busy) return;
    const r = await chrome.storage.local.get(['run', 'run2']);
    if ((r.run && r.run.state === 'running') || (r.run2 && r.run2.state === 'running')) { note('Ada proses input yang sedang berjalan. Tekan Jeda atau tunggu selesai, baru perbarui.', 'err'); return; }
    S.busy = true; render();
    try {
      const dir = await folder();   // dipanggil paling awal: butuh klik pengguna
      note('Memeriksa file di GitHub…', '');
      const up = U.create({ token: await token() });
      const snap = await up.snapshot();
      const ubah = await up.plan(dir, snap);
      if (!ubah.length) { note('File di folder ini sudah sama dengan GitHub. Tidak ada yang perlu diperbarui.', 'ok'); S.busy = false; render(); return; }
      const n = await up.apply(dir, snap, ubah, (p) => note((p.fase === 'unduh' ? 'Mengunduh ' : 'Menulis ') + p.i + '/' + p.n + ' · ' + p.path, ''));
      await chrome.storage.local.set({ updInfo: { dari: MF.version, ke: S.latest || '', n, waktu: Date.now() } });
      note('Selesai: ' + n + ' file diperbarui. Ekstensi dimuat ulang, buka panel lagi lalu tekan F5 di halaman Sigizi.', 'ok');
      setTimeout(reload, 1500);
      // bila panel masih hidup (reload tidak terjadi), jangan biarkan tombol terkunci
      setTimeout(() => { S.busy = false; S.latest = null; render(); note('File sudah diperbarui, tetapi ekstensi belum termuat ulang. Buka chrome://extensions lalu klik Reload pada ekstensi ini.', 'err'); }, window.__giziReload ? 3000 : 6000);
    } catch (e) {
      if (e && e.folderLebihBaru) {   // file sudah terbarui di update sebelumnya, tinggal memuat ulang ekstensi
        note('File di folder sudah versi terbaru. Memuat ulang ekstensi…', 'ok');
        setTimeout(reload, 1200);
        setTimeout(() => { S.busy = false; render(); }, 5000);   // bila reload tidak terjadi, jangan biarkan tombol terkunci
        return;
      }
      if (e && e.name === 'AbortError') note('Pemilihan folder dibatalkan.', '');
      else note('Gagal memperbarui: ' + (e && e.message ? e.message : e) + ' (file di folder tidak diubah bila gagal saat mengunduh).', 'err');
      S.busy = false; render();
    }
  }

  // hasil pengecekan dari background (otomatis tiap 30 menit): tampilkan tanpa menunggu panel dibuka ulang
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch.updLatest || S.busy) return;
    S.latest = ch.updLatest.newValue || null; S.cek = true; render();
  });

  $('upd-btn').addEventListener('click', () => (S.latest && U.cmpVer(S.latest, MF.version) > 0 ? perbarui() : cek(true)));

  (async () => {
    render();
    try {
      const r = await chrome.storage.local.get('updInfo');
      if (r.updInfo && r.updInfo.waktu && Date.now() - r.updInfo.waktu < 600000 && U.cmpVer(MF.version, r.updInfo.dari) > 0) note('Diperbarui dari ' + r.updInfo.dari + ' ke ' + MF.version + '. Tekan F5 di halaman Sigizi.', 'ok');
      await chrome.storage.local.remove('updInfo');
    } catch (e) { /* abaikan */ }
    cek(false);
  })();
})();
