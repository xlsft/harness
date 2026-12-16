/** Runtime configuration for one sandboxed HTML artifact. */
export interface HarnessConfig {
  id: string;
  mode: "remote";
  visibility: "private" | "shared" | "public";
  token: string;
  base: string;
}

// A function expression; `harnessScript` calls it with the config. No template literals or regex flags it cannot
// carry through the response.
const RUNTIME = `function (cfg) {
  var id = cfg.id, mode = cfg.mode, token = cfg.token, base = cfg.base;
  function enc(v) { return encodeURIComponent(String(v)); }
  function checkKey(k) {
    if (typeof k !== 'string' || k.length < 1 || k.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(k)) {
      throw new TypeError('harness.db: keys are 1-200 characters of letters, digits, ".", "_", ":", "/" and "-"');
    }
    return k;
  }
  function call(path, init) {
    init = init || {};
    init.credentials = 'omit';
    init.headers = init.headers || {};
    init.headers.authorization = 'Bearer ' + token;
    return fetch(base + path, init).then(function (r) {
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
  window.harness = {
    version: 1, artifactId: id, mode: mode, visibility: cfg.visibility,
    db: {
      get: function(k) { return remoteGet(checkKey(k)); },
      set: function(k, v) { return remoteSet(checkKey(k), v === undefined ? null : v); },
      delete: function(k) { return remoteDel(checkKey(k)); },
      list: remoteList
    }
  };
}`;

function harnessScript(cfg: HarnessConfig): string {
  return `<script>(${RUNTIME})(${JSON.stringify(cfg)})</script>`;
}

/**
 * @param html Original published document.
 * @param cfg Short-lived authority scoped to the current context.
 * @returns HTML with the API installed before page scripts, preserving the doctype.
 */
export function injectHarness(html: string, cfg: HarnessConfig): string {
  const start = html.match(/^\s*(?:<!doctype\s+[^>]+>\s*)?(?:<html\b[^>]*>\s*)?(?:<head\b[^>]*>\s*)?/i)![0].length;
  return html.slice(0, start) + harnessScript(cfg) + html.slice(start);
}
