'use strict';

/*
 * Menu 3 — Template format surat/dokumen kantor.
 *
 * Halaman ini memakai login yang sama persis seperti Arsip (diatur app.js):
 * daftar template hanya tampil setelah akun disetujui admin.
 *
 * Cara menambah template asli nanti (setelah format dikirim admin):
 * 1. Upload file format ke folder Drive khusus template (BUKAN ke repo
 *    publik ini — template berkop resmi harus terlindungi login).
 * 2. Isi `fileId` entri di bawah dengan ID file Drive tersebut, hapus
 *    tanda contoh dengan mengosongkan `contoh`, sesuaikan nama/keterangan/
 *    format. Entri baru tinggal ditambah ke kategori yang sesuai.
 * 3. Unduhan berjalan lewat window.PortalDownloadDriveFile (app.js) yang
 *    meminta isi file ke backend dengan sesi login. PERHATIAN: backend
 *    ter-deploy saat ini hanya mengizinkan fileContent untuk file di folder
 *    arsip terdaftar/indeks, jadi sebelum fileId pertama diisi, backend
 *    perlu endpoint/otorisasi template tersendiri. Lihat README.md.
 */

const TEMPLATE_KATEGORI = [
  {
    nama: 'Surat',
    template: [
      {
        nama: 'Kop Surat Dinas',
        keterangan: 'Kop surat resmi Dinas Perhubungan untuk surat keluar.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      },
      {
        nama: 'Surat Undangan Rapat',
        keterangan: 'Format undangan rapat internal/eksternal.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      },
      {
        nama: 'Surat Tugas',
        keterangan: 'Format surat tugas pegawai.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      }
    ]
  },
  {
    nama: 'Perjalanan Dinas',
    template: [
      {
        nama: 'SPT (Surat Perintah Tugas)',
        keterangan: 'Format SPT perjalanan dinas.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      },
      {
        nama: 'SPPD (Surat Perintah Perjalanan Dinas)',
        keterangan: 'Format SPPD beserta lembar pengesahan.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      }
    ]
  },
  {
    nama: 'Berita Acara & Notulen',
    template: [
      {
        nama: 'Berita Acara',
        keterangan: 'Format berita acara kegiatan/serah terima.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      },
      {
        nama: 'Notulen Rapat',
        keterangan: 'Format notulen hasil rapat.',
        format: 'DOCX',
        fileId: '',
        contoh: true
      }
    ]
  },
  {
    nama: 'Lainnya',
    template: [
      {
        nama: 'Daftar Hadir',
        keterangan: 'Format daftar hadir rapat/kegiatan.',
        format: 'XLSX',
        fileId: '',
        contoh: true
      }
    ]
  }
];

(function initTemplate() {
  const listElement = document.querySelector('#templateList');
  const queryElement = document.querySelector('#templateQuery');
  const statusElement = document.querySelector('#templateStatus');
  if (!listElement || !queryElement || !statusElement) return;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function setStatus(message, error = false) {
    statusElement.textContent = message;
    statusElement.classList.toggle('error', error);
  }

  async function unduhTemplate(item, button) {
    if (!item.fileId) {
      setStatus(`“${item.nama}” masih contoh — format aslinya belum tersedia.`, true);
      return;
    }
    const labelAwal = button.textContent;
    button.disabled = true;
    button.textContent = 'Menyiapkan…';
    setStatus(`Menyiapkan unduhan “${item.nama}”…`);
    try {
      const hasil = await window.PortalDownloadDriveFile(item.fileId, item.nama);
      setStatus(`Download disiapkan: ${hasil.name}.`);
    } catch (error) {
      console.error(error);
      setStatus(error.message || 'Unduhan gagal disiapkan.', true);
    } finally {
      button.disabled = false;
      button.textContent = labelAwal;
    }
  }

  function kartuTemplate(item) {
    const card = el('article', 'result-card');
    const top = el('div', 'result-top');
    const heading = document.createElement('div');
    heading.append(el('h3', '', item.nama));
    if (item.keterangan) heading.append(el('p', '', item.keterangan));
    top.append(heading, el('span', 'badge', item.format || 'File'));
    card.append(top);

    if (item.contoh || !item.fileId) {
      card.append(el('p', 'meta template-contoh', 'Contoh — format asli menyusul'));
    }

    const actions = el('div', 'result-actions');
    const button = el('button', 'button primary', 'Unduh');
    button.type = 'button';
    button.setAttribute('aria-label', `Unduh template ${item.nama}`);
    if (!item.fileId) {
      button.disabled = true;
      button.title = 'Format asli belum tersedia';
    } else {
      button.addEventListener('click', () => unduhTemplate(item, button));
    }
    actions.append(button);
    card.append(actions);
    return card;
  }

  function render() {
    const kata = queryElement.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    listElement.replaceChildren();
    let total = 0;

    for (const kategori of TEMPLATE_KATEGORI) {
      const cocok = kategori.template.filter((item) => {
        const teks = `${kategori.nama} ${item.nama} ${item.keterangan} ${item.format}`.toLowerCase();
        return kata.every((k) => teks.includes(k));
      });
      if (!cocok.length) continue;
      total += cocok.length;

      const section = el('section', 'template-kategori');
      section.append(el('h3', 'template-kategori-judul', kategori.nama));
      const grid = el('div', 'results');
      for (const item of cocok) grid.append(kartuTemplate(item));
      section.append(grid);
      listElement.append(section);
    }

    if (!total) {
      listElement.append(el('div', 'empty', 'Tidak ada template yang cocok dengan kata kunci.'));
    }
  }

  let timer;
  queryElement.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });

  render();
})();
