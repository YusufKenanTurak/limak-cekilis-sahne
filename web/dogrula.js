(function () {
'use strict';
const baseMeta = document.querySelector('meta[name="public-base"]');
const base = !baseMeta || baseMeta.content === '/' ? '' : baseMeta.content.replace(/\/$/, '');
const form = document.getElementById('form');
const out = document.getElementById('out');
form.onsubmit = async event => {
  event.preventDefault();
  out.className = '';
  out.textContent = 'Hesaplanıyor…';
  const body = new FormData();
  body.append('excel', form.excel.files[0], form.excel.files[0].name);
  body.append('sonuc', form.sonuc.files[0], form.sonuc.files[0].name);
  if (form.haric.files[0]) body.append('haric', form.haric.files[0], form.haric.files[0].name);
  try {
    const response = await fetch(base + '/api/dogrula', { method: 'POST', headers: { 'X-Cekilis': '1' }, body });
    const report = await response.json();
    out.className = report.ok ? 'ok' : 'bad';
    out.textContent = (report.lines || [report.error || 'Doğrulama tamamlanamadı.']).join('\n');
  } catch {
    out.className = 'bad';
    out.textContent = 'Doğrulama tamamlanamadı.';
  }
};
})();
