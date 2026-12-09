'use strict';

const SPREADSHEET_ID = '1Bf3K8sDGyXoXC2vsY9mCJM-gz7w3hinRBdVEyOA6NMg';
const SHEET_NAME = 'Indeks Arsip';
const PAGE_SIZE = 50;
const MONTHS = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const elements = {
  query: document.querySelector('#query'),
  year: document.querySelector('#yearFilter'),
  month: document.querySelector('#monthFilter'),
  category: document.querySelector('#categoryFilter'),
  reset: document.querySelector('#resetButton'),
  refresh: document.querySelector('#refreshButton'),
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
  openLink: document.querySelector('#openDocumentLink'),
  downloadLink: document.querySelector('#downloadDocumentLink'),
  preview: document.querySelector('#previewFrame'),
  closeDialog: document.querySelector('#closeDialogButton')
};

let archives = [];
let filteredArchives = [];
let visibleCount = PAGE_SIZE;

function clean(value) {
  return String(value ?? '').trim();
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
  const iso = text.match(/^(20\d\d)-(\d{1,2})-(\d{1,2})$/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  return null;
}

function driveFileId(link) {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return '';
    const match = url.pathname.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

function rowToArchive(row) {
  const cells = row.c || [];
  const value = (index) => clean(cells[index]?.v);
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
    linkDrive: value(10),
    keterangan: value(14)
  };
  if (!archive.noArsip && !archive.judul && !archive.linkDrive) return null;

  const date = parseIndonesianDate(archive.tanggalArsip);
  archive.bulan = monthFromFolder(archive.lokasiFisik) || (date ? date.getMonth() + 1 : null);
  archive.tahun = yearFromFolder(archive.lokasiFisik) || (date ? date.getFullYear() : Number(archive.noArsip.split('-')[1]) || null);
  archive.tanggalSort = date ? date.getTime() : 0;
  archive.fileId = driveFileId(archive.linkDrive);
  archive.searchText = [
    archive.noArsip, archive.tanggalArsip, archive.judul, archive.kategori,
    archive.jenisDokumen, archive.nomorSurat, archive.pengirim, archive.tujuan,
    archive.ringkasanIsi, archive.lokasiFisik, archive.keterangan
  ].join(' ').toLowerCase();
  return archive;
}

async function loadArchives() {
  elements.status.classList.remove('error');
  elements.status.textContent = 'Memuat indeks arsip terbaru…';
  elements.refresh.disabled = true;

  const params = new URLSearchParams({
    tqx: 'out:json',
    sheet: SHEET_NAME,
    range: 'A4:O',
    _: String(Date.now())
  });

  try {
    const response = await fetch(`https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/gviz/tq?${params}`, {
      cache: 'no-store'
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    const match = text.match(/setResponse\((.*)\);?\s*$/s);
    if (!match) throw new Error('Format indeks tidak dikenali');
    const payload = JSON.parse(match[1]);
    const rows = payload.table?.rows || [];
    archives = rows.slice(1).map(rowToArchive).filter(Boolean);
    if (!archives.length) throw new Error('Indeks arsip kosong');

    buildFilterOptions();
    updateSummary();
    applyFilters();
    const loadedAt = new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'medium', timeStyle: 'short'
    }).format(new Date());
    elements.status.textContent = `${archives.length.toLocaleString('id-ID')} arsip dimuat langsung dari Google Sheets pada ${loadedAt}.`;
  } catch (error) {
    console.error(error);
    elements.status.classList.add('error');
    elements.status.textContent = 'Indeks arsip gagal dimuat. Periksa koneksi internet, lalu tekan “Muat ulang data”.';
    elements.results.replaceChildren();
    elements.resultCount.textContent = '';
    elements.loadMore.hidden = true;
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
    elements.results.append(createText('div', 'empty', 'Tidak ada arsip yang cocok. Coba kurangi kata kunci atau reset filter.'));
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
      const download = createText('a', 'button secondary', 'Download');
      download.href = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(item.fileId)}`;
      download.target = '_blank';
      download.rel = 'noopener noreferrer';
      actions.append(download);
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
  elements.detailMeta.textContent = `${item.noArsip} • ${item.kategori} • ${periodLabel(item)}`;
  elements.detailTitle.textContent = item.judul || 'Dokumen tanpa judul';
  elements.detailFields.replaceChildren();
  addDetailField('Tanggal arsip', item.tanggalArsip);
  addDetailField('Nomor surat/dokumen', item.nomorSurat);
  addDetailField('Pengirim/asal', item.pengirim);
  addDetailField('Tujuan/penerima', item.tujuan);
  addDetailField('Ringkasan isi', item.ringkasanIsi);
  addDetailField('Jenis dokumen', item.jenisDokumen);
  addDetailField('Lokasi Drive', item.lokasiFisik);
  addDetailField('Keterangan', item.keterangan);

  if (item.fileId) {
    elements.openLink.href = `https://drive.google.com/file/d/${encodeURIComponent(item.fileId)}/view`;
    elements.downloadLink.href = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(item.fileId)}`;
    elements.preview.src = `https://drive.google.com/file/d/${encodeURIComponent(item.fileId)}/preview`;
    elements.openLink.hidden = false;
    elements.downloadLink.hidden = false;
    elements.preview.hidden = false;
  } else {
    elements.openLink.hidden = true;
    elements.downloadLink.hidden = true;
    elements.preview.hidden = true;
    elements.preview.removeAttribute('src');
  }
  elements.dialog.showModal();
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
elements.loadMore.addEventListener('click', () => {
  visibleCount += PAGE_SIZE;
  renderResults();
});
elements.closeDialog.addEventListener('click', () => elements.dialog.close());
elements.dialog.addEventListener('close', () => elements.preview.removeAttribute('src'));
document.querySelector('#filterForm').addEventListener('submit', (event) => event.preventDefault());

loadArchives();
