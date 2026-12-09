'use strict';

// Konfigurasi publik untuk aplikasi web statis.
// BACKEND_URL backend privat Apps Script (ter-deploy 10 Des 2026).
// GOOGLE_CLIENT_ID adalah OAuth Client ID publik untuk Google Identity Services.
//
// Keduanya adalah konfigurasi publik, bukan rahasia. Jangan pernah menulis
// password, token sesi, API key rahasia, client secret, atau kredensial lain
// di file ini.
window.ARSIP_CONFIG = Object.freeze({
  BACKEND_URL: 'https://script.google.com/macros/s/AKfycbx3VEDB_JrEqIthZ7rInL2vMVu0SY2mGXDYYynsYrfTT2y7muCZZQjEtbK_ntw_V335/exec',
  GOOGLE_CLIENT_ID: '749682170961-mlvgml8b2tgponsjcg66gshn95o33kkn.apps.googleusercontent.com'
});
