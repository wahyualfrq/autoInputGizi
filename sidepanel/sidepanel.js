/* Side panel: upload Excel, popup, pengaturan, kontrol jalannya input. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = '../lib/pdf.worker.min.js';
  /* Pengaturan yang disembunyikan dari panel: selalu bawaan, tidak ikut nilai lama di browser. */
  const TETAP = ['isiRT', 'mode', 'isiDefault', 'usiaHamil', 'bb', 'pb', 'lk', 'isiXxx', 'xxx', 'anakKe', 'noKK', 'nikOrtu', 'hpOrtu'];
  const gabung = (tersimpan) => { const o = Object.assign({}, DEF, tersimpan || {}); TETAP.forEach((k) => { o[k] = DEF[k]; }); return o; };
  const BARU = 'https://sigizikesga.kemkes.go.id/ppgbm/index.php/Balita/baru.html';
  const MIN_UJI = 3; // jumlah data terkirim di mode semi sebelum mode otomatis penuh dibuka
  const DEF = { desa: '1671070003', posy: '', posyList: [], mode: 'auto', delay: 1500, isiRT: true, lahirMulai: '2022-01-01',
    isiDefault: true, usiaHamil: '34', bb: '3.0', pb: '50', lk: '33',
    isiXxx: true, xxx: 'xxxxxxxxx', anakKe: '1',
    noKK: '0000000000000000', nikOrtu: '0000000000000000', hpOrtu: '0000000000' };

  /* Tahap clean: pastikan kolom wajib website punya nilai. Nilai dari file dipertahankan; yang tidak ada diisi default.
     Disimpan di row.extra (tidak mengubah kolom data asli) dan ikut ke Excel bersih. */
  function siapkanKolomWajib(rows, st) {
    rows.forEach((r) => {
      const e = Object.assign({}, r.extra || {});
      const put = (k, v) => { if (v !== undefined && v !== null && String(v).trim() !== '' && (e[k] === undefined || String(e[k]).trim() === '')) e[k] = String(v).trim(); };
      if (st.isiDefault) { e.usiaHamil = String(st.usiaHamil).trim(); e.bb = String(st.bb).trim(); e.pb = String(st.pb).trim(); e.lk = String(st.lk).trim(); }   // selalu pakai input kita
      { put('noKK', st.noKK); put('nikOrtu', st.nikOrtu); put('hpOrtu', st.hpOrtu); }
      put('anakKe', st.anakKe);
      // Alamat dan nama orang tua yang kosong di Excel: teks pengisi (nama anak, tgl lahir, dan NIK tidak ditebak)
      if (st.isiXxx) { if (!String(r.ortu || '').trim()) r.ortu = st.xxx; if (!String(r.alamat || '').trim()) r.alamat = st.xxx; }
      r.extra = e;
    });
  }

  let S = { csVersion: null, queue: [], log: [], meta: null, settings: Object.assign({}, DEF), run: { state: 'idle', msg: '' } };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const DONE = ['berhasil', 'terkirim'];
  const PENDING = ['menunggu', 'terisi', 'mengisi'];

  /* ---------- storage ---------- */
  async function load() {
    const r = await chrome.storage.local.get(['queue', 'log', 'meta', 'settings', 'run', 'csVersion']);
    S.csVersion = r.csVersion || null;
    S.queue = r.queue || [];
    S.log = r.log || [];
    S.meta = r.meta || null;
    S.settings = gabung(r.settings);
    if (S.settings.cfgV !== 3) { S.settings.cfgV = 3; if (!S.settings.desa) S.settings.desa = '1671070003'; S.settings.isiXxx = true; S.settings.isiDefault = true; S.settings.mode = 'auto'; await chrome.storage.local.set({ settings: S.settings }); }
    S.run = r.run || { state: 'idle', msg: '' };
    render();
  }
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    for (const k of Object.keys(ch)) {
      if (k === 'settings') S.settings = gabung(ch[k].newValue);
      else S[k] = ch[k].newValue === undefined ? (k === 'queue' || k === 'log' ? [] : null) : ch[k].newValue;
    }
    if (!S.run) S.run = { state: 'idle', msg: '' };
    render();
  });
  const saveSettings = (patch) => { S.settings = Object.assign({}, S.settings, patch); return chrome.storage.local.set({ settings: S.settings }); };

  /* ---------- tampilan ---------- */
  const countBy = (pred) => S.queue.filter(pred).length;

  function render() {
    const mv = chrome.runtime.getManifest().version;
    $('ver').textContent = 'v' + mv;
    const vw = $('ver-warn');
    if (S.csVersion === mv) { vw.hidden = true; }
    else {
      vw.hidden = false;
      vw.textContent = S.csVersion
        ? 'Halaman Sigizi masih memakai skrip v' + S.csVersion + ' (terbaru v' + mv + '). Buka chrome://extensions → Reload ekstensi, lalu F5 halaman Sigizi.'
        : 'Skrip di halaman Sigizi belum terdeteksi. Jika baru memperbarui ekstensi: chrome://extensions → Reload, lalu F5 halaman Sigizi.';
    }
    const running = S.run.state === 'running';
    const total = S.queue.length;
    const incl = countBy((r) => r.include);
    const done = countBy((r) => r.include && DONE.includes(r.statusInput));
    const fail = countBy((r) => r.statusInput === 'gagal');
    const wait = countBy((r) => r.include && PENDING.includes(r.statusInput));
    const skipped = total - incl;

    $('file-name').textContent = S.meta ? S.meta.fileName : 'belum ada file';
    $('summary').innerHTML = total
      ? '<b>' + total + '</b> balita terbaca · akan diinput <b>' + incl + '</b> · dilewati ' + skipped
      : 'Pilih file Excel posyandu (atau file hasil cleaning sebelumnya).';
    $('btn-export').disabled = !total;
    $('btn-clear').disabled = !total || running;
    $('file').disabled = running;
    $('refdate').value = S.settings.lahirMulai;

    // pengaturan
    $('desa').value = S.settings.desa;
    const ps = $('posy');
    ps.innerHTML = '<option value="">— otomatis dari data —</option>' + (S.settings.posyList || []).map((o) => '<option value="' + esc(o.value) + '">' + esc(o.text) + '</option>').join('');
    ps.value = S.settings.posy;
    $('isirt').checked = !!S.settings.isiRT;
    $('delay').value = S.settings.delay;
    $('isixxx').checked = !!S.settings.isiXxx; $('d-xxx').value = S.settings.xxx; $('d-anak').value = S.settings.anakKe;
    $('isidef').checked = !!S.settings.isiDefault;
    $('d-usia').value = S.settings.usiaHamil; $('d-bb').value = S.settings.bb; $('d-pb').value = S.settings.pb; $('d-lk').value = S.settings.lk;
    ['desa', 'posy', 'isirt', 'delay', 'btn-posy', 'isidef', 'isixxx', 'd-xxx', 'd-anak', 'd-usia', 'd-bb', 'd-pb', 'd-lk'].forEach((id) => { $(id).disabled = running; });

    const uji = countBy((r) => DONE.includes(r.statusInput));
    const autoOk = true; // pengaman 3 data pertama dilepas atas permintaan pengguna
    $('mode-auto').disabled = !autoOk || running;
    $('auto-hint').textContent = '';
    const mode = autoOk ? S.settings.mode : 'semi';
    document.querySelectorAll('input[name=mode]').forEach((el) => { el.checked = el.value === mode; if (running) el.disabled = true; else if (el.value === 'semi') el.disabled = false; });

    // kontrol
    const hasProgress = S.queue.some((r) => r.statusInput && r.statusInput !== 'menunggu' && r.statusInput !== 'dilewati');
    $('btn-start').textContent = hasProgress ? 'Lanjut' : 'Mulai';
    $('btn-start').disabled = running || !wait || !S.settings.desa;
    $('btn-start').title = !S.settings.desa ? 'Pilih Desa/Kelurahan dulu' : '';
    $('btn-pause').disabled = !running;
    $('btn-retry').disabled = running || !fail;

    const rm = $('run-msg');
    const msg = S.run.msg || (running ? 'Berjalan…' : '');
    rm.hidden = !msg;
    rm.textContent = msg;
    rm.className = 'notice' + (S.run.state === 'done' ? ' ok' : S.run.state === 'paused' ? '' : running ? ' ok' : '');
    $('bar').style.width = incl ? Math.round((done / incl) * 100) + '%' : '0';
    $('counts').textContent = incl ? 'Terkirim ' + done + ' / ' + incl + ' · menunggu ' + wait + ' · gagal ' + fail : '—';

    // tombol centang di header tabel: menyala bila ada baris yang ikut diinput
    $('btn-cek').classList.toggle('on', S.queue.some((r) => r.include));
    $('btn-cek').setAttribute('aria-pressed', String(S.queue.some((r) => r.include)));
    $('btn-cek').disabled = running || !total;
    // tabel
    const kunci = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const qNama = kunci($('cari').value), qNik = String($('cari').value || '').replace(/\D/g, '');
    const cocok = (r) => !qNama || kunci(r.nama).includes(qNama) || (qNik.length >= 2 && String(r.nik || '').includes(qNik));
    const tampil = S.queue.filter(cocok).length;
    $('list-count').textContent = total ? '(' + (qNama ? tampil + ' dari ' + total : total) + ')' : '';
    $('tbl').tBodies[0].innerHTML = !tampil && total ? '<tr><td colspan="7" class="muted">Tidak ada balita yang cocok dengan "' + esc($('cari').value) + '".</td></tr>' : S.queue.map((r, i) => {
      if (!cocok(r)) return '';
      const q = r.kualitas === 'Lengkap' ? 'ok' : r.kualitas === 'Perlu dicek' ? 'bad' : 'warn';
      const si = { menunggu: 'mute', mengisi: 'info', terisi: 'info', berhasil: 'ok', terkirim: 'ok', gagal: 'bad', dilewati: 'mute' }[r.statusInput] || 'mute';
      const canToggle = !running && r.nama && r.tl && r.jk && !DONE.includes(r.statusInput);
      const tip = (r.cek || []).concat((r.kosong || []).length ? ['Kosong: ' + r.kosong.join(', ')] : []).join('; ');
      return '<tr><td><input type="checkbox" data-i="' + i + '" ' + (r.include ? 'checked' : '') + (canToggle ? '' : ' disabled') + '></td>' +
        '<td class="nama">' + esc(r.nama) + '</td><td class="nik' + (r.nikStatus === 'ok' ? '' : ' muted') + '">' + (r.nik ? esc(r.nik) : 'otomatis sistem') + '</td><td>' + esc(r.tl) + '</td><td>' + esc(r.jk || '?') + '</td>' +
        '<td><span class="chip ' + q + '" title="' + esc(tip) + '">' + esc(r.kualitas) + '</span></td>' +
        '<td><span class="chip ' + si + '" title="' + esc(r.pesan || '') + '">' + esc(r.statusInput || '') + '</span></td></tr>';
    }).join('');
  }

  /* ---------- dialog ---------- */
  function ask(dlg, onAct) {
    return new Promise((resolve) => {
      const onClick = (e) => {
        const a = e.target.closest('[data-act]');
        if (!a) return;
        const act = a.dataset.act;
        if (onAct && onAct(act) === false) return;   // false = jangan tutup
        cleanup(); dlg.close(); resolve(act);
      };
      const onCancel = () => { cleanup(); resolve('cancel'); };
      const cleanup = () => { dlg.removeEventListener('click', onClick); dlg.removeEventListener('cancel', onCancel); };
      dlg.addEventListener('click', onClick);
      dlg.addEventListener('cancel', onCancel);
      dlg.showModal();
    });
  }

  function exportXlsx(rows, log) {
    const wb = GiziCore.buildCleanWorkbook(XLSX, rows, log);
    const d = new Date();
    const name = 'Balita_bersih_' + d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + '.xlsx';
    XLSX.writeFile(wb, name);
  }

  async function onFile(file) {
    if (countBy((r) => DONE.includes(r.statusInput)) && !confirm('Data sebelumnya sudah ada yang terkirim. Mengganti file akan menghapus catatan progres itu. Lanjutkan?')) return;
    let ex;
    const ext = (file.name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
    try {
      if (ext === 'doc') throw new Error('Format .doc (Word lama) belum didukung. Buka di Word lalu "Simpan sebagai" .docx.');
      const buf = await file.arrayBuffer();
      if (ext === 'docx') ex = GiziCore.extractGrids(await GiziReaders.readDocx(JSZip, DOMParser, buf, file.name));
      else if (ext === 'pdf') ex = GiziCore.extractGrids(await GiziReaders.readPdf(pdfjsLib, buf, file.name));
      else ex = GiziCore.extract(XLSX, XLSX.read(buf, { type: 'array' }));
      ex.kind = ext === 'docx' ? 'Word' : ext === 'pdf' ? 'PDF' : 'Excel';
    } catch (e) { alert('Gagal membaca file: ' + e.message); return; }
    if (!ex.records.length) { alert('Tidak ada tabel balita yang ditemukan di file ini (dicari tabel dengan kolom Nama dan Tgl Lahir).'); return; }
    const { rows, log } = GiziCore.analyze(ex.records, { refDate: new Date().toISOString().slice(0, 10), lahirMulai: S.settings.lahirMulai, fileName: file.name });

    // --- popup 1: ringkasan data kosong ---
    const q = { Lengkap: 0, 'Ada yang kosong': 0, 'Perlu dicek': 0 };
    rows.forEach((r) => q[r.kualitas]++);
    const miss = {};
    rows.forEach((r) => r.kosong.forEach((k) => { miss[k] = (miss[k] || 0) + 1; }));
    const claimedB = ex.claimed && ex.claimed.balita;
    $('dlg-summary-body').innerHTML =
      '<div class="stat"><div><b>' + rows.length + '</b>balita terbaca</div><div><b>' + q.Lengkap + '</b>lengkap</div><div><b>' + q['Ada yang kosong'] + '</b>ada yang kosong</div><div><b>' + q['Perlu dicek'] + '</b>perlu dicek</div></div>' +
      '<div class="small">Kosong: ' + (Object.keys(miss).length ? Object.entries(miss).map(([k, v]) => esc(k) + ' ' + v).join(' · ') : 'tidak ada') + '</div>' +
      '<div class="sheets"><b>' + (ex.kind === 'Excel' ? 'Sheet' : 'Sumber') + ' yang diperiksa (' + (ex.sheets || []).length + '), digabung menjadi 1 sheet bersih:</b>' +
      (ex.sheets || []).map((x) => '<div class="' + (x.count ? '' : 'skip') + '"><span>' + esc(x.name) + (x.count ? '' : ' — dilewati: ' + esc(x.reason)) + '</span><b>' + (x.count ? x.count + ' balita' : '0') + '</b></div>').join('') + '</div>' +
      (ex.kind !== 'Excel' ? '<div class="notice small">Data dibaca dari ' + ex.kind + '. Periksa hasilnya di daftar; baris yang digabung dari beberapa baris diberi tanda "Perlu dicek".</div>' : '') +
      (claimedB && claimedB !== rows.length && !ex.fromClean ? '<div class="notice small" style="margin-top:6px">Catatan di sheet ringkasan menulis balita = ' + claimedB + ', tetapi tabel hanya berisi ' + rows.length + ' baris.</div>' : '');
    $('dlg-summary-rows').innerHTML = rows.filter((r) => r.kualitas !== 'Lengkap').map((r) =>
      '<div><b>' + esc(r.nama) + '</b> · ' + esc(r.sheet) + ' baris ' + esc(r.baris) + '<br><span class="muted">' +
      esc(r.cek.concat(r.kosong.length ? ['Kosong: ' + r.kosong.join(', ')] : []).join('; ')) + '</span></div>').join('');
    const nOld = rows.filter((r) => r.cek.some((c) => /^Usia \d+ bulan/.test(c))).length;
    const nDup = rows.filter((r) => r.dupDari).length;
    const nLama = rows.filter((r) => r.luarRentang).length;
    const nGab = rows.reduce((n, r) => n + (r.digabung ? r.digabung.length : 0), 0);
    $('skip-old').checked = nOld > 0;
    $('skip-old-n').textContent = nOld ? '(' + nOld + ' anak)' : '';
    $('dup-note').hidden = !(nDup || nLama || nGab);
    $('dup-note').textContent = [nLama ? nLama + ' anak lahir sebelum ' + S.settings.lahirMulai.split('-').reverse().join('-') + ' tidak diambil.' : '',
      nGab ? nGab + ' baris ganda (anak yang sama di sheet lain) digabung jadi satu; kolom yang kosong dilengkapi dari semua salinannya.' : '',
      nDup ? nDup + ' baris duplikat (nama + tgl lahir sama dengan baris sebelumnya) otomatis dilewati supaya tidak diinput dua kali.' : ''].filter(Boolean).join(' ');
    const act = await ask($('dlg-summary'), (a) => { if (a === 'export') { exportXlsx(rows, log); return false; } });
    if (act === 'cancel') return;

    // tentukan siapa yang ikut diinput
    const skipOld = $('skip-old').checked;
    rows.forEach((r) => {
      r.include = true; r.layak = true; r.statusInput = 'menunggu'; r.pesan = '';
      const skip = (why) => { r.include = false; r.layak = false; r.statusInput = 'dilewati'; r.pesan = why; };
      if (!r.nama || !r.tl) skip('Nama atau tgl lahir tidak lengkap/valid');
      else if (act === 'complete' && r.kualitas !== 'Lengkap') skip('Tidak lengkap (mode "hanya yang lengkap")');
      else if (r.luarRentang) skip('Lahir sebelum tanggal mulai');
      else if (r.dupDari) skip('Duplikat dari ' + r.dupDari);
      else if (skipOld && r.cek.some((c) => /^Usia \d+ bulan/.test(c))) skip('Usia di luar balita');
    });

    // file clean buatan kita yang sudah pernah diinput: baca kolom Status Input / Pesan Input
    //   berhasil/terkirim → tetap selesai (tidak diinput lagi) · dilewati → tetap dilewati · gagal → tetap gagal (bisa "Ulangi yang gagal")
    rows.forEach((r) => {
      const s = r.statusImport;
      if (!s || r.dupDari) return;
      if (DONE.includes(s)) { r.include = true; r.layak = true; r.statusInput = s; r.pesan = r.pesanImport || ''; }
      else if (s === 'gagal' && r.include) { r.statusInput = 'gagal'; r.pesan = r.pesanImport || ''; }
      else if (s === 'dilewati' && r.include) {
        // alasan yang turunan dari pengaturan/isi data (rentang lahir, usia, duplikat, kelengkapan, jenis kelamin) dihitung ulang, bukan dibaca dari file;
        // hanya yang tidak bisa dihitung ulang (dikeluarkan manual, hasil dari website) yang tetap dilewati
        if (/^(Lahir sebelum|Usia di luar|Duplikat dari|Nama atau tgl lahir|Tidak lengkap|Jenis kelamin belum)/i.test(r.pesanImport || '')) return;
        r.include = false; r.layak = false; r.statusInput = 'dilewati'; r.pesan = r.pesanImport || 'Dilewati (dari file sebelumnya)';
      }
    });

    // --- popup 2: jenis kelamin yang belum ada ---
    const needJK = rows.filter((r) => r.include && !r.jk && !DONE.includes(r.statusInput));
    if (needJK.length) {
      const noCol = needJK.filter((r) => !r.adaKolomJK).length;
      const gi = $('gender-info');
      gi.hidden = false;
      gi.textContent = needJK.length + ' anak belum punya jenis kelamin' + (noCol ? ' (' + noCol + ' di antaranya dari sheet/tabel yang tidak punya kolom L/P)' : ' (kolom L/P ada tetapi kosong)') + '.';
      $('gender-rows').innerHTML = needJK.map((r, i) =>
        '<div class="gcard"><span class="gno">' + (i + 1) + '</span>' +
        '<div class="gwho"><b>' + esc(r.nama) + '</b><small>' + (r.rt ? 'RT ' + esc(r.rt) + ' · ' : '') + 'Lahir ' + esc(r.tl) + ' · ' +
        (r.jkSaran ? 'Saran NIK: <span class="gsaran">' + (r.jkSaran === 'L' ? 'Laki-laki' : 'Perempuan') + '</span>' : 'Tidak ada saran NIK') + '</small></div>' +
        '<div class="gpick" role="radiogroup" aria-label="Jenis kelamin ' + esc(r.nama) + '">' +
        '<label class="gopt l"><input type="radio" name="g' + i + '" value="L" ' + (r.jkSaran === 'L' ? 'checked' : '') + '><span>L</span></label>' +
        '<label class="gopt p"><input type="radio" name="g' + i + '" value="P" ' + (r.jkSaran === 'P' ? 'checked' : '') + '><span>P</span></label></div>' +
        '<span class="gtag">Pilih</span></div>').join('');
      const tandai = () => {
        let belum = 0;
        $('gender-rows').querySelectorAll('.gcard').forEach((c) => { const ok = !!c.querySelector('input:checked'); c.classList.toggle('belum', !ok); if (!ok) belum++; });
        const gc = $('gender-count');
        gc.className = 'gcount ' + (belum ? 'belum' : 'lengkap');
        gc.textContent = belum ? belum + ' anak belum dipilih — tidak akan diinput bila dibiarkan' : 'Semua anak sudah dipilih';
      };
      $('gender-rows').onchange = tandai;
      tandai();
      const g = await ask($('dlg-gender'), (a) => {
        if (a === 'accept') {
          needJK.forEach((r, i) => { if (r.jkSaran) document.querySelector('input[name=g' + i + '][value=' + r.jkSaran + ']').checked = true; });
          tandai();
          return false;
        }
      });
      if (g === 'cancel') return;
      needJK.forEach((r, i) => {
        const el = document.querySelector('input[name=g' + i + ']:checked');
        if (el) { r.jk = el.value; r.jkSumber = r.jkSaran && r.jkSaran === r.jk ? 'Dari NIK, dikonfirmasi' : 'Pilihan manual'; }
        else { r.include = false; r.layak = false; r.statusInput = 'dilewati'; r.pesan = 'Jenis kelamin belum diisi'; }
      });
    }

    siapkanKolomWajib(rows, S.settings);
    S.queue = rows; S.log = log;
    S.meta = { fileName: file.name, claimed: ex.claimed, perSheet: ex.perSheet, loadedAt: Date.now() };
    await chrome.storage.local.set({ ukurTasks: [], run2: { state: 'idle', msg: '' } });
    await chrome.storage.local.set({ queue: rows, log, meta: S.meta, run: { state: 'idle', msg: '' } });
    render();
  }

  /* ---------- kontrol ---------- */
  async function goToForm() {
    const tabs = await chrome.tabs.query({ url: 'https://sigizikesga.kemkes.go.id/*' });
    const t = tabs.find((x) => x.active) || tabs[0];
    if (t) await chrome.tabs.update(t.id, { url: BARU, active: true });
    else await chrome.tabs.create({ url: BARU });
  }

  async function start() {
    if (!S.settings.desa) return;
    await saveSettings({});   // simpan semua nilai bawaan yang tampil di panel
    siapkanKolomWajib(S.queue, S.settings);
    S.queue.forEach((r) => { if (r.statusInput === 'mengisi' || r.statusInput === 'terisi') r.statusInput = 'menunggu'; });
    const nav = goToForm();
    await chrome.storage.local.set({ queue: S.queue, run: { state: 'running', msg: '' } });
    await nav;
  }

  $('file').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) await onFile(f); });
  $('refdate').addEventListener('change', (e) => saveSettings({ lahirMulai: e.target.value }));
  $('desa').addEventListener('change', (e) => saveSettings({ desa: e.target.value, posy: '', posyList: [] }));
  $('posy').addEventListener('change', (e) => saveSettings({ posy: e.target.value }));
  $('isirt').addEventListener('change', (e) => saveSettings({ isiRT: e.target.checked }));
  $('isixxx').addEventListener('change', (e) => saveSettings({ isiXxx: e.target.checked }));
  $('d-xxx').addEventListener('change', (e) => saveSettings({ xxx: e.target.value.trim() || 'xxxxxxxxx' }));
  $('d-anak').addEventListener('change', (e) => saveSettings({ anakKe: e.target.value.trim() }));
  $('isidef').addEventListener('change', (e) => saveSettings({ isiDefault: e.target.checked }));
  [['d-usia', 'usiaHamil'], ['d-bb', 'bb'], ['d-pb', 'pb'], ['d-lk', 'lk']].forEach(([id, k]) => $(id).addEventListener('change', (e) => saveSettings({ [k]: e.target.value.trim() })));
  $('delay').addEventListener('change', (e) => saveSettings({ delay: Math.max(500, +e.target.value || 1500) }));
  document.querySelectorAll('input[name=mode]').forEach((el) => el.addEventListener('change', (e) => saveSettings({ mode: e.target.value })));
  $('btn-export').addEventListener('click', () => exportXlsx(S.queue, S.log));
  $('btn-clear').addEventListener('click', async () => {
    if (!confirm('Hapus semua data balita dan progres dari ekstensi ini? File Excel Anda tidak terpengaruh.')) return;
    await chrome.storage.local.remove(['queue', 'log', 'meta', 'run', 'ukurTasks', 'run2', 'ukurLedger']);
  });
  $('btn-start').addEventListener('click', start);
  $('btn-pause').addEventListener('click', () => chrome.storage.local.set({ run: { state: 'paused', msg: 'Dijeda.' } }));
  $('btn-retry').addEventListener('click', async () => {
    S.queue.forEach((r) => { if (r.statusInput === 'gagal') { r.statusInput = 'menunggu'; r.pesan = ''; } });
    await chrome.storage.local.set({ queue: S.queue, run: { state: 'paused', msg: 'Data gagal dikembalikan ke antrean. Klik Lanjut.' } });
  });
  $('cari').addEventListener('input', render);
  /* Tombol ✓ di header: klik = hapus semua centang; klik lagi = centang sesuai aturan (yang layak saat file dimuat) */
  const layak = (r) => (r.layak !== undefined ? r.layak : !!(r.nama && r.tl && r.jk) && !r.dupDari && !r.luarRentang);
  $('btn-cek').addEventListener('click', async () => {
    const adaYangIkut = S.queue.some((r) => r.include);
    const nIkut = S.queue.filter((r) => r.include && !DONE.includes(r.statusInput)).length;
    if (adaYangIkut && nIkut > 1 && !confirm('Hapus centang untuk ' + nIkut + ' anak? (Klik ✓ sekali lagi untuk mencentang sesuai aturan.)')) return;
    S.queue.forEach((r) => {
      if (DONE.includes(r.statusInput)) return;
      if (adaYangIkut) { if (!r.include) return; r.include = false; r.statusInput = 'dilewati'; r.pesan = 'Dikeluarkan manual (tombol ✓ di header)'; }
      else if (layak(r) && r.nama && r.tl && r.jk) { r.include = true; r.statusInput = 'menunggu'; r.pesan = ''; }
    });
    await chrome.storage.local.set({ queue: S.queue });
  });
  $('tbl').addEventListener('change', async (e) => {
    const i = e.target.dataset && e.target.dataset.i;
    if (i === undefined) return;
    const r = S.queue[+i];
    r.include = e.target.checked;
    r.statusInput = r.include ? 'menunggu' : 'dilewati';
    r.pesan = r.include ? '' : 'Dikeluarkan manual (centang baris dibatalkan)';
    await chrome.storage.local.set({ queue: S.queue });
  });

  $('btn-posy').addEventListener('click', async () => {
    const hint = $('posy-hint');
    if (!S.settings.desa) { hint.textContent = 'Pilih Desa/Kelurahan dulu.'; return; }
    const tabs = await chrome.tabs.query({ url: 'https://sigizikesga.kemkes.go.id/ppgbm/index.php/Balita/baru*' });
    if (!tabs.length) { hint.textContent = 'Halaman Tambah Balita belum terbuka di Chrome. Buka dulu (setelah login), lalu klik lagi.'; return; }
    hint.textContent = 'Memuat daftar…';
    try {
      const res = await chrome.tabs.sendMessage(tabs[0].id, { type: 'listPosyandu', desa: S.settings.desa });
      if (!res || !res.ok) throw new Error((res && res.error) || 'tidak ada jawaban');
      await saveSettings({ posyList: res.options, posy: '' });
      hint.textContent = res.options.length + ' posyandu ditemukan. Pilih posyandu Anda.';
    } catch (e) {
      hint.textContent = 'Gagal: ' + e.message + '. Coba muat ulang (F5) halaman Sigizi, lalu ulangi.';
    }
  });

  load();
})();
