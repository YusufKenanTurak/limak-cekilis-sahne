'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { sourceFiles, sourceDigest, stampBundle, bundleState, MARK } = require('./server/paket');
const { createApp } = require('./server/uygulama');
const { userRecord } = require('./server/kullanicilar');

test('paket özeti, sahne paketine giren bütün yerel kaynakları kapsar', () => {
  const files = sourceFiles(__dirname);
  for (const name of ['raffle-browser.js', 'cekilisler.js', 'makara.js', 'public-draw.js', 'roster.js', 'excel-list.js', 'draw-session.js', 'ledger.js']) assert.ok(files.includes(name), name);
  assert.equal(files.some(name => name.startsWith('server/')), false);
});

test('eski paket yakalanır; derlemeden sonra damga tutar; satır sonu farkı önemsizdir', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-'));
  try {
    for (const name of sourceFiles(__dirname)) fs.copyFileSync(path.join(__dirname, name), path.join(root, name));
    fs.mkdirSync(path.join(root, 'web'));
    assert.equal(bundleState(root).current, false, 'paket yok');
    fs.writeFileSync(path.join(root, 'web', 'raffle.bundle.js'), '(() => {})();\n');
    assert.equal(bundleState(root).current, false, 'damgasız paket');
    stampBundle(root);
    assert.equal(bundleState(root).current, true);
    stampBundle(root);
    const text = fs.readFileSync(path.join(root, 'web', 'raffle.bundle.js'), 'utf8');
    assert.equal(text.split(MARK).length, 2, 'damga bir kez yazılır');
    assert.ok(text.startsWith('(() => {})();'));
    // Windows'ta satır sonu CRLF olsa da özet aynı.
    const entry = path.join(root, 'raffle-browser.js');
    fs.writeFileSync(entry, fs.readFileSync(entry, 'utf8').replace(/\r?\n/g, '\r\n'));
    assert.equal(bundleState(root).current, true);
    // Kaynak değişip derlenmezse yakalanır: bugünkü giriş hatasının sebebi buydu.
    fs.appendFileSync(path.join(root, 'cekilisler.js'), '\n// değişti\n');
    assert.equal(bundleState(root).current, false);
    assert.notEqual(sourceDigest(root), bundleState(root).found);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('derleme betiği paketi damgalar', () => {
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  assert.match(pkg.scripts.build, /--outfile=web\/raffle\.bundle\.js && node scripts\/paket-damgasi\.js$/);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paket-'));
  try {
    for (const name of sourceFiles(__dirname)) fs.copyFileSync(path.join(__dirname, name), path.join(root, name));
    fs.mkdirSync(path.join(root, 'web')); fs.mkdirSync(path.join(root, 'scripts')); fs.mkdirSync(path.join(root, 'server'));
    fs.copyFileSync('scripts/paket-damgasi.js', path.join(root, 'scripts', 'paket-damgasi.js'));
    fs.copyFileSync('server/paket.js', path.join(root, 'server', 'paket.js'));
    fs.writeFileSync(path.join(root, 'web', 'raffle.bundle.js'), '//paket\n');
    // Elle çalıştırılınca damgalamaz; yalnız derleme içinden (veya açıkça --derlendi ile).
    assert.throws(() => execFileSync(process.execPath, [path.join(root, 'scripts', 'paket-damgasi.js')], { stdio: 'pipe', env: { ...process.env, npm_lifecycle_event: '' } }));
    assert.equal(bundleState(root).current, false);
    execFileSync(process.execPath, [path.join(root, 'scripts', 'paket-damgasi.js')], { env: { ...process.env, npm_lifecycle_event: 'build' } });
    assert.equal(bundleState(root).current, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

async function page(fresh) {
  const { server } = createApp({
    root: __dirname,
    users: [userRecord('operator', 'operator', 'Operatör', 'operator-test')],
    checkBundle: true,
    bundleCheck: () => ({ current: fresh })
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const index = await fetch(base + '/');
    const health = await (await fetch(base + '/api/sistem')).json();
    return { status: index.status, text: await index.text(), health };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('paket eskiyse giriş sayfası yerine "npm run build" uyarısı çıkar', async () => {
  const stale = await page(false);
  assert.equal(stale.status, 503);
  assert.match(stale.text, /npm run build/);
  assert.equal(stale.text.includes('loginForm'), false);
  assert.equal(stale.health.paketGuncel, false);
  const fresh = await page(true);
  assert.equal(fresh.status, 200);
  assert.match(fresh.text, /id="loginForm"/);
  assert.equal(fresh.health.paketGuncel, true);
  assert.match(fs.readFileSync('server/index.js', 'utf8'), /checkBundle: true,/);
});

test('sahne kodunun eriştiği her öğe sayfada var', () => {
  const html = fs.readFileSync('web/index.html', 'utf8');
  const source = fs.readFileSync('raffle-browser.js', 'utf8');
  const made = new Set([...source.matchAll(/\.id = '([^']+)'/g)].map(match => match[1]));
  const used = new Set([...source.matchAll(/\$\('([^']+)'\)/g)].map(match => match[1]));
  const missing = [...used].filter(id => !made.has(id) && !html.includes('id="' + id + '"'));
  assert.deepEqual(missing, [], 'sayfada olmayan öğeler: ' + missing.join(', '));
});
