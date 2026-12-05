// Klik ikon ekstensi membuka side panel.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  jadwalkanCek();
});
chrome.runtime.onStartup.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  jadwalkanCek();
});

/* ---------- tanda pembaruan di ikon ekstensi ---------- */
try { importScripts('core/updater.js'); } catch (e) { /* tanpa updater: tanda pembaruan tidak aktif */ }
const MF = chrome.runtime.getManifest();
const ALARM = 'cek-pembaruan';
const JEDA_CEK_MS = 10 * 60 * 1000;   // jangan cek GitHub lebih sering dari ini, walau service worker sering bangun

/** Beri tanda "!" di ikon bila versi di GitHub lebih baru dari yang terpasang; hapus bila sudah sama. */
function tandai(latest) {
  const U = self.GiziUpdater;
  const baru = !!(U && latest && U.cmpVer(latest, MF.version) > 0);
  chrome.action.setBadgeText({ text: baru ? '!' : '' }).catch(() => {});
  if (baru) chrome.action.setBadgeBackgroundColor({ color: '#d9480f' }).catch(() => {});
  chrome.action.setTitle({ title: baru ? 'Auto Input Balita - ada pembaruan versi ' + latest + ' (terpasang ' + MF.version + ')' : 'Auto Input Balita' }).catch(() => {});
}

async function cekPembaruan(paksa) {
  try {
    const r = await chrome.storage.local.get(['updLatest', 'updCekWaktu', 'ghToken']);
    tandai(r.updLatest);   // langsung sesuaikan tanda dengan hasil terakhir (mis. setelah ekstensi dimuat ulang)
    if (!paksa && r.updCekWaktu && Date.now() - r.updCekWaktu < JEDA_CEK_MS) return;
    const U = self.GiziUpdater;
    if (!U) return;
    const latest = await U.create({ token: r.ghToken || '' }).latestVersion();
    await chrome.storage.local.set({ updLatest: latest, updCekWaktu: Date.now() });   // memicu onChanged di bawah
    tandai(latest);
  } catch (e) { /* tidak ada internet / GitHub membatasi: coba lagi pada pengecekan berikutnya */ }
}

function jadwalkanCek() {
  chrome.alarms.get(ALARM, (a) => { if (!a) chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 30 }); });
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === ALARM) cekPembaruan(false); });
// Panel yang mengecek versi menyimpan hasilnya: tanda di ikon ikut diperbarui.
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.updLatest) tandai(ch.updLatest.newValue); });

jadwalkanCek();
cekPembaruan(false);
