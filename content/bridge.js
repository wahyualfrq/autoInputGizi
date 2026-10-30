/*
 * content/bridge.js  (berjalan di "main world" halaman, bukan di dunia terisolasi)
 * Tugas: berbicara dengan jQuery / Select2 / datepicker milik website,
 * menangkap alert() validasi, dan menandai saat form benar-benar terkirim.
 */
(function () {
  'use strict';
  if (window.__gizi) return;
  const S = { alerts: [], confirms: [], suppress: false };
  window.__gizi = S;

  // Mode otomatis diingat lintas halaman (dialog "Data Berhasil Di Masukkan" muncul di halaman balasan).
  try { S.suppress = sessionStorage.getItem('gizi_auto') === '1'; } catch (e) { /* abaikan */ }

  // --- tangkap alert() agar hasil website bisa dibaca, juga setelah halaman berpindah ---
  const stash = (m) => {
    try {
      const a = JSON.parse(sessionStorage.getItem('gizi_alerts') || '[]');
      a.push(m);
      sessionStorage.setItem('gizi_alerts', JSON.stringify(a.slice(-10)));
    } catch (e) { /* abaikan */ }
  };
  const origAlert = window.alert;
  window.alert = function (msg) {
    S.alerts.push(String(msg));
    stash(String(msg));
    // Notifikasi sukses ("Data Berhasil Di Masukkan.") tidak perlu diklik siapa pun, di mode apa pun.
    if (!S.suppress && !/berhasil/i.test(String(msg))) return origAlert.apply(this, arguments);
  };

  // Dialog konfirmasi "Apakah Anda yakin akan menyimpan data ?": di mode otomatis dijawab OK.
  const origConfirm = window.confirm;
  window.confirm = function (msg) {
    const m = String(msg);
    S.confirms.push(m);
    // Notifikasi sukses ("Data Berhasil Di Masukkan.") memakai confirm() dengan tombol OK/Cancel: selalu dijawab OK.
    if (/berhasil/i.test(m)) { stash(m); return true; }
    // "Maaf Data dengan NIK ini Sudah Ada !" (OK/Cancel): selalu dijawab OK, di mode apa pun. Pesannya dicatat agar data ini ditandai dilewati.
    if (/sudah\s+ada/i.test(m)) { S.alerts.push(m); stash(m); return true; }
    // Konfirmasi "Apakah Anda yakin akan menyimpan data ?": dijawab OK hanya di mode otomatis.
    if (S.suppress && /impan|yakin/i.test(m)) return true;
    return origConfirm.apply(this, arguments);
  };

  // --- tandai pengiriman form (hanya bila tidak diblokir validasi) ---
  function markSubmitted() {
    try { sessionStorage.setItem('gizi_submitted', sessionStorage.getItem('gizi_row') || ''); } catch (e) { /* abaikan */ }
  }
  document.addEventListener('submit', (e) => { if (!e.defaultPrevented) markSubmitted(); }, false);
  const origSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { markSubmitted(); return origSubmit.apply(this, arguments); };

  const $ = () => window.jQuery;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const q = (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error('elemen tidak ditemukan: ' + sel);
    return el;
  };

  const OPS = {
    ping: () => ({ jquery: !!$(), select2: !!($() && $().fn.select2), datepicker: !!($() && $().fn.datepicker) }),

    setSuppress: (b) => { S.suppress = !!b; return true; },

    getAlerts: (clear) => { const a = S.alerts.slice(); if (clear) S.alerts.length = 0; return a; },
    getConfirms: () => S.confirms.slice(),

    // Ubah <select> (Select2) dan picu event yang dikenali website.
    setSelect: (sel, value) => {
      const el = q(sel);
      if (![...el.options].some((o) => o.value === String(value))) throw new Error('opsi "' + value + '" tidak ada di ' + sel);
      if ($()) $()(el).val(String(value)).trigger('change');   // jQuery trigger juga memanggil onchange="..." inline
      else { el.value = String(value); el.dispatchEvent(new Event('change', { bubbles: true })); }
      return el.value;
    },

    // Tunggu opsi dimuat lewat AJAX (mis. Posyandu setelah Desa dipilih).
    waitOptions: async (sel, minCount, timeoutMs) => {
      const el = q(sel);
      const t0 = Date.now();
      while (el.options.length < minCount && Date.now() - t0 < (timeoutMs || 8000)) await sleep(100);
      return [...el.options].map((o) => ({ value: o.value, text: o.text.trim() }));
    },

    setDate: (sel, val) => {
      const el = q(sel);
      el.value = val;
      if ($() && $().fn.datepicker) {
        try { $()(el).datepicker('update', val); } catch (e) { /* abaikan */ }
        try { $()(el).datepicker('hide'); } catch (e) { /* abaikan */ }
      }
      el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
      return el.value;
    },
  };

  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || !ev.data.giziReq) return;
    const { id, op, args } = ev.data.giziReq;
    let out;
    try {
      if (!OPS[op]) throw new Error('op tidak dikenal: ' + op);
      out = { ok: true, val: await OPS[op].apply(null, args || []) };
    } catch (e) {
      out = { ok: false, err: String((e && e.message) || e) };
    }
    window.postMessage({ giziRes: Object.assign({ id }, out) }, '*');
  });
})();
