'use strict';

// Mode gelap portal. File kecil ini dimuat tanpa defer di <head> sebelum
// styles.css agar tema yang benar langsung dipakai sejak render pertama
// (tidak ada kedip terang/gelap). Kunjungan pertama mengikuti preferensi
// sistem; pilihan pengguna disimpan di localStorage perangkat ini saja.
(function () {
  var STORAGE_KEY = 'portal.theme.v1';
  var root = document.documentElement;

  function storedTheme() {
    try {
      var value = window.localStorage.getItem(STORAGE_KEY);
      return value === 'dark' || value === 'light' ? value : null;
    } catch (err) {
      return null;
    }
  }

  function systemTheme() {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (err) {
      return 'light';
    }
  }

  function apply(theme) {
    root.setAttribute('data-theme', theme);
    var toggle = document.querySelector('#themeToggle');
    if (toggle) {
      var isDark = theme === 'dark';
      toggle.textContent = isDark ? 'Mode terang' : 'Mode gelap';
      toggle.setAttribute('aria-pressed', String(isDark));
      toggle.setAttribute('aria-label', isDark ? 'Beralih ke mode terang' : 'Beralih ke mode gelap');
    }
  }

  apply(storedTheme() || systemTheme());

  document.addEventListener('DOMContentLoaded', function () {
    apply(root.getAttribute('data-theme') || 'light');
    var toggle = document.querySelector('#themeToggle');
    if (!toggle) return;
    toggle.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch (err) {
        // Penyimpanan ditolak browser: tema tetap berlaku untuk halaman ini.
      }
    });
  });

  // Selama pengguna belum memilih sendiri, ikuti perubahan tema sistem.
  try {
    var media = window.matchMedia('(prefers-color-scheme: dark)');
    var onSystemChange = function () {
      if (!storedTheme()) apply(systemTheme());
    };
    if (media.addEventListener) media.addEventListener('change', onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  } catch (err) {
    // matchMedia tidak tersedia: tema awal tetap dipakai.
  }
})();
