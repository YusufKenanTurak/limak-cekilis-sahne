'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readIdentity } = require('./kimlik');
const { memoryStore } = require('./depo');
const { checkPassword, hashPassword } = require('./parola');
const { normalizeUsername } = require('./kullanicilar');
const { verifiedLatest, verifiedRound } = require('./drand');
const { verifyPackage } = require('./kanit');
const { SOURCE_FILES } = require('./yayin');
const { appendEvent } = require('./denetim');
const toren = require('./toren');

const REPOSITORY = 'https://github.com/YusufKenanTurak/limak-cekilis-sahne';

function sourcePath(root, name) {
  const rel = String(name || '').replace(/\\/g, '/');
  if (!SOURCE_FILES.includes(rel)) return null;
  const full = path.resolve(root, rel);
  const base = path.resolve(root);
  if (full !== base && !full.startsWith(base + path.sep)) return null;
  return full;
}

function sourceManifest(root, identity) {
  const signed = identity.release;
  return {
    algorithmVersion: identity.algorithmVersion,
    releaseVersion: identity.releaseVersion,
    sourceCommit: identity.sourceCommit,
    repository: REPOSITORY,
    releaseSigned: true,
    publicKey: signed.publicKey,
    signature: signed.signature,
    files: signed.manifest.files.map(file => ({
      name: file.name,
      sha256: file.sha256,
      bytes: fs.statSync(sourcePath(root, file.name)).size
    }))
  };
}
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon'
};

function fail(status, message) {
  const error = Error(message);
  error.status = status;
  return error;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(fail(413, 'İstek çok büyük.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function formParts(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!match) throw fail(400, 'Dosya seçilmedi.');
  const boundary = '--' + (match[1] || match[2]).trim();
  const marker = Buffer.from(boundary);
  const split = Buffer.from('\r\n' + boundary);
  if (!buffer.subarray(0, marker.length).equals(marker)) throw fail(400, 'Dosya seçilmedi.');
  const parts = [];
  let cursor = marker.length;
  while (cursor < buffer.length) {
    if (buffer.subarray(cursor, cursor + 2).toString() === '--') break;
    if (buffer.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const next = buffer.indexOf(split, cursor);
    const chunk = buffer.subarray(cursor, next < 0 ? buffer.length : next);
    const sep = chunk.indexOf(Buffer.from('\r\n\r\n'));
    if (sep >= 0) {
      const head = chunk.subarray(0, sep).toString('utf8');
      const name = /name="([^"]*)"/.exec(head);
      const filename = /filename="([^"]*)"/.exec(head);
      parts.push({ name: name && name[1], filename: filename && filename[1], body: chunk.subarray(sep + 4) });
    }
    if (next < 0) break;
    cursor = next + split.length;
  }
  return parts;
}

function createApp(options) {
  const root = options.root;
  const identity = readIdentity(root);
  const publicPath = options.publicPath || '';
  const store = options.store || memoryStore(options.retentionDays || 90);
  const users = new Map(options.users.map(user => [user.username, user]));
  const sessions = new Map();
  const failures = new Map();
  const dummy = hashPassword('olcu-parolasi');
  let queue = Promise.resolve();
  const locked = work => {
    const run = queue.then(work, work);
    queue = run.then(() => {}, () => {});
    return run;
  };
  const now = () => options.now ? options.now() : Date.now();
  const baseHref = publicPath ? (publicPath.endsWith('/') ? publicPath : publicPath + '/') : '/';

  function routeOf(url) {
    const bare = decodeURIComponent(url.split('?')[0]);
    if (publicPath && (bare === publicPath || bare.startsWith(publicPath + '/'))) {
      const cut = bare.slice(publicPath.length) || '/';
      return cut.startsWith('/') ? cut : '/' + cut;
    }
    return bare || '/';
  }

  function send(res, status, body, extra) {
    const headers = {
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'SAMEORIGIN',
      'Cache-Control': 'no-store',
      ...(extra || {})
    };
    if (Buffer.isBuffer(body)) {
      res.writeHead(status, headers);
      res.end(body);
      return;
    }
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!headers['Content-Type']) headers['Content-Type'] = typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8';
    res.writeHead(status, headers);
    res.end(payload);
  }

  function cookie(req, value, maxAge) {
    const secure = process.env.COOKIE_SECURE === '1' || req.headers['x-forwarded-proto'] === 'https';
    return 'sahneOturum=' + value + '; HttpOnly; SameSite=Strict; Path=' + (publicPath || '/') + '; Max-Age=' + maxAge + (secure ? '; Secure' : '');
  }

  function sessionUser(req) {
    const pair = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sahneOturum='));
    if (!pair) return null;
    const session = sessions.get(decodeURIComponent(pair.slice('sahneOturum='.length)));
    if (!session || session.expires <= now()) return null;
    return session;
  }

  async function change(user, action, work) {
    return locked(async () => {
      let state = toren.sweep(store.read(), now());
      const before = state.ceremony && state.ceremony.denetim ? state.ceremony.denetim.length : 0;
      state = await work(state);
      state = toren.noteAccess(state, user, action);
      const added = state.ceremony && state.ceremony.denetim ? state.ceremony.denetim.slice(before) : [];
      if (store.appendAudit && added.length) {
        try { await store.appendAudit(added); }
        catch { process.stderr.write('Olay kaydı yazılamadı.\n'); }
      }
      try { await store.write(state); }
      catch { process.stderr.write('Kayıt yazılamadı.\n'); }
      return await toren.view(user, state, identity);
    });
  }

  function load(user) {
    return locked(async () => {
      const state = toren.sweep(store.read(), now());
      try { await store.write(state); }
      catch { process.stderr.write('Kayıt yazılamadı.\n'); }
      return await toren.view(user, state, identity);
    });
  }

  async function noteLogin(tur, govde) {
    if (!store.appendAudit) return;
    const event = appendEvent([], tur, govde, now())[0];
    try { await store.appendAudit([event]); }
    catch { process.stderr.write('Giriş kaydı yazılamadı.\n'); }
  }

  async function handle(req, res) {
    const method = req.method || 'GET';
    const route = routeOf(req.url || '/');
    if (method === 'POST' && req.headers['x-cekilis'] !== '1') throw fail(403, 'İstek reddedildi.');
    if (method === 'GET' && (route === '/api/sistem' || route === '/api/saglik')) {
      send(res, 200, { ok: true, algorithmVersion: identity.algorithmVersion, releaseVersion: identity.releaseVersion, sourceCommit: identity.sourceCommit });
      return;
    }
    if (method === 'GET' && route === '/api/kaynak') {
      send(res, 200, sourceManifest(root, identity));
      return;
    }
    if (method === 'GET' && route === '/kilavuz') {
      send(res, 200, fs.readFileSync(path.join(root, 'web', 'kilavuz.html')), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return;
    }
    if (method === 'POST' && route === '/api/giris') {
      const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
      const username = normalizeUsername(body.username);
      const password = String(body.password || '').replace(/^[\s\uFEFF]+|[\s\uFEFF]+$/g, '');
      const limited = failures.get(username) || { count: 0, until: 0 };
      if (limited.until > now()) {
        await noteLogin('giris_red', { kullanici: String(username || '').slice(0, 80), neden: 'kilit', deneme: limited.count });
        throw fail(429, 'Çok fazla deneme. Bir süre sonra yeniden deneyin.');
      }
      const user = users.get(username);
      const ok = !!(user && checkPassword(password, user));
      if (!ok) {
        if (!user) checkPassword(password, dummy);
        limited.count += 1;
        if (limited.count >= 8) limited.until = now() + 15 * 60 * 1000;
        failures.set(username, limited);
        await noteLogin('giris_red', { kullanici: String(username || '').slice(0, 80), neden: user ? 'parola' : 'yok', deneme: limited.count });
        throw fail(401, 'Giriş yapılamadı.');
      }
      failures.delete(username);
      await noteLogin('giris', { kullanici: user.username, rol: user.role });
      const id = crypto.randomBytes(24).toString('hex');
      sessions.set(id, { username: user.username, role: user.role, display: user.display, expires: now() + 8 * 60 * 60 * 1000 });
      const view = await load(sessions.get(id));
      send(res, 200, view, { 'Set-Cookie': cookie(req, id, 8 * 60 * 60) });
      return;
    }
    if (method === 'POST' && route === '/api/dogrula') {
      const parts = formParts(await readBody(req, 12 * 1024 * 1024), req.headers['content-type']);
      const excel = parts.find(part => part.name === 'excel' && part.filename);
      const sonuc = parts.find(part => part.name === 'sonuc');
      const haric = parts.find(part => part.name === 'haric' && part.filename);
      if (!excel || !sonuc) throw fail(400, 'Excel dosyasını ve sonuç dosyasını birlikte seçin.');
      let result;
      try { result = JSON.parse(sonuc.body.toString('utf8')); }
      catch { throw fail(400, 'Sonuç dosyası okunamadı.'); }
      const report = await verifyPackage({
        excelBytes: excel.body,
        exclusionBytes: haric ? haric.body : null,
        result,
        drand: options.drand
      });
      send(res, report.ok ? 200 : 422, report);
      return;
    }
    if (method === 'POST' && route === '/api/cikis') {
      const pair = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith('sahneOturum='));
      if (pair) sessions.delete(decodeURIComponent(pair.slice('sahneOturum='.length)));
      send(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, '', 0) });
      return;
    }
    const user = sessionUser(req);
    if (route.startsWith('/api/')) {
      if (!user) throw fail(401, 'Giriş gerekli.');
      if (method === 'GET' && (route === '/api/oturum' || route === '/api/hazirlik' || route === '/api/sahne')) {
        send(res, 200, await load(user));
        return;
      }
      if (method === 'GET' && route === '/api/sonuc') {
        if (!['yonetici', 'operator', 'onaylayan', 'denetci'].includes(user.role)) throw fail(403, 'Sonuç dosyası bu hesaba açık değil.');
        const state = await locked(async () => toren.sweep(store.read(), now()));
        if (!state.ceremony || !state.ceremony.proof || state.ceremony.purgedAt) throw fail(410, 'Kayıt sunucuda artık yok. Elinizdeki sonuç dosyasını ve Drive’daki Excel’i kendi bilgisayarınızda doğrulayın.');
        send(res, 200, state.ceremony.proof);
        return;
      }
      if (method === 'GET' && route === '/api/erisim') {
        if (user.role !== 'yonetici') throw fail(403, 'Erişim kaydı yalnız yöneticiye açık.');
        const state = await locked(async () => store.read());
        send(res, 200, { retentionDays: state.retentionDays, access: state.access });
        return;
      }
      if (method === 'POST' && route === '/api/excel') {
        const parts = formParts(await readBody(req, 9 * 1024 * 1024), req.headers['content-type']);
        const file = parts.find(part => part.name === 'dosya' && part.filename);
        const kind = (parts.find(part => part.name === 'tur') || {}).body;
        const marks = (parts.find(part => part.name === 'ayirt') || {}).body;
        if (!file) throw fail(400, 'Dosya seçilmedi.');
        let distinctions = null;
        if (marks && marks.length) {
          try { distinctions = JSON.parse(marks.toString('utf8')); }
          catch { throw fail(400, 'Ayırt edici ek listesi okunamadı.'); }
        }
        const view = await change(user, 'excel', state => toren.putExcel(state, user, { name: path.basename(file.filename).slice(0, 180), bytes: file.body }, kind && kind.toString('utf8').trim() === 'haric' ? 'haric' : 'liste', distinctions));
        send(res, 200, view);
        return;
      }
      if (method === 'POST' && route === '/api/oduller') {
        const body = JSON.parse((await readBody(req, 200000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'oduller', state => toren.setPrizes(state, user, body.prizes)));
        return;
      }
      if (method === 'POST' && route === '/api/onaya-gonder') {
        const body = JSON.parse((await readBody(req, 200000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'kilide-gonder', async state => {
          const withPrizes = body.prizes ? await toren.setPrizes(state, user, body.prizes) : state;
          return toren.submitLock(withPrizes, user);
        }));
        return;
      }
      if (method === 'POST' && route === '/api/onayla') {
        send(res, 200, await change(user, 'onay', state => toren.approve(state, user, () => verifiedLatest(options.drand))));
        return;
      }
      if (method === 'POST' && route === '/api/geri') {
        send(res, 200, await change(user, 'geri', state => toren.reopen(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/coz') {
        send(res, 200, await change(user, 'coz', state => toren.release(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/cekilis') {
        send(res, 200, await change(user, 'cekilis', state => toren.draw(state, user, round => verifiedRound(round, options.drand), identity)));
        return;
      }
      if (method === 'POST' && route === '/api/ilerleme') {
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'ilerleme', state => toren.progress(state, user, body)));
        return;
      }
      if (method === 'POST' && route === '/api/haric-kaldir') {
        send(res, 200, await change(user, 'haric', state => toren.clearExclusion(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/temizle') {
        send(res, 200, await change(user, 'temizle', state => toren.clearDraft(state, user)));
        return;
      }
      if (method === 'POST' && route === '/api/sil') {
        send(res, 200, await change(user, 'sil', state => toren.purge(state, user, now())));
        return;
      }
      if (method === 'POST' && route === '/api/saklama') {
        const body = JSON.parse((await readBody(req, 20000)).toString('utf8') || '{}');
        send(res, 200, await change(user, 'saklama', state => toren.setRetention(state, user, body.days)));
        return;
      }
      throw fail(404, 'Adres yok.');
    }
    if (method === 'GET' && route.startsWith('/kaynak/')) {
      const full = sourcePath(root, route.slice('/kaynak/'.length));
      if (!full) throw fail(404, 'Kaynak yok.');
      send(res, 200, fs.readFileSync(full), { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') throw fail(404, 'Adres yok.');
    const relative = route === '/' ? 'index.html' : route.replace(/^\/+/, '');
    const web = path.resolve(path.join(root, 'web'));
    const full = path.resolve(web, relative);
    if (full !== web && !full.startsWith(web + path.sep)) throw fail(404, 'Dosya yok.');
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) throw fail(404, 'Dosya yok.');
    const type = TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream';
    if (type.startsWith('text/html')) {
      const html = fs.readFileSync(full, 'utf8').replaceAll('__PUBLIC_BASE__', baseHref);
      send(res, 200, html, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      return;
    }
    const stat = fs.statSync(full);
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), stat.size - 1) : Math.min(start + 1024 * 1024 - 1, stat.size - 1);
      if (start >= stat.size || end < start) throw fail(416, 'İstenen parça yok.');
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Range': 'bytes ' + start + '-' + end + '/' + stat.size,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Cache-Control': type.includes('javascript') ? 'no-store' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff'
      });
      fs.createReadStream(full, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': stat.size,
      'Accept-Ranges': 'bytes',
      'Cache-Control': type.includes('javascript') ? 'no-store' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    });
    if (method === 'HEAD') { res.end(); return; }
    fs.createReadStream(full).pipe(res);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch(error => {
      if (res.headersSent) return;
      const known = error.status || (/Rastgelelik|Drand|imza|tur/i.test(error.message || '') ? 502 : 500);
      const body = { error: known === 500 ? 'İstek tamamlanamadı.' : error.message };
      if (error.needsDistinction) body.needsDistinction = error.needsDistinction;
      send(res, known, body);
    });
  });
  return { server, identity, store, users };
}

module.exports = { createApp, formParts };
