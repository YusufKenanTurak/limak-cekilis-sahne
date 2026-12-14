(function () {
'use strict';
const baseMeta = document.querySelector('meta[name="public-base"]');
const base = !baseMeta || baseMeta.content === '/' ? '' : baseMeta.content.replace(/\/$/, '');

function setText(id, value) {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

fetch(base + '/api/kaynak').then(response => response.json()).then(data => {
  if (!data || !data.algorithmVersion) throw Error('kaynak yok');
  setText('alg', data.algorithmVersion);
  setText('rel', data.releaseVersion || '');
  setText('commit', data.sourceCommit || '');
  const github = document.getElementById('github');
  if (github && data.repository && data.sourceCommit) {
    github.href = data.repository.replace(/\/$/, '') + '/commit/' + data.sourceCommit;
    github.textContent = 'GitHub kaydı ' + data.sourceCommit;
  }
  const files = document.getElementById('files');
  if (files && Array.isArray(data.files)) {
    files.replaceChildren();
    for (const file of data.files) {
      const item = document.createElement('li');
      item.className = 'file';
      const link = document.createElement('a');
      link.href = 'kaynak/' + file.name;
      link.textContent = file.name;
      item.append(link, document.createTextNode(' ' + file.sha256));
      files.appendChild(item);
    }
  }
  const lines = [];
  if (data.releaseSigned) lines.push('Yayın imzası bu açık anahtarla doğrulanır: ' + data.publicKey);
  lines.push('git checkout ' + (data.sourceCommit || ''));
  for (const file of data.files || []) lines.push('Get-FileHash -Algorithm SHA256 .\\' + file.name.replace(/\//g, '\\'));
  lines.push('');
  lines.push('Beklenen özetler:');
  for (const file of data.files || []) lines.push(file.sha256 + '  ' + file.name);
  setText('check', lines.join('\n'));
}).catch(() => { setText('alg', 'okunamadı'); setText('check', 'Sürüm okunamadı.'); });
})();
