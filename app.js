'use strict';

const CONFIG = window.ARSIP_CONFIG || {};
const BACKEND_URL = String(CONFIG.BACKEND_URL || '').trim();
const GOOGLE_CLIENT_ID = String(CONFIG.GOOGLE_CLIENT_ID || '').trim();
const PAGE_SIZE = 50;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const SESSION_STORAGE_KEY = 'arsip.session.v1';
const ACCESS_STORAGE_KEY = 'arsip.access.v1';
const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];
const PREVIEW_FRAME_TYPES = new Set(['application/pdf', 'text/plain']);
const PREVIEW_IMAGE_TYPES = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp', 'image/svg+xml'
]);
const OPENABLE_TYPES = new Set([...PREVIEW_FRAME_TYPES, 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);

const elements = {
  homeSection: document.querySelector('#homeSection'),
  pdfSection: document.querySelector('#pdfSection'),
  templateSection: document.querySelector('#templateSection'),
  navHome: document.querySelector('#navHome'),
  navArchive: document.querySelector('#navArchive'),
  navPdfTools: document.querySelector('#navPdfTools'),
  navTemplate: document.querySelector('#navTemplate'),
  authSection: document.querySelector('#authSection'),
  authHeading: document.querySelector('#authHeading'),
  authIntro: document.querySelector('#authIntro'),
  authStatus: document.querySelector('#authStatus'),
  authDetail: document.querySelector('#authDetail'),
  googleButton: document.querySelector('#googleButton'),
  checkAccess: document.querySelector('#checkAccessButton'),
  archiveSection: document.querySelector('#archiveSection'),
  userBar: document.querySelector('#userBar'),
  userName: document.querySelector('#userName'),
  userEmail: document.querySelector('#userEmail'),
  query: document.querySelector('#query'),
  year: document.querySelector('#yearFilter'),
  month: document.querySelector('#monthFilter'),
  category: document.querySelector('#categoryFilter'),
  reset: document.querySelector('#resetButton'),
  refresh: document.querySelector('#refreshButton'),
  logout: document.querySelector('#logoutButton'),
  status: document.querySelector('#status'),
  results: document.querySelector('#results'),
  resultCount: document.querySelector('#resultCount'),
  loadMore: document.querySelector('#loadMoreButton'),
  total: document.querySelector('#totalCount'),
  incoming: document.querySelector('#incomingCount'),
  outgoing: document.querySelector('#outgoingCount'),
  years: document.querySelector('#yearRange'),
  dialog: document.querySelector('#detailDialog'),
  detailMeta: document.querySelector('#detailMeta'),
  detailTitle: document.querySelector('#detailTitle'),
  detailFields: document.querySelector('#detailFields'),
  previewButton: document.querySelector('#previewButton'),
  openButton: document.querySelector('#openDocumentButton'),
  downloadButton: document.querySelector('#downloadDocumentButton'),
  fileStatus: document.querySelector('#fileStatus'),
  preview: document.querySelector('#previewFrame'),
  previewImage: document.querySelector('#previewImage'),
  closeDialog: document.querySelector('#closeDialogButton')
};

let archives = [];
let filteredArchives = [];
let visibleCount = PAGE_SIZE;
let currentSession = null;
let currentUser = null;
let currentItem = null;
let currentFile = null;
let previewObjectUrl = '';
const openObjectUrls = new Map();
let googleInitialized = false;
let authBusy = false;
let logoutBusy = false;
let currentRoute = 'home';
let lastAuthView = null;

function getRoute() {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (hash === 'kegiatan') return 'alat-pdf';
  return ['arsip', 'alat-pdf', 'template'].includes(hash) ? hash : 'home';
}

// Rute yang memakai login yang sama: Arsip dan Template berbagi sesi,
// status persetujuan, dan layar masuk yang sama persis.
function routeNeedsLogin(route) {
  return route === 'arsip' || route === 'template';
}

function updateAuthHeading() {
  if (currentRoute === 'template') {
    elements.authHeading.textContent = 'Masuk untuk melihat template';
    elements.authIntro.textContent = 'Template hanya ditampilkan setelah akun Anda disetujui oleh admin.';
  } else {
    elements.authHeading.textContent = 'Masuk untuk melihat arsip';
    elements.authIntro.textContent = 'Arsip hanya ditampilkan setelah akun Anda disetujui oleh admin.';
  }
}

function showRoute(route) {
  currentRoute = route;
  const isHome = route === 'home';
  const isArchive = route === 'arsip';
  const isPdfTools = route === 'alat-pdf';
  const isTemplate = route === 'template';
  elements.homeSection.hidden = !isHome;
  elements.pdfSection.hidden = !isPdfTools;
  elements.navHome.setAttribute('aria-current', isHome ? 'page' : 'false');
  elements.navArchive.setAttribute('aria-current', isArchive ? 'page' : 'false');
  elements.navPdfTools.setAttribute('aria-current', isPdfTools ? 'page' : 'false');
  elements.navTemplate.setAttribute('aria-current', isTemplate ? 'page' : 'false');
  updateAuthHeading();
  if (!routeNeedsLogin(route)) {
    elements.authSection.hidden = true;
    elements.archiveSection.hidden = true;
    elements.templateSection.hidden = true;
    elements.userBar.hidden = true;
    return;
  }
  if (currentUser) {
    showArchive();
  } else if (lastAuthView) {
    showAuth(lastAuthView);
  } else {
    showLogin();
  }
}

function navigateTo(route) {
  const hash = route === 'home' ? '#/' : `#/${route}`;
  if (window.location.hash === hash) showRoute(route);
  else window.location.hash = hash;
}

function clean(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function configIsReady() {
  if (!BACKEND_URL || !GOOGLE_CLIENT_ID) return false;
  if (/^(your[_-]|replace|change|placeholder|<)/i.test(BACKEND_URL)) return false;
  if (/^(your[_-]|replace|change|placeholder|<)/i.test(GOOGLE_CLIENT_ID)) return false;
  try {
    return new URL(BACKEND_URL).protocol === 'https:';
  } catch {
    return false;
  }
}

function storageGet(key) {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Sesi tetap berlaku untuk halaman ini bila penyimpanan browser ditolak.
  }
}

function storageRemove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Abaikan: status di memori tetap dibersihkan oleh pemanggil.
  }
}

function parseExpiry(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Terima epoch detik maupun milidetik.
    return value < 100000000000 ? value * 1000 : value;
  }
  const numeric = Number(value);
  if (Number.isFinite(numeric) && clean(value) !== '') {
    return numeric < 100000000000 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(clean(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function readStoredSession() {
  const stored = storageGet(SESSION_STORAGE_KEY);
  if (!stored || !clean(stored.sessionToken)) return null;
  return {
    sessionToken: clean(stored.sessionToken),
    sessionExpiresAt: stored.sessionExpiresAt ?? null,
    email: clean(stored.email),
    name: clean(stored.name)
  };
}

function saveSession(session) {
  currentSession = session;
  storageSet(SESSION_STORAGE_KEY, session);
  storageRemove(ACCESS_STORAGE_KEY);
}

function clearStoredSession() {
  currentSession = null;
  storageRemove(SESSION_STORAGE_KEY);
}

function saveAccessState(status, email, name) {
  // Untuk status belum disetujui hanya email/nama/status yang disimpan.
  // Tidak ada token sesi yang disimpan untuk pending/rejected/revoked.
  storageSet(ACCESS_STORAGE_KEY, { status, email: clean(email), name: clean(name) });
}

function readAccessState() {
  const stored = storageGet(ACCESS_STORAGE_KEY);
  if (!stored || !['pending', 'rejected', 'revoked'].includes(stored.status)) return null;
  return { status: stored.status, email: clean(stored.email), name: clean(stored.name) };
}

class BackendError extends Error {
  constructor(message, code = '') {
    super(message);
    this.name = 'BackendError';
    this.code = code;
  }
}

async function callBackend(action, payload = {}) {
  let response;
  try {
    response = await fetch(BACKEND_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, ...payload }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'follow',
      referrerPolicy: 'no-referrer'
    });
  } catch {
    throw new BackendError('Backend tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.', 'network_error');
  }

  let body;
  try {
    body = JSON.parse(await response.text());
  } catch {
    throw new BackendError('Respons backend tidak dapat dibaca.', 'invalid_response');
  }

  if (!response.ok || !body || body.ok !== true) {
    const code = clean(body?.error?.code);
    const message = clean(body?.error?.message) || `Backend menolak permintaan (HTTP ${response.status}).`;
    throw new BackendError(message, code);
  }
  if (!body.data || typeof body.data !== 'object') {
    throw new BackendError('Respons backend tidak lengkap.', 'invalid_response');
  }
  return body.data;
}

function isAccessError(error) {
  const text = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  return /unauth|session|expired|revoked|not[_ -]?approved|forbidden|access[_ -]?denied|akses.*(ditolak|dicabut|kedaluwarsa)/.test(text);
}

function setAuthBusy(busy) {
  authBusy = busy;
  elements.authSection.setAttribute('aria-busy', String(busy));
  elements.checkAccess.disabled = busy;
  elements.googleButton.hidden = busy || !configIsReady();
}

function showAuth({ status, detail = '', checkLabel = '', error = false }) {
  lastAuthView = { status, detail, checkLabel, error };
  elements.archiveSection.hidden = true;
  elements.templateSection.hidden = true;
  elements.userBar.hidden = true;
  // Tampilan masuk hanya dibuka pada rute berlogin (Arsip/Template); pada
  // Beranda/Alat PDF status tetap disimpan agar tidak hilang saat pindah halaman.
  updateAuthHeading();
  elements.authSection.hidden = !routeNeedsLogin(currentRoute);
  elements.authStatus.textContent = status;
  elements.authStatus.classList.toggle('error', error);
  elements.authDetail.textContent = detail;
  elements.googleButton.hidden = authBusy || !configIsReady();
  elements.checkAccess.hidden = !checkLabel;
  if (checkLabel) elements.checkAccess.textContent = checkLabel;
}

function showArchive() {
  elements.authSection.hidden = true;
  elements.archiveSection.hidden = currentRoute !== 'arsip';
  elements.templateSection.hidden = currentRoute !== 'template';
  elements.userBar.hidden = !routeNeedsLogin(currentRoute);
  elements.refresh.hidden = currentRoute !== 'arsip';
  elements.userName.textContent = currentUser?.name || '';
  elements.userName.hidden = !currentUser?.name;
  elements.userEmail.textContent = currentUser?.email || '';
}

function revokePreviewUrl() {
  if (previewObjectUrl) URL.revokeObjectURL(previewObjectUrl);
  previewObjectUrl = '';
  elements.preview.removeAttribute('src');
  elements.preview.hidden = true;
  elements.previewImage.removeAttribute('src');
  elements.previewImage.hidden = true;
}

function revokeOpenUrls() {
  for (const [url, timer] of openObjectUrls) {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
  }
  openObjectUrls.clear();
}

function clearCurrentFile() {
  revokePreviewUrl();
  currentFile = null;
  elements.fileStatus.textContent = '';
  elements.fileStatus.classList.remove('error');
}

function clearArchiveData() {
  archives = [];
  filteredArchives = [];
  visibleCount = PAGE_SIZE;
  currentItem = null;
  clearCurrentFile();
  revokeOpenUrls();
  if (elements.dialog.open) elements.dialog.close();
  elements.results.replaceChildren();
  elements.resultCount.textContent = '';
  elements.status.textContent = '';
  elements.loadMore.hidden = true;
  elements.total.textContent = '—';
  elements.incoming.textContent = '—';
  elements.outgoing.textContent = '—';
  elements.years.textContent = '—';
}

function showAccessState(status, email, name) {
  clearArchiveData();
  clearStoredSession();
  currentUser = null;
  saveAccessState(status, email, name);

  const account = email ? `Akun ${email}. ` : '';
  if (status === 'pending') {
    showAuth({
      status: 'Akses sudah diminta, tolong konfirmasi ke admin ardizea.',
      detail: `${account}Setelah admin menyetujui, tekan “Cek akses lagi” dan masuk kembali dengan akun yang sama.`,
      checkLabel: 'Cek akses lagi'
    });
  } else if (status === 'rejected') {
    showAuth({
      status: 'Permintaan akses Anda ditolak.',
      detail: `${account}Hubungi admin ardizea bila menurut Anda ini keliru, lalu masuk lagi untuk memeriksa status akses.`,
      checkLabel: 'Masuk lagi untuk cek akses',
      error: true
    });
  } else {
    showAuth({
      status: 'Akses Anda telah dicabut.',
      detail: `${account}Hubungi admin ardizea bila Anda masih memerlukan akses, lalu masuk lagi untuk memeriksa status akses.`,
      checkLabel: 'Masuk lagi untuk cek akses',
      error: true
    });
  }
}

async function handleAuthData(data, fallback = {}) {
  if (!data || typeof data !== 'object') {
    throw new BackendError('Status akses dari backend tidak lengkap.', 'invalid_response');
  }
  const status = clean(data.status).toLowerCase();
  const email = clean(data.email) || clean(fallback.email);
  const name = clean(data.name) || clean(fallback.name);

  if (['pending', 'rejected', 'revoked'].includes(status)) {
    showAccessState(status, email, name);
    return false;
  }
  if (status !== 'approved') {
    throw new BackendError('Status akses dari backend tidak dikenali.', 'invalid_response');
  }

  const sessionToken = clean(data.sessionToken) || clean(fallback.sessionToken);
  if (!sessionToken) {
    throw new BackendError('Backend menyetujui akses tetapi tidak memberikan token sesi.', 'invalid_response');
  }
  currentUser = { email, name };
  saveSession({
    sessionToken,
    sessionExpiresAt: data.sessionExpiresAt ?? fallback.sessionExpiresAt ?? null,
    email,
    name
  });
  showArchive();
  await loadArchives();
  return true;
}

function showLogin(message = 'Masuk dengan akun Google untuk meminta atau memeriksa akses.', detail = '') {
  clearArchiveData();
  currentUser = null;
  showAuth({ status: message, detail });
}

function handleAccessLost(message) {
  clearStoredSession();
  storageRemove(ACCESS_STORAGE_KEY);
  showLogin(message || 'Sesi Anda tidak lagi berlaku. Silakan masuk kembali.');
}

function initializeGoogle() {
  if (!configIsReady() || googleInitialized) return googleInitialized;
  const googleId = window.google?.accounts?.id;
  if (!googleId) return false;

  googleId.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: handleGoogleCredential,
    auto_select: false,
    cancel_on_tap_outside: true
  });
  elements.googleButton.replaceChildren();
  googleId.renderButton(elements.googleButton, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'rectangular',
    logo_alignment: 'left',
    locale: 'id',
    width: Math.max(240, Math.min(320, elements.googleButton.clientWidth || 320))
  });
  googleInitialized = true;
  return true;
}

function promptGoogle() {
  if (!initializeGoogle()) {
    showAuth({
      status: 'Tombol masuk Google gagal dimuat.',
      detail: 'Periksa koneksi internet, muat ulang halaman, lalu coba lagi.',
      checkLabel: 'Cek akses lagi',
      error: true
    });
    return;
  }
  try {
    window.google.accounts.id.prompt((notification) => {
      const unavailable = notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.();
      if (unavailable) {
        elements.authDetail.textContent = 'Gunakan tombol masuk Google di bawah ini untuk memeriksa akses.';
        elements.googleButton.querySelector('div[role="button"], iframe')?.focus?.();
      }
    });
  } catch {
    elements.authDetail.textContent = 'Gunakan tombol masuk Google di bawah ini untuk memeriksa akses.';
  }
}

async function handleGoogleCredential(response) {
  const idToken = clean(response?.credential);
  if (!idToken) {
    showAuth({
      status: 'Masuk dengan Google tidak selesai.',
      detail: 'Silakan coba lagi dengan tombol masuk Google.',
      error: true
    });
    return;
  }
  if (authBusy) return;

  setAuthBusy(true);
  showAuth({ status: 'Memeriksa akses akun Anda…' });
  try {
    const data = await callBackend('login', { idToken });
    await handleAuthData(data);
  } catch (error) {
    console.error(error);
    clearArchiveData();
    showAuth({
      status: 'Akses gagal diperiksa.',
      detail: error.message || 'Silakan coba masuk kembali.',
      checkLabel: 'Cek akses lagi',
      error: true
    });
  } finally {
    setAuthBusy(false);
    if (!elements.authSection.hidden) elements.googleButton.hidden = !configIsReady();
  }
}

async function validateStoredSession(stored) {
  currentSession = stored;
  currentUser = { email: stored.email, name: stored.name };
  setAuthBusy(true);
  showAuth({ status: 'Memeriksa sesi tersimpan…' });
  try {
    const data = await callBackend('session', { sessionToken: stored.sessionToken });
    await handleAuthData(data, stored);
  } catch (error) {
    console.error(error);
    clearArchiveData();
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
    } else {
      // Token dipertahankan untuk percobaan ulang bila gangguan hanya jaringan/backend.
      currentSession = stored;
      showAuth({
        status: 'Sesi tersimpan gagal diperiksa.',
        detail: error.message || 'Periksa koneksi internet lalu coba lagi.',
        checkLabel: 'Coba lagi',
        error: true
      });
    }
  } finally {
    setAuthBusy(false);
    if (!elements.authSection.hidden) elements.googleButton.hidden = !configIsReady();
  }
}

function normalizeCategory(value) {
  const category = clean(value).replace(/^\((.*)\)$/, '$1');
  return category ? category.charAt(0).toUpperCase() + category.slice(1) : 'Lainnya';
}

function monthFromFolder(location) {
  for (const segment of clean(location).split('/')) {
    const words = segment.toLowerCase().replace(/^\d+\s*/, '').split(/[^a-z]+/).filter(Boolean);
    const index = MONTHS.findIndex((month) => words.includes(month.toLowerCase()));
    if (index >= 0) return index + 1;
  }
  return null;
}

function yearFromFolder(location) {
  const match = clean(location).match(/20\d\d/);
  return match ? Number(match[0]) : null;
}

function parseIndonesianDate(value) {
  const text = clean(value);
  const match = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(20\d\d)$/);
  if (match) {
    const month = MONTHS.findIndex((name) => name.toLowerCase() === match[2].toLowerCase());
    if (month >= 0) return new Date(Number(match[3]), month, Number(match[1]));
  }
  const iso = text.match(/^(20\d\d)-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const numeric = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](20\d\d)$/);
  if (numeric) return new Date(Number(numeric[3]), Number(numeric[2]) - 1, Number(numeric[1]));
  return null;
}

function extractFileId(value) {
  const text = clean(value);
  if (!text) return '';
  if (/^[A-Za-z0-9_-]{10,}$/.test(text)) return text;
  const pathMatch = text.match(/\/d\/([A-Za-z0-9_-]+)/);
  if (pathMatch) return pathMatch[1];
  const queryMatch = text.match(/[?&]id=([A-Za-z0-9_-]+)/);
  return queryMatch ? queryMatch[1] : '';
}

function cellValue(row, index) {
  if (Array.isArray(row)) return clean(row[index]);
  if (row && Array.isArray(row.c)) return clean(row.c[index]?.v ?? row.c[index]?.f);
  if (row && typeof row === 'object') {
    const letter = String.fromCharCode(65 + index);
    return clean(row[letter] ?? row[letter.toLowerCase()]);
  }
  return '';
}

function rowToArchive(row) {
  const value = (index) => cellValue(row, index);
  const headerLabels = [value(0), value(1), value(2), value(3), value(10)]
    .map((item) => item.toLowerCase());
  const headerHits = headerLabels.filter((item) => (
    item.includes('no arsip') || item.includes('nomor arsip') ||
    item === 'tanggal arsip' || item === 'judul' || item === 'kategori' ||
    item.includes('link')
  )).length;
  if (headerHits >= 2) return null;

  const archive = {
    noArsip: value(0),
    tanggalArsip: value(1),
    judul: value(2),
    kategori: normalizeCategory(value(3)),
    jenisDokumen: value(4),
    nomorSurat: value(5),
    pengirim: value(6) || 'belum terbaca',
    tujuan: value(7),
    ringkasanIsi: value(8),
    lokasiFisik: value(9),
    fileId: extractFileId(value(10)),
    keterangan: value(14)
  };
  if (!archive.noArsip && !archive.judul && !archive.fileId) return null;

  const date = parseIndonesianDate(archive.tanggalArsip);
  archive.bulan = monthFromFolder(archive.lokasiFisik) || (date ? date.getMonth() + 1 : null);
  archive.tahun = yearFromFolder(archive.lokasiFisik) || (date ? date.getFullYear() : Number(archive.noArsip.split('-')[1]) || null);
  archive.tanggalSort = date ? date.getTime() : 0;
  archive.searchText = [
    archive.noArsip, archive.tanggalArsip, archive.judul, archive.kategori,
    archive.jenisDokumen, archive.nomorSurat, archive.pengirim, archive.tujuan,
    archive.ringkasanIsi, archive.lokasiFisik, value(11), value(12), value(13),
    archive.keterangan
  ].join(' ').toLowerCase();
  return archive;
}

function maybeRotateSession(data) {
  const sessionToken = clean(data?.sessionToken);
  if (!sessionToken || !currentSession) return;
  saveSession({
    ...currentSession,
    sessionToken,
    sessionExpiresAt: data.sessionExpiresAt ?? currentSession.sessionExpiresAt,
    email: clean(data.email) || currentSession.email,
    name: clean(data.name) || currentSession.name
  });
}

async function loadArchives() {
  if (!currentSession?.sessionToken) {
    handleAccessLost();
    return;
  }
  elements.status.classList.remove('error');
  elements.status.textContent = 'Memuat indeks arsip terbaru…';
  elements.refresh.disabled = true;

  try {
    const data = await callBackend('index', { sessionToken: currentSession.sessionToken });
    maybeRotateSession(data);
    if (!Array.isArray(data.rows)) {
      throw new BackendError('Indeks dari backend tidak lengkap.', 'invalid_response');
    }
    archives = data.rows.map(rowToArchive).filter(Boolean);
    buildFilterOptions();
    updateSummary();
    applyFilters();
    const loadedAt = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(new Date());
    elements.status.textContent = archives.length
      ? `${archives.length.toLocaleString('id-ID')} arsip dimuat dari backend privat pada ${loadedAt}.`
      : 'Indeks arsip kosong.';
  } catch (error) {
    console.error(error);
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
      return;
    }
    elements.status.classList.add('error');
    elements.status.textContent = archives.length
      ? 'Indeks terbaru gagal dimuat. Data sebelumnya tetap ditampilkan; periksa koneksi lalu tekan “Muat ulang data”.'
      : 'Indeks arsip gagal dimuat. Periksa koneksi internet, lalu tekan “Muat ulang data”.';
    if (!archives.length) {
      elements.results.replaceChildren();
      elements.resultCount.textContent = '';
      elements.loadMore.hidden = true;
    }
  } finally {
    elements.refresh.disabled = false;
  }
}

function setOptions(select, values, allLabel) {
  const selected = select.value;
  select.replaceChildren(new Option(allLabel, ''));
  for (const value of values) select.append(new Option(String(value), String(value)));
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
}

function buildFilterOptions() {
  const years = [...new Set(archives.map((item) => item.tahun).filter(Boolean))].sort((a, b) => b - a);
  const categories = [...new Set(archives.map((item) => item.kategori).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'id'));
  setOptions(elements.year, years, 'Semua tahun');
  setOptions(elements.category, categories, 'Semua kategori');
  updateMonthOptions();
}

function updateMonthOptions() {
  const selectedYear = Number(elements.year.value) || null;
  const months = [...new Set(archives
    .filter((item) => !selectedYear || item.tahun === selectedYear)
    .map((item) => item.bulan)
    .filter(Boolean))]
    .sort((a, b) => a - b);
  const selected = elements.month.value;
  elements.month.replaceChildren(new Option('Semua bulan', ''));
  for (const month of months) elements.month.append(new Option(MONTHS[month - 1], String(month)));
  if (months.includes(Number(selected))) elements.month.value = selected;
}

function updateSummary() {
  const years = archives.map((item) => item.tahun).filter(Boolean);
  elements.total.textContent = archives.length.toLocaleString('id-ID');
  elements.incoming.textContent = archives.filter((item) => item.kategori === 'Surat Masuk').length.toLocaleString('id-ID');
  elements.outgoing.textContent = archives.filter((item) => item.kategori === 'Surat Keluar').length.toLocaleString('id-ID');
  elements.years.textContent = years.length ? `${Math.min(...years)}–${Math.max(...years)}` : '—';
}

function applyFilters() {
  const words = elements.query.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const year = Number(elements.year.value) || null;
  const month = Number(elements.month.value) || null;
  const category = elements.category.value;

  filteredArchives = archives
    .filter((item) => !year || item.tahun === year)
    .filter((item) => !month || item.bulan === month)
    .filter((item) => !category || item.kategori === category)
    .filter((item) => words.every((word) => item.searchText.includes(word)))
    .sort((a, b) => (b.tahun || 0) - (a.tahun || 0)
      || (b.bulan || 0) - (a.bulan || 0)
      || b.tanggalSort - a.tanggalSort
      || a.noArsip.localeCompare(b.noArsip, 'id'));

  visibleCount = PAGE_SIZE;
  renderResults();
}

function periodLabel(item) {
  if (item.bulan && item.tahun) return `${MONTHS[item.bulan - 1]} ${item.tahun}`;
  if (item.tahun) return String(item.tahun);
  return 'Periode belum diketahui';
}

function createText(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.textContent = text;
  return node;
}

function renderResults() {
  elements.results.replaceChildren();
  elements.resultCount.textContent = `${filteredArchives.length.toLocaleString('id-ID')} dokumen ditemukan`;

  if (!filteredArchives.length) {
    elements.results.append(createText('div', 'empty', archives.length
      ? 'Tidak ada arsip yang cocok. Coba kurangi kata kunci atau reset filter.'
      : 'Belum ada arsip yang dapat ditampilkan.'));
    elements.loadMore.hidden = true;
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const item of filteredArchives.slice(0, visibleCount)) {
    const card = document.createElement('article');
    card.className = 'result-card';

    const top = document.createElement('div');
    top.className = 'result-top';
    const heading = document.createElement('div');
    heading.append(
      createText('div', 'meta', `${item.noArsip || 'Tanpa nomor arsip'} • ${periodLabel(item)}`),
      createText('h3', '', item.judul || 'Dokumen tanpa judul')
    );
    top.append(heading, createText('span', 'badge', item.kategori));
    card.append(top);

    if (item.pengirim) card.append(createText('p', '', `Pengirim: ${item.pengirim}`));
    if (item.nomorSurat) card.append(createText('p', 'meta', `Nomor: ${item.nomorSurat}`));
    if (item.ringkasanIsi && item.ringkasanIsi.toLowerCase() !== 'belum terbaca') {
      card.append(createText('p', '', item.ringkasanIsi));
    }

    const actions = document.createElement('div');
    actions.className = 'result-actions';
    const detailButton = createText('button', 'button primary', 'Lihat detail');
    detailButton.type = 'button';
    detailButton.addEventListener('click', () => showDetail(item));
    actions.append(detailButton);

    if (item.fileId) {
      const downloadButton = createText('button', 'button secondary', 'Download');
      downloadButton.type = 'button';
      downloadButton.setAttribute('aria-label', `Download ${item.judul || item.noArsip || 'dokumen'}`);
      downloadButton.addEventListener('click', () => downloadArchive(item, downloadButton));
      actions.append(downloadButton);
    }
    card.append(actions);
    fragment.append(card);
  }
  elements.results.append(fragment);
  elements.loadMore.hidden = visibleCount >= filteredArchives.length;
}

function addDetailField(label, value) {
  if (!value) return;
  const wrapper = document.createElement('div');
  wrapper.append(createText('dt', '', label), createText('dd', '', value));
  elements.detailFields.append(wrapper);
}

function showDetail(item) {
  currentItem = item;
  clearCurrentFile();
  elements.detailMeta.textContent = `${item.noArsip} • ${item.kategori} • ${periodLabel(item)}`;
  elements.detailTitle.textContent = item.judul || 'Dokumen tanpa judul';
  elements.detailFields.replaceChildren();
  addDetailField('Tanggal arsip', item.tanggalArsip);
  addDetailField('Nomor surat/dokumen', item.nomorSurat);
  addDetailField('Pengirim/asal', item.pengirim);
  addDetailField('Tujuan/penerima', item.tujuan);
  addDetailField('Ringkasan isi', item.ringkasanIsi);
  addDetailField('Jenis dokumen', item.jenisDokumen);
  addDetailField('Lokasi arsip', item.lokasiFisik);
  addDetailField('Keterangan', item.keterangan);

  const hasFile = Boolean(item.fileId);
  elements.previewButton.hidden = !hasFile;
  elements.openButton.hidden = !hasFile;
  elements.downloadButton.hidden = !hasFile;
  if (!hasFile) elements.fileStatus.textContent = 'File dokumen tidak tersedia untuk arsip ini.';
  elements.dialog.showModal();
}

function safeMimeType(value) {
  const mimeType = clean(value).toLowerCase().split(';')[0].trim();
  return /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(mimeType)
    ? mimeType
    : 'application/octet-stream';
}

function safeFileName(value, item) {
  const fallback = clean(item?.judul) || clean(item?.noArsip) || 'dokumen-arsip';
  const name = (clean(value) || fallback).split(/[\\/]/).pop().trim();
  return name && name !== '.' && name !== '..' ? name : 'dokumen-arsip';
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return 'ukuran tidak diketahui';
  if (bytes < 1024) return `${bytes} byte`;
  const units = ['KB', 'MB', 'GB'];
  let size = bytes / 1024;
  let unit = units[0];
  for (let index = 1; index < units.length && size >= 1024; index += 1) {
    size /= 1024;
    unit = units[index];
  }
  return `${size.toLocaleString('id-ID', { maximumFractionDigits: 1 })} ${unit}`;
}

function base64ToBlob(base64, mimeType) {
  const compact = clean(base64).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!compact || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new BackendError('Isi file dari backend tidak valid.', 'invalid_response');
  }
  const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0;
  const estimatedBytes = Math.floor(compact.length * 3 / 4) - padding;
  if (estimatedBytes > MAX_FILE_BYTES) {
    throw new BackendError(`File terlalu besar untuk dimuat melalui browser (${formatBytes(estimatedBytes)}).`, 'file_too_large');
  }

  let binary;
  try {
    binary = window.atob(compact);
  } catch {
    throw new BackendError('Isi file dari backend tidak valid.', 'invalid_response');
  }
  const chunks = [];
  for (let offset = 0; offset < binary.length; offset += 8192) {
    const slice = binary.slice(offset, offset + 8192);
    const bytes = new Uint8Array(slice.length);
    for (let index = 0; index < slice.length; index += 1) {
      bytes[index] = slice.charCodeAt(index);
    }
    chunks.push(bytes);
  }
  return new Blob(chunks, { type: mimeType });
}

async function ensureFileContent(item) {
  if (!item?.fileId) throw new BackendError('File dokumen tidak tersedia untuk arsip ini.', 'missing_file');
  if (!currentSession?.sessionToken) {
    handleAccessLost();
    throw new BackendError('Sesi Anda tidak lagi berlaku. Silakan masuk kembali.', 'session_expired');
  }
  if (currentFile?.fileId === item.fileId) return currentFile;

  const data = await callBackend('fileContent', {
    sessionToken: currentSession.sessionToken,
    fileId: item.fileId
  });
  maybeRotateSession(data);
  const mimeType = safeMimeType(data.mimeType);
  const blob = base64ToBlob(data.base64, mimeType);
  const declaredSize = Number(data.size);
  if (Number.isFinite(declaredSize) && declaredSize >= 0 && declaredSize !== blob.size) {
    throw new BackendError('Ukuran file yang diterima tidak cocok dengan data backend.', 'invalid_response');
  }
  currentFile = {
    fileId: item.fileId,
    name: safeFileName(data.name, item),
    mimeType,
    size: blob.size,
    blob
  };
  return currentFile;
}

function setButtonBusy(button, busy, busyLabel = 'Menyiapkan…') {
  if (!button) return;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    button.textContent = busyLabel;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    button.textContent = button.dataset.originalLabel || button.textContent;
    delete button.dataset.originalLabel;
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

function setFileStatus(message, error = false) {
  elements.fileStatus.textContent = message;
  elements.fileStatus.classList.toggle('error', error);
}

function fileDescription(file) {
  return `${file.name} • ${file.mimeType} • ${formatBytes(file.size)}`;
}

async function previewArchive(item, button) {
  setButtonBusy(button, true);
  setFileStatus('Memuat pratinjau dari backend privat…');
  try {
    const file = await ensureFileContent(item);
    revokePreviewUrl();
    if (PREVIEW_FRAME_TYPES.has(file.mimeType)) {
      previewObjectUrl = URL.createObjectURL(file.blob);
      elements.preview.src = previewObjectUrl;
      elements.preview.hidden = false;
      setFileStatus(fileDescription(file));
    } else if (PREVIEW_IMAGE_TYPES.has(file.mimeType)) {
      previewObjectUrl = URL.createObjectURL(file.blob);
      elements.previewImage.src = previewObjectUrl;
      elements.previewImage.alt = `Pratinjau gambar ${file.name}`;
      elements.previewImage.hidden = false;
      setFileStatus(fileDescription(file));
    } else {
      setFileStatus(`${fileDescription(file)}. Jenis file ini tidak dapat dipratinjau di browser; gunakan Download.`);
    }
  } catch (error) {
    console.error(error);
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
    } else {
      setFileStatus(error.message || 'Pratinjau gagal dimuat.', true);
    }
  } finally {
    setButtonBusy(button, false);
  }
}

async function openArchive(item, button) {
  // Tab dibuka sinkron dari klik agar tidak diblokir sebagai popup.
  const popup = window.open('about:blank', '_blank');
  if (popup) popup.opener = null;
  setButtonBusy(button, true);
  setFileStatus('Memuat dokumen dari backend privat…');
  try {
    const file = await ensureFileContent(item);
    if (!OPENABLE_TYPES.has(file.mimeType)) {
      popup?.close();
      setFileStatus(`${fileDescription(file)}. Jenis file ini tidak dibuka langsung demi keamanan; gunakan Download.`);
      return;
    }
    if (!popup) {
      setFileStatus('Tab baru diblokir browser. Izinkan popup untuk situs ini atau gunakan Pratinjau/Download.', true);
      return;
    }
    const url = URL.createObjectURL(file.blob);
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      openObjectUrls.delete(url);
    }, 60000);
    openObjectUrls.set(url, timer);
    popup.location.href = url;
    setFileStatus(`${fileDescription(file)}. Dokumen dibuka di tab baru.`);
  } catch (error) {
    popup?.close();
    console.error(error);
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
    } else {
      setFileStatus(error.message || 'Dokumen gagal dibuka.', true);
    }
  } finally {
    setButtonBusy(button, false);
  }
}

async function downloadArchive(item, button) {
  const inDialog = currentItem === item && elements.dialog.open;
  setButtonBusy(button, true);
  if (inDialog) setFileStatus('Memuat dokumen dari backend privat…');
  try {
    const file = await ensureFileContent(item);
    const url = URL.createObjectURL(file.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    const message = `Download disiapkan: ${fileDescription(file)}.`;
    if (inDialog) setFileStatus(message);
    else elements.status.textContent = message;
  } catch (error) {
    console.error(error);
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
    } else if (inDialog) {
      setFileStatus(error.message || 'Download gagal disiapkan.', true);
    } else {
      elements.status.classList.add('error');
      elements.status.textContent = error.message || 'Download gagal disiapkan.';
    }
  } finally {
    setButtonBusy(button, false);
  }
}

// Titik sambung unduhan Template (dipakai template.js). File template asli
// nanti disimpan di Drive dan diunduh lewat backend yang memeriksa sesi yang
// sama seperti unduhan Arsip — tidak pernah ditaruh di repo publik ini.
// Catatan: backend ter-deploy saat ini hanya mengizinkan fileContent untuk
// file di folder arsip terdaftar/indeks, jadi sebelum fileId template diisi
// backend perlu endpoint/otorisasi template tersendiri (lihat README).
async function downloadDriveFile(fileId, fallbackName) {
  if (!currentSession?.sessionToken) {
    handleAccessLost();
    throw new BackendError('Sesi Anda tidak lagi berlaku. Silakan masuk kembali.', 'session_expired');
  }
  let data;
  try {
    data = await callBackend('fileContent', {
      sessionToken: currentSession.sessionToken,
      fileId
    });
  } catch (error) {
    if (isAccessError(error)) {
      handleAccessLost('Sesi Anda sudah berakhir atau akses berubah. Silakan masuk kembali.');
    }
    throw error;
  }
  maybeRotateSession(data);
  const mimeType = safeMimeType(data.mimeType);
  const blob = base64ToBlob(data.base64, mimeType);
  const name = safeFileName(data.name, { judul: fallbackName });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { name, size: blob.size };
}
window.PortalDownloadDriveFile = downloadDriveFile;

async function logout() {
  if (logoutBusy) return;
  logoutBusy = true;
  elements.logout.disabled = true;
  elements.refresh.disabled = true;
  const sessionToken = currentSession?.sessionToken;
  try {
    if (sessionToken && configIsReady()) {
      await callBackend('logout', { sessionToken });
    }
  } catch (error) {
    // Keluar lokal tetap dilakukan walaupun backend tidak terjangkau.
    console.error(error);
  } finally {
    clearStoredSession();
    storageRemove(ACCESS_STORAGE_KEY);
    clearArchiveData();
    currentUser = null;
    try {
      window.google?.accounts?.id?.disableAutoSelect?.();
    } catch {
      // GIS mungkin belum termuat; sesi lokal sudah dibersihkan.
    }
    navigateTo(currentRoute === 'template' ? 'template' : 'arsip');
    showAuth({
      status: 'Anda sudah keluar.',
      detail: 'Masuk kembali dengan akun Google yang disetujui untuk melanjutkan.'
    });
    initializeGoogle();
    elements.googleButton.hidden = !configIsReady();
    elements.logout.disabled = false;
    elements.refresh.disabled = false;
    logoutBusy = false;
    elements.authHeading.focus();
  }
}

let searchTimer;
elements.query.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(applyFilters, 180);
});
elements.year.addEventListener('change', () => {
  updateMonthOptions();
  applyFilters();
});
elements.month.addEventListener('change', applyFilters);
elements.category.addEventListener('change', applyFilters);
elements.reset.addEventListener('click', () => {
  elements.query.value = '';
  elements.year.value = '';
  elements.category.value = '';
  updateMonthOptions();
  elements.month.value = '';
  applyFilters();
  elements.query.focus();
});
elements.refresh.addEventListener('click', loadArchives);
elements.logout.addEventListener('click', logout);
elements.checkAccess.addEventListener('click', () => {
  const stored = readStoredSession();
  if (stored) validateStoredSession(stored);
  else promptGoogle();
});
elements.loadMore.addEventListener('click', () => {
  visibleCount += PAGE_SIZE;
  renderResults();
});
elements.previewButton.addEventListener('click', () => {
  if (currentItem) previewArchive(currentItem, elements.previewButton);
});
elements.openButton.addEventListener('click', () => {
  if (currentItem) openArchive(currentItem, elements.openButton);
});
elements.downloadButton.addEventListener('click', () => {
  if (currentItem) downloadArchive(currentItem, elements.downloadButton);
});
elements.closeDialog.addEventListener('click', () => elements.dialog.close());
elements.dialog.addEventListener('close', () => {
  currentItem = null;
  clearCurrentFile();
});
document.querySelector('#filterForm').addEventListener('submit', (event) => event.preventDefault());
window.addEventListener('hashchange', () => showRoute(getRoute()));

function initialize() {
  showRoute(getRoute());
  if (!configIsReady()) {
    clearArchiveData();
    showAuth({
      status: 'Aplikasi belum selesai diatur.',
      detail: 'Konfigurasi BACKEND_URL dan GOOGLE_CLIENT_ID di config.js masih kosong atau tidak valid. Data arsip tidak dimuat.',
      error: true
    });
    elements.googleButton.hidden = true;
    elements.checkAccess.hidden = true;
    return;
  }

  initializeGoogle();
  const storedSession = readStoredSession();
  if (storedSession) {
    const expiresAt = parseExpiry(storedSession.sessionExpiresAt);
    if (expiresAt !== null && expiresAt <= Date.now()) {
      clearStoredSession();
      showLogin(
        'Sesi Anda sudah berakhir. Silakan masuk kembali.',
        storedSession.email ? `Sesi terakhir untuk ${storedSession.email}.` : ''
      );
      if (!googleInitialized) promptGoogle();
      return;
    }
    validateStoredSession(storedSession);
    return;
  }

  const accessState = readAccessState();
  if (accessState) {
    showAccessState(accessState.status, accessState.email, accessState.name);
  } else {
    showLogin();
  }
  if (!googleInitialized) {
    elements.authDetail.textContent = `${elements.authDetail.textContent} Tombol masuk Google gagal dimuat; periksa koneksi internet lalu muat ulang halaman.`.trim();
  }
}

initialize();
