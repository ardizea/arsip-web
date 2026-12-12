'use strict';

/* Alat PDF: semua proses berjalan lokal di browser pengguna.
   File tidak pernah diunggah ke server mana pun. Library pdf-lib,
   PDF.js, dan qrcode-generator ditanam di folder vendor/ dan dimuat
   hanya saat alat dibuka. Isi QR Code juga tidak dikirim ke mana pun. */

const PDF_TOOLS = [
  { id: 'gabung', title: 'Gabung PDF', desc: 'Beberapa file PDF menjadi satu.' },
  { id: 'pisah', title: 'Pisah / ambil halaman', desc: 'Ambil halaman tertentu dari PDF.' },
  { id: 'halaman', title: 'Hapus & urutkan halaman', desc: 'Lihat thumbnail, hapus, atur urutan.' },
  { id: 'putar', title: 'Putar halaman', desc: '90°, 180°, atau 270°.' },
  { id: 'gambar-pdf', title: 'Gambar jadi PDF', desc: 'JPG/PNG menjadi satu PDF.' },
  { id: 'pdf-gambar', title: 'PDF jadi gambar', desc: 'Setiap halaman menjadi JPG/PNG.' },
  { id: 'nomor', title: 'Nomor halaman', desc: 'Tambahkan nomor di tiap halaman.' },
  { id: 'watermark', title: 'Watermark teks', desc: 'Teks miring transparan di tiap halaman.' },
  { id: 'kompres', title: 'Kompres PDF', desc: 'Perkecil ukuran file PDF.' },
  { id: 'qr', title: 'Pembuat QR Code', desc: 'Link atau teks menjadi QR Code untuk dipindai.' }
];

const LARGE_FILE_BYTES = 25 * 1024 * 1024;
let vendorPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Gagal memuat komponen alat PDF. Periksa koneksi lalu coba lagi.'));
    document.head.appendChild(script);
  });
}

function loadVendor() {
  if (!vendorPromise) {
    vendorPromise = (async () => {
      if (!window.PDFLib) await loadScript('vendor/pdf-lib.min.js');
      if (!window.pdfjsLib) await loadScript('vendor/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    })();
    vendorPromise.catch(() => { vendorPromise = null; });
  }
  return vendorPromise;
}

let qrVendorPromise = null;

function loadQrVendor() {
  if (!qrVendorPromise) {
    qrVendorPromise = (async () => {
      if (!window.qrcode) await loadScript('vendor/qrcode.js');
      if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) {
        window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8'];
      }
    })();
    qrVendorPromise.catch(() => { qrVendorPromise = null; });
  }
  return qrVendorPromise;
}

/* Membuat matriks QR dari teks, 100% lokal di browser. */
async function buildQrMatrix(text) {
  await loadQrVendor();
  const qr = window.qrcode(0, 'M'); // 0 = ukuran (versi) dipilih otomatis
  qr.addData(text, 'Byte');
  try {
    qr.make();
  } catch (error) {
    throw new Error('Teks terlalu panjang untuk QR Code. Persingkat teks/link-nya lalu coba lagi.');
  }
  return qr;
}

/* Menggambar QR ke canvas persegi sizePx, hitam di atas putih,
   dengan zona tenang (margin) 4 modul sesuai standar QR. */
async function buildQrCanvas(text, sizePx) {
  const qr = await buildQrMatrix(text);
  const count = qr.getModuleCount();
  const margin = 4;
  const cell = sizePx / (count + margin * 2);
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, sizePx, sizePx);
  context.fillStyle = '#000000';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) {
        context.fillRect((col + margin) * cell, (row + margin) * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }
  return canvas;
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1).replace('.', ',') + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB';
}

function baseName(name) {
  return String(name || 'dokumen').replace(/\.[^.]+$/, '') || 'dokumen';
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function downloadPdf(bytes, filename) {
  downloadBlob(new Blob([bytes], { type: 'application/pdf' }), filename);
}

function friendlyError(error) {
  const message = String((error && error.message) || error || '');
  if (/encrypt|password/i.test(message) || (error && error.name === 'PasswordException')) {
    return 'PDF ini terenkripsi/berpassword sehingga tidak bisa diproses. Buka dulu kuncinya (simpan ulang tanpa password), lalu coba lagi.';
  }
  if (/invalid|corrupt|parse|header|xref|trailer/i.test(message)) {
    return 'File ini tidak terbaca sebagai PDF yang valid. Pastikan file tidak rusak.';
  }
  return message || 'Terjadi kesalahan saat memproses file.';
}

async function readFileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

async function loadPdfDocument(bytes) {
  await loadVendor();
  try {
    return await window.PDFLib.PDFDocument.load(bytes);
  } catch (error) {
    throw new Error(friendlyError(error));
  }
}

async function openPdfJs(bytes) {
  await loadVendor();
  try {
    return await window.pdfjsLib.getDocument({ data: bytes.slice() }).promise;
  } catch (error) {
    throw new Error(friendlyError(error));
  }
}

/* Mengurai rentang halaman seperti "1-3, 5, 8-10" menjadi daftar indeks 0-based. */
function parsePageRanges(text, pageCount) {
  const result = [];
  const parts = String(text || '').split(',');
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const match = part.match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw new Error('Format halaman tidak dikenal: "' + part + '". Contoh yang benar: 1-3, 5, 8-10.');
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start || end > pageCount) {
      throw new Error('Halaman ' + part + ' di luar jangkauan. Dokumen ini punya ' + pageCount + ' halaman.');
    }
    for (let page = start; page <= end; page += 1) result.push(page - 1);
  }
  if (!result.length) throw new Error('Isi dulu halaman yang diinginkan, misalnya 1-3, 5.');
  return result;
}

/* ---------- Fungsi inti (mengembalikan Uint8Array PDF / daftar gambar) ---------- */

async function mergePdfs(fileBytesList) {
  await loadVendor();
  const { PDFDocument } = window.PDFLib;
  const out = await PDFDocument.create();
  for (const bytes of fileBytesList) {
    const doc = await loadPdfDocument(bytes);
    const pages = await out.copyPages(doc, doc.getPageIndices());
    pages.forEach((page) => out.addPage(page));
  }
  return out.save();
}

async function extractPages(bytes, pageIndices) {
  await loadVendor();
  const { PDFDocument } = window.PDFLib;
  const doc = await loadPdfDocument(bytes);
  const out = await PDFDocument.create();
  const pages = await out.copyPages(doc, pageIndices);
  pages.forEach((page) => out.addPage(page));
  return out.save();
}

async function rotatePages(bytes, angle, pageIndices) {
  await loadVendor();
  const { degrees } = window.PDFLib;
  const doc = await loadPdfDocument(bytes);
  const targets = pageIndices || doc.getPageIndices();
  targets.forEach((index) => {
    const page = doc.getPage(index);
    const current = page.getRotation().angle || 0;
    page.setRotation(degrees(((current + angle) % 360 + 360) % 360));
  });
  return doc.save();
}

async function imagesToPdf(imageList, pageMode) {
  await loadVendor();
  const { PDFDocument } = window.PDFLib;
  const out = await PDFDocument.create();
  for (const image of imageList) {
    const embedded = image.type === 'image/png'
      ? await out.embedPng(image.bytes)
      : await out.embedJpg(image.bytes);
    if (pageMode === 'gambar') {
      const page = out.addPage([embedded.width, embedded.height]);
      page.drawImage(embedded, { x: 0, y: 0, width: embedded.width, height: embedded.height });
    } else {
      const pageWidth = 595.28; // A4
      const pageHeight = 841.89;
      const margin = 36;
      const scale = Math.min((pageWidth - margin * 2) / embedded.width, (pageHeight - margin * 2) / embedded.height);
      const width = embedded.width * scale;
      const height = embedded.height * scale;
      const page = out.addPage([pageWidth, pageHeight]);
      page.drawImage(embedded, { x: (pageWidth - width) / 2, y: (pageHeight - height) / 2, width, height });
    }
  }
  return out.save();
}

async function renderPageToCanvas(pdfJsDoc, pageNumber, scale) {
  const page = await pdfJsDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return { canvas, page };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Gagal membuat gambar.'))), type, quality);
  });
}

async function pdfToImages(bytes, format, scale, onProgress) {
  const doc = await openPdfJs(bytes);
  const type = format === 'png' ? 'image/png' : 'image/jpeg';
  const results = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const { canvas } = await renderPageToCanvas(doc, pageNumber, scale);
    results.push({ page: pageNumber, blob: await canvasToBlob(canvas, type, 0.92) });
    if (onProgress) onProgress(pageNumber, doc.numPages);
  }
  return results;
}

async function addPageNumbers(bytes, options) {
  await loadVendor();
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const doc = await PDFDocument.load(bytes).catch((e) => { throw new Error(friendlyError(e)); });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const total = doc.getPageCount();
  doc.getPages().forEach((page, index) => {
    const number = options.startAt + index;
    const text = options.format
      .replace('{n}', String(number))
      .replace('{total}', String(options.startAt + total - 1));
    const size = 11;
    const textWidth = font.widthOfTextAtSize(text, size);
    const { width, height } = page.getSize();
    let x = (width - textWidth) / 2;
    if (options.position.endsWith('kanan')) x = width - textWidth - 36;
    if (options.position.endsWith('kiri')) x = 36;
    const y = options.position.startsWith('atas') ? height - 30 : 24;
    page.drawText(text, { x, y, size, font, color: rgb(0.25, 0.25, 0.25) });
  });
  return doc.save();
}

async function addWatermark(bytes, options) {
  await loadVendor();
  const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
  const doc = await PDFDocument.load(bytes).catch((e) => { throw new Error(friendlyError(e)); });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const color = options.color === 'merah' ? rgb(0.75, 0.12, 0.12) : rgb(0.45, 0.45, 0.45);
  doc.getPages().forEach((page) => {
    const { width, height } = page.getSize();
    const size = options.size;
    const textWidth = font.widthOfTextAtSize(options.text, size);
    page.drawText(options.text, {
      x: (width - textWidth / Math.SQRT2) / 2,
      y: height / 2 - size / 3,
      size,
      font,
      color,
      opacity: options.opacity,
      rotate: degrees(45)
    });
  });
  return doc.save();
}

async function compressPdf(bytes, dpi, quality, onProgress) {
  await loadVendor();
  const { PDFDocument } = window.PDFLib;
  const source = await openPdfJs(bytes);
  const out = await PDFDocument.create();
  const scale = dpi / 72;
  for (let pageNumber = 1; pageNumber <= source.numPages; pageNumber += 1) {
    const { canvas, page } = await renderPageToCanvas(source, pageNumber, scale);
    const viewport = page.getViewport({ scale: 1 });
    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    const embedded = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const newPage = out.addPage([viewport.width, viewport.height]);
    newPage.drawImage(embedded, { x: 0, y: 0, width: viewport.width, height: viewport.height });
    if (onProgress) onProgress(pageNumber, source.numPages);
  }
  return out.save();
}

/* ---------- Antarmuka ---------- */

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function field(labelText, control) {
  const wrap = el('div', 'field');
  const label = el('label', '', labelText);
  if (control.id) label.htmlFor = control.id;
  wrap.append(label, control);
  return wrap;
}

function fileInput(id, accept, multiple) {
  const input = el('input');
  input.type = 'file';
  input.id = id;
  input.accept = accept;
  if (multiple) input.multiple = true;
  return input;
}

function selectInput(id, options) {
  const select = el('select');
  select.id = id;
  options.forEach(([value, label]) => {
    const option = el('option', '', label);
    option.value = value;
    select.appendChild(option);
  });
  return select;
}

function textInput(id, placeholder, value) {
  const input = el('input');
  input.type = 'text';
  input.id = id;
  input.placeholder = placeholder || '';
  if (value !== undefined) input.value = value;
  return input;
}

function warnLargeFiles(files, status) {
  const large = files.filter((file) => file.size > LARGE_FILE_BYTES);
  if (large.length) {
    status.textContent = 'Peringatan: file di atas 25 MB (' + large.map((f) => f.name).join(', ') +
      ') bisa berat/lambat diproses di HP. Tetap bisa dicoba; bila gagal, gunakan laptop.';
    status.className = 'status error';
    return true;
  }
  return false;
}

async function runTask(button, status, task) {
  button.disabled = true;
  const original = button.textContent;
  button.textContent = 'Memproses…';
  status.className = 'status';
  status.textContent = 'Memproses di perangkat Anda…';
  try {
    const message = await task((done, total) => {
      status.textContent = 'Memproses halaman ' + done + ' dari ' + total + '…';
    });
    status.className = 'status';
    status.textContent = message || 'Selesai. Hasil sudah diunduh.';
  } catch (error) {
    status.className = 'status error';
    status.textContent = friendlyError(error);
  } finally {
    button.disabled = false;
    button.textContent = original;
  }
}

function requireFiles(input, label) {
  const files = Array.from(input.files || []);
  if (!files.length) throw new Error('Pilih dulu ' + label + '.');
  return files;
}

function movableList(items, renderLabel, onChange) {
  const list = el('ol', 'pdf-file-list');
  function draw() {
    list.textContent = '';
    items.forEach((item, index) => {
      const row = el('li', 'pdf-file-row');
      row.appendChild(el('span', 'pdf-file-name', renderLabel(item, index)));
      const actions = el('span', 'pdf-file-actions');
      const up = el('button', 'button ghost small', '↑');
      up.type = 'button'; up.title = 'Naikkan urutan'; up.disabled = index === 0;
      up.addEventListener('click', () => { [items[index - 1], items[index]] = [items[index], items[index - 1]]; draw(); onChange(); });
      const down = el('button', 'button ghost small', '↓');
      down.type = 'button'; down.title = 'Turunkan urutan'; down.disabled = index === items.length - 1;
      down.addEventListener('click', () => { [items[index + 1], items[index]] = [items[index], items[index + 1]]; draw(); onChange(); });
      const remove = el('button', 'button ghost small', '✕');
      remove.type = 'button'; remove.title = 'Hapus dari daftar';
      remove.addEventListener('click', () => { items.splice(index, 1); draw(); onChange(); });
      actions.append(up, down, remove);
      row.appendChild(actions);
      list.appendChild(row);
    });
  }
  draw();
  return { list, draw };
}

const toolBuilders = {
  gabung(ws) {
    const input = fileInput('pdfMergeFiles', 'application/pdf,.pdf', true);
    const status = el('p', 'status');
    const holder = el('div');
    const files = [];
    const list = movableList(files, (f) => f.name + ' (' + formatBytes(f.size) + ')', () => {});
    input.addEventListener('change', () => {
      files.push(...Array.from(input.files || []));
      input.value = '';
      list.draw();
      warnLargeFiles(files, status);
    });
    const button = el('button', 'button primary', 'Gabungkan & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      if (files.length < 2) throw new Error('Pilih minimal 2 file PDF untuk digabung.');
      const bytesList = [];
      for (const file of files) bytesList.push(await readFileBytes(file));
      const result = await mergePdfs(bytesList);
      downloadPdf(result, 'gabungan.pdf');
      return 'Selesai. ' + files.length + ' file digabung menjadi gabungan.pdf (' + formatBytes(result.length) + ').';
    }));
    holder.append(field('Pilih file PDF (bisa beberapa, urutan bisa diatur dengan tombol ↑ ↓)', input), list.list, button, status);
    return holder;
  },

  pisah(ws) {
    const input = fileInput('pdfSplitFile', 'application/pdf,.pdf', false);
    const range = textInput('pdfSplitRange', 'Contoh: 1-3, 5, 8-10');
    const mode = selectInput('pdfSplitMode', [
      ['satu', 'Satu PDF berisi halaman pilihan'],
      ['per-halaman', 'PDF terpisah untuk tiap halaman']
    ]);
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Ambil halaman & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const bytes = await readFileBytes(file);
      const doc = await loadPdfDocument(bytes);
      const indices = parsePageRanges(range.value, doc.getPageCount());
      if (mode.value === 'satu') {
        const result = await extractPages(bytes, indices);
        const name = baseName(file.name) + '-halaman-pilihan.pdf';
        downloadPdf(result, name);
        return 'Selesai. ' + indices.length + ' halaman disimpan sebagai ' + name + '.';
      }
      for (const index of indices) {
        const result = await extractPages(bytes, [index]);
        downloadPdf(result, baseName(file.name) + '-halaman-' + (index + 1) + '.pdf');
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      return 'Selesai. ' + indices.length + ' file halaman diunduh satu per satu. Bila browser meminta izin unduh banyak file, izinkan.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Halaman yang diambil', range), field('Hasil', mode), button, status);
    return holder;
  },

  halaman(ws) {
    const input = fileInput('pdfPagesFile', 'application/pdf,.pdf', false);
    const status = el('p', 'status');
    const grid = el('div', 'pdf-thumb-grid');
    const button = el('button', 'button primary', 'Simpan PDF baru & unduh');
    button.type = 'button';
    button.disabled = true;
    let sourceFile = null;
    let order = []; // indeks halaman asli, urutan tampil; yang dihapus dibuang dari daftar
    async function drawThumbs(bytes) {
      grid.textContent = '';
      const doc = await openPdfJs(bytes);
      order = Array.from({ length: doc.numPages }, (_, i) => i);
      const thumbs = new Map();
      for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
        const { canvas } = await renderPageToCanvas(doc, pageNumber, 0.35);
        thumbs.set(pageNumber - 1, canvas.toDataURL('image/jpeg', 0.8));
        status.textContent = 'Membuat thumbnail halaman ' + pageNumber + ' dari ' + doc.numPages + '…';
      }
      function draw() {
        grid.textContent = '';
        order.forEach((pageIndex, position) => {
          const card = el('figure', 'pdf-thumb');
          const img = el('img');
          img.src = thumbs.get(pageIndex);
          img.alt = 'Halaman ' + (pageIndex + 1);
          const caption = el('figcaption', '', 'Halaman ' + (pageIndex + 1));
          const actions = el('div', 'pdf-file-actions');
          const left = el('button', 'button ghost small', '←');
          left.type = 'button'; left.title = 'Geser ke kiri'; left.disabled = position === 0;
          left.addEventListener('click', () => { [order[position - 1], order[position]] = [order[position], order[position - 1]]; draw(); });
          const right = el('button', 'button ghost small', '→');
          right.type = 'button'; right.title = 'Geser ke kanan'; right.disabled = position === order.length - 1;
          right.addEventListener('click', () => { [order[position + 1], order[position]] = [order[position], order[position + 1]]; draw(); });
          const remove = el('button', 'button ghost small', 'Hapus');
          remove.type = 'button';
          remove.addEventListener('click', () => { order.splice(position, 1); draw(); });
          actions.append(left, right, remove);
          card.append(img, caption, actions);
          grid.appendChild(card);
        });
        button.disabled = order.length === 0;
        status.className = 'status';
        status.textContent = order.length + ' halaman akan disimpan. Atur urutan dengan tombol ← →, atau hapus halaman yang tidak perlu.';
      }
      draw();
    }
    input.addEventListener('change', async () => {
      const [file] = Array.from(input.files || []);
      if (!file) return;
      sourceFile = file;
      warnLargeFiles([file], status);
      status.className = 'status';
      status.textContent = 'Memuat halaman…';
      try {
        await drawThumbs(await readFileBytes(file));
      } catch (error) {
        status.className = 'status error';
        status.textContent = friendlyError(error);
      }
    });
    button.addEventListener('click', () => runTask(button, status, async () => {
      if (!sourceFile || !order.length) throw new Error('Pilih file PDF dan sisakan minimal 1 halaman.');
      const result = await extractPages(await readFileBytes(sourceFile), order.slice());
      const name = baseName(sourceFile.name) + '-diatur.pdf';
      downloadPdf(result, name);
      return 'Selesai. PDF baru berisi ' + order.length + ' halaman disimpan sebagai ' + name + '.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), grid, button, status);
    return holder;
  },

  putar(ws) {
    const input = fileInput('pdfRotateFile', 'application/pdf,.pdf', false);
    const angle = selectInput('pdfRotateAngle', [['90', '90° searah jarum jam'], ['180', '180°'], ['270', '270° (90° berlawanan jarum jam)']]);
    const range = textInput('pdfRotateRange', 'Kosongkan untuk semua halaman. Contoh: 1, 3-5');
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Putar & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const bytes = await readFileBytes(file);
      let indices = null;
      if (range.value.trim()) {
        const doc = await loadPdfDocument(bytes);
        indices = parsePageRanges(range.value, doc.getPageCount());
      }
      const result = await rotatePages(bytes, Number(angle.value), indices);
      const name = baseName(file.name) + '-diputar.pdf';
      downloadPdf(result, name);
      return 'Selesai. Hasil disimpan sebagai ' + name + '.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Sudut putar', angle), field('Halaman tertentu (opsional)', range), button, status);
    return holder;
  },

  'gambar-pdf'(ws) {
    const input = fileInput('pdfImagesFiles', 'image/jpeg,image/png,.jpg,.jpeg,.png', true);
    const mode = selectInput('pdfImagesMode', [
      ['a4', 'Halaman A4, gambar di tengah'],
      ['gambar', 'Ukuran halaman mengikuti gambar']
    ]);
    const status = el('p', 'status');
    const files = [];
    const list = movableList(files, (f) => f.name + ' (' + formatBytes(f.size) + ')', () => {});
    input.addEventListener('change', () => {
      files.push(...Array.from(input.files || []));
      input.value = '';
      list.draw();
    });
    const button = el('button', 'button primary', 'Buat PDF & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      if (!files.length) throw new Error('Pilih minimal 1 gambar JPG/PNG.');
      const images = [];
      for (const file of files) {
        const type = file.type === 'image/png' || /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
        images.push({ type, bytes: await readFileBytes(file) });
      }
      const result = await imagesToPdf(images, mode.value);
      downloadPdf(result, 'gambar.pdf');
      return 'Selesai. ' + files.length + ' gambar menjadi gambar.pdf (' + formatBytes(result.length) + ').';
    }));
    const holder = el('div');
    holder.append(field('Pilih gambar JPG/PNG (bisa beberapa, urutan bisa diatur)', input), list.list, field('Ukuran halaman', mode), button, status);
    return holder;
  },

  'pdf-gambar'(ws) {
    const input = fileInput('pdfToImageFile', 'application/pdf,.pdf', false);
    const format = selectInput('pdfToImageFormat', [['jpg', 'JPG'], ['png', 'PNG']]);
    const scale = selectInput('pdfToImageScale', [['1', 'Biasa (72 dpi)'], ['1.5', 'Sedang (108 dpi)'], ['2', 'Tajam (144 dpi)'], ['3', 'Sangat tajam (216 dpi)']]);
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Ubah & unduh gambar');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async (progress) => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const images = await pdfToImages(await readFileBytes(file), format.value, Number(scale.value), progress);
      for (const image of images) {
        downloadBlob(image.blob, baseName(file.name) + '-halaman-' + image.page + '.' + format.value);
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
      return 'Selesai. ' + images.length + ' gambar diunduh satu per satu. Bila browser meminta izin unduh banyak file, izinkan.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Format gambar', format), field('Ketajaman', scale), button, status);
    return holder;
  },

  nomor(ws) {
    const input = fileInput('pdfNumberFile', 'application/pdf,.pdf', false);
    const position = selectInput('pdfNumberPosition', [
      ['bawah-tengah', 'Bawah tengah'], ['bawah-kanan', 'Bawah kanan'], ['bawah-kiri', 'Bawah kiri'],
      ['atas-tengah', 'Atas tengah'], ['atas-kanan', 'Atas kanan'], ['atas-kiri', 'Atas kiri']
    ]);
    const format = selectInput('pdfNumberFormat', [
      ['{n}', '1, 2, 3, …'], ['Halaman {n}', 'Halaman 1, Halaman 2, …'], ['{n} dari {total}', '1 dari 10, 2 dari 10, …']
    ]);
    const startAt = textInput('pdfNumberStart', '1', '1');
    startAt.type = 'number'; startAt.min = '1';
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Tambah nomor & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const start = Math.max(1, Number(startAt.value) || 1);
      const result = await addPageNumbers(await readFileBytes(file), { position: position.value, format: format.value, startAt: start });
      const name = baseName(file.name) + '-bernomor.pdf';
      downloadPdf(result, name);
      return 'Selesai. Hasil disimpan sebagai ' + name + '.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Posisi nomor', position), field('Format nomor', format), field('Mulai dari nomor', startAt), button, status);
    return holder;
  },

  watermark(ws) {
    const input = fileInput('pdfWatermarkFile', 'application/pdf,.pdf', false);
    const text = textInput('pdfWatermarkText', 'Contoh: DRAFT / SALINAN / RAHASIA');
    const opacity = el('input');
    opacity.type = 'range'; opacity.id = 'pdfWatermarkOpacity';
    opacity.min = '0.08'; opacity.max = '0.6'; opacity.step = '0.02'; opacity.value = '0.22';
    const size = selectInput('pdfWatermarkSize', [['36', 'Kecil'], ['54', 'Sedang'], ['72', 'Besar']]);
    size.value = '54';
    const color = selectInput('pdfWatermarkColor', [['abu', 'Abu-abu'], ['merah', 'Merah']]);
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Tambah watermark & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      const [file] = requireFiles(input, 'file PDF');
      if (!text.value.trim()) throw new Error('Isi dulu teks watermark.');
      warnLargeFiles([file], status);
      const result = await addWatermark(await readFileBytes(file), {
        text: text.value.trim(), opacity: Number(opacity.value), size: Number(size.value), color: color.value
      });
      const name = baseName(file.name) + '-watermark.pdf';
      downloadPdf(result, name);
      return 'Selesai. Hasil disimpan sebagai ' + name + '.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Teks watermark', text), field('Transparansi (geser: kiri lebih samar)', opacity), field('Ukuran teks', size), field('Warna', color), button, status);
    return holder;
  },

  kompres(ws) {
    const input = fileInput('pdfCompressFile', 'application/pdf,.pdf', false);
    const quality = selectInput('pdfCompressQuality', [
      ['tinggi', 'Kualitas tinggi (150 dpi) — ukuran turun sedang'],
      ['sedang', 'Seimbang (120 dpi) — disarankan'],
      ['kecil', 'Ukuran terkecil (90 dpi) — gambar lebih buram']
    ]);
    quality.value = 'sedang';
    const note = el('p', 'meta', 'Kompres ini berbasis gambar: tiap halaman digambar ulang menjadi gambar JPEG. Ukuran biasanya turun banyak untuk PDF hasil scan, tetapi teks pada hasil kompres tidak bisa diseleksi/dicari lagi. Simpan file asli Anda.');
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Kompres & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async (progress) => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const presets = { tinggi: [150, 0.82], sedang: [120, 0.68], kecil: [90, 0.52] };
      const [dpi, jpegQuality] = presets[quality.value];
      const result = await compressPdf(await readFileBytes(file), dpi, jpegQuality, progress);
      const name = baseName(file.name) + '-kompres.pdf';
      downloadPdf(result, name);
      const saved = file.size > 0 ? Math.round((1 - result.length / file.size) * 100) : 0;
      return 'Selesai. Ukuran ' + formatBytes(file.size) + ' menjadi ' + formatBytes(result.length) +
        (saved > 0 ? ' (hemat ' + saved + '%)' : ' (tidak lebih kecil dari aslinya)') + ', disimpan sebagai ' + name + '.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), field('Kualitas hasil', quality), note, button, status);
    return holder;
  },

  qr(ws) {
    const input = el('textarea');
    input.id = 'qrText';
    input.rows = 3;
    input.placeholder = 'Contoh: https://dishubpali.my.id/ atau teks bebas';
    const size = selectInput('qrSize', [
      ['512', '512 × 512 px — untuk layar/dokumen'],
      ['1024', '1024 × 1024 px — untuk cetak kecil'],
      ['2048', '2048 × 2048 px — untuk cetak besar/poster']
    ]);
    size.value = '1024';
    const note = el('p', 'meta', 'QR Code dibuat langsung di perangkat Anda; isi teks/link tidak dikirim ke server mana pun. Warna hitam-putih standar agar mudah dipindai.');
    const preview = el('div', 'qr-preview-wrap');
    preview.hidden = true;
    const status = el('p', 'status');
    const makeButton = el('button', 'button primary', 'Buat QR Code');
    makeButton.type = 'button';
    const downloadButton = el('button', 'button secondary', 'Unduh PNG');
    downloadButton.type = 'button';
    downloadButton.disabled = true;
    let currentText = '';
    makeButton.addEventListener('click', () => runTask(makeButton, status, async () => {
      const text = input.value.trim();
      if (!text) throw new Error('Isi dulu link atau teks yang akan dijadikan QR Code.');
      const canvas = await buildQrCanvas(text, 512);
      canvas.className = 'qr-preview';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Pratinjau QR Code');
      preview.textContent = '';
      preview.appendChild(canvas);
      preview.hidden = false;
      currentText = text;
      downloadButton.disabled = false;
      return 'QR Code siap. Periksa pratinjau di atas, lalu unduh PNG-nya. Coba pindai dengan kamera HP untuk memastikan isinya benar.';
    }));
    downloadButton.addEventListener('click', () => runTask(downloadButton, status, async () => {
      if (!currentText) throw new Error('Buat dulu QR Code-nya, lalu unduh.');
      const sizePx = Number(size.value);
      const canvas = await buildQrCanvas(currentText, sizePx);
      downloadBlob(await canvasToBlob(canvas, 'image/png'), 'qr-code-' + sizePx + 'px.png');
      return 'Selesai. QR Code ' + sizePx + ' × ' + sizePx + ' px diunduh sebagai qr-code-' + sizePx + 'px.png.';
    }));
    input.addEventListener('input', () => {
      if (input.value.trim() !== currentText) downloadButton.disabled = true;
    });
    const holder = el('div');
    const actions = el('div', 'qr-actions');
    actions.append(makeButton, downloadButton);
    holder.append(field('Link atau teks', input), field('Ukuran unduhan PNG', size), note, preview, actions, status);
    return holder;
  }
};

function openTool(toolId) {
  const workspace = document.querySelector('#pdfWorkspace');
  const tool = PDF_TOOLS.find((item) => item.id === toolId);
  if (!workspace || !tool) return;
  document.querySelectorAll('#pdfToolGrid .pdf-tool-card').forEach((card) => {
    card.setAttribute('aria-pressed', card.dataset.tool === toolId ? 'true' : 'false');
  });
  workspace.hidden = false;
  workspace.textContent = '';
  workspace.appendChild(el('h3', '', tool.title));
  workspace.appendChild(el('p', 'meta', tool.desc + ' Proses berjalan di perangkat Anda; tidak ada yang diunggah ke server.'));
  workspace.appendChild(toolBuilders[toolId](workspace));
  workspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function initAlatPdf() {
  const grid = document.querySelector('#pdfToolGrid');
  if (!grid || grid.childElementCount) return;
  PDF_TOOLS.forEach((tool) => {
    const card = el('button', 'pdf-tool-card');
    card.type = 'button';
    card.dataset.tool = tool.id;
    card.setAttribute('role', 'listitem');
    card.setAttribute('aria-pressed', 'false');
    card.append(el('strong', '', tool.title), el('span', '', tool.desc));
    card.addEventListener('click', () => openTool(tool.id));
    grid.appendChild(card);
  });
}

document.addEventListener('DOMContentLoaded', initAlatPdf);

/* Diekspos untuk pengujian otomatis lokal. */
window.AlatPdf = {
  parsePageRanges, mergePdfs, extractPages, rotatePages, imagesToPdf,
  pdfToImages, addPageNumbers, addWatermark, compressPdf, loadVendor, openTool,
  buildQrCanvas, loadQrVendor
};
