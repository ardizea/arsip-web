'use strict';

/* Alat PDF: semua proses berjalan lokal di browser pengguna.
   File tidak pernah diunggah ke server mana pun. Library pdf-lib,
   PDF.js, mammoth, dan qrcode-generator ditanam di folder vendor/ dan
   dimuat hanya saat alat dibuka. Isi QR Code juga tidak dikirim ke
   mana pun. Konversi Word<->PDF bersifat sederhana (lihat catatan di
   masing-masing alat): tata letak asli tidak dijamin persis. Tanda
   tangan PDF adalah gambar tempelan, bukan TTE tersertifikasi. Hapus
   latar foto memakai pendekatan warna latar dari tepi foto (tanpa model
   AI besar, tanpa API pihak ketiga): terbaik untuk latar polos/kontras.
   Penjernih foto adalah peningkatan lokal sederhana, bukan AI
   super-resolution. */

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
  { id: 'word-pdf', title: 'Word ke PDF', desc: 'Dokumen Word (.docx) menjadi PDF.' },
  { id: 'pdf-word', title: 'PDF ke Word', desc: 'Teks PDF menjadi dokumen Word (.docx) yang bisa diedit.' },
  { id: 'tanda-tangan', title: 'Tanda tangan PDF', desc: 'Gambar atau unggah tanda tangan, tempel di halaman PDF.' },
  { id: 'hapus-latar', title: 'Hapus latar foto', desc: 'Latar polos/kontras menjadi transparan (PNG).' },
  { id: 'penjernih-foto', title: 'Penjernih foto', desc: 'Tajamkan dan cerahkan foto, pratinjau sebelum/sesudah.' },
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

let mammothVendorPromise = null;

function loadMammothVendor() {
  if (!mammothVendorPromise) {
    mammothVendorPromise = (async () => {
      if (!window.mammoth) await loadScript('vendor/mammoth.browser.min.js');
    })();
    mammothVendorPromise.catch(() => { mammothVendorPromise = null; });
  }
  return mammothVendorPromise;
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

/* ---------- Word (.docx) ke PDF ----------
   mammoth membaca .docx menjadi HTML semantik, lalu isi digambar ulang
   ke PDF A4 dengan pdf-lib (teks tetap bisa diseleksi). Ini BUKAN
   render persis Word: font diganti font standar, perataan/header/
   footer/nomor halaman asli dan tabel rumit bisa berubah. */

function sanitizePdfText(text) {
  return String(text || '')
    .replace(/[\u2018\u2019\u201a\u201b]/g, "'")
    .replace(/[\u201c\u201d\u201e]/g, '"')
    .replace(/[\u2013\u2014\u2015]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/\u2022/g, '\u2022')
    .replace(/[\u2190-\u21ff]/g, '->')
    .replace(/[^\x09\x0a\x20-\x7e\xa1-\xff\u2022]/g, '');
}

function collectRuns(node, style, runs) {
  node.childNodes.forEach((child) => {
    if (child.nodeType === 3) {
      const text = sanitizePdfText(child.textContent);
      if (text) runs.push({ text, bold: style.bold, italic: style.italic, underline: style.underline });
      return;
    }
    if (child.nodeType !== 1) return;
    const tag = child.tagName.toLowerCase();
    if (tag === 'br') { runs.push({ text: '\n', bold: false, italic: false, underline: false }); return; }
    if (tag === 'img') return;
    const next = {
      bold: style.bold || tag === 'strong' || tag === 'b',
      italic: style.italic || tag === 'em' || tag === 'i',
      underline: style.underline || tag === 'u'
    };
    const before = runs.length;
    collectRuns(child, next, runs);
    if (tag === 'a' && runs.length === before && child.getAttribute('href')) {
      runs.push({ text: sanitizePdfText(child.getAttribute('href')), bold: next.bold, italic: next.italic, underline: true });
    }
  });
  return runs;
}

function runsFromNode(node, baseStyle) {
  return collectRuns(node, baseStyle || { bold: false, italic: false, underline: false }, []);
}

async function wordToPdf(bytes, title) {
  if (bytes.length > 4 && bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new Error('File ini Word format lama (.doc). Buka di Word lalu simpan sebagai .docx, kemudian coba lagi.');
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) {
    throw new Error('File ini tidak terbaca sebagai dokumen Word (.docx). Pastikan file tidak rusak dan bukan .doc/PDF yang diganti nama.');
  }
  await loadVendor();
  await loadMammothVendor();
  let result;
  try {
    result = await window.mammoth.convertToHtml({ arrayBuffer: bytes.slice().buffer });
  } catch (error) {
    throw new Error('Dokumen Word ini tidak bisa dibaca. Pastikan formatnya .docx dan tidak berpassword/rusak.');
  }
  const parsed = new DOMParser().parseFromString(result.value || '', 'text/html');
  const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
  const doc = await PDFDocument.create();
  if (title) doc.setTitle(title);
  const fonts = {
    normal: await doc.embedFont(StandardFonts.TimesRoman),
    bold: await doc.embedFont(StandardFonts.TimesRomanBold),
    italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    boldItalic: await doc.embedFont(StandardFonts.TimesRomanBoldItalic),
    heading: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier)
  };
  const PAGE_W = 595.28; // A4
  const PAGE_H = 841.89;
  const MARGIN = 56;
  const CONTENT_W = PAGE_W - MARGIN * 2;
  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;
  let skippedImages = 0;
  let drewAnything = false;

  function newPage() {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - MARGIN;
  }
  function ensureSpace(height) {
    if (y - height < MARGIN) newPage();
  }
  function fontFor(run, heading, mono) {
    if (mono) return fonts.mono;
    if (heading) return fonts.heading;
    if (run.bold && run.italic) return fonts.boldItalic;
    if (run.bold) return fonts.bold;
    if (run.italic) return fonts.italic;
    return fonts.normal;
  }

  /* Pecah runs menjadi baris-baris token kata yang muat maxWidth. */
  function wrapRuns(runs, size, maxWidth, heading, mono) {
    const tokens = [];
    runs.forEach((run) => {
      String(run.text).split(/(\s+)/).forEach((part) => {
        if (!part) return;
        if (part === '\n') { tokens.push({ newline: true }); return; }
        if (/^\s+$/.test(part)) { tokens.push({ space: true, run }); return; }
        const font = fontFor(run, heading, mono);
        let word = part;
        // Kata lebih panjang dari lebar baris: potong paksa.
        while (font.widthOfTextAtSize(word, size) > maxWidth && word.length > 1) {
          let cut = word.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut -= 1;
          tokens.push({ text: word.slice(0, cut), run, font });
          tokens.push({ newline: true });
          word = word.slice(cut);
        }
        tokens.push({ text: word, run, font });
      });
    });
    const spaceWidth = (run) => fontFor(run, heading, mono).widthOfTextAtSize(' ', size);
    const lines = [];
    let line = [];
    let lineWidth = 0;
    let pendingSpace = null;
    function flush() {
      if (line.length) lines.push({ tokens: line, width: lineWidth });
      line = []; lineWidth = 0; pendingSpace = null;
    }
    tokens.forEach((token) => {
      if (token.newline) { flush(); return; }
      if (token.space) { if (line.length) pendingSpace = token.run; return; }
      const wordWidth = token.font.widthOfTextAtSize(token.text, size);
      const gap = line.length && pendingSpace ? spaceWidth(pendingSpace) : 0;
      if (line.length && lineWidth + gap + wordWidth > maxWidth) {
        flush();
        line = [{ ...token, gapBefore: 0 }];
        lineWidth = wordWidth;
      } else {
        line.push({ ...token, gapBefore: gap });
        lineWidth += gap + wordWidth;
      }
      pendingSpace = null;
    });
    flush();
    return lines;
  }

  function drawWrapped(runs, options) {
    const size = options.size || 11.5;
    const lineHeight = size * 1.45;
    const indent = options.indent || 0;
    const maxWidth = CONTENT_W - indent - (options.marker ? 18 : 0);
    const lines = wrapRuns(runs, size, maxWidth, options.heading, options.mono);
    if (!lines.length) {
      y -= (options.spaceAfter !== undefined ? options.spaceAfter : 6);
      return;
    }
    lines.forEach((line, index) => {
      ensureSpace(lineHeight);
      let x = MARGIN + indent;
      if (index === 0 && options.marker) {
        page.drawText(sanitizePdfText(options.marker), {
          x, y: y - size, size, font: fonts.normal, color: rgb(0, 0, 0)
        });
      }
      x += options.marker ? 18 : 0;
      const isLast = index === lines.length - 1;
      let extraGap = 0;
      if (options.align === 'center') x += Math.max(0, (maxWidth - line.width) / 2);
      if (options.align === 'justify' && !isLast && line.tokens.length > 1) {
        extraGap = Math.max(0, (maxWidth - line.width) / (line.tokens.length - 1));
      }
      line.tokens.forEach((token, tokenIndex) => {
        if (tokenIndex > 0) x += token.gapBefore + extraGap;
        page.drawText(token.text, {
          x, y: y - size, size, font: token.font, color: rgb(0, 0, 0)
        });
        const wordWidth = token.font.widthOfTextAtSize(token.text, size);
        if (token.run.underline) {
          page.drawLine({
            start: { x, y: y - size - 2 }, end: { x: x + wordWidth, y: y - size - 2 },
            thickness: 0.6, color: rgb(0, 0, 0)
          });
        }
        x += wordWidth;
      });
      y -= lineHeight;
      drewAnything = true;
    });
    y -= (options.spaceAfter !== undefined ? options.spaceAfter : 6);
  }

  async function drawImage(img) {
    const src = img.getAttribute('src') || '';
    const match = src.match(/^data:image\/(png|jpe?g);base64,(.+)$/i);
    if (!match) { skippedImages += 1; return; }
    try {
      const binary = atob(match[2]);
      const data = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) data[i] = binary.charCodeAt(i);
      const embedded = /png/i.test(match[1]) ? await doc.embedPng(data) : await doc.embedJpg(data);
      const scale = Math.min(CONTENT_W / embedded.width, (PAGE_H - MARGIN * 2) / embedded.height, 1);
      const width = embedded.width * scale;
      const height = embedded.height * scale;
      ensureSpace(height + 8);
      page.drawImage(embedded, { x: MARGIN + (CONTENT_W - width) / 2, y: y - height, width, height });
      y -= height + 8;
      drewAnything = true;
    } catch (error) {
      skippedImages += 1;
    }
  }

  async function drawTable(table) {
    const rows = Array.from(table.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tr'));
    if (!rows.length) return;
    const cellData = rows.map((row) => Array.from(row.children)
      .filter((cell) => /^(td|th)$/i.test(cell.tagName))
      .map((cell) => ({
        header: cell.tagName.toLowerCase() === 'th',
        runs: runsFromNode(cell)
      })));
    const colCount = Math.max(...cellData.map((row) => row.length));
    if (!colCount) return;
    const weights = Array.from({ length: colCount }, (_, col) => {
      const longest = Math.max(...cellData.map((row) => {
        const cell = row[col];
        return cell ? cell.runs.reduce((sum, run) => sum + run.text.length, 0) : 0;
      }), 4);
      return Math.sqrt(longest);
    });
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const colWidths = weights.map((w) => Math.max(44, (w / totalWeight) * CONTENT_W));
    const scaleWidths = CONTENT_W / colWidths.reduce((a, b) => a + b, 0);
    for (let i = 0; i < colWidths.length; i += 1) colWidths[i] *= scaleWidths;
    const size = 10;
    const lineHeight = size * 1.35;
    const pad = 4;
    for (const row of cellData) {
      const wrapped = row.map((cell, col) => wrapRuns(
        cell.runs.map((run) => (cell.header ? { ...run, bold: true } : run)),
        size, colWidths[col] - pad * 2, false, false
      ));
      const rowHeight = Math.max(...wrapped.map((lines) => lines.length), 1) * lineHeight + pad * 2;
      if (rowHeight > PAGE_H - MARGIN * 2) {
        // Sel sangat panjang: tampilkan bertumpuk agar tidak hilang.
        for (const cell of row) drawWrapped(cell.runs, { size: 10.5, align: 'left', spaceAfter: 4 });
        continue;
      }
      ensureSpace(rowHeight + 4);
      const top = y;
      let x = MARGIN;
      row.forEach((cell, col) => {
        page.drawRectangle({
          x, y: top - rowHeight, width: colWidths[col], height: rowHeight,
          borderColor: rgb(0.55, 0.55, 0.55), borderWidth: 0.6,
          color: cell.header ? rgb(0.93, 0.95, 0.98) : undefined
        });
        let cellY = top - pad;
        wrapped[col].forEach((line) => {
          let lineX = x + pad;
          line.tokens.forEach((token, tokenIndex) => {
            if (tokenIndex > 0) lineX += token.gapBefore;
            page.drawText(token.text, { x: lineX, y: cellY - size, size, font: token.font, color: rgb(0, 0, 0) });
            lineX += token.font.widthOfTextAtSize(token.text, size);
          });
          cellY -= lineHeight;
        });
        x += colWidths[col];
      });
      y = top - rowHeight;
      drewAnything = true;
    }
    y -= 8;
  }

  async function renderList(list, depth) {
    const ordered = list.tagName.toLowerCase() === 'ol';
    let number = 1;
    for (const item of Array.from(list.children)) {
      if (item.tagName.toLowerCase() !== 'li') continue;
      const marker = ordered ? number + '.' : '\u2022';
      number += 1;
      const blocks = Array.from(item.children).filter((child) => child.nodeType === 1);
      const hasBlock = blocks.some((child) => /^(p|ul|ol|table|div|h[1-6])$/i.test(child.tagName));
      if (!hasBlock) {
        drawWrapped(runsFromNode(item), { size: 11.5, indent: depth * 18, marker, align: 'left', spaceAfter: 3 });
      } else {
        let markerUsed = false;
        for (const child of blocks) {
          const tag = child.tagName.toLowerCase();
          if (tag === 'ul' || tag === 'ol') {
            await renderList(child, depth + 1);
          } else if (tag === 'p' || /^h[1-6]$/.test(tag)) {
            drawWrapped(runsFromNode(child), {
              size: 11.5, indent: depth * 18, marker: markerUsed ? null : marker,
              align: 'left', spaceAfter: 3
            });
            markerUsed = true;
          } else {
            await renderBlocks(child, depth);
          }
        }
        if (!markerUsed) {
          const ownRuns = runsFromNode(item);
          if (ownRuns.length) drawWrapped(ownRuns, { size: 11.5, indent: depth * 18, marker, align: 'left', spaceAfter: 3 });
        }
      }
    }
    y -= 4;
  }

  async function renderBlocks(node, depth) {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        const text = sanitizePdfText(child.textContent).trim();
        if (text) drawWrapped([{ text, bold: false, italic: false, underline: false }], { align: 'justify' });
        continue;
      }
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (/^h[1-6]$/.test(tag)) {
        const sizes = { h1: 18, h2: 15.5, h3: 13.5, h4: 12, h5: 11.5, h6: 11 };
        y -= 6;
        drawWrapped(runsFromNode(child, { bold: true, italic: false, underline: false }), {
          size: sizes[tag], heading: true, align: tag === 'h1' ? 'center' : 'left', spaceAfter: 6
        });
      } else if (tag === 'p') {
        const images = child.querySelectorAll('img');
        const runs = runsFromNode(child);
        if (runs.some((run) => run.text.trim())) drawWrapped(runs, { align: 'justify' });
        for (const img of Array.from(images)) await drawImage(img);
        if (!runs.length && !images.length) y -= 6;
      } else if (tag === 'ul' || tag === 'ol') {
        await renderList(child, depth || 0);
      } else if (tag === 'table') {
        await drawTable(child);
      } else if (tag === 'blockquote') {
        const runs = runsFromNode(child, { bold: false, italic: true, underline: false });
        if (runs.length) drawWrapped(runs, { indent: 24, align: 'left' });
      } else if (tag === 'hr') {
        ensureSpace(14);
        page.drawLine({
          start: { x: MARGIN, y: y - 6 }, end: { x: PAGE_W - MARGIN, y: y - 6 },
          thickness: 0.7, color: rgb(0.5, 0.5, 0.5)
        });
        y -= 14;
      } else if (tag === 'img') {
        await drawImage(child);
      } else if (tag === 'pre') {
        drawWrapped([{ text: sanitizePdfText(child.textContent), bold: false, italic: false, underline: false }],
          { size: 9.5, mono: true, align: 'left' });
      } else if (tag === 'a' && child.getAttribute('href') && !child.textContent.trim()) {
        drawWrapped([{ text: sanitizePdfText(child.getAttribute('href')), bold: false, italic: false, underline: true }],
          { align: 'left' });
      } else {
        await renderBlocks(child, depth || 0);
      }
    }
  }

  await renderBlocks(parsed.body, 0);
  if (!drewAnything) {
    throw new Error('Dokumen Word ini tampak kosong, tidak ada isi yang bisa dijadikan PDF.');
  }
  return {
    bytes: await doc.save(),
    pages: doc.getPageCount(),
    skippedImages,
    warnings: (result.messages || []).length
  };
}

/* ---------- PDF ke Word (.docx) ----------
   Teks diekstrak per halaman dengan PDF.js lalu disusun menjadi
   paragraf .docx sederhana. Tata letak, tabel, kolom, dan gambar
   TIDAK dipertahankan; PDF hasil scan tanpa lapisan teks tidak
   menghasilkan teks (alat ini tanpa OCR). */

function escapeXml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/* ZIP tanpa kompresi (stored) — cukup untuk .docx hasil ekstrak teks. */
function buildZipStored(files) {
  const encoder = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  files.forEach((file) => {
    const name = encoder.encode(file.name);
    const data = typeof file.data === 'string' ? encoder.encode(file.data) : file.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // nama UTF-8
    local.setUint16(8, 0, true); // stored
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, 0x0800, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, data.length, true);
    entry.setUint32(24, data.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + data.length;
  });
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, chunk) => sum + chunk.length, 0));
  let position = 0;
  all.forEach((chunk) => { out.set(chunk, position); position += chunk.length; });
  return out;
}

function buildDocx(paragraphs, title) {
  const body = paragraphs.map((para) => {
    const props = [];
    if (para.style) props.push('<w:pStyle w:val="' + para.style + '"/>');
    if (para.align) props.push('<w:jc w:val="' + para.align + '"/>');
    if (para.pageBreakBefore) props.push('<w:pageBreakBefore/>');
    const runs = para.runs.map((run) => {
      const runProps = [];
      if (run.bold) runProps.push('<w:b/>');
      if (run.italic) runProps.push('<w:i/>');
      if (run.size) runProps.push('<w:sz w:val="' + Math.round(run.size * 2) + '"/>');
      return '<w:r>' + (runProps.length ? '<w:rPr>' + runProps.join('') + '</w:rPr>' : '') +
        '<w:t xml:space="preserve">' + escapeXml(run.text) + '</w:t></w:r>';
    }).join('');
    return '<w:p>' + (props.length ? '<w:pPr>' + props.join('') + '</w:pPr>' : '') + runs + '</w:p>';
  }).join('');
  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
    '</w:body></w:document>';
  const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/>' +
    '<w:pPr><w:spacing w:after="120" w:line="360" w:lineRule="auto"/></w:pPr>' +
    '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:style>' +
    ['Heading1', 'Heading2', 'Heading3'].map((name, index) => {
      const sizes = [32, 28, 24];
      return '<w:style w:type="paragraph" w:styleId="' + name + '"><w:name w:val="heading ' + (index + 1) + '"/>' +
        '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>' +
        '<w:rPr><w:b/><w:sz w:val="' + sizes[index] + '"/></w:rPr></w:style>';
    }).join('') +
    '</w:styles>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '</Relationships>';
  const documentRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + escapeXml(title || '') + '</dc:title></cp:coreProperties>';
  return buildZipStored([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: 'word/document.xml', data: documentXml },
    { name: 'word/styles.xml', data: stylesXml },
    { name: 'word/_rels/document.xml.rels', data: documentRels },
    { name: 'docProps/core.xml', data: core }
  ]);
}

/* Kelompokkan item teks PDF.js menjadi baris-baris per halaman. */
function pdfLinesFromItems(items, pageWidth) {
  const lines = [];
  items.forEach((item) => {
    if (!item.str || !item.str.trim()) return;
    const x = item.transform[4];
    const y = item.transform[5];
    const size = Math.hypot(item.transform[2], item.transform[3]) || item.height || 11;
    let line = lines.find((candidate) => Math.abs(candidate.y - y) <= Math.max(2, size * 0.35));
    if (!line) {
      line = { y, items: [], size: 0, pageWidth };
      lines.push(line);
    }
    line.items.push({ text: item.str, x, width: item.width || 0, size, fontName: item.fontName || '' });
    line.size = Math.max(line.size, size);
  });
  lines.sort((a, b) => b.y - a.y);
  return lines.map((line) => {
    line.items.sort((a, b) => a.x - b.x);
    const runs = [];
    let cursorX = null;
    line.items.forEach((item) => {
      const bold = /bold|black|heavy/i.test(item.fontName);
      const italic = /italic|oblique/i.test(item.fontName);
      let text = item.text;
      if (cursorX !== null) {
        const gap = item.x - cursorX;
        const prev = runs[runs.length - 1];
        if (gap > item.size * 0.22 && prev && !/\s$/.test(prev.text) && !/^\s/.test(text)) {
          text = ' ' + text;
        }
      }
      const last = runs[runs.length - 1];
      if (last && last.bold === bold && last.italic === italic) last.text += text;
      else runs.push({ text, bold, italic });
      cursorX = item.x + item.width;
    });
    const text = runs.map((run) => run.text).join('').trim();
    const x = line.items.length ? line.items[0].x : 0;
    const right = line.items.length
      ? Math.max(...line.items.map((item) => item.x + item.width)) : pageWidth;
    return { y: line.y, size: line.size, runs, text, x, right, pageWidth };
  }).filter((line) => line.text);
}

async function pdfToWord(bytes, title, onProgress) {
  const doc = await openPdfJs(bytes);
  const pageLines = [];
  let totalChars = 0;
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const lines = pdfLinesFromItems(content.items, viewport.width);
    pageLines.push(lines);
    totalChars += lines.reduce((sum, line) => sum + line.text.length, 0);
    if (onProgress) onProgress(pageNumber, doc.numPages);
  }
  if (totalChars < 20) {
    throw new Error('PDF ini tidak punya lapisan teks yang bisa diambil (kemungkinan hasil scan/gambar). ' +
      'Alat ini tanpa OCR, jadi tidak ada teks yang bisa dijadikan Word. Coba PDF yang teksnya bisa diseleksi.');
  }
  // Ukuran huruf isi: median berbobot jumlah karakter.
  const sizeWeights = [];
  pageLines.flat().forEach((line) => sizeWeights.push([line.size, line.text.length]));
  sizeWeights.sort((a, b) => a[0] - b[0]);
  let bodySize = 11;
  let accumulated = 0;
  for (const [size, weight] of sizeWeights) {
    accumulated += weight;
    if (accumulated >= totalChars / 2) { bodySize = size; break; }
  }

  const paragraphs = [];
  pageLines.forEach((lines, pageIndex) => {
    let current = null;
    function flush() {
      if (current && current.runs.some((run) => run.text.trim())) paragraphs.push(current);
      current = null;
    }
    lines.forEach((line, index) => {
      const isHeading = line.size >= bodySize + 5 ? 'Heading1'
        : line.size >= bodySize + 2 ? 'Heading2'
        : (line.size >= bodySize + 0.9 && line.text.length <= 90) ? 'Heading3'
        : null;
      const leftGap = line.x;
      const rightGap = line.pageWidth - line.right;
      const align = !isHeading && line.text.length <= 80 && leftGap > 90 && Math.abs(leftGap - rightGap) < 70
        ? 'center'
        : (!isHeading && line.text.length <= 60 && rightGap < 70 && leftGap > line.pageWidth * 0.45 ? 'right' : null);
      const runs = line.runs.map((run) => ({
        text: run.text, bold: run.bold, italic: run.italic,
        size: isHeading ? undefined : Math.min(16, Math.max(9, Math.round(line.size)))
      }));
      if (isHeading || align) {
        flush();
        paragraphs.push({
          style: isHeading || undefined, align: align || undefined, runs,
          pageBreakBefore: pageIndex > 0 && index === 0 && paragraphs.length > 0
        });
        return;
      }
      const prev = index > 0 ? lines[index - 1] : null;
      const gap = prev ? prev.y - line.y : 0;
      const newParagraph = !current || !prev || gap > line.size * 1.9 ||
        Math.abs(line.size - prev.size) > 1.5 ||
        /^(\u2022|-|\*|\d+[.)])\s/.test(line.text);
      if (newParagraph) {
        flush();
        current = {
          runs,
          pageBreakBefore: pageIndex > 0 && index === 0 && paragraphs.length > 0
        };
      } else {
        const lastRun = current.runs[current.runs.length - 1];
        if (lastRun && /-$/.test(lastRun.text.trimEnd()) && /^[a-z]/.test(line.text)) {
          lastRun.text = lastRun.text.trimEnd().slice(0, -1);
        } else if (lastRun && !/\s$/.test(lastRun.text)) {
          lastRun.text += ' ';
        }
        runs.forEach((run) => {
          const tail = current.runs[current.runs.length - 1];
          if (tail && tail.bold === run.bold && tail.italic === run.italic && tail.size === run.size) {
            tail.text += run.text;
          } else {
            current.runs.push({ ...run });
          }
        });
      }
    });
    flush();
  });
  if (!paragraphs.length) {
    throw new Error('Tidak ada teks yang bisa diambil dari PDF ini.');
  }
  return {
    bytes: buildDocx(paragraphs, title),
    pages: doc.numPages,
    paragraphs: paragraphs.length,
    chars: totalChars
  };
}

/* ---------- Tanda tangan PDF ----------
   Gambar tanda tangan (hasil gambar di kanvas atau unggahan) ditempel
   sebagai gambar PNG transparan di satu halaman. Ini tempelan gambar,
   BUKAN tanda tangan elektronik tersertifikasi (PSrE/TTE resmi). */

/* Latar putih/terang dibuat transparan dan gambar dipangkas ke isi
   tinta, supaya tempelan rapi di atas teks. Mengembalikan canvas baru
   atau null bila tidak ada tinta yang terbaca. */
function makeSignatureTransparent(sourceCanvas) {
  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const context = sourceCanvas.getContext('2d');
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  let minX = width; let minY = height; let maxX = -1; let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3];
      if (!alpha) continue;
      const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      /* Putih kertas (terang) -> transparan; tinta gelap/berwarna tetap. */
      const ink = Math.max(0, Math.min(1, (242 - luminance) / 62));
      data[i + 3] = Math.round(alpha * ink);
      if (data[i + 3] > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  context.putImageData(image, 0, 0);
  const pad = 6;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad); maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(sourceCanvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/* position: { pageIndex, xRatio, yTopRatio, widthRatio } — pecahan dari
   lebar/tinggi halaman, yTopRatio dihitung dari tepi atas (seperti
   pratinjau di layar). */
async function signPdf(bytes, signaturePngBytes, position) {
  await loadVendor();
  const { PDFDocument } = window.PDFLib;
  const doc = await loadPdfDocument(bytes);
  const pageCount = doc.getPageCount();
  const pageIndex = Math.max(0, Math.min(pageCount - 1, position.pageIndex || 0));
  const page = doc.getPage(pageIndex);
  const { width: pageWidth, height: pageHeight } = page.getSize();
  const embedded = await doc.embedPng(signaturePngBytes);
  const width = Math.max(24, Math.min(pageWidth, position.widthRatio * pageWidth));
  const height = width * (embedded.height / embedded.width);
  const x = Math.max(0, Math.min(pageWidth - width, position.xRatio * pageWidth));
  const y = Math.max(0, Math.min(pageHeight - height, pageHeight - position.yTopRatio * pageHeight - height));
  page.drawImage(embedded, { x, y, width, height });
  return { bytes: await doc.save(), page: pageIndex + 1, pages: pageCount };
}

/* ---------- Foto: hapus latar & penjernih (lokal, tanpa API) ----------
   Hapus latar TIDAK memakai model AI besar/API pihak ketiga (model
   segmentasi + runtime-nya beberapa MB, terlalu berat untuk portal
   ringan ini). Pendekatannya: warna latar ditebak dari tepi foto, lalu
   daerah latar yang menyambung ke tepi (atau ke titik yang diklik
   pengguna) dibuat transparan. Terbaik untuk latar polos/kontras
   (foto formal, produk, logo). Latar ramai, rambut halus, dan objek
   sewarna latar bisa kurang rapi — ada kuas hapus/pulihkan untuk
   merapikan manual. Penjernih adalah peningkatan sederhana
   (level/kontras/saturasi/ketajaman/denoise ringan), BUKAN AI
   super-resolution: detail yang tidak ada tidak bisa diciptakan. */

const PHOTO_MAX_SIDE = 2400;

async function loadPhotoCanvas(file, maxSide) {
  const limit = maxSide || PHOTO_MAX_SIDE;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (error) {
    bitmap = await createImageBitmap(file);
  }
  const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  if (bitmap.close) bitmap.close();
  return { canvas, scaled: scale < 1 };
}

/* Jarak warna berbobot (pendekatan redmean), skala kira-kira 0–255. */
function colorDistance(r1, g1, b1, r2, g2, b2) {
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2; const dg = g1 - g2; const db = b1 - b2;
  return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db) / 2;
}

/* Warna latar dominan dari piksel tepi foto (maks. 4 kelompok warna). */
function estimateBackgroundColors(image) {
  const { data, width, height } = image;
  const samples = [];
  const step = Math.max(1, Math.floor((2 * (width + height)) / 1200));
  const push = (x, y) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] > 200) samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < width; x += step) { push(x, 0); push(x, height - 1); }
  for (let y = 0; y < height; y += step) { push(0, y); push(width - 1, y); }
  const clusters = [];
  for (const sample of samples) {
    let best = null; let bestDist = Infinity;
    for (const cluster of clusters) {
      const dist = colorDistance(sample[0], sample[1], sample[2],
        cluster.sum[0] / cluster.count, cluster.sum[1] / cluster.count, cluster.sum[2] / cluster.count);
      if (dist < bestDist) { bestDist = dist; best = cluster; }
    }
    if (best && bestDist < 26) {
      best.sum[0] += sample[0]; best.sum[1] += sample[1]; best.sum[2] += sample[2];
      best.count += 1;
    } else {
      clusters.push({ sum: [sample[0], sample[1], sample[2]], count: 1 });
    }
  }
  clusters.sort((a, b) => b.count - a.count);
  const total = Math.max(1, samples.length);
  /* Warna sudut foto hampir selalu latar. Kelompok warna tepi yang jauh
     dari semua sudut (mis. jas/badan yang menyentuh tepi bawah foto
     formal) bukan latar, kecuali sangat dominan. */
  const cornerAt = (cx, cy) => {
    let r = 0; let g = 0; let b = 0; let n = 0;
    for (let y = Math.max(0, cy - 2); y <= Math.min(height - 1, cy + 2); y += 1) {
      for (let x = Math.max(0, cx - 2); x <= Math.min(width - 1, cx + 2); x += 1) {
        const i = (y * width + x) * 4;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; n += 1;
      }
    }
    return [r / n, g / n, b / n];
  };
  const corners = [cornerAt(0, 0), cornerAt(width - 1, 0), cornerAt(0, height - 1), cornerAt(width - 1, height - 1)];
  return clusters
    .map((cluster) => ({
      color: [cluster.sum[0] / cluster.count, cluster.sum[1] / cluster.count, cluster.sum[2] / cluster.count],
      share: cluster.count / total
    }))
    .filter((cluster, index) => index === 0 || (cluster.share >= 0.06 &&
      (cluster.share >= 0.35 || corners.some((corner) =>
        colorDistance(cluster.color[0], cluster.color[1], cluster.color[2], corner[0], corner[1], corner[2]) <= 48))))
    .slice(0, 4)
    .map((cluster) => cluster.color);
}

/* Blur kotak terpisah pada kanal alpha (untuk tepi yang lebih halus). */
function blurAlpha(image, radius) {
  if (!radius) return;
  const { data, width, height } = image;
  const src = new Float32Array(width * height);
  for (let p = 0; p < width * height; p += 1) src[p] = data[p * 4 + 3];
  const tmp = new Float32Array(width * height);
  const span = radius * 2 + 1;
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    for (let x = -radius; x <= radius; x += 1) sum += src[y * width + Math.min(width - 1, Math.max(0, x))];
    for (let x = 0; x < width; x += 1) {
      tmp[y * width + x] = sum / span;
      const outX = Math.max(0, x - radius);
      const inX = Math.min(width - 1, x + radius + 1);
      sum += src[y * width + inX] - src[y * width + outX];
    }
  }
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let y = -radius; y <= radius; y += 1) sum += tmp[Math.min(height - 1, Math.max(0, y)) * width + x];
    for (let y = 0; y < height; y += 1) {
      data[(y * width + x) * 4 + 3] = Math.round(sum / span);
      const outY = Math.max(0, y - radius);
      const inY = Math.min(height - 1, y + radius + 1);
      sum += tmp[inY * width + x] - tmp[outY * width + x];
    }
  }
}

/* options: { tolerance (10–90), feather (0–3), seedPoints: [{x,y}] pecahan 0–1 } */
function removeBackgroundFromCanvas(source, options) {
  const tolerance = (options && options.tolerance) || 36;
  const feather = options && options.feather !== undefined ? options.feather : 1;
  const seedPoints = (options && options.seedPoints) || [];
  const width = source.width; const height = source.height;
  const out = document.createElement('canvas');
  out.width = width; out.height = height;
  const context = out.getContext('2d');
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  const bgColors = estimateBackgroundColors(image);
  for (const point of seedPoints) {
    const x = Math.min(width - 1, Math.max(0, Math.round(point.x * (width - 1))));
    const y = Math.min(height - 1, Math.max(0, Math.round(point.y * (height - 1))));
    const i = (y * width + x) * 4;
    bgColors.push([data[i], data[i + 1], data[i + 2]]);
  }
  const total = width * height;
  const distBg = new Float32Array(total);
  for (let p = 0; p < total; p += 1) {
    const i = p * 4;
    let best = Infinity;
    for (const bg of bgColors) {
      const dist = colorDistance(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]);
      if (dist < best) best = dist;
    }
    distBg[p] = best;
  }
  /* Flood-fill dari tepi (dan titik klik): hanya daerah yang menyambung
     ke latar yang dihapus, jadi bagian objek yang sewarna latar tetapi
     tertutup objek (mis. kemeja putih) tidak ikut hilang. Gradasi latar
     diikuti lewat kemiripan dengan piksel tetangga. */
  const isBackground = new Uint8Array(total);
  const stack = new Int32Array(total);
  let stackSize = 0;
  const trySeed = (p) => {
    if (!isBackground[p]) { isBackground[p] = 1; stack[stackSize] = p; stackSize += 1; }
  };
  for (let x = 0; x < width; x += 1) {
    if (distBg[x] <= tolerance * 1.15) trySeed(x);
    const bottom = (height - 1) * width + x;
    if (distBg[bottom] <= tolerance * 1.15) trySeed(bottom);
  }
  for (let y = 0; y < height; y += 1) {
    const left = y * width;
    if (distBg[left] <= tolerance * 1.15) trySeed(left);
    const right = y * width + width - 1;
    if (distBg[right] <= tolerance * 1.15) trySeed(right);
  }
  for (const point of seedPoints) {
    const x = Math.min(width - 1, Math.max(0, Math.round(point.x * (width - 1))));
    const y = Math.min(height - 1, Math.max(0, Math.round(point.y * (height - 1))));
    trySeed(y * width + x);
  }
  const neighborLimit = tolerance * 0.3;
  const gradientLimit = tolerance * 1.5;
  while (stackSize > 0) {
    stackSize -= 1;
    const p = stack[stackSize];
    const x = p % width; const y = (p - x) / width;
    const i = p * 4;
    const neighbors = [];
    if (x > 0) neighbors.push(p - 1);
    if (x < width - 1) neighbors.push(p + 1);
    if (y > 0) neighbors.push(p - width);
    if (y < height - 1) neighbors.push(p + width);
    for (const q of neighbors) {
      if (isBackground[q]) continue;
      if (distBg[q] <= tolerance) { trySeed(q); continue; }
      if (distBg[q] <= gradientLimit) {
        const j = q * 4;
        if (colorDistance(data[i], data[i + 1], data[i + 2], data[j], data[j + 1], data[j + 2]) <= neighborLimit) {
          trySeed(q);
        }
      }
    }
  }
  let removed = 0;
  for (let p = 0; p < total; p += 1) {
    if (isBackground[p]) { data[p * 4 + 3] = 0; removed += 1; }
  }
  blurAlpha(image, feather);
  /* Kurangi sisa warna latar (despill) pada piksel tepi setengah transparan. */
  const bg = bgColors[0] || [255, 255, 255];
  for (let p = 0; p < total; p += 1) {
    const i = p * 4;
    const alpha = data[i + 3] / 255;
    if (alpha > 0.15 && alpha < 0.98) {
      for (let c = 0; c < 3; c += 1) {
        data[i + c] = Math.max(0, Math.min(255, Math.round((data[i + c] - bg[c] * (1 - alpha)) / alpha)));
      }
    }
  }
  context.putImageData(image, 0, 0);
  return { canvas: out, removedRatio: total ? removed / total : 0, bgColors };
}

/* options: { strength (0–100), brightness (-30–30) } */
function enhancePhotoCanvas(source, options) {
  const strength = Math.max(0, Math.min(100, (options && options.strength) || 0)) / 100;
  const brightness = ((options && options.brightness) || 0) * 2.55;
  const width = source.width; const height = source.height;
  const out = document.createElement('canvas');
  out.width = width; out.height = height;
  const context = out.getContext('2d');
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, width, height);
  const data = image.data;
  const total = width * height;
  /* Level otomatis ringan dari persentil kecerahan 1%–99%. */
  const histogram = new Uint32Array(256);
  for (let p = 0; p < total; p += 1) {
    const i = p * 4;
    histogram[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])] += 1;
  }
  let low = 0; let high = 255; let seen = 0;
  for (let v = 0; v < 256; v += 1) { seen += histogram[v]; if (seen >= total * 0.01) { low = v; break; } }
  seen = 0;
  for (let v = 255; v >= 0; v -= 1) { seen += histogram[v]; if (seen >= total * 0.01) { high = v; break; } }
  const stretch = high > low + 24 ? Math.min(1.3, 255 / (high - low)) : 1;
  const lowCapped = Math.min(low, 48);
  const contrast = 1 + 0.32 * strength;
  const saturation = 1 + 0.45 * strength;
  const denoiseBlend = 0.35 * strength;
  const original = new Uint8ClampedArray(data);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const p = y * width + x;
      const i = p * 4;
      for (let c = 0; c < 3; c += 1) {
        let value = original[i + c];
        if (denoiseBlend > 0) {
          const left = original[i + c - (x > 0 ? 4 : 0)];
          const right = original[i + c + (x < width - 1 ? 4 : 0)];
          const up = original[i + c - (y > 0 ? width * 4 : 0)];
          const down = original[i + c + (y < height - 1 ? width * 4 : 0)];
          const smooth = (value * 2 + left + right + up + down) / 6;
          value = value * (1 - denoiseBlend) + smooth * denoiseBlend;
        }
        value = value * (1 - strength) + (value - lowCapped) * stretch * strength;
        value = (value - 128) * contrast + 128 + brightness;
        data[i + c] = value;
      }
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      for (let c = 0; c < 3; c += 1) data[i + c] = gray + (data[i + c] - gray) * saturation;
    }
  }
  /* Penajaman unsharp sederhana (konvolusi 3×3). */
  const amount = 0.85 * strength;
  if (amount > 0.01) {
    const beforeSharpen = new Uint8ClampedArray(data);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c += 1) {
          const center = beforeSharpen[i + c];
          const neighbors = beforeSharpen[i + c - (x > 0 ? 4 : 0)] + beforeSharpen[i + c + (x < width - 1 ? 4 : 0)] +
            beforeSharpen[i + c - (y > 0 ? width * 4 : 0)] + beforeSharpen[i + c + (y < height - 1 ? width * 4 : 0)];
          data[i + c] = center + amount * (center - neighbors / 4);
        }
      }
    }
  }
  context.putImageData(image, 0, 0);
  return out;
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

  'word-pdf'(ws) {
    const input = fileInput('wordToPdfFile', '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document', false);
    const note = el('p', 'meta', 'Hasilnya PDF A4 dengan teks yang bisa diseleksi, dibuat langsung di perangkat Anda. ' +
      'Batasnya: ini bukan render persis Word — font diganti font standar, kop/header/footer dan nomor halaman asli tidak ikut, ' +
      'perataan serta tabel rumit bisa berubah. Untuk surat resmi yang harus persis, periksa hasil PDF-nya dulu sebelum dikirim. ' +
      'Hanya format .docx (Word lama .doc simpan ulang dulu sebagai .docx).');
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Ubah ke PDF & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      const [file] = requireFiles(input, 'file Word (.docx)');
      if (/\.doc$/i.test(file.name)) {
        throw new Error('File .doc (Word lama) belum didukung. Buka di Word lalu simpan sebagai .docx, kemudian coba lagi.');
      }
      warnLargeFiles([file], status);
      const result = await wordToPdf(await readFileBytes(file), baseName(file.name));
      const name = baseName(file.name) + '.pdf';
      downloadPdf(result.bytes, name);
      return 'Selesai. ' + name + ' (' + result.pages + ' halaman, ' + formatBytes(result.bytes.length) + ') sudah diunduh.' +
        (result.skippedImages ? ' ' + result.skippedImages + ' gambar berformat tidak didukung dilewati.' : '') +
        ' Periksa tata letaknya sebelum dipakai untuk surat resmi.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file Word (.docx)', input), note, button, status);
    return holder;
  },

  'pdf-word'(ws) {
    const input = fileInput('pdfToWordFile', 'application/pdf,.pdf', false);
    const note = el('p', 'meta', 'Teks PDF diambil dan disusun menjadi dokumen Word (.docx) sederhana yang bisa diedit, ' +
      'langsung di perangkat Anda. Batasnya: tata letak, tabel, kolom, kop, dan gambar tidak dipertahankan — yang diambil teksnya saja, ' +
      'judul ditebak dari ukuran huruf. PDF hasil scan tanpa lapisan teks tidak menghasilkan apa-apa karena alat ini tanpa OCR.');
    const status = el('p', 'status');
    const button = el('button', 'button primary', 'Ubah ke Word & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async (progress) => {
      const [file] = requireFiles(input, 'file PDF');
      warnLargeFiles([file], status);
      const result = await pdfToWord(await readFileBytes(file), baseName(file.name), progress);
      const name = baseName(file.name) + '.docx';
      downloadBlob(new Blob([result.bytes], {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      }), name);
      return 'Selesai. ' + name + ' (' + result.pages + ' halaman PDF menjadi ' + result.paragraphs +
        ' paragraf, ' + formatBytes(result.bytes.length) + ') sudah diunduh. Rapikan lagi di Word sebelum dipakai.';
    }));
    const holder = el('div');
    holder.append(field('Pilih file PDF', input), note, button, status);
    return holder;
  },

  'tanda-tangan'(ws) {
    const STORAGE_KEY = 'dishub-tanda-tangan-v1';
    const note = el('p', 'meta', 'Gambar tanda tangan Anda di kotak putih, atau unggah foto/gambar tanda tangan (PNG/JPG) — ' +
      'latar putihnya dibuat transparan sebisa mungkin. Lalu pilih halaman, klik atau seret tanda tangan pada pratinjau untuk mengatur posisi, ' +
      'atur ukurannya, dan unduh PDF hasilnya. Semua proses di perangkat Anda; file tidak diunggah. ' +
      'Penting: ini tanda tangan gambar tempelan, bukan tanda tangan elektronik tersertifikasi (TTE/PSrE), ' +
      'jadi tidak punya kekuatan pembuktian seperti TTE resmi.');
    const status = el('p', 'status');
    const pdfInput = fileInput('signPdfFile', 'application/pdf,.pdf', false);
    const pageSelect = selectInput('signPdfPage', [['0', 'Pilih PDF dulu']]);
    pageSelect.disabled = true;

    /* --- Sumber tanda tangan: kanvas gambar --- */
    const board = el('canvas', 'sign-board');
    board.width = 900; board.height = 340;
    board.setAttribute('aria-label', 'Kotak menggambar tanda tangan');
    const boardContext = board.getContext('2d');
    function clearBoard() {
      boardContext.fillStyle = '#ffffff';
      boardContext.fillRect(0, 0, board.width, board.height);
    }
    clearBoard();
    let hasDrawing = false;
    let drawing = false;
    let lastPoint = null;
    const inkColor = selectInput('signInkColor', [['#14213d', 'Tinta biru tua'], ['#111111', 'Tinta hitam']]);
    const inkWidth = el('input');
    inkWidth.type = 'range'; inkWidth.id = 'signInkWidth';
    inkWidth.min = '2'; inkWidth.max = '8'; inkWidth.step = '1'; inkWidth.value = '4';
    function boardPoint(event) {
      const rect = board.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * (board.width / rect.width),
        y: (event.clientY - rect.top) * (board.height / rect.height)
      };
    }
    board.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      board.setPointerCapture(event.pointerId);
      drawing = true;
      lastPoint = boardPoint(event);
    });
    board.addEventListener('pointermove', (event) => {
      if (!drawing) return;
      event.preventDefault();
      const point = boardPoint(event);
      boardContext.strokeStyle = inkColor.value;
      boardContext.lineWidth = Number(inkWidth.value) * 1.6;
      boardContext.lineCap = 'round';
      boardContext.lineJoin = 'round';
      boardContext.beginPath();
      boardContext.moveTo(lastPoint.x, lastPoint.y);
      boardContext.lineTo(point.x, point.y);
      boardContext.stroke();
      lastPoint = point;
      hasDrawing = true;
    });
    ['pointerup', 'pointercancel'].forEach((type) => board.addEventListener(type, () => { drawing = false; }));

    const useDrawingButton = el('button', 'button secondary', 'Pakai gambar ini');
    useDrawingButton.type = 'button';
    const clearDrawingButton = el('button', 'button ghost', 'Ulangi gambar');
    clearDrawingButton.type = 'button';
    clearDrawingButton.addEventListener('click', () => { clearBoard(); hasDrawing = false; });
    const imageInput = fileInput('signImageFile', 'image/png,image/jpeg,.png,.jpg,.jpeg', false);

    /* --- Keadaan tanda tangan terpilih + pratinjau halaman --- */
    let signatureDataUrl = '';
    let signatureAspect = 0.35; // tinggi / lebar
    let pdfFile = null;
    let pdfBytes = null;
    let pageAspect = 0.707; // lebar / tinggi halaman (A4)
    const position = { x: 0.56, y: 0.7, w: 0.34 };
    const previewWrap = el('div', 'sign-preview-wrap');
    previewWrap.hidden = true;
    const previewImage = el('img', 'sign-preview-page');
    previewImage.alt = 'Pratinjau halaman PDF';
    const overlay = el('img', 'sign-overlay');
    overlay.alt = 'Tanda tangan (seret untuk memindah)';
    overlay.draggable = false;
    previewWrap.append(previewImage, overlay);
    const sizeRange = el('input');
    sizeRange.type = 'range'; sizeRange.id = 'signSize';
    sizeRange.min = '12'; sizeRange.max = '65'; sizeRange.step = '1'; sizeRange.value = '34';
    const savedNote = el('p', 'meta');
    const deleteSavedButton = el('button', 'button ghost small', 'Hapus tanda tangan tersimpan');
    deleteSavedButton.type = 'button';
    deleteSavedButton.hidden = true;

    function clampPosition() {
      position.w = Math.max(0.1, Math.min(0.7, position.w));
      const heightRatio = position.w * signatureAspect * pageAspect;
      position.x = Math.max(0, Math.min(1 - position.w, position.x));
      position.y = Math.max(0, Math.min(Math.max(0, 1 - heightRatio), position.y));
    }
    function drawOverlay() {
      clampPosition();
      overlay.style.left = (position.x * 100) + '%';
      overlay.style.top = (position.y * 100) + '%';
      overlay.style.width = (position.w * 100) + '%';
      overlay.hidden = !signatureDataUrl;
    }
    function setSignature(dataUrl, aspect, message) {
      signatureDataUrl = dataUrl;
      signatureAspect = aspect || 0.35;
      overlay.src = dataUrl;
      drawOverlay();
      try {
        localStorage.setItem(STORAGE_KEY, dataUrl);
        savedNote.textContent = 'Tanda tangan terakhir tersimpan hanya di perangkat ini (browser ini), supaya tidak perlu menggambar ulang. ' +
          'Di HP/laptop bersama, hapus setelah selesai.';
        deleteSavedButton.hidden = false;
      } catch (error) {
        savedNote.textContent = 'Tanda tangan tidak bisa disimpan di perangkat ini (penyimpanan browser penuh/diblokir); tetap bisa dipakai sekarang.';
        deleteSavedButton.hidden = true;
      }
      if (message) { status.className = 'status'; status.textContent = message; }
    }
    function signatureFromCanvas(canvas, message) {
      const processed = makeSignatureTransparent(canvas);
      if (!processed) throw new Error('Tanda tangan tidak terbaca. Gambar lebih tebal/gelap, atau unggah gambar tanda tangan yang jelas di atas latar putih.');
      setSignature(processed.toDataURL('image/png'), processed.height / processed.width, message);
    }
    useDrawingButton.addEventListener('click', () => {
      try {
        if (!hasDrawing) throw new Error('Gambar dulu tanda tangan Anda di kotak putih, lalu tekan "Pakai gambar ini".');
        const copy = document.createElement('canvas');
        copy.width = board.width; copy.height = board.height;
        copy.getContext('2d').drawImage(board, 0, 0);
        signatureFromCanvas(copy, 'Tanda tangan dari gambar siap. Sekarang pilih PDF dan atur posisinya pada pratinjau.');
      } catch (error) {
        status.className = 'status error';
        status.textContent = friendlyError(error);
      }
    });
    imageInput.addEventListener('change', async () => {
      const [file] = Array.from(imageInput.files || []);
      if (!file) return;
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        signatureFromCanvas(canvas, 'Tanda tangan dari unggahan siap, latar putih dibuat transparan. Sekarang pilih PDF dan atur posisinya.');
      } catch (error) {
        status.className = 'status error';
        status.textContent = 'Gambar tanda tangan tidak terbaca. Gunakan PNG/JPG tanda tangan gelap di atas latar putih.';
      }
    });
    deleteSavedButton.addEventListener('click', () => {
      try { localStorage.removeItem(STORAGE_KEY); } catch (error) { /* abaikan */ }
      signatureDataUrl = '';
      overlay.removeAttribute('src');
      drawOverlay();
      savedNote.textContent = 'Tanda tangan tersimpan sudah dihapus dari perangkat ini.';
      deleteSavedButton.hidden = true;
    });

    /* Tanda tangan tersimpan dari kunjungan sebelumnya. */
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const probe = new Image();
        probe.onload = () => setSignature(saved, probe.naturalHeight / Math.max(1, probe.naturalWidth),
          'Tanda tangan tersimpan di perangkat ini dimuat. Gambar/unggah baru bila ingin mengganti.');
        probe.src = saved;
      }
    } catch (error) { /* localStorage tidak tersedia: abaikan */ }

    async function renderPreview() {
      if (!pdfBytes) return;
      const doc = await openPdfJs(pdfBytes);
      const pageNumber = Number(pageSelect.value) + 1;
      const { canvas, page } = await renderPageToCanvas(doc, pageNumber, 1.4);
      const viewport = page.getViewport({ scale: 1 });
      pageAspect = viewport.width / viewport.height;
      previewImage.src = canvas.toDataURL('image/jpeg', 0.88);
      previewWrap.hidden = false;
      drawOverlay();
    }
    pdfInput.addEventListener('change', async () => {
      const [file] = Array.from(pdfInput.files || []);
      if (!file) return;
      pdfFile = file;
      warnLargeFiles([file], status);
      status.className = 'status';
      status.textContent = 'Memuat PDF…';
      try {
        pdfBytes = await readFileBytes(file);
        const doc = await openPdfJs(pdfBytes);
        pageSelect.textContent = '';
        for (let i = 0; i < doc.numPages; i += 1) {
          const option = el('option', '', 'Halaman ' + (i + 1) + ' dari ' + doc.numPages);
          option.value = String(i);
          pageSelect.appendChild(option);
        }
        pageSelect.value = String(doc.numPages - 1); // tanda tangan biasanya di halaman terakhir
        pageSelect.disabled = false;
        await renderPreview();
        status.textContent = 'PDF dimuat (' + doc.numPages + ' halaman). Klik pratinjau untuk menaruh tanda tangan, atau seret tanda tangannya.';
      } catch (error) {
        pdfBytes = null;
        previewWrap.hidden = true;
        status.className = 'status error';
        status.textContent = friendlyError(error);
      }
    });
    pageSelect.addEventListener('change', () => {
      renderPreview().catch((error) => {
        status.className = 'status error';
        status.textContent = friendlyError(error);
      });
    });
    sizeRange.addEventListener('input', () => {
      position.w = Number(sizeRange.value) / 100;
      drawOverlay();
    });

    /* Klik pratinjau: pindah ke titik klik. Seret overlay: geser. */
    let dragOffset = null;
    function previewPoint(event) {
      const rect = previewWrap.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height
      };
    }
    previewWrap.addEventListener('pointerdown', (event) => {
      if (!signatureDataUrl) return;
      event.preventDefault();
      previewWrap.setPointerCapture(event.pointerId);
      const point = previewPoint(event);
      if (event.target === overlay) {
        dragOffset = { x: point.x - position.x, y: point.y - position.y };
      } else {
        const heightRatio = position.w * signatureAspect * pageAspect;
        position.x = point.x - position.w / 2;
        position.y = point.y - heightRatio / 2;
        dragOffset = { x: position.w / 2, y: heightRatio / 2 };
        drawOverlay();
      }
    });
    previewWrap.addEventListener('pointermove', (event) => {
      if (!dragOffset) return;
      event.preventDefault();
      const point = previewPoint(event);
      position.x = point.x - dragOffset.x;
      position.y = point.y - dragOffset.y;
      drawOverlay();
    });
    ['pointerup', 'pointercancel'].forEach((type) => previewWrap.addEventListener(type, () => { dragOffset = null; }));

    const button = el('button', 'button primary', 'Tempel tanda tangan & unduh');
    button.type = 'button';
    button.addEventListener('click', () => runTask(button, status, async () => {
      if (!pdfFile || !pdfBytes) throw new Error('Pilih dulu file PDF yang akan ditandatangani.');
      if (!signatureDataUrl) throw new Error('Buat dulu tanda tangannya: gambar di kotak putih lalu "Pakai gambar ini", atau unggah gambar tanda tangan.');
      const pngBytes = new Uint8Array(await (await fetch(signatureDataUrl)).arrayBuffer());
      const result = await signPdf(pdfBytes, pngBytes, {
        pageIndex: Number(pageSelect.value),
        xRatio: position.x, yTopRatio: position.y, widthRatio: position.w
      });
      const name = baseName(pdfFile.name) + '-ditandatangani.pdf';
      downloadPdf(result.bytes, name);
      return 'Selesai. Tanda tangan ditempel di halaman ' + result.page + ' dari ' + result.pages +
        ', disimpan sebagai ' + name + ' (' + formatBytes(result.bytes.length) + '). Periksa posisinya sebelum dikirim.';
    }));

    const drawActions = el('div', 'sign-actions');
    drawActions.append(useDrawingButton, clearDrawingButton);
    const holder = el('div');
    holder.append(
      note,
      field('1. Gambar tanda tangan (sentuh/mouse)', board),
      field('Warna tinta', inkColor),
      field('Ketebalan garis (geser: kanan lebih tebal)', inkWidth),
      drawActions,
      field('Atau unggah gambar tanda tangan (PNG/JPG)', imageInput),
      savedNote, deleteSavedButton,
      field('2. Pilih file PDF', pdfInput),
      field('Halaman yang ditandatangani', pageSelect),
      previewWrap,
      field('Ukuran tanda tangan (geser: kanan lebih besar)', sizeRange),
      button, status
    );
    return holder;
  },

  'hapus-latar'(ws) {
    const note = el('p', 'meta', 'Pilih foto, latarnya dibuat transparan dan hasilnya diunduh sebagai PNG. ' +
      'Alat ini membaca warna latar dari tepi foto, jadi hasil terbaik untuk latar polos atau kontras dengan objeknya ' +
      '(foto formal, produk, logo). Latar ramai, rambut halus, atau objek yang warnanya mirip latar bisa kurang rapi — ' +
      'naikkan/turunkan toleransi, klik bagian latar yang masih tersisa, atau rapikan dengan kuas hapus/pulihkan. ' +
      'Foto diproses di perangkat Anda dan tidak diunggah; sisi terpanjang hasil maks. ' + PHOTO_MAX_SIDE + ' px agar HP tidak berat.');
    const status = el('p', 'status');
    const input = fileInput('removeBgFile', 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp', false);
    const tolerance = el('input');
    tolerance.type = 'range'; tolerance.id = 'removeBgTolerance';
    tolerance.min = '10'; tolerance.max = '90'; tolerance.step = '1'; tolerance.value = '36';
    const feather = el('input');
    feather.type = 'range'; feather.id = 'removeBgFeather';
    feather.min = '0'; feather.max = '3'; feather.step = '1'; feather.value = '1';
    const mode = selectInput('removeBgMode', [
      ['klik', 'Klik latar yang masih tersisa'],
      ['hapus', 'Kuas hapus (seret)'],
      ['pulihkan', 'Kuas pulihkan (seret)']
    ]);
    const brushSize = el('input');
    brushSize.type = 'range'; brushSize.id = 'removeBgBrush';
    brushSize.min = '8'; brushSize.max = '120'; brushSize.step = '2'; brushSize.value = '40';
    const previewWrap = el('div', 'foto-preview-wrap');
    previewWrap.hidden = true;
    const processButton = el('button', 'button primary', 'Hapus latar');
    processButton.type = 'button';
    processButton.disabled = true;
    const downloadButton = el('button', 'button secondary', 'Unduh PNG transparan');
    downloadButton.type = 'button';
    downloadButton.disabled = true;

    let photoFile = null;
    let sourceCanvas = null;
    let resultCanvas = null;
    const seedPoints = [];

    function showCanvas(canvas) {
      previewWrap.textContent = '';
      canvas.className = 'foto-preview';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', 'Pratinjau hasil hapus latar di atas papan catur transparansi');
      previewWrap.appendChild(canvas);
      previewWrap.hidden = false;
    }
    function process(message) {
      if (!sourceCanvas) throw new Error('Pilih dulu foto yang latarnya akan dihapus.');
      const result = removeBackgroundFromCanvas(sourceCanvas, {
        tolerance: Number(tolerance.value),
        feather: Number(feather.value),
        seedPoints
      });
      resultCanvas = result.canvas;
      showCanvas(resultCanvas);
      downloadButton.disabled = false;
      const percent = Math.round(result.removedRatio * 100);
      if (result.removedRatio < 0.02) {
        return 'Hampir tidak ada latar yang terhapus (' + percent + '%). Latar foto ini mungkin tidak polos/kontras. ' +
          'Naikkan toleransi atau klik bagian latarnya, lalu coba lagi.';
      }
      if (result.removedRatio > 0.97) {
        return 'Hampir seluruh foto terhapus (' + percent + '%). Toleransi terlalu tinggi atau objek sewarna latar. ' +
          'Turunkan toleransi lalu tekan Hapus latar lagi.';
      }
      return (message || 'Latar terhapus') + ' (' + percent + '% area foto). Periksa tepinya pada papan catur, ' +
        'rapikan dengan kuas bila perlu, lalu unduh PNG-nya.';
    }
    input.addEventListener('change', async () => {
      const [file] = Array.from(input.files || []);
      if (!file) return;
      photoFile = file;
      seedPoints.length = 0;
      warnLargeFiles([file], status);
      status.className = 'status';
      status.textContent = 'Memuat foto…';
      try {
        const loaded = await loadPhotoCanvas(file);
        sourceCanvas = loaded.canvas;
        processButton.disabled = false;
        status.textContent = process('Foto dimuat dan latar terhapus') +
          (loaded.scaled ? ' Foto diperkecil ke maks. ' + PHOTO_MAX_SIDE + ' px agar ringan.' : '');
      } catch (error) {
        sourceCanvas = null;
        processButton.disabled = true;
        downloadButton.disabled = true;
        status.className = 'status error';
        status.textContent = 'Foto tidak terbaca. Gunakan JPG, PNG, atau WebP.';
      }
    });
    processButton.addEventListener('click', () => runTask(processButton, status, async () => process()));
    let reprocessTimer = null;
    [tolerance, feather].forEach((control) => control.addEventListener('input', () => {
      if (!sourceCanvas) return;
      clearTimeout(reprocessTimer);
      reprocessTimer = setTimeout(() => {
        try { status.className = 'status'; status.textContent = process('Hasil diperbarui'); }
        catch (error) { status.className = 'status error'; status.textContent = friendlyError(error); }
      }, 250);
    }));

    /* Klik latar = titik contoh warna tambahan. Kuas = hapus/pulihkan manual.
       Mengubah toleransi/klik memproses ulang dari foto asli, jadi goresan
       kuas sebelumnya hilang — lakukan kuas paling akhir. */
    let brushing = false;
    function previewPoint(event) {
      const rect = resultCanvas.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
        px: (event.clientX - rect.left) * (resultCanvas.width / rect.width),
        py: (event.clientY - rect.top) * (resultCanvas.height / rect.height),
        scale: resultCanvas.width / rect.width
      };
    }
    function brushAt(event) {
      const point = previewPoint(event);
      const radius = (Number(brushSize.value) / 2) * point.scale;
      const context = resultCanvas.getContext('2d');
      context.save();
      context.beginPath();
      context.arc(point.px, point.py, radius, 0, Math.PI * 2);
      context.clip();
      if (mode.value === 'hapus') {
        context.globalCompositeOperation = 'destination-out';
        context.fillRect(point.px - radius, point.py - radius, radius * 2, radius * 2);
      } else {
        context.globalCompositeOperation = 'source-over';
        context.drawImage(sourceCanvas, 0, 0);
      }
      context.restore();
    }
    previewWrap.addEventListener('pointerdown', (event) => {
      if (!resultCanvas) return;
      event.preventDefault();
      previewWrap.setPointerCapture(event.pointerId);
      if (mode.value === 'klik') {
        const point = previewPoint(event);
        seedPoints.push({ x: point.x, y: point.y });
        try { status.className = 'status'; status.textContent = process('Titik latar ditambah, hasil diperbarui'); }
        catch (error) { status.className = 'status error'; status.textContent = friendlyError(error); }
      } else {
        brushing = true;
        brushAt(event);
      }
    });
    previewWrap.addEventListener('pointermove', (event) => {
      if (!brushing || !resultCanvas) return;
      event.preventDefault();
      brushAt(event);
    });
    ['pointerup', 'pointercancel'].forEach((type) => previewWrap.addEventListener(type, () => { brushing = false; }));

    downloadButton.addEventListener('click', () => runTask(downloadButton, status, async () => {
      if (!resultCanvas || !photoFile) throw new Error('Pilih foto dan hapus latarnya dulu, lalu unduh.');
      const name = baseName(photoFile.name) + '-tanpa-latar.png';
      downloadBlob(await canvasToBlob(resultCanvas, 'image/png'), name);
      return 'Selesai. ' + name + ' (' + resultCanvas.width + ' × ' + resultCanvas.height +
        ' px, PNG transparan) sudah diunduh.';
    }));

    const actions = el('div', 'foto-actions');
    actions.append(processButton, downloadButton);
    const holder = el('div');
    holder.append(
      note,
      field('Pilih foto (JPG/PNG/WebP)', input),
      field('Toleransi warna latar (geser: kanan menghapus lebih banyak)', tolerance),
      field('Kehalusan tepi (geser: kanan lebih halus)', feather),
      field('Mode sentuh pada pratinjau', mode),
      field('Ukuran kuas (untuk mode kuas)', brushSize),
      previewWrap,
      actions, status
    );
    return holder;
  },

  'penjernih-foto'(ws) {
    const note = el('p', 'meta', 'Menajamkan, mencerahkan, dan menghidupkan warna foto langsung di perangkat Anda; ' +
      'foto tidak diunggah. Ini peningkatan sederhana (kontras, saturasi, ketajaman, penghalus noise ringan), ' +
      'bukan AI penambah resolusi — foto yang sangat buram tidak bisa menjadi tajam sempurna. ' +
      'Geser pembanding untuk melihat sebelum/sesudah. Sisi terpanjang hasil maks. ' + PHOTO_MAX_SIDE + ' px.');
    const status = el('p', 'status');
    const input = fileInput('enhanceFile', 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp', false);
    const strength = el('input');
    strength.type = 'range'; strength.id = 'enhanceStrength';
    strength.min = '0'; strength.max = '100'; strength.step = '1'; strength.value = '55';
    const brightness = el('input');
    brightness.type = 'range'; brightness.id = 'enhanceBrightness';
    brightness.min = '-30'; brightness.max = '30'; brightness.step = '1'; brightness.value = '0';
    const compare = el('input');
    compare.type = 'range'; compare.id = 'enhanceCompare';
    compare.min = '0'; compare.max = '100'; compare.step = '1'; compare.value = '50';
    const format = selectInput('enhanceFormat', [
      ['jpg', 'JPG — ukuran lebih kecil (disarankan)'],
      ['png', 'PNG — tanpa kompresi, ukuran besar']
    ]);
    const compareWrap = el('div', 'foto-compare-wrap');
    compareWrap.hidden = true;
    const afterHolder = el('div', 'foto-compare-after');
    const beforeHolder = el('div', 'foto-compare-before');
    const beforeLabel = el('span', 'foto-compare-label foto-compare-label-before', 'Sebelum');
    const afterLabel = el('span', 'foto-compare-label foto-compare-label-after', 'Sesudah');
    compareWrap.append(afterHolder, beforeHolder, beforeLabel, afterLabel);
    const downloadButton = el('button', 'button primary', 'Unduh foto hasil');
    downloadButton.type = 'button';
    downloadButton.disabled = true;

    let photoFile = null;
    let sourceCanvas = null;
    let resultCanvas = null;

    function applyCompare() {
      const value = Number(compare.value);
      beforeHolder.style.clipPath = 'inset(0 ' + (100 - value) + '% 0 0)';
      beforeLabel.hidden = value < 12;
      afterLabel.hidden = value > 88;
    }
    function process() {
      if (!sourceCanvas) return;
      resultCanvas = enhancePhotoCanvas(sourceCanvas, {
        strength: Number(strength.value),
        brightness: Number(brightness.value)
      });
      resultCanvas.className = 'foto-preview';
      resultCanvas.setAttribute('role', 'img');
      resultCanvas.setAttribute('aria-label', 'Pratinjau foto sesudah dijernihkan');
      afterHolder.textContent = '';
      afterHolder.appendChild(resultCanvas);
      downloadButton.disabled = false;
      applyCompare();
    }
    input.addEventListener('change', async () => {
      const [file] = Array.from(input.files || []);
      if (!file) return;
      photoFile = file;
      warnLargeFiles([file], status);
      status.className = 'status';
      status.textContent = 'Memuat foto…';
      try {
        const loaded = await loadPhotoCanvas(file);
        sourceCanvas = loaded.canvas;
        const beforeCanvas = document.createElement('canvas');
        beforeCanvas.width = sourceCanvas.width;
        beforeCanvas.height = sourceCanvas.height;
        beforeCanvas.className = 'foto-preview';
        beforeCanvas.setAttribute('aria-hidden', 'true');
        beforeCanvas.getContext('2d').drawImage(sourceCanvas, 0, 0);
        beforeHolder.textContent = '';
        beforeHolder.appendChild(beforeCanvas);
        compareWrap.hidden = false;
        process();
        status.textContent = 'Foto dimuat (' + sourceCanvas.width + ' × ' + sourceCanvas.height + ' px). ' +
          'Atur kekuatan penjernih, geser pembanding sebelum/sesudah, lalu unduh.' +
          (loaded.scaled ? ' Foto diperkecil ke maks. ' + PHOTO_MAX_SIDE + ' px agar ringan.' : '');
      } catch (error) {
        sourceCanvas = null;
        downloadButton.disabled = true;
        status.className = 'status error';
        status.textContent = 'Foto tidak terbaca. Gunakan JPG, PNG, atau WebP.';
      }
    });
    let processTimer = null;
    [strength, brightness].forEach((control) => control.addEventListener('input', () => {
      if (!sourceCanvas) return;
      clearTimeout(processTimer);
      processTimer = setTimeout(process, 180);
    }));
    compare.addEventListener('input', applyCompare);
    downloadButton.addEventListener('click', () => runTask(downloadButton, status, async () => {
      if (!resultCanvas || !photoFile) throw new Error('Pilih dulu foto yang akan dijernihkan.');
      const isPng = format.value === 'png';
      const name = baseName(photoFile.name) + '-jernih.' + (isPng ? 'png' : 'jpg');
      const blob = await canvasToBlob(resultCanvas, isPng ? 'image/png' : 'image/jpeg', 0.92);
      downloadBlob(blob, name);
      return 'Selesai. ' + name + ' (' + resultCanvas.width + ' × ' + resultCanvas.height +
        ' px, ' + formatBytes(blob.size) + ') sudah diunduh.';
    }));

    const holder = el('div');
    holder.append(
      note,
      field('Pilih foto (JPG/PNG/WebP)', input),
      field('Kekuatan penjernih (geser: kanan lebih kuat)', strength),
      field('Kecerahan tambahan (geser: kanan lebih terang)', brightness),
      field('Pembanding sebelum/sesudah (geser)', compare),
      compareWrap,
      field('Format unduhan', format),
      downloadButton, status
    );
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
  wordToPdf, pdfToWord, loadMammothVendor, signPdf, makeSignatureTransparent,
  buildQrCanvas, loadQrVendor, removeBackgroundFromCanvas, enhancePhotoCanvas,
  estimateBackgroundColors, loadPhotoCanvas
};
