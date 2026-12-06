/**
 * The `window.harness` runtime injected into a published page. It gives the page a small key/value database of its
 * own: remotely (the artifact's data route on this server) when the page is private or shared with the organisation,
 * locally (the viewer's IndexedDB, falling back to memory where an opaque origin has none) when it is public — public
 * pages never send their data to the server. The page names the artifact and viewer by a signed token; see
 * lib/artifact-token.ts. Kept as a plain function source so it needs nothing but the browser it runs in.
 */

export interface HarnessConfig {
  id: string;
  mode: "local" | "remote";
  token: string;
  base: string;
}

// A function expression; `harnessScript` calls it with the config. No template literals or regex flags it cannot
// carry through the response.
const RUNTIME = `function (cfg) {
  var id = cfg.id, mode = cfg.mode, token = cfg.token, base = cfg.base;
  var mem = Object.create(null);
  var dbp = null;
  function enc(v) { return encodeURIComponent(String(v)); }
  function checkKey(k) {
    if (typeof k !== 'string' || k.length < 1 || k.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(k)) {
      throw new TypeError('harness.db: keys are 1-200 characters of letters, digits, ".", "_", ":", "/" and "-"');
    }
    return k;
  }
  function jsonValue(v) { return v === undefined ? null : JSON.parse(JSON.stringify(v)); }
  function localOpen() {
    return new Promise(function (resolve) {
      if (typeof indexedDB === 'undefined') { resolve(null); return; }
      var req = indexedDB.open('harness-artifact-' + id, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { resolve(null); };
    });
  }
  dbp = mode === 'local' ? localOpen() : Promise.resolve(null);
  function request(r) {
    return new Promise(function (resolve, reject) {
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('harness.db: indexeddb')); };
    });
  }
  function localGet(k) {
    return dbp.then(function (db) {
      if (!db) return mem[k];
      return request(db.transaction('kv', 'readonly').objectStore('kv').get(k));
    });
  }
  function localSet(k, v) {
    return dbp.then(function (db) {
      if (!db) { mem[k] = v; return; }
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(v, k);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function localDel(k) {
    return dbp.then(function (db) {
      if (!db) { delete mem[k]; return; }
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').delete(k);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function localList(prefix) {
    return dbp.then(function (db) {
      if (!db) {
        return Object.keys(mem).filter(function (k) { return !prefix || k.indexOf(prefix) === 0; }).sort()
          .map(function (k) { return { key: k, value: mem[k] }; });
      }
      return new Promise(function (resolve, reject) {
        var out = [];
        var r = db.transaction('kv', 'readonly').objectStore('kv').openCursor();
        r.onsuccess = function () {
          var c = r.result;
          if (!c) { resolve(out); return; }
          var k = String(c.key);
          if (!prefix || k.indexOf(prefix) === 0) out.push({ key: k, value: c.value });
          c.continue();
        };
        r.onerror = function () { reject(r.error); };
      });
    });
  }
  function call(path, init) {
    var url = base + path + (path.indexOf('?') < 0 ? '?' : '&') + 'token=' + enc(token);
    return fetch(url, init).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) {
          var msg = body && body.error && body.error.message ? body.error.message : String(r.status);
          throw new Error('harness.db: ' + msg);
        }
        return body;
      });
    });
  }
  function remoteGet(k) {
    return call('?key=' + enc(k)).then(function (b) { return b.item ? b.item.value : undefined; });
  }
  function remoteSet(k, v) {
    return call('', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ op: 'set', key: k, value: v }) }).then(function () {});
  }
  function remoteDel(k) {
    return call('', { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ op: 'delete', key: k }) }).then(function () {});
  }
  function remoteList(prefix) {
    return call('?prefix=' + enc(prefix || '')).then(function (b) { return b.items || []; });
  }
  function get(k) { k = checkKey(k); return mode === 'remote' ? remoteGet(k) : localGet(k); }
  function set(k, v) { k = checkKey(k); v = jsonValue(v); return mode === 'remote' ? remoteSet(k, v) : localSet(k, v); }
  function del(k) { k = checkKey(k); return mode === 'remote' ? remoteDel(k) : localDel(k); }
  function list(prefix) {
    prefix = prefix === undefined ? '' : String(prefix);
    if (prefix && !/^[A-Za-z0-9._:/-]*$/.test(prefix)) throw new TypeError('harness.db: invalid prefix');
    return mode === 'remote' ? remoteList(prefix) : localList(prefix);
  }
  window.harness = { version: 1, artifactId: id, mode: mode, db: { get: get, set: set, delete: del, list: list } };
}`;

export function harnessScript(cfg: HarnessConfig): string {
  return `<script>(${RUNTIME})(${JSON.stringify(cfg)})</script>`;
}

/** Puts the runtime in a page: before </head>, at the top of <body>, or at the very start when neither is there. */
export function injectHarness(html: string, cfg: HarnessConfig): string {
  const script = harnessScript(cfg);
  const head = html.search(/<\/head\s*>/i);
  if (head >= 0) return html.slice(0, head) + script + html.slice(head);
  const body = html.search(/<body[^>]*>/i);
  if (body >= 0) {
    const end = html.indexOf(">", body) + 1;
    return html.slice(0, end) + script + html.slice(end);
  }
  return script + html;
}
