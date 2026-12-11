'use strict';
const baseMeta = document.querySelector('meta[name="public-base"]');
const base = !baseMeta || baseMeta.content === '/' ? '' : baseMeta.content.replace(/\/$/, '');
fetch(base + '/api/sistem').then(response => response.json()).then(data => {
  document.getElementById('alg').textContent = data.algorithmVersion;
  document.getElementById('rel').textContent = data.releaseVersion;
  document.getElementById('commit').textContent = data.sourceCommit;
}).catch(() => { document.getElementById('alg').textContent = 'okunamadı'; });
