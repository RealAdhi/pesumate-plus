// Offline stand-in for www.pesuacademy.com + files.pesuacademy.com (HTTPS,
// self-signed). Chrome is pointed at it with --host-resolver-rules.
// Mimics: session cookie, CSRF check on the scan call, 302 from the download
// endpoints to the "CloudFront" host which sends no CORS headers, a flaky file
// (500 once), a slow file, and a login page when the cookie is missing.
import https from 'node:https';
import { readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { UNITS, CSRF, renderCoursePage, renderClassList, renderScanPane, allFiles } from '../fixtures/site.mjs';

const FILES = new URL('../fixtures/files/', import.meta.url);
const LOGIN = '<!DOCTYPE html><html><body><form action="/Academy/j_spring_security_check" method="post"><input name="j_username"><input type="password" name="j_password"></form></body></html>';

// Page-side emulation of the site's unit switch: tab class flips first, the
// class list is swapped in later via "AJAX" (this ordering caused B01).
const SITE_SCRIPT = `<script>
function handleclassUnit(id){
  document.querySelectorAll('#courselistunit li').forEach(function(li){
    var a=li.querySelector('a'); if(!a||!a.getAttribute('onclick')) return;
    li.className = a.getAttribute('onclick').indexOf("'"+id+"'")>=0 ? 'active' : '';
  });
  setTimeout(function(){
    fetch('/Academy/s/__classes?unit='+id,{credentials:'same-origin'}).then(function(r){return r.text()}).then(function(h){
      document.getElementById('CourseContentId').innerHTML=h;
    });
  }, 400);
}
function handleclasscoursecontentunit(){}
</script>`;

export function makeCert(dir) {
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2',
    '-subj', '/CN=www.pesuacademy.com', '-addext', 'subjectAltName=DNS:www.pesuacademy.com,DNS:files.pesuacademy.com'], { stdio: 'ignore' });
  return { key: readFileSync(key), cert: readFileSync(cert) };
}

export function startServer({ port = 0, requireCookie = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pm-cert-'));
  const log = [];
  const flakyHits = new Map();
  const byUuid = new Map(allFiles().map((f) => [f.uuid, f]));
  // Switches for tests: reject requests from the extension origin; act logged out.
  const options = { rejectExtension: false, loggedOut: false };

  const server = https.createServer(makeCert(dir), (req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    const url = new URL(req.url, 'https://' + host);
    const cookie = req.headers.cookie || '';
    const hasSession = cookie.includes('JSESSIONID=fixture-session');
    log.push({ host, path: url.pathname, query: url.search, origin: req.headers.origin || null, hasSession, csrf: req.headers['x-csrf-token'] || null, dest: req.headers['sec-fetch-dest'] || null, site: req.headers['sec-fetch-site'] || null });
    const send = (code, body, headers = {}) => { res.writeHead(code, headers); res.end(body); };

    if (host === 'files.pesuacademy.com') {
      const uuid = url.pathname.split('/').pop();
      const f = byUuid.get(uuid);
      if (!f || url.searchParams.get('Signature') !== 'sig') return send(403, 'AccessDenied');
      if (f.flaky) {
        const n = (flakyHits.get(uuid) || 0) + 1;
        flakyHits.set(uuid, n);
        if (n === 1) return send(500, 'Internal error');
      }
      const body = readFileSync(new URL(f.src, FILES));
      const headers = { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length };
      if (f.cd) headers['Content-Disposition'] = f.cd;
      if (f.slow) {
        res.writeHead(200, headers);
        let i = 0;
        const step = Math.ceil(body.length / 20);
        const t = setInterval(() => {
          if (res.destroyed) return clearInterval(t);
          res.write(body.subarray(i, i + step));
          i += step;
          if (i >= body.length) { clearInterval(t); res.end(); }
        }, 400);
        return;
      }
      return send(200, body, headers);
    }

    if (url.pathname === '/Academy/s/studentProfilePESU') {
      const unit = url.searchParams.get('unit') || UNITS[0].id;
      return send(200, renderCoursePage(unit, { script: SITE_SCRIPT }), {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'JSESSIONID=fixture-session; Path=/Academy; Secure; HttpOnly',
      });
    }
    if (url.pathname === '/Academy/s/dashboard') {
      return send(200, '<!DOCTYPE html><html><body><h1>Dashboard</h1></body></html>', { 'Content-Type': 'text/html' });
    }
    if (url.pathname === '/Academy/s/__classes') {
      const u = UNITS.find((x) => x.id === url.searchParams.get('unit'));
      return send(200, u ? renderClassList(u) : '', { 'Content-Type': 'text/html' });
    }
    if ((requireCookie && !hasSession) || options.loggedOut) return send(200, LOGIN, { 'Content-Type': 'text/html' });
    if (options.rejectExtension && req.headers['sec-fetch-site'] !== 'same-origin' && /referenceMeterials/.test(url.pathname)) return send(200, LOGIN, { 'Content-Type': 'text/html' });

    if (url.pathname === '/Academy/s/studentProfilePESUAdmin') {
      if (req.headers['x-csrf-token'] !== CSRF) return send(403, 'CSRF');
      return send(200, renderScanPane(url.searchParams.get('unitid'), url.searchParams.get('id')), { 'Content-Type': 'text/html' });
    }
    const m = url.pathname.match(/^\/Academy\/(?:s\/referenceMeterials\/downloadcoursedoc|a\/referenceMeterials\/downloadslidecoursedoc)\/([^/]+)$/);
    if (m) {
      if (req.headers['sec-fetch-dest'] === 'iframe') return send(500, 'error');
      if (!byUuid.has(m[1])) return send(404, 'not found');
      return send(302, '', { Location: 'https://files.pesuacademy.com/f/' + m[1] + '?Signature=sig' });
    }
    if (url.pathname.startsWith('/img/')) return send(404, '');
    return send(404, 'not found');
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, log, flakyHits, options }));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await startServer({ port: Number(process.argv[2]) || 8443 });
  console.log('fixture server on https://127.0.0.1:' + s.port);
}
