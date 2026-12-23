/**
 * Sandbox bootstrap for MOVEXA JavaScript providers (movexa-js contract).
 *
 * The host injects these globals into every provider VM context before the
 * bootstrap runs:
 *   __hostFetch(sourceId, id, payloadJson)
 *   __hostLog(sourceId, level, message)
 *   __hostSha256(message)
 *   __hostAesCtrDecrypt(keyHex, counterHex, dataB64)
 *
 * Everything else is plain ECMAScript so providers written for QuickJS behave
 * the same way here.
 */
export const SANDBOX_BOOTSTRAP = `
var __pendingFetches = Object.create(null);
var __fetchSeq = 0;
globalThis.__providers = globalThis.__providers || Object.create(null);
globalThis.__settings = globalThis.__settings || Object.create(null);

globalThis.__resolveFetch = function (id, responseJson) {
  var p = __pendingFetches[id]; if (!p) return;
  delete __pendingFetches[id];
  try { p.resolve(JSON.parse(responseJson)); }
  catch (e) { p.reject('Invalid fetch response JSON: ' + e); }
};
globalThis.__rejectFetch = function (id, reason) {
  var p = __pendingFetches[id]; if (!p) return;
  delete __pendingFetches[id]; p.reject(reason);
};

globalThis.__fetch = function (src, url, opts) {
  opts = opts || {};
  var id = 'f' + (++__fetchSeq);
  var headers = opts.headers || {};
  var payload = {
    __src: src,
    id: id,
    url: String(url),
    method: (opts.method || 'GET').toUpperCase(),
    headers: headers,
    body: opts.body == null ? null : (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)),
    timeoutMs: (typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0) ? opts.timeoutMs : 0,
    followRedirects: opts.followRedirects === false ? false : true
  };
  var promise = new Promise(function (resolve, reject) {
    __pendingFetches[id] = { resolve: resolve, reject: reject };
  });
  __hostFetch(src, id, JSON.stringify(payload));
  return promise.then(function (res) {
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      statusText: res.statusText || '',
      headers: res.headers || {},
      url: res.url || url,
      text: function () { return Promise.resolve(res.body || ''); },
      json: function () {
        try { return Promise.resolve(JSON.parse(res.body || 'null')); }
        catch (e) { return Promise.reject('Invalid JSON: ' + e); }
      },
      body: res.body || ''
    };
  });
};

globalThis.extractVideo = function (embedUrl) {
  var m = String(embedUrl).match(/^https?:\\/\\/([^\\/]+)/i);
  var host = m ? m[1].toLowerCase().replace(/^www\\./, '') : '';
  var ex = globalThis.__extractors && globalThis.__extractors[host];
  if (!ex) return Promise.reject('No extractor for host: ' + host);
  try { return Promise.resolve(ex.extract(embedUrl, {})); }
  catch (e) { return Promise.reject(String((e && e.message) || e)); }
};

globalThis.sha256Hex = function (message) {
  try { return Promise.resolve(__hostSha256(String(message))); }
  catch (e) { return Promise.reject(String((e && e.message) || e)); }
};
globalThis.aesCtrDecrypt = function (opts) {
  opts = opts || {};
  try {
    return Promise.resolve(__hostAesCtrDecrypt(String(opts.keyHex), String(opts.counterHex), String(opts.dataB64)));
  } catch (e) { return Promise.reject(String((e && e.message) || e)); }
};

globalThis.base64ToBytes = function (b64) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var lookup = {}; for (var i = 0; i < chars.length; i++) lookup[chars.charAt(i)] = i;
  var s = String(b64).replace(/[^A-Za-z0-9+/]/g, '');
  var out = []; var n = s.length;
  for (var j = 0; j < n; j += 4) {
    var e1 = lookup[s.charAt(j)], e2 = lookup[s.charAt(j + 1)];
    var e3 = lookup[s.charAt(j + 2)], e4 = lookup[s.charAt(j + 3)];
    out.push((e1 << 2) | (e2 >> 4));
    if (j + 2 < n) out.push(((e2 & 15) << 4) | (e3 >> 2));
    if (j + 3 < n) out.push(((e3 & 3) << 6) | e4);
  }
  return out;
};
globalThis.bytesToHex = function (bytes) {
  var h = '';
  for (var i = 0; i < bytes.length; i++) {
    var x = (bytes[i] & 255).toString(16);
    h += x.length === 1 ? '0' + x : x;
  }
  return h;
};
globalThis.bytesToB64 = function (bytes) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '', i = 0;
  while (i < bytes.length) {
    var c1 = bytes[i++] & 255;
    var c2 = i < bytes.length ? bytes[i++] & 255 : NaN;
    var c3 = i < bytes.length ? bytes[i++] & 255 : NaN;
    out += chars.charAt(c1 >> 2) + chars.charAt(((c1 & 3) << 4) | (c2 >> 4))
        + (isNaN(c2) ? '=' : chars.charAt(((c2 & 15) << 2) | (c3 >> 6)))
        + (isNaN(c3) ? '=' : chars.charAt(c3 & 63));
  }
  return out;
};

globalThis.htmlText = function (html) {
  if (!html) return '';
  return String(html)
    .replace(/<script[\\s\\S]*?<\\/script>/gi, ' ')
    .replace(/<style[\\s\\S]*?<\\/style>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch (_) { return ''; }
    })
    .replace(/&#(\\d+);/g, function (_, d) {
      try { return String.fromCodePoint(parseInt(d, 10)); } catch (_) { return ''; }
    })
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/\\s+/g, ' ')
    .trim();
};

globalThis.absUrl = function (href, base) {
  if (!href) return '';
  href = String(href).trim();
  if (/^https?:\\/\\//i.test(href)) return href;
  if (href.indexOf('//') === 0) return 'https:' + href;
  if (!base) return href;
  if (href.charAt(0) === '/') {
    var m = base.match(/^(https?:\\/\\/[^\\/]+)/i);
    return m ? m[1] + href : href;
  }
  return base.replace(/\\/$/, '') + '/' + href.replace(/^\\.\\//, '');
};

globalThis.unpackJs = function (source) {
  var s = String(source);
  var open = s.indexOf("}('");
  var close = s.indexOf(".split('|'),0,{}))");
  if (open === -1 || close <= open) return s;
  var body = s.slice(open + 3, close);
  var end = 0;
  while (end < body.length && body.charAt(end) !== "'") {
    end += (body.charAt(end) === '\\\\') ? 2 : 1;
  }
  if (body.charAt(end + 1) !== ',') return s;
  var payload = body.slice(0, end).replace(/\\\\'/g, "'");
  var tail = body.slice(end + 2);
  var radix = parseInt(tail, 10);
  if (!(radix >= 2 && radix <= 62)) radix = 62;
  var dictStart = tail.indexOf("'");
  var dictEnd = tail.lastIndexOf("'");
  if (dictStart === -1 || dictEnd <= dictStart) return s;
  var dict = tail.slice(dictStart + 1, dictEnd).split('|');
  function unbase(t) {
    var a = 0;
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      var d = c <= 57 ? c - 48 : c >= 97 ? c - 87 : c - 29;
      if (d >= radix) return -1;
      a = a * radix + d;
    }
    return a;
  }
  return payload.replace(/[0-9A-Za-z]+/g, function (k) {
    var i = unbase(k);
    return (i >= 0 && i < dict.length && dict[i] !== '') ? dict[i] : k;
  });
};

globalThis.__stringifyProviderError = function (e) {
  if (!e) return 'unknown error';
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message || String(e);
  if (typeof e === 'object' && e.message) return String(e.message);
  try { return JSON.stringify(e); } catch (_) { return String(e); }
};

globalThis.__callProvider = function (sourceId, method, argsJson) {
  var args;
  try { args = JSON.parse(argsJson || '[]'); }
  catch (e) { return Promise.reject('Bad argsJson: ' + e); }
  var ns = globalThis.__providers[sourceId];
  if (!ns) return Promise.reject('Provider not loaded: ' + sourceId);
  var fn = ns[method];
  if (typeof fn !== 'function') {
    return Promise.reject('Provider ' + sourceId + ' missing method: ' + method);
  }
  try {
    var r = fn.apply(null, args);
    return Promise.resolve(r)
      .then(function (v) { return JSON.stringify(v == null ? null : v); })
      .catch(function (e) { return Promise.reject(__stringifyProviderError(e)); });
  } catch (e) {
    return Promise.reject(__stringifyProviderError(e));
  }
};

globalThis.__callProviderT = function (sourceId, method, argsJson, ms) {
  var call = __callProvider(sourceId, method, argsJson);
  if (!(ms > 0)) return call;
  var timer = null;
  var deadline = new Promise(function (_res, rej) {
    timer = setTimeout(function () { rej(method + ' timed out'); }, ms);
  });
  function clear() {
    if (timer != null) { try { clearTimeout(timer); } catch (_) {} timer = null; }
  }
  return Promise.race([call, deadline]).then(
    function (v) { clear(); return v; },
    function (e) { clear(); return Promise.reject(e); }
  );
};
`

function jsStringLiteral(value: string): string {
  return "'" +
    value
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r') +
    "'"
}

/** Wraps a provider script so it registers itself under __providers[sourceId]. */
export function wrapProviderSource(sourceId: string, providerJs: string): string {
  const idLiteral = jsStringLiteral(sourceId)
  return `
(function(){
  var __SOURCE_ID = ${idLiteral};
  var fetch = function(url, opts) { return globalThis.__fetch(__SOURCE_ID, url, opts); };
  var extractVideo = function(url, opts) { return globalThis.extractVideo(url, opts); };
  var console = {
    log:   function() { globalThis.__console(__SOURCE_ID, 'log', arguments); },
    warn:  function() { globalThis.__console(__SOURCE_ID, 'warn', arguments); },
    error: function() { globalThis.__console(__SOURCE_ID, 'error', arguments); },
    info:  function() { globalThis.__console(__SOURCE_ID, 'info', arguments); },
    debug: function() { globalThis.__console(__SOURCE_ID, 'debug', arguments); }
  };
${providerJs}
  globalThis.__providers[${idLiteral}] = {
    getInfo:         typeof getInfo === 'function' ? getInfo : null,
    getHome:         typeof getHome === 'function' ? getHome : null,
    getHomePage:     typeof getHomePage === 'function' ? getHomePage : null,
    popular:         typeof popular === 'function' ? popular : null,
    search:          typeof search === 'function' ? search : null,
    getDetail:       typeof getDetail === 'function' ? getDetail : null,
    getEpisodes:     typeof getEpisodes === 'function' ? getEpisodes : null,
    getVideoSources: typeof getVideoSources === 'function' ? getVideoSources : null,
    getSettings:     typeof getSettings === 'function' ? getSettings : null
  };
})();
`
}

export const CONSOLE_SHIM = `
globalThis.__console = function (src, level, args) {
  try {
    var parts = [];
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      parts.push(typeof a === 'string' ? a : JSON.stringify(a));
    }
    __hostLog(src, level, parts.join(' '));
  } catch (e) {}
};
`
