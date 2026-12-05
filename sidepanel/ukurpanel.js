/* Panel fitur "Tambah Pengukuran" + pilihan fitur (tab). Berjalan terpisah dari sidepanel.js; data lewat chrome.storage. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const U = window.GiziUkur, C = window.GiziCore;
  const DAFTAR = 'https://sigizikesga.kemkes.go.id/ppgbm/index.php/Balita/daftar.html';
  const CFG_DEF = { tahun: 2026, bulan: [8, 9, 10], jadwal: {}, kelas: '1', mbg: '1', vita: '8', delay: 1500, acuanOn: true, seed: 1 };
  const DONE = ['berhasil', 'terkirim'];
  const FINAL = ['berhasil', 'terkirim', 'dilewati', 'gagal'];

  let S = { queue: [], cfg: Object.assign({}, CFG_DEF), tasks: [], run2: { state: 'idle', msg: '' }, run: { state: 'idle' }, ui: { mode: 'input' }, lewat: [], note: null, asi: {}, acuan: [], acuanMsg: '' };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const save = (o) => chrome.storage.local.set(o);

  async function load() {
    const r = await chrome.storage.local.get(['queue', 'ukurCfg', 'ukurTasks', 'ukurAsi', 'run2', 'run', 'ui']);
    S.queue = r.queue || [];
    S.cfg = Object.assign({}, CFG_DEF, r.ukurCfg || {});
    S.tasks = r.ukurTasks || [];
    S.asi = r.ukurAsi || {};
    S.run2 = r.run2 || { state: 'idle', msg: '' };
    S.run = r.run || { state: 'idle' };
    S.ui = r.ui || { mode: 'input' };
    setMode(S.ui.mode, false);
    renderConfig();
    await loadAcuan(r.ukurAcuan);
    if (S.run2.state !== 'running') await rebuild();
    render();
  }

  /* ---------- data acuan: file bawaan di folder data/, atau file pilihan sendiri (disimpan di browser) ---------- */
  async function loadAcuan(tersimpan) {
    let sumber = '';
    try {
      if (tersimpan && tersimpan.rows && tersimpan.rows.length) { S.acuan = tersimpan.rows; sumber = tersimpan.nama; }
      else {
        const res = await fetch(chrome.runtime.getURL('data/Data_Pertumbuhan_Anak_2022-2026_New.xlsx'));
        if (!res.ok) throw new Error('HTTP ' + res.status);
        S.acuan = U.parseAcuan(XLSX, XLSX.read(await res.arrayBuffer(), { type: 'array' }));
        sumber = 'Data_Pertumbuhan_Anak_2022-2026_New.xlsx';
      }
    } catch (e) { S.acuan = []; }
    S.acuanMsg = S.acuan.length ? S.acuan.length + ' baris acuan dimuat (' + sumber + '), tahun lahir ' + [...new Set(S.acuan.map((a) => a.tahun))].sort().join(', ') + '.' : 'Data acuan tidak ditemukan. Pilih file acuan secara manual.';
  }
  $('u-acuan-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const rows = U.parseAcuan(XLSX, XLSX.read(await f.arrayBuffer(), { type: 'array' }));
      if (!rows.length) { S.acuanMsg = 'File acuan tidak terbaca. Butuh kolom Tahun Lahir, BB Agu/TB Agu, dst.'; render(); return; }
      await save({ ukurAcuan: { nama: f.name, rows } });
      await loadAcuan({ nama: f.name, rows });
      await rebuild(); render();
    } catch (err) { S.acuanMsg = 'File acuan tidak bisa dibaca: ' + err.message; render(); }
  });
  $('u-acuan-on').addEventListener('change', (e) => { S.cfg.acuanOn = e.target.checked; saveCfg(); });
  $('u-reroll').addEventListener('click', () => { S.cfg.seed = (+S.cfg.seed || 1) + 1; saveCfg(); });

  chrome.storage.onChanged.addListener(async (ch, area) => {
    if (area !== 'local') return;
    let needRebuild = false;
    if (ch.queue) { S.queue = ch.queue.newValue || []; needRebuild = true; }
    if (ch.ukurTasks) S.tasks = ch.ukurTasks.newValue || [];
    if (ch.ukurAsi) S.asi = ch.ukurAsi.newValue || {};
    if (ch.run2) S.run2 = ch.run2.newValue || { state: 'idle', msg: '' };
    if (ch.run) S.run = ch.run.newValue || { state: 'idle' };
    if (needRebuild) { renderConfig(); if (S.run2.state !== 'running') await rebuild(); }
    render();
  });

  /* ---------- pilihan fitur ---------- */
  function setMode(m, persist) {
    const ukur = m === 'ukur';
    $('view-input').hidden = ukur;
    $('view-ukur').hidden = !ukur;
    $('tab-input').classList.toggle('on', !ukur);
    $('tab-ukur').classList.toggle('on', ukur);
    $('tab-input').setAttribute('aria-selected', String(!ukur));
    $('tab-ukur').setAttribute('aria-selected', String(ukur));
    S.ui.mode = m;
    if (persist !== false) save({ ui: { mode: m } });
  }
  $('tab-input').addEventListener('click', () => setMode('input'));
  $('tab-ukur').addEventListener('click', () => setMode('ukur'));

  /* ---------- konfigurasi ---------- */
  const posyList = () => {
    const seen = new Map();
    S.queue.forEach((r) => { const k = U.normPosy(r.posyandu); if (!seen.has(k)) seen.set(k, r.posyandu || ''); });
    return [...seen.entries()];
  };
  /** Nama posyandu hasil deteksi dicocokkan ke daftar posyandu SAKO; kosong = tidak ditemukan. */
  const terdeteksi = (nama) => !!U.cocokPosyandu(nama);
  const posyLabel = (nama) => U.cocokPosyandu(nama) || 'tidak ditemukan';
  const posySumber = (k) => { const r = S.queue.find((x) => U.normPosy(x.posyandu) === k); return r && r.posySumber && terdeteksi(r.posyandu) ? r.posySumber : ''; };
  const jmlAnak = (k) => S.queue.filter((x) => U.normPosy(x.posyandu) === k).length;
  function renderPosy() {
    const box = $('u-posy'), list = posyList(), j = effJadwal();
    if (!list.length) { box.hidden = true; return; }
    box.hidden = false;
    box.className = 'notice small' + (list.every(([, nama]) => terdeteksi(nama)) ? ' ok' : '');   // kuning bila ada yang tidak ditemukan
    box.innerHTML = list.map(([k, nama]) => {
      const sm = posySumber(k), day = j[k];
      return '<div>' + (terdeteksi(nama)
        ? '<b>Posyandu ' + esc(posyLabel(nama)) + '</b> · ' + esc(U.cariPosyandu(nama).desa) + ' · ' + jmlAnak(k) + ' anak' + (sm ? ' · dari ' + esc(sm) : '') + (day ? ' · tanggal ' + esc(day) : ' · tanggal belum ada, isi manual di bawah')
        : '<b>Nama posyandu tidak ditemukan</b>' + (U.normPosy(nama) && !/^x+$/.test(U.normPosy(nama).replace(/ /g, '')) ? ' (terbaca: ' + esc(nama) + ')' : '') + ' · ' + jmlAnak(k) + ' anak' + (day ? ' · tanggal ' + esc(day) : ' · isi tanggalnya manual di bawah')) + '</div>';
    }).join('');
  }
  const effJadwal = () => {
    const j = {};
    posyList().forEach(([k]) => { const v = S.cfg.jadwal[k] !== undefined ? S.cfg.jadwal[k] : U.jadwalAwalUntuk(k); if (v) j[k] = v; });
    return j;
  };
  const bulanLabel = (b) => U.BULAN[b].slice(0, 3);

  function renderConfig() {
    $('u-bulan').innerHTML = [...Array(12)].map((_, i) => {
      const b = i + 1, on = S.cfg.bulan.includes(b);
      return '<label class="' + (on ? 'on' : '') + '"><input type="checkbox" value="' + b + '"' + (on ? ' checked' : '') + '>' + U.BULAN[b] + '</label>';
    }).join('');
    $('u-tahun').value = S.cfg.tahun;
    $('u-kelas').value = S.cfg.kelas;
    $('u-mbg').value = S.cfg.mbg;
    $('u-vita').value = S.cfg.vita;
    $('u-delay').value = S.cfg.delay;
    renderJadwal();
  }
  function renderJadwal() {
    const list = posyList();
    const j = effJadwal();
    renderPosy();
    $('u-jadwal-box').hidden = !list.length;   // selalu tampil bila ada data balita, supaya tanggal bisa diubah kapan saja
    if (!list.length) { $('u-jadwal').innerHTML = '<span class="muted small">Muncul setelah data balita dimuat.</span>'; return; }
    $('u-jadwal').innerHTML = list.map(([k, nama]) => {
      const day = j[k] || '';
      const tgl = day ? S.cfg.bulan.slice().sort((a, b) => a - b).map((b) => { const t = U.tanggalUkur(+S.cfg.tahun, b, +day); return bulanLabel(b) + ' ' + t.dmy.slice(0, 2) + (t.geser ? ' (Sen, geser dari Minggu)' : ''); }).join(' · ') : 'isi tanggalnya';
      const otomatis = S.cfg.jadwal[k] === undefined && U.jadwalAwalUntuk(k);
      return '<div class="jrow' + (day ? '' : ' kosong') + '"><b>' + esc(posyLabel(nama)) + (otomatis ? ' <span class="muted small">· otomatis</span>' : '') + '</b><input type="number" min="1" max="31" data-k="' + esc(k) + '" value="' + esc(day) + '" placeholder="tgl" aria-label="Tanggal posyandu ' + esc(nama) + '"><small>' + esc(tgl) + '</small></div>';
    }).join('');
  }

  async function saveCfg() { await save({ ukurCfg: S.cfg }); await rebuild(); render(); }

  $('u-bulan').addEventListener('change', (e) => {
    S.cfg.bulan = [...$('u-bulan').querySelectorAll('input:checked')].map((i) => +i.value).sort((a, b) => a - b);
    $('u-bulan').querySelectorAll('label').forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
    renderJadwal(); saveCfg();
  });
  $('u-tahun').addEventListener('change', (e) => { S.cfg.tahun = +e.target.value || 2026; renderJadwal(); saveCfg(); });
  $('u-jadwal').addEventListener('change', (e) => {
    const k = e.target.dataset.k; if (!k) return;
    const v = parseInt(e.target.value, 10);
    S.cfg.jadwal[k] = v >= 1 && v <= 31 ? v : '';
    renderJadwal(); saveCfg();
  });
  [['u-kelas', 'kelas'], ['u-mbg', 'mbg'], ['u-vita', 'vita']].forEach(([id, k]) => $(id).addEventListener('change', (e) => { S.cfg[k] = e.target.value.trim(); saveCfg(); }));
  $('u-delay').addEventListener('change', (e) => { S.cfg.delay = Math.max(500, +e.target.value || 1500); save({ ukurCfg: S.cfg }); });

  /* ---------- susun tugas ---------- */
  async function rebuild() {
    const vita = String(S.cfg.vita || '').split(/[^0-9]+/).filter(Boolean).map(Number);
    const { tasks, lewat } = U.buildTasks(S.queue, { tahun: +S.cfg.tahun, bulan: S.cfg.bulan, jadwal: effJadwal(), kelas: S.cfg.kelas, mbg: S.cfg.mbg, vitaBulan: vita, acuan: S.cfg.acuanOn ? S.acuan : null, seed: S.cfg.seed });
    const old = new Map(S.tasks.map((t) => [t.id, t]));
    tasks.forEach((t) => { const o = old.get(t.id); if (o && FINAL.includes(o.status)) { t.status = o.status; t.pesan = o.pesan; if (o.url) t.url = o.url; t.bb = o.bb; t.tb = o.tb; t.sumber = o.sumber; } });
    // riwayat pengukuran yang pernah diinput ekstensi ini (bertahan walau file diganti / data clean dimuat ulang): tidak perlu dicek ke website lagi
    const led = (await chrome.storage.local.get('ukurLedger')).ukurLedger || {};
    tasks.forEach((t) => { if (t.status === 'menunggu' && led[U.kunciUkur(t)]) { t.status = 'berhasil'; t.pesan = 'sudah diinput lewat ekstensi ini (' + led[U.kunciUkur(t)].tanggal + '); tidak dicek ulang'; } });
    S.tasks = tasks; S.lewat = lewat;
    await save({ ukurTasks: tasks });
  }

  /* ---------- tampilan ---------- */
  function render() {
    const n = S.queue.length;
    const adaUkur = S.queue.filter((r) => r.ukur && Object.values(r.ukur).some((u) => u && u.bb != null)).length;
    const st = $('u-status');
    if (!n) { st.className = 'notice'; st.textContent = 'Belum ada data balita. Pilih file di atas.'; }
    else {
      st.className = 'notice ' + (adaUkur ? 'ok' : '');
      st.innerHTML = '<b>' + n + '</b> balita dimuat · <b>' + adaUkur + '</b> sudah punya hasil ukur' + (adaUkur ? '' : ' (belum ada). Unduh template, isi BB/TB, lalu pilih filenya.') + (S.note ? '<br>' + esc(S.note) : '');
    }
    $('u-tpl').disabled = !n;
    const warn = !n ? 'Belum ada data balita. Pilih file di atas.' : (S.cfg.acuanOn && !S.acuan.length ? S.acuanMsg : '');
    $('u-warn').hidden = !warn;
    $('u-warn').textContent = warn;
    $('u-acuan-on').checked = !!S.cfg.acuanOn;
    $('u-acuan-st').className = 'notice small ' + (S.acuan.length ? 'ok' : 'err');
    $('u-acuan-st').textContent = S.acuanMsg;
    $('u-reroll').disabled = S.run2.state === 'running' || !S.cfg.acuanOn || !S.acuan.length;

    const running = S.run2.state === 'running';
    const tb = $('u-tbl').tBodies[0];
    const kunci = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const qNama = kunci($('u-cari').value), qNik = String($('u-cari').value || '').replace(/\D/g, '');
    const cocok = (t) => !qNama || kunci(t.nama).includes(qNama) || (qNik.length >= 2 && String(t.nik || '').includes(qNik));
    const hasil = S.tasks.filter(cocok);
    const rows = hasil.slice(0, 400);
    tb.innerHTML = !rows.length && S.tasks.length ? '<tr><td colspan="8" class="muted">Tidak ada pengukuran yang cocok dengan "' + esc($('u-cari').value) + '".</td></tr>' : rows.map((t) => '<tr><td class="nama">' + esc(t.nama) + '</td><td>' + esc(t.posyandu) + '</td><td>' + esc(t.tanggal) + (t.geser ? ' <span class="muted">(Sen)</span>' : '') + '</td><td>' + esc(t.bb) + (t.sumber === 'acuan' ? ' <span class="muted" title="Dipilih acak dari data acuan">*</span>' : '') + '</td><td>' + esc(t.tb) + '</td><td>' + (t.cara === '1' ? 'berdiri' : 'terlentang') + '</td><td>' + (t.vita === '1' ? 'Ya' : 'Tidak') + '</td>' +
      '<td><span class="chip ' + ({ berhasil: 'ok', terkirim: 'info', gagal: 'bad', dilewati: 'mute', mengisi: 'warn', menunggu: 'mute' }[t.status] || 'mute') + '" title="' + esc(t.pesan) + '">' + esc(t.status) + '</span></td></tr>').join('');
    $('u-count').textContent = '(' + (qNama ? hasil.length + ' dari ' + S.tasks.length : S.tasks.length) + ' pengukuran)';
    const sk = $('u-skip');
    sk.hidden = !S.lewat.length;
    if (S.lewat.length) {
      const grp = {};
      S.lewat.forEach((x) => { (grp[x.alasan.replace(/ untuk \w+$/, '')] = grp[x.alasan.replace(/ untuk \w+$/, '')] || []).push(x.nama + ' (' + bulanLabel(x.bulan) + ')'); });
      const utama = Object.entries(grp).sort((a, b) => b[1].length - a[1].length)[0];   // alasan yang paling banyak, supaya jelas kenapa dilewati
      $('u-skip-sum').textContent = S.lewat.length + ' dilewati · terbanyak: ' + utama[0].replace(/^data acuan: /, '') + ' (' + utama[1].length + ')';
      $('u-skip-list').innerHTML = Object.entries(grp).map(([a, l]) => '<div><b>' + esc(a) + '</b> — ' + esc(l.slice(0, 40).join(', ')) + (l.length > 40 ? ' …+' + (l.length - 40) : '') + '</div>').join('');
    }

    const asiTeks = () => { const a = Object.values(S.asi || {}); if (!a.length) return ''; const ok = a.filter((x) => DONE.includes(x.status)).length, lewat = a.filter((x) => x.status === 'dilewati').length, bad = a.filter((x) => x.status === 'gagal').length; return ' · ASI ' + ok + ' / ' + a.length + (lewat ? ' (sudah ada ' + lewat + ')' : '') + (bad ? ' (gagal ' + bad + ')' : ''); };
    const c = (s) => S.tasks.filter((t) => t.status === s).length;
    const total = S.tasks.length;
    const fin = c('berhasil') + c('terkirim') + c('dilewati') + c('gagal');
    $('u-bar').style.width = (total ? Math.round((fin / total) * 100) : 0) + '%';
    $('u-counts').textContent = total ? 'Tersimpan ' + (c('berhasil') + c('terkirim')) + ' / ' + total + ' · menunggu ' + c('menunggu') + ' · dilewati ' + c('dilewati') + ' · gagal ' + c('gagal') + asiTeks() : '—';
    const rm = $('u-run-msg');
    const msg = S.run2 && S.run2.msg;
    rm.hidden = !msg;
    rm.textContent = msg || '';
    rm.className = 'notice' + (S.run2.state === 'done' ? ' ok' : S.run2.state === 'paused' ? ' err' : '');
    const blocked = S.run && S.run.state === 'running';
    const asiSisa = Object.values(S.asi || {}).some((x) => x.status === 'menunggu') || S.tasks.some((t) => (t.status === 'berhasil' || t.status === 'terkirim' || (t.status === 'dilewati' && /^sudah (diinput|ada)/.test(t.pesan || ''))) && !(S.asi || {})[t.rowId]);
    $('u-start').disabled = running || blocked || !(S.tasks.some((t) => t.status === 'menunggu') || asiSisa);
    $('u-start').title = blocked ? 'Fitur Input Balita sedang berjalan' : '';
    $('u-start').textContent = S.tasks.some((t) => FINAL.includes(t.status)) ? 'Lanjut' : 'Mulai';
    $('u-pause').disabled = !running;
    $('u-retry').disabled = running || !c('gagal');
    ['u-tahun', 'u-kelas', 'u-mbg', 'u-vita', 'u-delay', 'u-file', 'u-tpl', 'u-acuan-on', 'u-acuan-file'].forEach((id) => { $(id).disabled = running || (id === 'u-tpl' && !n); });
    $('u-bulan').querySelectorAll('input').forEach((i) => { i.disabled = running; });
    $('u-jadwal').querySelectorAll('input').forEach((i) => { i.disabled = running; });
  }

  /* ---------- file hasil ukur ---------- */
  $('u-file').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const st = $('u-status');
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const { entries, notes } = C.readUkurFile(XLSX, wb);
      if (!entries.length) { st.className = 'notice err'; st.textContent = 'Tidak ada hasil ukur terbaca. ' + (notes.join(' ') || 'Butuh kolom NIK atau Nama, dan kolom BB/TB.'); return; }
      const res = C.matchUkur(S.queue, entries);
      await save({ queue: S.queue });
      S.note = res.matched + ' hasil ukur dicocokkan dengan data balita' + (res.unmatched.length ? ', ' + res.unmatched.length + ' tidak cocok.' : '.');
      const d = $('u-unm');
      d.hidden = !res.unmatched.length;
      $('u-unm-list').innerHTML = res.unmatched.slice(0, 80).map((x) => '<div>' + esc(x) + '</div>').join('');
      await rebuild(); render();
    } catch (err) { S.note = null; st.className = 'notice err'; st.textContent = 'File tidak bisa dibaca: ' + err.message; }
  });
  $('u-tpl').addEventListener('click', () => {
    const wb = C.buildUkurTemplate(XLSX, S.queue, S.cfg.bulan.slice().sort((a, b) => a - b));
    XLSX.writeFile(wb, 'Hasil_ukur_template.xlsx');
  });

  /* ---------- jalankan ---------- */
  async function goTo() {
    const tabs = await chrome.tabs.query({ url: 'https://sigizikesga.kemkes.go.id/*' });
    const t = tabs.find((x) => x.active) || tabs[0];
    if (t) await chrome.tabs.update(t.id, { url: DAFTAR, active: true });
    else await chrome.tabs.create({ url: DAFTAR });
  }
  $('u-cari').addEventListener('input', render);
  $('u-start').addEventListener('click', async () => {
    S.tasks.forEach((t) => { if (t.status === 'mengisi') t.status = 'menunggu'; });
    await save({ ukurTasks: S.tasks, ukurCfg: S.cfg });
    const nav = goTo();
    await save({ run2: { state: 'running', msg: '' } });
    await nav;
  });
  $('u-pause').addEventListener('click', () => save({ run2: { state: 'paused', msg: 'Dijeda. Klik Lanjut untuk meneruskan.' } }));
  $('u-retry').addEventListener('click', async () => {
    S.tasks.forEach((t) => { if (t.status === 'gagal') { t.status = 'menunggu'; t.pesan = ''; } });
    await save({ ukurTasks: S.tasks, run2: { state: 'paused', msg: 'Pengukuran yang gagal dikembalikan ke antrean. Klik Lanjut.' } });
  });

  load();
})();
