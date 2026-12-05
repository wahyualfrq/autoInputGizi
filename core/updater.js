/*
 * core/updater.js — pembaruan ekstensi dari GitHub, tanpa kirim zip.
 *
 * Cara kerja (ekstensi "Load unpacked" tidak bisa meng-update dirinya sendiri, jadi file di foldernya yang ditimpa):
 *  1. Cek versi terbaru: baca manifest.json di cabang utama repo (tanpa login, tanpa API).
 *  2. Rencana: ambil daftar file + hash (git tree) dari satu commit, bandingkan dengan file di folder ekstensi.
 *  3. Unduh hanya file yang berbeda dari commit yang sama, periksa hash tiap file, baru ditulis ke folder.
 *     manifest.json ditulis paling akhir. Tidak ada file yang dihapus.
 *  4. Ekstensi dimuat ulang (dilakukan oleh pemanggil).
 * Folder ekstensi diakses lewat File System Access API: klien memilih folder itu satu kali.
 */
(function (root) {
  'use strict';

  const REPO = { owner: 'wahyualfrq', repo: 'autoInputGizi', branch: 'main' };
  const RAW = 'https://raw.githubusercontent.com';
  const API = 'https://api.github.com';
  // File yang tidak ikut diperbarui (bukan bagian ekstensi, atau data lokal milik pengguna).
  const SKIP = /^(\.git\/|\.gitignore$|\.claude\/|node_modules\/|data\/(?!Data_Pertumbuhan_Anak_2022-2026_New\.xlsx$)|tester\/|README\.md$)/i;

  const enc = new TextEncoder();

  /** a > b → 1, a < b → -1 (format 0.4.10) */
  function cmpVer(a, b) {
    const x = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
    const y = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  function hex(buf) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join(''); }

  /** Hash blob git (sha1 dari "blob <panjang>\0" + isi) — sama dengan hash di daftar file GitHub. */
  async function gitBlobSha(bytes, subtle) {
    const head = enc.encode('blob ' + bytes.byteLength + '\0');
    const all = new Uint8Array(head.length + bytes.byteLength);
    all.set(head, 0); all.set(new Uint8Array(bytes), head.length);
    return hex(await (subtle || crypto.subtle).digest('SHA-1', all));
  }

  /** Hash dengan akhir baris CRLF dianggap LF (git di Windows kadang mengubahnya saat checkout). */
  async function gitBlobShaLF(bytes, subtle) {
    const u = new Uint8Array(bytes), out = [];
    for (let i = 0; i < u.length; i++) { if (u[i] === 13 && u[i + 1] === 10) continue; out.push(u[i]); }
    return gitBlobSha(Uint8Array.from(out).buffer, subtle);
  }

  function create(opt) {
    opt = opt || {};
    const repo = Object.assign({}, REPO, opt.repo || {});
    const doFetch = opt.fetch || ((...a) => root.fetch(...a));
    const subtle = opt.subtle || (root.crypto && root.crypto.subtle);
    const token = opt.token || '';
    const hdr = (extra) => Object.assign({}, token ? { Authorization: 'Bearer ' + token } : {}, extra || {});

    async function getOk(url, init, what) {
      let r;
      try { r = await doFetch(url, Object.assign({ cache: 'no-store' }, init || {})); }
      catch (e) { throw new Error('Tidak bisa terhubung ke GitHub (' + what + '). Periksa koneksi internet.'); }
      if (r.status === 404) throw new Error('Repo GitHub tidak bisa dibaca (' + what + '): private atau nama repo salah.');
      if (r.status === 403 || r.status === 429) throw new Error('GitHub membatasi permintaan sementara (' + what + '). Coba lagi beberapa menit lagi.');
      if (!r.ok) throw new Error('GitHub membalas ' + r.status + ' (' + what + ').');
      return r;
    }

    /** Versi di cabang utama repo. */
    async function latestVersion() {
      const url = RAW + '/' + repo.owner + '/' + repo.repo + '/' + repo.branch + '/manifest.json?t=' + Date.now();
      const r = await getOk(url, { headers: hdr() }, 'manifest.json');
      const m = await r.json();
      if (!m || !m.version) throw new Error('manifest.json di GitHub tidak berisi versi.');
      return String(m.version);
    }

    /** Satu commit + daftar file-nya: [{ path, sha, size }]. */
    async function snapshot() {
      const ref = await (await getOk(API + '/repos/' + repo.owner + '/' + repo.repo + '/git/ref/heads/' + repo.branch, { headers: hdr({ Accept: 'application/vnd.github+json' }) }, 'cabang ' + repo.branch)).json();
      const commit = ref && ref.object && ref.object.sha;
      if (!commit) throw new Error('Cabang ' + repo.branch + ' tidak ditemukan di GitHub.');
      const tree = await (await getOk(API + '/repos/' + repo.owner + '/' + repo.repo + '/git/trees/' + commit + '?recursive=1', { headers: hdr({ Accept: 'application/vnd.github+json' }) }, 'daftar file')).json();
      if (tree.truncated) throw new Error('Daftar file di GitHub terlalu besar untuk dibaca sekaligus.');
      const files = (tree.tree || []).filter((e) => e.type === 'blob' && !SKIP.test(e.path)).map((e) => ({ path: e.path, sha: e.sha, size: e.size }));
      if (!files.some((f) => f.path === 'manifest.json')) throw new Error('manifest.json tidak ada di repo.');
      return { commit, files };
    }

    /* ---------- folder ---------- */

    async function walk(dir, path, create) {
      const parts = path.split('/');
      let d = dir;
      for (let i = 0; i < parts.length - 1; i++) d = await d.getDirectoryHandle(parts[i], { create: !!create });
      return { dir: d, name: parts[parts.length - 1] };
    }

    async function readLocal(dir, path) {
      try {
        const { dir: d, name } = await walk(dir, path, false);
        const fh = await d.getFileHandle(name);
        return await (await fh.getFile()).arrayBuffer();
      } catch (e) { return null; }
    }

    /** File mana yang berbeda dari snapshot → daftar yang perlu diunduh. */
    async function plan(dir, snap) {
      const ubah = [];
      for (const f of snap.files) {
        const local = await readLocal(dir, f.path);
        if (local) {
          if (await gitBlobSha(local, subtle) === f.sha) continue;
          if (await gitBlobShaLF(local, subtle) === f.sha) continue;
        }
        ubah.push(Object.assign({ baru: !local }, f));
      }
      return ubah;
    }

    async function writeFile(dir, path, bytes) {
      const { dir: d, name } = await walk(dir, path, true);
      const fh = await d.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(bytes);
      await w.close();
    }

    /**
     * Unduh semua file yang berubah dulu (di memori, diperiksa hash-nya), baru ditulis ke folder.
     * Jadi bila unduhan gagal di tengah jalan, folder ekstensi tidak berubah sama sekali.
     */
    async function apply(dir, snap, ubah, onProgress) {
      const got = [];
      for (let i = 0; i < ubah.length; i++) {
        const f = ubah[i];
        if (onProgress) onProgress({ fase: 'unduh', i: i + 1, n: ubah.length, path: f.path });
        const url = RAW + '/' + repo.owner + '/' + repo.repo + '/' + snap.commit + '/' + f.path.split('/').map(encodeURIComponent).join('/');
        const r = await getOk(url, { headers: hdr() }, f.path);
        const bytes = await r.arrayBuffer();
        if (await gitBlobSha(bytes, subtle) !== f.sha) throw new Error('File ' + f.path + ' rusak saat diunduh (hash tidak cocok). Coba lagi.');
        got.push({ path: f.path, bytes });
      }
      got.sort((a, b) => (a.path === 'manifest.json') - (b.path === 'manifest.json'));   // manifest.json terakhir
      for (let i = 0; i < got.length; i++) {
        if (onProgress) onProgress({ fase: 'tulis', i: i + 1, n: got.length, path: got[i].path });
        await writeFile(dir, got[i].path, got[i].bytes);
      }
      return got.length;
    }

    return { repo, latestVersion, snapshot, plan, apply, readLocal };
  }

  /* ---------- penyimpanan folder pilihan (IndexedDB) ---------- */

  const DB = 'gizi-updater', STORE = 'kv';
  function idb() {
    return new Promise((res, rej) => {
      const q = root.indexedDB.open(DB, 1);
      q.onupgradeneeded = () => q.result.createObjectStore(STORE);
      q.onsuccess = () => res(q.result);
      q.onerror = () => rej(q.error);
    });
  }
  async function simpanFolder(handle) {
    const db = await idb();
    return new Promise((res, rej) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(handle, 'dir'); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  }
  async function ambilFolder() {
    const db = await idb();
    return new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get('dir'); q.onsuccess = () => res(q.result || null); q.onerror = () => rej(q.error); });
  }
  async function lupaFolder() {
    const db = await idb();
    return new Promise((res) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete('dir'); t.oncomplete = () => res(); t.onerror = () => res(); });
  }

  /** Pastikan folder ini memang folder ekstensi yang sedang berjalan (nama dan versi manifest sama). */
  async function cekFolder(handle, manifest) {
    let m;
    try {
      const fh = await handle.getFileHandle('manifest.json');
      m = JSON.parse(await (await fh.getFile()).text());
    } catch (e) { throw new Error('Folder itu tidak berisi manifest.json. Pilih folder ekstensi (yang ada file manifest.json-nya).'); }
    if (m.name !== manifest.name) throw new Error('Folder itu bukan folder ekstensi "' + manifest.name + '".');
    if (m.version !== manifest.version) {
      const e = new Error(cmpVer(m.version, manifest.version) > 0
        ? 'Folder ekstensi sudah berisi versi ' + m.version + ', tetapi ekstensi yang berjalan masih versi ' + manifest.version + '. Buka chrome://extensions lalu klik Reload pada ekstensi ini.'
        : 'Folder itu berisi versi ' + m.version + ', sedangkan yang berjalan versi ' + manifest.version + '. Pilih folder yang dimuat di chrome://extensions.');
      e.kode = 'versi'; e.folderLebihBaru = cmpVer(m.version, manifest.version) > 0;
      throw e;
    }
    return true;
  }

  const api = { REPO, SKIP, create, cmpVer, gitBlobSha, gitBlobShaLF, simpanFolder, ambilFolder, lupaFolder, cekFolder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GiziUpdater = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
