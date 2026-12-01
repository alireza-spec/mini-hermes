// vpn.js — Mini-Hermes v6.3 VPN / proxy / networking section.
//
// What this is: subscription config handling (vmess / vless / trojan /
// shadowsocks share links + base64 subscription lists), config building
// (Xray JSON + sing-box JSON + v2rayNG-compatible share links), config
// editing, and real testing — ping, TCP-connect timing, HTTP timing,
// curl-through-proxy, and a full end-to-end test that starts Xray with
// the config and fetches a URL through its local SOCKS inbound.
// Plus network checks: DNS lookup, IP info, CDN detection.
//
// SECRETS RULE: config values (UUIDs, passwords, subscription contents)
// are NEVER logged, never written to a file outside /tmp, and never
// returned in an error message. Temp Xray configs live under
// os.tmpdir() and are deleted after the test. The `maskConfig()`
// helper is for any display: it replaces id/password with '***'.
//
// Zero extra dependencies: only node built-ins + execFile/curl.
// Xray / sing-box binaries are installed by scripts/install-vpn-tools.sh
// into ~/.mini-hermes-tools/bin; every function that needs one fails
// honestly when the binary is missing.
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const dns = require('node:dns');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const lookupAsync = promisify(dns.lookup);
const resolve4Async = promisify(dns.resolve4);
const resolve6Async = promisify(dns.resolve6);
const resolveCnameAsync = promisify(dns.resolveCname);

const TOOLS_DIR = path.join(os.homedir(), '.mini-hermes-tools', 'bin');
const XRAY_CANDIDATES = [
  process.env.XRAY_PATH || '',
  path.join(TOOLS_DIR, 'xray'),
  '/usr/local/bin/xray',
  '/usr/bin/xray',
].filter(Boolean);
const SINGBOX_CANDIDATES = [
  process.env.SINGBOX_PATH || '',
  path.join(TOOLS_DIR, 'sing-box'),
  '/usr/local/bin/sing-box',
  '/usr/bin/sing-box',
].filter(Boolean);

// ---------------------------------------------------------------------------
// Base64 helpers (standard + URL-safe, padding-tolerant)
// ---------------------------------------------------------------------------

// Decode base64 or base64url (missing padding tolerated). Throws on
// input that is not base64 at all — callers turn that into { ok:false }.
function b64decodeToBuffer(input) {
  const s = String(input || '').trim().replace(/\s+/g, '');
  if (!s) throw new Error('empty input');
  if (!/^[A-Za-z0-9+/=_-]+$/.test(s)) throw new Error('not base64');
  const std = s.replace(/-/g, '+').replace(/_/g, '/');
  const padded = std + '='.repeat((4 - (std.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

function b64decode(input) {
  return b64decodeToBuffer(input).toString('utf8');
}

function b64encode(input) {
  return Buffer.from(String(input || ''), 'utf8').toString('base64');
}

function b64urlEncode(input) {
  return b64encode(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------------------------------------------------------------------------
// Canonical config shape (internal, protocol-neutral)
//
// {
//   protocol: 'vmess' | 'vless' | 'trojan' | 'shadowsocks',
//   name, address, port,
//   id:         uuid (vmess / vless),
//   password:   trojan password / shadowsocks password,
//   method:     shadowsocks cipher (e.g. aes-256-gcm),
//   security:   vmess security (auto | aes-128-gcm | chacha20-poly1305 | none),
//   network:    'tcp' | 'ws' | 'grpc' | 'kcp' | 'h2' | 'quic',
//   tls:        true/false, sni, alpn, fingerprint,
//   host:       ws / http host header, path: ws/grpc path,
//   flow:       vless flow (e.g. xtls-rprx-vision),
//   plugin:     shadowsocks plugin (e.g. v2ray-plugin) + pluginOpts,
// }
// ---------------------------------------------------------------------------

const PROTOCOLS = ['vmess', 'vless', 'trojan', 'shadowsocks'];

// Copy for display: secrets replaced, everything else intact.
function maskConfig(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const out = { ...cfg };
  if (out.id) out.id = '***';
  if (out.password) out.password = '***';
  return out;
}

function parsePort(raw, fallback) {
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0 && n <= 65535) return n;
  return fallback || 0;
}

// Parse one share link. Returns { ok:true, config } or { ok:false, error }.
// Never includes the secret in the error text.
function parseShareLink(link) {
  const raw = String(link || '').trim();
  if (!raw) return { ok: false, error: 'لینک خالی است.' };
  const m = raw.match(/^([a-z0-9-]+):\/\/(.*)$/i);
  if (!m) return { ok: false, error: 'لینک باید با یکی از این‌ها شروع شود: vmess:// ،vless:// ،trojan:// ،ss://' };
  const proto = m[1].toLowerCase();
  const rest = m[2];
  try {
    if (proto === 'vmess') return parseVmessLink(rest);
    if (proto === 'vless') return parseVlessLink(rest);
    if (proto === 'trojan') return parseTrojanLink(rest);
    if (proto === 'ss' || proto === 'shadowsocks') return parseSsLink(rest);
    return { ok: false, error: `پروتکل «${proto}» پشتیبانی نمی‌شود (vmess/vless/trojan/ss).` };
  } catch (err) {
    return { ok: false, error: `لینک خوانده نشد: ${String(err.message || err).slice(0, 120)}` };
  }
}

function parseVmessLink(rest) {
  const json = b64decode(rest.split('#')[0]);
  const j = JSON.parse(json);
  if (!j || typeof j !== 'object' || !j.add || !j.id) {
    return { ok: false, error: 'vmess درست نیست: آدرس (add) یا شناسه (id) ندارد.' };
  }
  const name = decodeURIComponent((rest.split('#')[1] || j.ps || '').replace(/\+/g, ' '));
  return {
    ok: true,
    config: {
      protocol: 'vmess',
      name: name || j.ps || '',
      address: String(j.add),
      port: parsePort(j.port, 0),
      id: String(j.id),
      security: j.scy || 'auto',
      network: j.net || 'tcp',
      tls: j.tls === 'tls',
      sni: j.sni || j.host || '',
      host: j.host || '',
      path: j.path || '',
      alpn: j.alpn || '',
      fingerprint: j.fp || '',
    },
  };
}

function splitUserinfoAuthority(rest) {
  // rest = [userinfo@]host:port[?query][#name]
  const hashIdx = rest.indexOf('#');
  const name = hashIdx >= 0 ? decodeURIComponent(rest.slice(hashIdx + 1).replace(/\+/g, ' ')) : '';
  const beforeHash = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
  const qIdx = beforeHash.indexOf('?');
  const query = qIdx >= 0 ? new URLSearchParams(beforeHash.slice(qIdx + 1)) : new URLSearchParams();
  const authority = qIdx >= 0 ? beforeHash.slice(0, qIdx) : beforeHash;
  const atIdx = authority.lastIndexOf('@');
  const userinfo = atIdx >= 0 ? authority.slice(0, atIdx) : '';
  const hostport = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
  const colonIdx = hostport.lastIndexOf(':');
  const address = colonIdx >= 0 ? hostport.slice(0, colonIdx).replace(/^\[|\]$/g, '') : hostport;
  const port = colonIdx >= 0 ? parsePort(hostport.slice(colonIdx + 1), 0) : 0;
  return { userinfo, address, port, query, name };
}

function parseVlessLink(rest) {
  const { userinfo, address, port, query, name } = splitUserinfoAuthority(rest);
  if (!userinfo || !address || !port) return { ok: false, error: 'vless درست نیست: شناسه، آدرس یا پورت ندارد.' };
  return {
    ok: true,
    config: {
      protocol: 'vless',
      name,
      address,
      port,
      id: decodeURIComponent(userinfo),
      network: query.get('type') || 'tcp',
      tls: (query.get('security') || '') === 'tls' || (query.get('security') || '') === 'reality',
      sni: query.get('sni') || '',
      host: query.get('host') || '',
      path: query.get('path') || '',
      alpn: query.get('alpn') || '',
      fingerprint: query.get('fp') || '',
      flow: query.get('flow') || '',
    },
  };
}

function parseTrojanLink(rest) {
  const { userinfo, address, port, query, name } = splitUserinfoAuthority(rest);
  if (!userinfo || !address || !port) return { ok: false, error: 'trojan درست نیست: رمز، آدرس یا پورت ندارد.' };
  return {
    ok: true,
    config: {
      protocol: 'trojan',
      name,
      address,
      port,
      password: decodeURIComponent(userinfo),
      network: query.get('type') || 'tcp',
      tls: true,
      sni: query.get('sni') || '',
      host: query.get('host') || '',
      path: query.get('path') || '',
      alpn: query.get('alpn') || '',
      fingerprint: query.get('fp') || '',
    },
  };
}

function parseSsLink(rest) {
  const { userinfo, address, port, query, name } = splitUserinfoAuthority(rest);
  let method = '';
  let password = '';
  const rawUser = userinfo;
  if (rawUser.includes(':') && !/^[A-Za-z0-9+/=_-]+$/.test(rawUser)) {
    // plain method:password@host form
    const c = rawUser.indexOf(':');
    method = decodeURIComponent(rawUser.slice(0, c));
    password = decodeURIComponent(rawUser.slice(c + 1));
  } else {
    // base64(method:password) form, or base64(method:password@host:port)
    let decoded = '';
    try { decoded = b64decode(rawUser); } catch { decoded = ''; }
    if (decoded.includes('@')) {
      const at = decoded.lastIndexOf('@');
      const creds = decoded.slice(0, at);
      const hp = decoded.slice(at + 1);
      const c2 = hp.lastIndexOf(':');
      if (c2 >= 0 && !address) {
        // host:port were inside the base64 blob
        const cc = creds.indexOf(':');
        method = creds.slice(0, cc);
        password = creds.slice(cc + 1);
        return {
          ok: true,
          config: {
            protocol: 'shadowsocks', name,
            address: hp.slice(0, c2), port: parsePort(hp.slice(c2 + 1), 0),
            method, password,
            plugin: query.get('plugin') || '',
          },
        };
      }
    }
    if (decoded.includes(':')) {
      const c = decoded.indexOf(':');
      method = decoded.slice(0, c);
      password = decoded.slice(c + 1);
    }
  }
  if (!method || !password || !address || !port) {
    return { ok: false, error: 'ss درست نیست: روش رمزنگاری، رمز، آدرس یا پورت ندارد.' };
  }
  return {
    ok: true,
    config: {
      protocol: 'shadowsocks',
      name,
      address,
      port,
      method,
      password,
      plugin: query.get('plugin') || '',
    },
  };
}

// Parse a subscription body: either a base64 blob of newline-separated
// links, or plain newline-separated links. Returns { ok, configs, errors, total }.
function parseSubscription(body) {
  const raw = String(body || '').trim();
  if (!raw) return { ok: false, error: 'متن سابسکریپشن خالی است.' };
  let text = raw;
  // A base64 subscription is one long token with no '://' in it.
  if (!raw.includes('://') && /^[A-Za-z0-9+/=_-]+$/.test(raw.replace(/\s+/g, ''))) {
    try { text = b64decode(raw); } catch { text = raw; }
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const configs = [];
  const errors = [];
  for (const line of lines) {
    if (line.startsWith('#')) continue;
    const r = parseShareLink(line);
    if (r.ok) configs.push(r.config);
    else errors.push({ line: line.slice(0, 40), error: r.error });
  }
  if (!configs.length) {
    return { ok: false, error: 'هیچ کانفیگ معتبری در سابسکریپشن پیدا نشد.', errors: errors.slice(0, 5), total: lines.length };
  }
  return { ok: true, configs, errors: errors.slice(0, 5), total: lines.length, parsed: configs.length };
}

// Build a base64 subscription body from configs (what v2rayNG imports).
function buildSubscription(configs) {
  const list = (Array.isArray(configs) ? configs : []).map((c) => buildShareLink(c)).filter((l) => l.ok).map((l) => l.link);
  if (!list.length) return { ok: false, error: 'هیچ کانفیگ معتبری برای ساخت سابسکریپشن داده نشد.' };
  return { ok: true, body: b64encode(list.join('\n')), count: list.length, links: list };
}

// ---------------------------------------------------------------------------
// Build share links (v2rayNG-compatible)
// ---------------------------------------------------------------------------

function buildShareLink(cfg) {
  if (!cfg || typeof cfg !== 'object') return { ok: false, error: 'کانفیگ داده نشد.' };
  const proto = String(cfg.protocol || '').toLowerCase();
  if (!PROTOCOLS.includes(proto)) return { ok: false, error: `پروتکل «${proto}» پشتیبانی نمی‌شود.` };
  if (!cfg.address || !cfg.port) return { ok: false, error: 'آدرس یا پورت کانفیگ خالی است.' };
  try {
    if (proto === 'vmess') return { ok: true, link: buildVmessLink(cfg) };
    if (proto === 'vless') return { ok: true, link: buildVlessLink(cfg) };
    if (proto === 'trojan') return { ok: true, link: buildTrojanLink(cfg) };
    return { ok: true, link: buildSsLink(cfg) };
  } catch (err) {
    return { ok: false, error: `ساخت لینک نشد: ${String(err.message || err).slice(0, 120)}` };
  }
}

function buildVmessLink(cfg) {
  const j = {
    v: '2', ps: cfg.name || '',
    add: cfg.address, port: String(cfg.port), id: cfg.id || '',
    aid: '0', scy: cfg.security || 'auto', net: cfg.network || 'tcp',
    type: 'none', host: cfg.host || '', path: cfg.path || '',
    tls: cfg.tls ? 'tls' : '', sni: cfg.sni || '', alpn: cfg.alpn || '', fp: cfg.fingerprint || '',
  };
  return `vmess://${b64encode(JSON.stringify(j))}`;
}

function buildVlessLink(cfg) {
  const q = new URLSearchParams();
  if (cfg.network && cfg.network !== 'tcp') q.set('type', cfg.network);
  if (cfg.tls) q.set('security', 'tls');
  if (cfg.sni) q.set('sni', cfg.sni);
  if (cfg.host) q.set('host', cfg.host);
  if (cfg.path) q.set('path', cfg.path);
  if (cfg.alpn) q.set('alpn', cfg.alpn);
  if (cfg.fingerprint) q.set('fp', cfg.fingerprint);
  if (cfg.flow) q.set('flow', cfg.flow);
  const qs = q.toString();
  return `vless://${encodeURIComponent(cfg.id || '')}@${cfg.address}:${cfg.port}${qs ? `?${qs}` : ''}${cfg.name ? `#${encodeURIComponent(cfg.name)}` : ''}`;
}

function buildTrojanLink(cfg) {
  const q = new URLSearchParams();
  if (cfg.network && cfg.network !== 'tcp') q.set('type', cfg.network);
  if (cfg.sni) q.set('sni', cfg.sni);
  if (cfg.host) q.set('host', cfg.host);
  if (cfg.path) q.set('path', cfg.path);
  if (cfg.alpn) q.set('alpn', cfg.alpn);
  if (cfg.fingerprint) q.set('fp', cfg.fingerprint);
  const qs = q.toString();
  return `trojan://${encodeURIComponent(cfg.password || '')}@${cfg.address}:${cfg.port}${qs ? `?${qs}` : ''}${cfg.name ? `#${encodeURIComponent(cfg.name)}` : ''}`;
}

function buildSsLink(cfg) {
  const creds = b64urlEncode(`${cfg.method || 'aes-256-gcm'}:${cfg.password || ''}`);
  const q = new URLSearchParams();
  if (cfg.plugin) q.set('plugin', cfg.plugin);
  const qs = q.toString();
  return `ss://${creds}@${cfg.address}:${cfg.port}${qs ? `?${qs}` : ''}${cfg.name ? `#${encodeURIComponent(cfg.name)}` : ''}`;
}

// Edit a config: only allowlisted fields change; protocol/address/port/
// secrets are all editable, but an unknown field is ignored, never added.
const EDITABLE = ['name', 'address', 'port', 'id', 'password', 'method', 'security', 'network', 'tls', 'sni', 'host', 'path', 'alpn', 'fingerprint', 'flow', 'plugin'];
function editConfig(cfg, patch) {
  if (!cfg || typeof cfg !== 'object') return { ok: false, error: 'کانفیگ داده نشد.' };
  const out = { ...cfg };
  const changed = [];
  for (const key of EDITABLE) {
    if (patch && patch[key] !== undefined && patch[key] !== null && patch[key] !== '') {
      if (key === 'port') {
        const p = parsePort(patch[key], 0);
        if (!p) return { ok: false, error: 'پورت باید عددی بین ۱ تا ۶۵۵۳۵ باشد.' };
        out.port = p;
      } else if (key === 'tls') {
        out.tls = patch[key] === true || patch[key] === 'true' || patch[key] === 'tls';
      } else {
        out[key] = patch[key];
      }
      changed.push(key);
    }
  }
  if (!changed.length) return { ok: false, error: 'هیچ فیلد معتبری برای تغییر داده نشد.' };
  return { ok: true, config: out, changed };
}

// ---------------------------------------------------------------------------
// Xray / sing-box JSON configs
// ---------------------------------------------------------------------------

function xrayStreamSettings(cfg) {
  const stream = { network: cfg.network || 'tcp' };
  if (cfg.tls) {
    stream.security = 'tls';
    stream.tlsSettings = {
      serverName: cfg.sni || cfg.address,
      allowInsecure: false,
      fingerprint: cfg.fingerprint || '',
    };
    if (cfg.alpn) stream.tlsSettings.alpn = String(cfg.alpn).split(',').map((s) => s.trim()).filter(Boolean);
  }
  if (cfg.network === 'ws') {
    stream.wsSettings = { path: cfg.path || '/', headers: cfg.host ? { Host: cfg.host } : {} };
  } else if (cfg.network === 'grpc') {
    stream.grpcSettings = { serviceName: (cfg.path || '').replace(/^\//, '') || 'xray', multiMode: false };
  }
  return stream;
}

function xrayOutbound(cfg) {
  const proto = cfg.protocol;
  if (proto === 'vmess') {
    return {
      protocol: 'vmess',
      settings: { vnext: [{ address: cfg.address, port: cfg.port, users: [{ id: cfg.id, security: cfg.security || 'auto', alterId: 0 }] }] },
      streamSettings: xrayStreamSettings(cfg),
    };
  }
  if (proto === 'vless') {
    const user = { id: cfg.id, encryption: 'none' };
    if (cfg.flow) user.flow = cfg.flow;
    return {
      protocol: 'vless',
      settings: { vnext: [{ address: cfg.address, port: cfg.port, users: [user] }] },
      streamSettings: xrayStreamSettings(cfg),
    };
  }
  if (proto === 'trojan') {
    return {
      protocol: 'trojan',
      settings: { servers: [{ address: cfg.address, port: cfg.port, password: cfg.password }] },
      streamSettings: xrayStreamSettings(cfg),
    };
  }
  // shadowsocks
  return {
    protocol: 'shadowsocks',
    settings: { servers: [{ address: cfg.address, port: cfg.port, method: cfg.method || 'aes-256-gcm', password: cfg.password }] },
  };
}

// Full Xray config: local SOCKS (1080) + HTTP (1081) inbounds, the given
// config as the outbound, direct for private ranges. `tag` names the outbound.
function buildXrayConfig(cfg, opts) {
  const o = opts || {};
  const socksPort = o.socksPort || 1080;
  const httpPort = o.httpPort || 1081;
  return {
    log: { loglevel: 'warning' },
    inbounds: [
      { tag: 'socks-in', port: socksPort, listen: '127.0.0.1', protocol: 'socks', settings: { auth: 'noauth', udp: true } },
      { tag: 'http-in', port: httpPort, listen: '127.0.0.1', protocol: 'http', settings: {} },
    ],
    outbounds: [
      { ...xrayOutbound(cfg), tag: 'proxy' },
      { protocol: 'freedom', tag: 'direct' },
      { protocol: 'blackhole', tag: 'blocked' },
    ],
    routing: {
      domainStrategy: 'IPIfNonMatch',
      rules: [
        // Plain CIDRs, not geoip:private — the geoip.dat file is only
        // present next to the binary when install-vpn-tools.sh ran, and
        // xray -test must pass even without it.
        { type: 'field', ip: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'], outboundTag: 'direct' },
      ],
    },
  };
}

// sing-box equivalent: mixed inbound + the config as outbound.
function buildSingBoxConfig(cfg, opts) {
  const o = opts || {};
  const mixedPort = o.mixedPort || 1080;
  const outbound = { type: cfg.protocol === 'shadowsocks' ? 'shadowsocks' : cfg.protocol, tag: 'proxy', server: cfg.address, server_port: cfg.port };
  if (cfg.protocol === 'vmess') {
    outbound.uuid = cfg.id;
    outbound.security = cfg.security || 'auto';
    outbound.alter_id = 0;
  } else if (cfg.protocol === 'vless') {
    outbound.uuid = cfg.id;
    if (cfg.flow) outbound.flow = cfg.flow;
  } else if (cfg.protocol === 'trojan') {
    outbound.password = cfg.password;
  } else {
    outbound.method = cfg.method || 'aes-256-gcm';
    outbound.password = cfg.password;
  }
  if (cfg.tls) {
    outbound.tls = { enabled: true, server_name: cfg.sni || cfg.address, insecure: false };
    if (cfg.alpn) outbound.tls.alpn = String(cfg.alpn).split(',').map((s) => s.trim()).filter(Boolean);
    if (cfg.fingerprint) outbound.tls.utls = { enabled: true, fingerprint: cfg.fingerprint };
  }
  if (cfg.network === 'ws') {
    outbound.transport = { type: 'ws', path: cfg.path || '/', headers: cfg.host ? { Host: cfg.host } : {} };
  } else if (cfg.network === 'grpc') {
    outbound.transport = { type: 'grpc', service_name: (cfg.path || '').replace(/^\//, '') || 'xray' };
  }
  return {
    log: { level: 'warn' },
    inbounds: [{ type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: mixedPort }],
    outbounds: [outbound, { type: 'direct', tag: 'direct' }, { type: 'block', tag: 'blocked' }],
    route: { rules: [{ ip_cidr: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'], outbound: 'direct' }] },
  };
}

// ---------------------------------------------------------------------------
// Binary resolution
// ---------------------------------------------------------------------------

function findBinary(candidates) {
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch { /* next */ }
  }
  return null;
}

function findXray() { return findBinary(XRAY_CANDIDATES); }
function findSingBox() { return findBinary(SINGBOX_CANDIDATES); }

// Validate an Xray JSON config file with `xray -test -c <file>`.
// XRAY_LOCATION_ASSET points at the binary's directory so geoip.dat /
// geosite.dat are found when install-vpn-tools.sh placed them there.
function xrayTestConfig(configPath, xrayPath) {
  const bin = xrayPath || findXray();
  if (!bin) return Promise.resolve({ ok: false, error: 'Xray نصب نیست؛ اول bash scripts/install-vpn-tools.sh را اجرا کن.' });
  return new Promise((resolve) => {
    execFile(bin, ['-test', '-c', configPath], { timeout: 20000, maxBuffer: 512 * 1024, env: { ...process.env, XRAY_LOCATION_ASSET: path.dirname(bin) } }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (err && !/Configuration OK/i.test(out)) {
        resolve({ ok: false, error: `کانفیگ Xray معتبر نیست: ${out.trim().slice(0, 300)}` });
        return;
      }
      resolve({ ok: true, kind: 'xray-test', config: configPath, output: out.trim().slice(0, 300) });
    });
  });
}

// Validate a sing-box JSON config file with `sing-box check -c <file>`.
function singBoxTestConfig(configPath, singBoxPath) {
  const bin = singBoxPath || findSingBox();
  if (!bin) return Promise.resolve({ ok: false, error: 'sing-box نصب نیست؛ اول bash scripts/install-vpn-tools.sh را اجرا کن.' });
  return new Promise((resolve) => {
    execFile(bin, ['check', '-c', configPath], { timeout: 20000, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      const out = String(stdout || '') + String(stderr || '');
      if (err) {
        resolve({ ok: false, error: `کانفیگ sing-box معتبر نیست: ${out.trim().slice(0, 300)}` });
        return;
      }
      resolve({ ok: true, kind: 'sing-box-test', config: configPath, output: out.trim().slice(0, 300) });
    });
  });
}

// ---------------------------------------------------------------------------
// Latency / connectivity tests (no proxy)
// ---------------------------------------------------------------------------

// ICMP ping via the `ping` binary. On sandboxed VMs raw sockets may be
// denied — that failure is reported honestly, it is not faked.
function pingHost(host, count) {
  const target = String(host || '').trim();
  if (!target) return Promise.resolve({ ok: false, error: 'هاست را بده.' });
  const n = Math.min(Math.max(Number(count) || 3, 1), 10);
  return new Promise((resolve) => {
    execFile('ping', ['-c', String(n), '-W', '2', target], { timeout: 30000, maxBuffer: 256 * 1024 }, (err, stdout, stderr) => {
      const out = String(stdout || '');
      const errText = String(stderr || '');
      if (err && !out) {
        const denied = /operation not permitted|socket/i.test(errText + (err.message || ''));
        resolve({ ok: false, error: denied ? 'ping روی این ماشین اجازه‌ی سوکت خام ندارد (Operation not permitted) — از تست TCP استفاده کن.' : `ping نشد: ${errText.trim().slice(0, 150) || err.message}` });
        return;
      }
      const avgM = out.match(/rtt min\/avg\/max\/mdev = ([\d.]+)\/([\d.]+)\/([\d.]+)\/([\d.]+)/);
      const lossM = out.match(/(\d+)% packet loss/);
      const recvM = out.match(/(\d+) received/);
      if (!avgM) {
        resolve({ ok: false, error: `ping جوابی نداد (packet loss ${lossM ? lossM[1] : '?'}%).` });
        return;
      }
      resolve({
        ok: true, kind: 'ping', host: target, count: n,
        minMs: Number(avgM[1]), avgMs: Number(avgM[2]), maxMs: Number(avgM[3]),
        lossPct: lossM ? Number(lossM[1]) : null, received: recvM ? Number(recvM[1]) : null,
      });
    });
  });
}

// TCP connect timing — works everywhere ping does not. Measures the
// handshake only (no data), so it is a lower bound on real latency.
function tcpPing(host, port, timeoutMs) {
  const target = String(host || '').trim();
  const p = parsePort(port, 0);
  if (!target || !p) return Promise.resolve({ ok: false, error: 'هاست و پورت معتبر بده.' });
  const timeout = Math.min(Math.max(Number(timeoutMs) || 5000, 500), 30000);
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = net.connect({ host: target, port: p, timeout });
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch { /* ignore */ }
      resolve(res);
    };
    sock.once('connect', () => finish({ ok: true, kind: 'tcp-ping', host: target, port: p, ms: Date.now() - start }));
    sock.once('timeout', () => finish({ ok: false, error: `اتصال TCP به ${target}:${p} در ${timeout} میلی‌ثانیه timeout شد.` }));
    sock.once('error', (err) => finish({ ok: false, error: `اتصال TCP به ${target}:${p} نشد: ${String(err.code || err.message).slice(0, 120)}` }));
  });
}

// Plain HTTP(S) timing with node fetch (direct, no proxy).
async function httpTiming(url, fetchImpl, timeoutMs) {
  const target = String(url || '').trim();
  if (!target) return { ok: false, error: 'آدرس را بده.' };
  const run = fetchImpl || fetch;
  const timeout = Math.min(Math.max(Number(timeoutMs) || 10000, 1000), 60000);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const start = Date.now();
  try {
    const res = await run(target, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal, redirect: 'follow' });
    const ms = Date.now() - start;
    return { ok: true, kind: 'http-timing', url: target, status: res.status, ms, viaProxy: false };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? `درخواست به ${target} در ${timeout} میلی‌ثانیه timeout شد.` : `درخواست به ${target} نشد: ${String(err.message || err).slice(0, 150)}` };
  } finally { clearTimeout(timer); }
}

// ---------------------------------------------------------------------------
// Proxy tests (curl -x) — HTTP and SOCKS5
// ---------------------------------------------------------------------------

// Test any HTTP/SOCKS5 proxy URL (http://user:pass@host:port or
// socks5://host:port) by fetching a URL through it with curl.
// The proxy URL itself is never echoed back in errors.
function testProxy(proxyUrl, testUrl, timeoutSec) {
  const proxy = String(proxyUrl || '').trim();
  const target = String(testUrl || 'https://www.google.com/generate_204').trim();
  if (!proxy) return Promise.resolve({ ok: false, error: 'آدرس پروکسی را بده (مثال: socks5://127.0.0.1:1080).' });
  const timeout = Math.min(Math.max(Number(timeoutSec) || 15, 3), 60);
  return new Promise((resolve) => {
    execFile('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code} %{time_total}', '-x', proxy, '--max-time', String(timeout), target],
      { timeout: (timeout + 5) * 1000, maxBuffer: 256 * 1024 }, (err, stdout, stderr) => {
        const out = String(stdout || '').trim();
        const m = out.match(/^(\d{3})\s+([\d.]+)$/);
        if (err && !m) {
          resolve({ ok: false, error: `تست پروکسی نشد: ${String(stderr || err.message || '').trim().slice(0, 200)}` });
          return;
        }
        const code = Number(m[1]);
        const ms = Math.round(Number(m[2]) * 1000);
        resolve({
          ok: code >= 200 && code < 400, kind: 'proxy-test',
          proxyType: proxy.split('://')[0].toLowerCase(), testUrl: target,
          httpStatus: code, ms,
          ...(code >= 400 ? { error: `پروکسی جواب داد ولی مقصد HTTP ${code} برگرداند.` } : {}),
        });
      });
  });
}

// Full end-to-end config test: write a temp Xray config, start Xray,
// fetch a URL through its SOCKS inbound with curl, stop Xray, delete
// the temp config. Returns real latency or an honest failure.
async function testConfigViaXray(cfg, opts) {
  const o = opts || {};
  const bin = o.xrayPath || findXray();
  if (!bin) return { ok: false, error: 'Xray نصب نیست؛ اول bash scripts/install-vpn-tools.sh را اجرا کن.' };
  const parsed = cfg && cfg.protocol ? { ok: true, config: cfg } : parseShareLink(String(cfg || ''));
  if (!parsed.ok) return parsed;
  const config = parsed.config;
  const socksPort = o.socksPort || 11080;
  const testUrl = o.testUrl || 'https://www.google.com/generate_204';
  const timeoutSec = Math.min(Math.max(Number(o.timeoutSec) || 20, 5), 60);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-hermes-xray-'));
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify(buildXrayConfig(config, { socksPort, httpPort: socksPort + 1 }), null, 2), 'utf8');
  const valid = await xrayTestConfig(configPath, bin);
  if (!valid.ok) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    return valid;
  }
  const proc = spawn(bin, ['-c', configPath], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, XRAY_LOCATION_ASSET: path.dirname(bin) } });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += String(d).slice(0, 2000); });
  // Wait for the SOCKS port to accept, then curl through it.
  const started = Date.now();
  let ready = false;
  while (Date.now() - started < 8000) {
    const probe = await tcpPing('127.0.0.1', socksPort, 500);
    if (probe.ok) { ready = true; break; }
    if (proc.exitCode !== null && proc.exitCode !== undefined) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  let result;
  if (!ready) {
    result = { ok: false, error: `Xray بالا نیامد (خروجی: ${stderr.trim().slice(0, 200) || 'بدون خروجی'}).` };
  } else {
    result = await testProxy(`socks5://127.0.0.1:${socksPort}`, testUrl, timeoutSec);
    result = { ...result, config: maskConfig(config), testedVia: 'xray' };
  }
  try { proc.kill('SIGTERM'); } catch { /* ignore */ }
  await new Promise((r) => setTimeout(r, 300));
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  return result;
}

// Test every config in a subscription (TCP ping first, then optionally a
// full Xray test for the fastest few). `full` caps the Xray tests.
async function testSubscription(configs, opts) {
  const o = opts || {};
  const list = Array.isArray(configs) ? configs : [];
  if (!list.length) return { ok: false, error: 'هیچ کانفیگی برای تست داده نشد.' };
  const results = [];
  for (const cfg of list) {
    const tcp = await tcpPing(cfg.address, cfg.port, 3000);
    results.push({ name: cfg.name || '', protocol: cfg.protocol, address: cfg.address, port: cfg.port, tcpOk: !!tcp.ok, tcpMs: tcp.ok ? tcp.ms : null, tcpError: tcp.ok ? null : tcp.error });
  }
  results.sort((a, b) => (a.tcpMs ?? 1e9) - (b.tcpMs ?? 1e9));
  let fullTests = [];
  if (o.full) {
    const n = Math.min(Math.max(Number(o.fullCount) || 3, 1), 5);
    for (const r of results.filter((x) => x.tcpOk).slice(0, n)) {
      const cfg = list.find((c) => c.address === r.address && c.port === r.port && c.protocol === r.protocol);
      if (!cfg) continue;
      const t = await testConfigViaXray(cfg, o);
      fullTests.push({ name: r.name, protocol: r.protocol, ok: !!t.ok, ms: t.ok ? t.ms : null, httpStatus: t.httpStatus || null, error: t.ok ? null : t.error });
    }
  }
  const alive = results.filter((r) => r.tcpOk).length;
  return { ok: true, kind: 'subscription-test', total: list.length, alive, dead: list.length - alive, results, fullTests };
}

// ---------------------------------------------------------------------------
// DNS / IP / CDN checks
// ---------------------------------------------------------------------------

async function dnsLookup(host) {
  const target = String(host || '').trim().replace(/^https?:\/\//, '').split('/')[0];
  if (!target) return { ok: false, error: 'هاست یا دامنه را بده.' };
  const out = { ok: true, kind: 'dns', host: target };
  try {
    const a = await lookupAsync(target, { all: true });
    out.addresses = a.map((x) => ({ address: x.address, family: x.family }));
  } catch (err) { out.lookupError = String(err.code || err.message).slice(0, 80); }
  try { out.ipv4 = await resolve4Async(target); } catch { out.ipv4 = []; }
  try { out.ipv6 = await resolve6Async(target); } catch { out.ipv6 = []; }
  try { out.cname = await resolveCnameAsync(target); } catch { out.cname = []; }
  if (!out.addresses && !out.ipv4.length && !out.ipv6.length) {
    return { ok: false, error: `DNS برای «${target}» چیزی برنگرداند.`, kind: 'dns', host: target };
  }
  return out;
}

// IP info from ip-api.com (free, no key, 45 req/min). `ip` may be an IP
// or a hostname (resolved first). Never sends any credential.
async function ipInfo(ipOrHost, fetchImpl) {
  const target = String(ipOrHost || '').trim();
  if (!target) return { ok: false, error: 'IP یا هاست را بده.' };
  const run = fetchImpl || fetch;
  let ip = target;
  if (!net.isIP(target)) {
    try {
      const a = await lookupAsync(target);
      ip = a.address;
    } catch {
      return { ok: false, error: `«${target}» resolve نشد.` };
    }
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await run(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,message,country,countryCode,regionName,city,isp,org,as,query`, { signal: ctrl.signal });
    if (!res.ok) return { ok: false, error: `ip-api جواب نداد (HTTP ${res.status}).` };
    const j = await res.json();
    if (j.status !== 'success') return { ok: false, error: `ip-api خطا داد: ${j.message || 'نامشخص'}` };
    return {
      ok: true, kind: 'ip-info', ip: j.query, country: j.country, countryCode: j.countryCode,
      region: j.regionName, city: j.city, isp: j.isp, org: j.org, as: j.as, host: target !== ip ? target : null,
    };
  } catch (err) {
    return { ok: false, error: err.name === 'AbortError' ? 'ip-api timeout شد.' : `ip-api جواب نداد: ${String(err.message || err).slice(0, 120)}` };
  } finally { clearTimeout(timer); }
}

// CDN detection: DNS CNAME + response headers (cf-ray, x-cache, server)
// + known CDN IP ranges are NOT guessed — only observed signals are reported.
async function detectCdn(host, fetchImpl) {
  const target = String(host || '').trim().replace(/^https?:\/\//, '').split('/')[0];
  if (!target) return { ok: false, error: 'هاست یا دامنه را بده.' };
  const run = fetchImpl || fetch;
  const signals = [];
  let cname = [];
  try { cname = await resolveCnameAsync(target); } catch { cname = []; }
  for (const c of cname) {
    if (/cloudflare/i.test(c)) signals.push(`CNAME به Cloudflare: ${c}`);
    else if (/cloudfront|amazonaws/i.test(c)) signals.push(`CNAME به CloudFront: ${c}`);
    else if (/fastly/i.test(c)) signals.push(`CNAME به Fastly: ${c}`);
    else if (/akamai/i.test(c)) signals.push(`CNAME به Akamai: ${c}`);
    else signals.push(`CNAME: ${c}`);
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await run(`https://${target}/`, { method: 'HEAD', headers: { 'user-agent': 'Mozilla/5.0' }, signal: ctrl.signal, redirect: 'manual' });
    const h = res.headers;
    const get = (k) => h.get(k);
    if (get('cf-ray')) signals.push(`هدر cf-ray دارد — Cloudflare (ray ${get('cf-ray')})`);
    if (get('server') && /cloudflare/i.test(get('server'))) signals.push(`هدر Server: Cloudflare`);
    if (get('x-cache') && /cloudfront/i.test(get('x-cache'))) signals.push('هدر x-cache: CloudFront');
    if (get('x-served-by') && /cache/i.test(get('x-served-by'))) signals.push(`هدر x-served-by: ${get('x-served-by')} (Fastly)`);
    if (get('x-akamai-transformed')) signals.push('هدر Akamai دارد');
    return { ok: true, kind: 'cdn-check', host: target, cname, signals, cdn: signals.length > 0, httpStatus: res.status };
  } catch (err) {
    return { ok: true, kind: 'cdn-check', host: target, cname, signals, cdn: signals.length > 0, httpError: err.name === 'AbortError' ? 'timeout' : String(err.message || err).slice(0, 120), note: 'هدرها خوانده نشدند؛ فقط DNS بررسی شد.' };
  } finally { clearTimeout(timer); }
}

// Build a plain HTTP/SOCKS5 proxy URL (for curl -x / apps). The password
// is never included in any returned error.
function buildProxyUrl(type, host, port, username, password) {
  const t = String(type || 'http').toLowerCase();
  if (!['http', 'https', 'socks5', 'socks5h'].includes(t)) return { ok: false, error: 'نوع پروکسی باید http یا socks5 باشد.' };
  if (!host || !parsePort(port, 0)) return { ok: false, error: 'هاست و پورت معتبر بده.' };
  const auth = username ? `${encodeURIComponent(username)}${password ? `:${encodeURIComponent(password)}` : ''}@` : '';
  return { ok: true, proxyUrl: `${t}://${auth}${host}:${port}` };
}

// Tool availability report (what the bot can actually use right now).
function toolStatus() {
  return {
    ok: true, kind: 'vpn-tools',
    xray: findXray(),
    singBox: findSingBox(),
    toolsDir: TOOLS_DIR,
    note: !findXray() && !findSingBox() ? 'Xray و sing-box نصب نیستند؛ bash scripts/install-vpn-tools.sh را اجرا کن.' : undefined,
  };
}

module.exports = {
  b64encode, b64decode, b64urlEncode,
  parseShareLink, parseSubscription, buildSubscription,
  buildShareLink, buildVmessLink, buildVlessLink, buildTrojanLink, buildSsLink,
  editConfig, maskConfig,
  buildXrayConfig, buildSingBoxConfig, xrayOutbound,
  findXray, findSingBox, toolStatus,
  xrayTestConfig, singBoxTestConfig,
  pingHost, tcpPing, httpTiming, testProxy, testConfigViaXray, testSubscription,
  dnsLookup, ipInfo, detectCdn,
  buildProxyUrl,
};
