/**
 * TakeKash Drive backup: runs inside the owner's Google account (Apps Script), free.
 * Every 6 hours it asks takekash.com for the newest checked backup and saves it to the Drive folder "TakeKash site backups".
 * The file is encrypted before it gets here. This script can only see files it made itself, never the rest of the Drive.
 * Setup: run setup() once and tap Allow. Opening a copy: node scripts/mac-host/backup.mjs restore <file.tkb> <new folder>
 */
var SITE = 'https://takekash.com', FOLDER = 'TakeKash site backups', PART = 16 * 1024 * 1024, KEEP = 30, KEEP_BYTES = 3 * 1024 * 1024 * 1024;
var API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('copyBackup').timeBased().everyHours(6).create();
  copyBackup();
}

function copyBackup() {
  var lock = LockService.getScriptLock(); if (!lock.tryLock(1000)) return;
  try {
    var job = site({});
    if (!job.ready) { console.log('No checked backup to copy yet. Trying again in 6 hours.'); return; }
    if (job.upToDate) { console.log('The newest backup is already here.'); return; }
    var id = null;
    try {
      id = save(job);
      var f = drive('get', API + '/' + id + '?fields=size,sha256Checksum');
      if (f.sha256Checksum !== job.sha256 || Number(f.size) !== job.bytes) throw new Error('the saved copy does not match');
      site({ done: true, sha256: f.sha256Checksum, bytes: Number(f.size), copies: tidy() });
      console.log('Saved and checked: ' + job.name);
    } catch (e) {
      if (id && /does not match/.test(String(e))) drive('delete', API + '/' + id);
      site({ done: true, error: String(e && e.message || e) }); throw e;
    }
  } finally { lock.releaseLock(); }
}

function site(body) {
  var r = UrlFetchApp.fetch(SITE + '/api/backup-offsite', { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getIdentityToken() }, payload: JSON.stringify(body) });
  if (r.getResponseCode() !== 200) throw new Error('takekash.com answered ' + r.getResponseCode());
  return JSON.parse(r.getContentText());
}
function call(method, url, o) {
  o = o || {}; var h = o.headers || {}; h.Authorization = 'Bearer ' + ScriptApp.getOAuthToken();
  var r = UrlFetchApp.fetch(url, { method: method, headers: h, contentType: o.type, payload: o.payload, muteHttpExceptions: true, followRedirects: false }), c = r.getResponseCode();
  if (c >= 400 || (c >= 300 && c !== 308)) throw new Error('Google Drive answered ' + c);
  return r;
}
function drive(method, url, body) { var t = call(method, url, body ? { type: 'application/json', payload: JSON.stringify(body) } : {}).getContentText(); return t ? JSON.parse(t) : {}; }

function folder() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('folder');
  if (id) { try { if (!drive('get', API + '/' + id + '?fields=trashed').trashed) return id; } catch (e) { if (!/ 404/.test(String(e))) throw e; } }
  id = drive('post', API + '?fields=id', { name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }).id; p.setProperty('folder', id); return id;
}
// In 16 MB parts, so a large backup fits Google's 50 MB limit for one request.
function save(job) {
  var start = call('post', UPLOAD + '?uploadType=resumable&fields=id', { type: 'application/json', headers: { 'X-Upload-Content-Type': 'application/octet-stream', 'X-Upload-Content-Length': String(job.bytes) }, payload: JSON.stringify({ name: job.name, parents: [folder()], description: 'Encrypted backup of takekash.com. Needs BACKUP_PASSPHRASE to open.' }) });
  var h = start.getHeaders(), to = h.Location || h.location, last = null;
  for (var from = 0; from < job.bytes; from += PART) {
    var end = Math.min(from + PART, job.bytes) - 1;
    var part = UrlFetchApp.fetch(job.url, { headers: { Range: 'bytes=' + from + '-' + end }, muteHttpExceptions: true }), code = part.getResponseCode(), bytes = part.getContent();
    if ((code !== 206 && code !== 200) || bytes.length !== end - from + 1) throw new Error('the backup download answered ' + code);
    last = call('put', to, { type: 'application/octet-stream', headers: { 'Content-Range': 'bytes ' + from + '-' + end + '/' + job.bytes }, payload: bytes });
  }
  return JSON.parse(last.getContentText()).id;
}
// Keeps the newest 30 copies, fewer if they pass 3 GB together, and always the newest 2. Older ones go to the Drive trash.
function tidy() {
  var list = drive('get', API + '?pageSize=100&orderBy=createdTime%20desc&fields=files(id,size)&q=' + encodeURIComponent("'" + folder() + "' in parents and trashed = false")).files || [], total = 0, kept = 0;
  list.forEach(function (f, i) { total += Number(f.size); if (i < 2 || (i < KEEP && total <= KEEP_BYTES)) kept++; else drive('patch', API + '/' + f.id, { trashed: true }); });
  return kept;
}
