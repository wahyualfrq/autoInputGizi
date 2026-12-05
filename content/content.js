/*
 * content/content.js  (dunia terisolasi)
 * Pengemudi antrean: setiap halaman dimuat, ekstensi melihat status di chrome.storage,
 * mengisi satu balita, lalu (mode otomatis) menekan Simpan. Halaman akan reload setelah
 * Simpan, dan siklus berlanjut dengan balita berikutnya.
 */
(function () {
  'use strict';
  if (window.__giziContent) return;
  window.__giziContent = true;

  const VERSION = '0.5.8';
  /** Pilihan radio bawaan form Tambah Balita: [name, value]. 1 = Ya, 2 = Tidak. */
  const RADIO_DEFAULT = [['kms', '1'], ['kia_bayi_kecil', '1'], ['tatalaksana_bblr', '2'], ['IMD', '1']];
  const DEFAULTS = {
    desa: '1671070003', posy: '', mode: 'auto', delay: 1500, isiRT: true,
    isiDefault: true, usiaHamil: '34', bb: '3.0', pb: '50', lk: '33',
    isiXxx: true, xxx: 'xxxxxxxxx', anakKe: '1',
    noKK: '0000000000000000', nikOrtu: '0000000000000000', hpOrtu: '0000000000',
  };
  const BARU = 'https://sigizikesga.kemkes.go.id/ppgbm/index.php/Balita/baru.html';
  const POS = /berhasil|sukses|tersimpan|disimpan|success/i;
  const SUDAH_ADA = /sudah\s+ada/i;   // "Maaf Data dengan NIK ini Sudah Ada !" (popup OK/Cancel dijawab OK oleh bridge.js)
  const NEG = /gagal|error|sudah\s+(terdaftar|ada|pernah)|duplikat|tidak\s+(valid|dapat|bisa|boleh)|salah|failed/i;

  let busy = false;
  let cancelled = false;

  /* ---------- util ---------- */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (k) => (await chrome.storage.local.get(k))[k];
  const set = (o) => chrome.storage.local.set(o);
  const getAll = async () => {
    const r = await chrome.storage.local.get(['run', 'queue', 'settings']);
    return { run: r.run, queue: r.queue, settings: Object.assign({}, DEFAULTS, r.settings || {}) };
  };
  async function updateRow(id, patch) {
    const q = (await get('queue')) || [];
    const i = q.findIndex((r) => r.id === id);
    if (i < 0) return;
    Object.assign(q[i], patch, { waktu: Date.now() });
    await set({ queue: q });
  }
  async function pause(msg) {
    cancelled = true;
    removeBanner();
    try { sessionStorage.setItem('gizi_auto', '0'); } catch (e) { /* abaikan */ }
    bridge('setSuppress', false).catch(() => {});
    await set({ run: { state: 'paused', msg } });
  }
  const stillRunning = async () => !cancelled && (((await get('run')) || {}).state === 'running');

  /* ---------- jembatan ke main world ---------- */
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
      const id = ++reqId;
      pending.set(id, { res, rej });
      window.postMessage({ giziReq: { id, op, args } }, '*');
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('bridge tidak merespons: ' + op)); } }, 20000);
    });
  }

  /* ---------- halaman ---------- */
  const isForm = () => /\/Balita\/baru/i.test(location.pathname) && !!document.querySelector('form [name="NAMA"]');
  const getForm = () => document.querySelector('form[action*="balita_save"]') || document.querySelector('form');

  function setVal(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function fillRow(row, st) {
    const form = getForm();
    const F = (n) => form.querySelector('[name="' + n + '"]');
    const up = (s) => String(s || '').toUpperCase();
    const info = [];

    // 1. Desa lalu Posyandu (dimuat via AJAX). Bawaan SAKO; bila posyandu tidak ada di sana coba SAKO BARU.
    const SAKO = '1671070003', SAKO_BARU = '1671070007';
    const desaList = [...new Set([st.desa || SAKO, SAKO, SAKO_BARU])];
    const nrm = (t) => String(t || '').toLowerCase().replace(/posyandu/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
    const findPosy = (opts, name) => {
      const q = nrm(name);
      if (!q || /^x+$/.test(q)) return null;
      const list = opts.filter((o) => o.value).map((o) => ({ o, n: nrm(o.text) }));
      return (list.find((x) => x.n === q)
        || list.filter((x) => x.n.startsWith(q) || x.n.includes(q)).sort((a, b) => a.n.length - b.n.length)[0]
        || list.filter((x) => x.n.length >= 3 && q.includes(x.n)).sort((a, b) => b.n.length - a.n.length)[0] || {}).o || null;
    };
    let posyDone = false;
    for (let i = 0; i < desaList.length && !posyDone; i++) {
      const d = desaList[i];
      await bridge('setSelect', '#kel_session_id', d);
      const opts = await bridge('waitOptions', '#POSY_session_id', 2, i === 0 ? 10000 : 6000);
      if (st.posy) {
        if (!opts.some((o) => o.value === st.posy)) throw new Error('Posyandu pilihan tidak ada di daftar desa ini');
        await bridge('setSelect', '#POSY_session_id', st.posy);
        posyDone = true; break;
      }
      const hit = findPosy(opts, row.posyandu);
      if (hit) {
        await bridge('setSelect', '#POSY_session_id', hit.value);
        posyDone = true;
        info.push('posyandu "' + hit.text + '" (' + (d === SAKO_BARU ? 'SAKO BARU' : 'SAKO') + ', dari ' + (row.posySumber || 'data') + ')');
      }
    }
    if (!posyDone) {
      // tidak ketemu di mana pun: kembali ke desa utama, posyandu dibiarkan belum dipilih
      await bridge('setSelect', '#kel_session_id', desaList[0]);
      await bridge('waitOptions', '#POSY_session_id', 2, 6000);
      info.push('posyandu "' + (row.posyandu || 'xxxxx') + '" tidak ditemukan di SAKO maupun SAKO BARU → tidak dipilih');
    }

    // 2. Tgl lahir, lalu jenis kelamin (urutan penting: generateNIK memakai keduanya)
    const tl = await bridge('setDate', '[name="TL"]', row.tl);
    if (tl !== row.tl) throw new Error('Tgl lahir tidak terisi benar (' + tl + ')');
    const jkEl = form.querySelector('input[name="JK"][value="' + (row.jk === 'P' ? '2' : '1') + '"]');
    jkEl.click();
    if (!jkEl.checked) throw new Error('Jenis kelamin tidak terpilih');

    // 3. NIK: valid -> isi; kosong/tidak valid -> centang "belum punya NIK"
    const nonik = F('nonik');
    const ktp = F('KTP');
    if (row.nikStatus === 'ok') {
      if (nonik.checked) { nonik.click(); await sleep(200); }
      setVal(ktp, row.nik);
      if (ktp.value !== row.nik) throw new Error('NIK tidak terisi benar');
    } else {
      if (!nonik.checked) nonik.click();
      await sleep(400);
      info.push('NIK tidak diisi (centang "belum punya NIK")' + (ktp.value ? ', NIK sistem: ' + ktp.value : ''));
    }

    // 4. Data lain
    setVal(F('NAMA'), up(row.nama));
    if (F('nm_ortu')) setVal(F('nm_ortu'), up(row.ortu));
    if (F('ALAMAT')) setVal(F('ALAMAT'), up(row.alamat));
    if (st.isiRT && row.rt && F('RT')) setVal(F('RT'), String(row.rt));
    if (F('RW')) setVal(F('RW'), String(row.rw || '000'));

    // Kolom wajib yang tidak ada di file: nilai default yang sudah disiapkan di tahap clean (row.extra),
    // atau pengaturan panel bila baris belum punya.
    const ex = row.extra || {};
    const pick = (k, fb) => (ex[k] !== undefined && ex[k] !== null && String(ex[k]).trim() !== '' ? String(ex[k]).trim() : String(fb || '').trim());
    const wanted = [];
    if (st.isiDefault) wanted.push(['alergi', pick('usiaHamil', st.usiaHamil)], ['BERAT', pick('bb', st.bb)], ['tinggi', pick('pb', st.pb)], ['lingkar_kepala_lahir', pick('lk', st.lk)]);
    wanted.push(['no_kk', pick('noKK', st.noKK)], ['nik_ortu', pick('nikOrtu', st.nikOrtu)], ['telp_hp', pick('hpOrtu', st.hpOrtu)]);
    wanted.push(['OP_VAL', pick('anakKe', st.anakKe)]);
    const digitsOnly = ['no_kk', 'nik_ortu', 'telp_hp'];
    const swapped = [];
    const refused = [];
    for (const [n, v] of wanted) {
      const el = F(n);
      if (!v || !el) continue;
      setVal(el, v);
      if (el.value !== v && digitsOnly.includes(n)) {
        // website membuang huruf dari kolom angka → pakai angka pengisi
        const dg = '0'.repeat(Math.min(el.maxLength > 0 ? el.maxLength : 16, n === 'telp_hp' ? 10 : 16));
        setVal(el, dg);
        if (el.value === dg) { swapped.push(n); continue; }
      }
      if (el.value !== v) refused.push(n);
    }
    if (wanted.some(([, v]) => v)) info.push('nilai default kolom wajib dipakai');
    if (swapped.length) info.push('diganti angka pengisi karena website menolak huruf: ' + swapped.join(', '));
    if (refused.length) info.push('website menolak isian: ' + refused.join(', '));

    // Pilihan Ya/Tidak (radio) di Data Lahir: Buku KIA Ya, Buku KIA Bayi Kecil Ya, Tatalaksana BBLR Tidak, IMD Ya
    const radioGagal = [];
    for (const [nama, nilai] of RADIO_DEFAULT) {
      const r = form.querySelector('input[type=radio][name="' + nama + '"][value="' + nilai + '"]');
      if (!r) continue;   // halaman tidak punya pilihan ini
      if (!r.checked) r.click();
      if (!r.checked) radioGagal.push(nama);
    }
    if (radioGagal.length) info.push('pilihan tidak terpilih: ' + radioGagal.join(', '));

    // Kolom teks wajib lain yang masih kosong → teks pengisi (mis. Nomor KK, NIK/HP orang tua)
    if (st.isiXxx) {
      const txt = st.xxx || 'xxxxxxxxx';
      const f = fillPlaceholders(txt);
      if (f.length) info.push('diisi "' + txt + '": ' + f.join(', '));
    }

    // 5. Baca ulang
    if (F('NAMA').value !== up(row.nama)) throw new Error('Nama tidak terisi benar');
    return info;
  }

  /** Isi kolom teks wajib (*) yang masih kosong dengan teks pengisi. Kolom angka & NIK anak tidak disentuh. */
  function fillPlaceholders(txt) {
    const form = getForm();
    const done = [];
    form.querySelectorAll('.form-group').forEach((g) => {
      const lab = g.querySelector('label.control-label');
      if (!lab || !/\*/.test(lab.textContent)) return;
      g.querySelectorAll('input[type=text], textarea').forEach((c) => {
        if (c.name === 'KTP' || c.readOnly || c.disabled || String(c.value).trim()) return;
        setVal(c, c.maxLength > 0 ? txt.slice(0, c.maxLength) : txt);
        if (!String(c.value).trim()) setVal(c, '0'.repeat(Math.min(c.maxLength > 0 ? c.maxLength : 10, 10)));   // website membuang huruf
        done.push(lab.textContent.replace(/\*/g, '').trim());
      });
    });
    return done;
  }

  /** Beri tanda merah pada field wajib (*) yang masih kosong; kembalikan daftar labelnya. */
  function markRequiredEmpty() {
    const form = getForm();
    const out = [];
    form.querySelectorAll('.form-group').forEach((g) => {
      const lab = g.querySelector('label.control-label');
      if (!lab || !/\*/.test(lab.textContent)) return;
      g.querySelectorAll('input:not([type=hidden]):not([type=radio]):not([type=checkbox]), textarea, select').forEach((c) => {
        if (c.name === 'KTP' && form.querySelector('[name="nonik"]').checked) return;
        if (c.style) { c.style.outline = ''; c.style.boxShadow = ''; }
        if (!String(c.value).trim()) {
          out.push(lab.textContent.replace(/\*/g, '').trim());
          if (c.style) { c.style.outline = '2px solid #dc2626'; c.style.boxShadow = '0 0 0 3px rgba(220,38,38,.2)'; }
        }
      });
    });
    return [...new Set(out)];
  }

  function findSimpan() {
    return [...document.querySelectorAll('button, input[type=submit], input[type=button], a.btn')]
      .find((b) => /simpan/i.test((b.value || b.textContent || '').trim()) && !/batal/i.test((b.value || b.textContent || '')));
  }

  function pageNotices() {
    const sel = '.alert, .alert-success, .alert-danger, .alert-warning, .alert-info, .gritter-item, .toast, .swal2-popup, .bootbox-body, .modal.in .modal-body, .modal.show .modal-body';
    return [...document.querySelectorAll(sel)]
      .filter((e) => e.offsetParent !== null || e.getClientRects().length)
      .map((e) => e.textContent.replace(/\s+/g, ' ').trim())
      .filter(Boolean).join(' | ').slice(0, 300);
  }

  /* ---------- banner (mode semi-otomatis) ---------- */
  function removeBanner() { const b = document.getElementById('gizi-banner'); if (b) b.remove(); }
  function showBanner(row, kosong, info) {
    removeBanner();
    const b = document.createElement('div');
    b.id = 'gizi-banner';
    b.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;background:#0f172a;color:#f8fafc;font:13px/1.45 system-ui,sans-serif;padding:12px 14px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.35)';
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    b.innerHTML =
      '<div style="font-weight:700;margin-bottom:4px">Auto Input · ' + esc(row.nama) + ' (RT ' + esc(row.rt) + ')</div>' +
      '<div>Sudah diisi dari Excel. Kolom merah' + (kosong.length ? ' (' + esc(kosong.join(', ')) + ')' : '') + ' tidak ada datanya dan dibiarkan kosong. Periksa, lalu klik <b>Simpan</b>.</div>' +
      (info.length ? '<div style="margin-top:4px;color:#fbbf24">' + esc(info.join('; ')) + '</div>' : '') +
      '<div style="margin-top:8px;display:flex;gap:8px"><button id="gizi-skip" style="all:unset;cursor:pointer;background:#334155;padding:4px 10px;border-radius:6px">Lewati data ini</button>' +
      '<button id="gizi-pause" style="all:unset;cursor:pointer;background:#334155;padding:4px 10px;border-radius:6px">Jeda</button></div>';
    document.body.appendChild(b);
    b.querySelector('#gizi-skip').onclick = async () => {
      await updateRow(row.id, { include: false, statusInput: 'dilewati', pesan: 'Dilewati dari tombol "Lewati data ini"' });
      sessionStorage.removeItem('gizi_row');
      location.reload();
    };
    b.querySelector('#gizi-pause').onclick = () => pause('Dijeda dari banner.');
  }

  /* ---------- hasil simpan ---------- */
  async function resolveSubmitted() {
    const id = sessionStorage.getItem('gizi_submitted');
    if (!id) return;
    sessionStorage.removeItem('gizi_submitted');
    sessionStorage.removeItem('gizi_row');
    let stored = [];
    try { stored = JSON.parse(sessionStorage.getItem('gizi_alerts') || '[]'); sessionStorage.removeItem('gizi_alerts'); } catch (e) { /* abaikan */ }
    const text = stored.concat(pageNotices() ? [pageNotices()] : []).join(' | ').slice(0, 300);
    const where = location.pathname.replace(/^.*\/ppgbm\/index\.php\//, '');
    let status = 'terkirim';
    if (SUDAH_ADA.test(text) && !POS.test(text)) status = 'dilewati';   // NIK ini sudah ada di Sigizi: bukan kegagalan
    else if (NEG.test(text)) status = 'gagal';
    else if (POS.test(text)) status = 'berhasil';
    if (status !== 'gagal') sessionStorage.removeItem('gizi_fails');
    await updateRow(id, Object.assign({ statusInput: status, pesan: ((text || 'tanpa pesan dari website') + ' [' + where + ']').slice(0, 300) }, status === 'dilewati' ? { include: false } : {}));
    if (status === 'gagal' && (await stillRunning())) await pause('Website menolak data terakhir: ' + (text || '(tanpa pesan)') + '. Periksa lalu klik Lanjut.');
  }

  async function submitAndWatch(row) {
    const btn = findSimpan();
    const form = getForm();
    if (btn) btn.click();
    else if (form.requestSubmit) form.requestSubmit();
    else throw new Error('Tombol Simpan tidak ditemukan');

    await sleep(5000);                       // jika halaman pindah, skrip ini mati di sini
    const alerts = await bridge('getAlerts', true).catch(() => []);
    const sudahAda = alerts.find((a) => SUDAH_ADA.test(a) && !POS.test(a));
    if (sudahAda) {                          // NIK sudah ada di Sigizi → lewati anak ini, lanjut ke berikutnya
      sessionStorage.removeItem('gizi_alerts'); sessionStorage.removeItem('gizi_submitted'); sessionStorage.removeItem('gizi_row'); sessionStorage.removeItem('gizi_fails');
      await updateRow(row.id, { include: false, statusInput: 'dilewati', pesan: (sudahAda + ' (OK diklik otomatis; data dilewati)').slice(0, 300) });
      await sleep(1000);
      location.href = BARU;
      return;
    }
    if (sessionStorage.getItem('gizi_submitted')) {
      await sleep(15000);                    // terkirim tapi server lambat
      sessionStorage.removeItem('gizi_submitted');
      await updateRow(row.id, { statusInput: 'terkirim', pesan: 'Tidak ada perpindahan halaman setelah Simpan. Cek di Daftar Balita.' });
      return pause('Tidak ada respons dari website setelah Simpan. Cek Daftar Balita sebelum melanjutkan.');
    }
    sessionStorage.removeItem('gizi_alerts');
    const msg = alerts.join(' | ') || 'Form tidak terkirim (ditolak validasi website).';
    const kosong = markRequiredEmpty();
    await updateRow(row.id, { statusInput: 'gagal', pesan: msg.slice(0, 300) });
    const fc = +(sessionStorage.getItem('gizi_fails') || 0) + 1;
    if (fc >= 3) {
      sessionStorage.removeItem('gizi_fails');
      return pause('3 data berturut-turut ditolak website: ' + msg + (kosong.length ? ' — Kolom kosong: ' + kosong.join(', ') + '.' : '') + ' Periksa dulu (mode Semi-otomatis), lalu klik Ulangi yang gagal.');
    }
    sessionStorage.setItem('gizi_fails', String(fc));
    sessionStorage.removeItem('gizi_row');
    await sleep(1000);
    location.href = BARU;               // lanjut ke data berikutnya
  }

  /* ---------- siklus utama ---------- */
  async function main() {
    if (busy) return;
    set({ csVersion: VERSION, csSeen: Date.now() });
    busy = true;
    cancelled = false;
    try {
      await resolveSubmitted();
      const { run, queue, settings } = await getAll();
      try { sessionStorage.setItem('gizi_auto', run && run.state === 'running' && settings.mode === 'auto' ? '1' : '0'); } catch (e) { /* abaikan */ }
      if (!run || run.state !== 'running' || !queue) return;
      const delay = settings.delay || 1500;

      if (document.querySelector('input[type=password]')) return pause('Belum login. Login manual dulu, lalu klik Lanjut.');

      if (!isForm()) {
        const n = +(sessionStorage.getItem('gizi_nav') || 0) + 1;
        if (n > 3) { sessionStorage.removeItem('gizi_nav'); return pause('Tidak berhasil membuka halaman Tambah Balita. Buka manual, lalu klik Lanjut.'); }
        sessionStorage.setItem('gizi_nav', String(n));
        await sleep(delay);
        if (await stillRunning()) location.href = BARU;
        return;
      }
      sessionStorage.removeItem('gizi_nav');

      const row = queue.find((r) => r.include && (r.statusInput === 'menunggu' || r.statusInput === 'terisi' || r.statusInput === 'mengisi'));
      if (!row) {
        const done = queue.filter((r) => ['berhasil', 'terkirim'].includes(r.statusInput)).length;
        const lewat = queue.filter((r) => r.statusInput === 'dilewati').length;
        const gagal = queue.filter((r) => r.statusInput === 'gagal').length;
        await set({ run: { state: 'done', msg: done ? 'Selesai. ' + done + ' data terkirim' + (lewat ? ', ' + lewat + ' dilewati' : '') + (gagal ? ', ' + gagal + ' gagal' : '') + '.' : 'Tidak ada data yang dikirim (' + lewat + ' dilewati, ' + gagal + ' gagal). Centang kembali baris yang ingin diinput, lalu klik Mulai.' } });
        return;
      }

      await sleep(delay);
      if (!(await stillRunning())) return;
      await bridge('setSuppress', settings.mode === 'auto');
      sessionStorage.setItem('gizi_row', row.id);
      sessionStorage.removeItem('gizi_alerts');
      await updateRow(row.id, { statusInput: 'mengisi', pesan: '' });

      let info;
      try { info = await fillRow(row, settings); }
      catch (e) {
        await updateRow(row.id, { statusInput: 'gagal', pesan: 'Gagal mengisi: ' + e.message });
        return pause('Gagal mengisi "' + row.nama + '": ' + e.message);
      }
      const kosong = markRequiredEmpty();
      await updateRow(row.id, { statusInput: 'terisi', pesan: (info.concat(kosong.length ? ['Wajib masih kosong: ' + kosong.join(', ')] : [])).join('; ') });

      if (settings.mode === 'auto') await submitAndWatch(row);
      else showBanner(row, kosong, info);
    } catch (e) {
      await pause('Kesalahan: ' + ((e && e.message) || e));
    } finally {
      busy = false;
    }
  }

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local' || !ch.run) return;
    const st = ch.run.newValue && ch.run.newValue.state;
    if (st === 'running') { if (!busy) main(); }
    else { cancelled = true; removeBanner(); try { sessionStorage.setItem('gizi_auto', '0'); } catch (e) { /* abaikan */ } bridge('setSuppress', false).catch(() => {}); }
  });

  // Panel meminta daftar Posyandu untuk desa terpilih.
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (!msg || msg.type !== 'listPosyandu') return;
    (async () => {
      try {
        if (!isForm()) throw new Error('Halaman Tambah Balita belum terbuka di tab ini');
        await bridge('setSelect', '#kel_session_id', msg.desa);
        const opts = await bridge('waitOptions', '#POSY_session_id', 2, 10000);
        sendResponse({ ok: true, options: opts.filter((o) => o.value) });
      } catch (e) { sendResponse({ ok: false, error: e.message }); }
    })();
    return true;
  });

  main();
})();
