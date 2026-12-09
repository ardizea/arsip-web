'use strict';

// Konfigurasi publik untuk aplikasi web statis.
// BACKEND_URL backend privat Apps Script (ter-deploy 10 Des 2026).
// GOOGLE_CLIENT_ID adalah OAuth Client ID publik untuk Google Identity Services.
//
// Keduanya adalah konfigurasi publik, bukan rahasia. Jangan pernah menulis
// password, token sesi, API key rahasia, client secret, atau kredensial lain
// di file ini.
window.ARSIP_CONFIG = Object.freeze({
  BACKEND_URL: 'https://script.google.com/macros/s/AKfycbx8die5KxHoChtquOQVTyu0uXjzTez9AMGwctPorXRgPMBik8IrwWJKAXLk2U54PXHe/exec',
  GOOGLE_CLIENT_ID: '749682170961-mlvgml8b2tgponsjcg66gshn95o33kkn.apps.googleusercontent.com'
});
