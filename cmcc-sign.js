// 中国移动自动签到（GgCat-1 自研，2026-12-23）
// 抓包确认：签到接口明文 JSON + 活动会话 Cookie；会话过期时用 App 自动登录模板
// 现签新会话（AES-128-CBC + MD5 签名，协议为公开研究结论）再兑换活动会话。
// 现签等同一次一键登录：仅在会话失效时触发，带冷却与风控静默，避免频繁登录。
const STORE = "cmcc_sign_own_v2";
const WX = "https://wx.10086.cn";
const ACT = WX + "/qwhdhub/qwhdmark/1021122301?channelId=P00000132551";
const MARK = WX + "/qwhdhub/api/mark/";
// 账号为短信验证码登录，模板是 randcode 类型，必须打 randcode 端点；
 // 打 onekey 端点会报 213245（2026-12-23 实测根因）。优先用捕获的 autoUrl。
const AUTO_URL = "https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin";
const JSESSION_URL = WX + "/api/nguac/model/sso/jsession";
const H5_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.9/CMCCIT";
const APP_UA = "ChinaMobile/12.5.9 (iPhone; iOS 18.7; Scale/3.00)";
const REQ_KEY = "tVkdaRWRY0ZkV1Vr", REQ_IV = "VjFSQ1ZtVkQxRTlQ";
const RESP_KEY = "RYV0hCV1lV25KYVJ";
const TOK_KEY = "bAIgvwAuA4tbDr9d", TOK_IV = "9791027341711819";
const SALT = "Leadeon/SecurityOrganization";
const MINT_COOLDOWN = 10 * 60 * 1000;
const RISK_SILENCE = { "233031": 600e3, "214100": 7200e3, "214103": 86400e3, "213245": 7200e3, "950102": 7200e3 };

function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function load() {
  let st = {};
  try { const v = JSON.parse($persistentStore.read(STORE) || "{}"); if (isObj(v)) st = v; } catch (e) {}
  // 存储被写坏/旧版本残留时归一化，避免 st=null、template 为字符串等直接抛错；
  // jwt 从未被使用，不再保存（少存一份凭证）。
  if (!isObj(st.template)) delete st.template;
  if (!isObj(st.base)) delete st.base;
  ["cookie", "xk", "tplPlain", "autoUrl", "autoUrlPath", "tplUa"].forEach(k => { if (typeof st[k] !== "string") delete st[k]; });
  delete st.jwt;
  const now = Date.now();
  // 时钟回拨/存储异常产生的未来时间戳不能让冷却或静默无限期生效。
  if (!(st.lastMintAt > 0) || st.lastMintAt > now + 5 * 60e3) delete st.lastMintAt;
  if (!(st.silenceUntil > 0) || st.silenceUntil > now + 7 * 86400e3) delete st.silenceUntil;
  return st;
}
function save(st, critical) {
  let ok;
  try { ok = $persistentStore.write(JSON.stringify(st), STORE); } catch (e) { ok = false; }
  if (ok === false) {
    // 冷却时间戳写不进去就不能现签，否则下次运行会绕过冷却重复登录。
    if (critical) throw new Error("本地存储写入失败，已取消现签");
    log("本地存储写入失败");
  }
  return ok !== false;
}
// 保存前合并运行期间捕获脚本刚写入的新凭证，避免旧 st 整串覆盖新模板/新 Cookie。
function persist(st, critical) {
  const fresh = load();
  if ((fresh.templateAt || 0) > (st.templateAt || 0) && fresh.template) {
    ["template", "tplPlain", "xk", "autoUrl", "autoUrlPath", "templateAt", "tplUa"].forEach(k => { st[k] = fresh[k]; });
  }
  if ((fresh.capturedAt || 0) > (st.capturedAt || 0) && fresh.cookie) {
    st.cookie = fresh.cookie; st.capturedAt = fresh.capturedAt;
  }
  return save(st, critical);
}
// 服务端 msg/retDesc 与网络错误进日志、通知前脱敏：去掉 URL、长数字串与长 token 串。
function safeMsg(v) {
  return String(v == null ? "" : v)
    .replace(/https?:\/\/\S+/g, "[url]")
    .replace(/\d{7,}/g, "[num]")
    .replace(/[A-Za-z0-9_\-+/=]{24,}/g, "[token]")
    .slice(0, 120);
}
function log(t) { console.log("[中国移动签到] " + t); }
function notify(sub, body) { $notification.post("中国移动签到", sub || "", body || ""); }
function hdr(h, name) { for (const k in h || {}) if (k.toLowerCase() === name) return h[k]; return ""; }
function cookiePairs(setCookie) {
  return String(setCookie || "").split(/,(?=[^;,]+?=)/).map(x => x.split(";")[0].trim()).filter(x => /=/.test(x));
}
function cookieVal(cookie, name) {
  const m = new RegExp("(?:^|;\\s*)" + name + "=([^;]+)").exec(cookie || "");
  return m ? m[1] : "";
}
// 签到日期以北京时间为准，设备在其它时区时不能用本地日期。
function today() {
  const d = new Date(Date.now() + 8 * 3600e3), p = n => (n < 10 ? "0" : "") + n;
  return "" + d.getUTCFullYear() + p(d.getUTCMonth() + 1) + p(d.getUTCDate());
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// ---------- 字节/编码 ----------
function utf8Enc(s) {
  const o = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000)
      c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(++i) - 0xdc00);
    if (c < 0x80) o.push(c);
    else if (c < 0x800) o.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) o.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else o.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return o;
}
function utf8Dec(b) {
  let s = "", i = 0;
  while (i < b.length) {
    let c = b[i++];
    if (c < 0x80) s += String.fromCharCode(c);
    else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
    else if (c < 0xf0) s += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
    else { const u = (((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63)) - 0x10000; s += String.fromCharCode(0xd800 + (u >> 10), 0xdc00 + (u & 1023)); }
  }
  return s;
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64Enc(b) {
  let s = "";
  for (let i = 0; i < b.length; i += 3) {
    const a = b[i], c = i + 1 < b.length ? b[i + 1] : 0, e = i + 2 < b.length ? b[i + 2] : 0;
    s += B64[a >> 2] + B64[((a & 3) << 4) | (c >> 4)] + (i + 1 < b.length ? B64[((c & 15) << 2) | (e >> 6)] : "=") + (i + 2 < b.length ? B64[e & 63] : "=");
  }
  return s;
}
function b64Dec(s) {
  s = String(s == null ? "" : s).replace(/\s+/g, "");
  // 非法字符/填充位置不对直接判失败，不能靠 indexOf=-1 拼出垃圾字节再往下解。
  if (!s.length || s.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  const o = [];
  for (let i = 0; i < s.length; i += 4) {
    const v = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12) | ((s[i + 2] === "=" ? 0 : B64.indexOf(s[i + 2])) << 6) | (s[i + 3] === "=" ? 0 : B64.indexOf(s[i + 3]));
    o.push((v >> 16) & 255);
    if (s[i + 2] !== "=") o.push((v >> 8) & 255);
    if (s[i + 3] !== "=") o.push(v & 255);
  }
  return o;
}

// ---------- AES-128 ----------
const AES = (() => {
  const sbox = [], inv = [];
  const xt = x => (x << 1) ^ ((x & 0x80) ? 0x11b : 0);
  let p = 1, q = 1;
  do {
    p = xt(p) ^ p; q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 0xff;
    if (q & 0x80) q ^= 0x09;
    let s = q, x = q;
    for (let i = 0; i < 4; i++) { x = ((x << 1) | (x >> 7)) & 0xff; s ^= x; }
    sbox[p] = (s ^ 0x63) & 0xff;
  } while (p !== 1);
  sbox[0] = 0x63;
  for (let i = 0; i < 256; i++) inv[sbox[i]] = i;
  const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xt(a) & 0xff; b >>= 1; } return r; };
  function expand(key) {
    const w = key.slice(), rcon = [1, 2, 4, 8, 16, 32, 64, 128, 27, 54];
    for (let i = 4; i < 44; i++) {
      let t = w.slice((i - 1) * 4, i * 4);
      if (i % 4 === 0) t = [sbox[t[1]] ^ rcon[i / 4 - 1], sbox[t[2]], sbox[t[3]], sbox[t[0]]];
      for (let j = 0; j < 4; j++) w.push(w[(i - 4) * 4 + j] ^ t[j]);
    }
    return w;
  }
  function block(b, w, decrypt) {
    const s = b.slice();
    const add = r => { for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i]; };
    const sub = box => { for (let i = 0; i < 16; i++) s[i] = box[s[i]]; };
    const shift = dir => {
      const t = s.slice();
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
        s[c * 4 + r] = t[((c + dir * r + 4) % 4) * 4 + r];
    };
    const mix = invMix => {
      for (let c = 0; c < 4; c++) {
        const a = s.slice(c * 4, c * 4 + 4);
        if (!invMix) {
          s[c * 4] = mul(a[0], 2) ^ mul(a[1], 3) ^ a[2] ^ a[3];
          s[c * 4 + 1] = a[0] ^ mul(a[1], 2) ^ mul(a[2], 3) ^ a[3];
          s[c * 4 + 2] = a[0] ^ a[1] ^ mul(a[2], 2) ^ mul(a[3], 3);
          s[c * 4 + 3] = mul(a[0], 3) ^ a[1] ^ a[2] ^ mul(a[3], 2);
        } else {
          s[c * 4] = mul(a[0], 14) ^ mul(a[1], 11) ^ mul(a[2], 13) ^ mul(a[3], 9);
          s[c * 4 + 1] = mul(a[0], 9) ^ mul(a[1], 14) ^ mul(a[2], 11) ^ mul(a[3], 13);
          s[c * 4 + 2] = mul(a[0], 13) ^ mul(a[1], 9) ^ mul(a[2], 14) ^ mul(a[3], 11);
          s[c * 4 + 3] = mul(a[0], 11) ^ mul(a[1], 13) ^ mul(a[2], 9) ^ mul(a[3], 14);
        }
      }
    };
    if (!decrypt) {
      add(0);
      for (let r = 1; r < 10; r++) { sub(sbox); shift(1); mix(false); add(r); }
      sub(sbox); shift(1); add(10);
    } else {
      add(10);
      for (let r = 9; r >= 1; r--) { sub(inv); shift(-1); add(r); mix(true); }
      sub(inv); shift(-1); add(0);
    }
    return s;
  }
  function cbc(data, keyStr, ivStr, decrypt) {
    const w = expand(utf8Enc(keyStr)), iv = utf8Enc(ivStr), out = [];
    if (!decrypt) {
      const pad = 16 - (data.length % 16);
      const d = data.concat(new Array(pad).fill(pad));
      let prev = iv;
      for (let i = 0; i < d.length; i += 16) {
        const blk = block(d.slice(i, i + 16).map((v, j) => v ^ prev[j]), w, false);
        out.push(...blk); prev = blk;
      }
      return out;
    }
    if (!data.length || data.length % 16) return null;
    let prev = iv;
    for (let i = 0; i < data.length; i += 16) {
      const chunk = data.slice(i, i + 16);
      const dec = block(chunk, w, true);
      out.push(...dec.map((v, j) => v ^ prev[j]));
      prev = chunk;
    }
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16 || pad > out.length) return null;
    for (let i = out.length - pad; i < out.length; i++) if (out[i] !== pad) return null;
    return out.slice(0, out.length - pad);
  }
  return {
    encStr: (plain, k, iv) => b64Enc(cbc(utf8Enc(plain), k, iv, false)),
    decStr: (b64, k, iv) => { const raw = b64Dec(b64); if (!raw) return null; const dec = cbc(raw, k, iv, true); return dec ? utf8Dec(dec) : null; }
  };
})();

// ---------- MD5 ----------
function md5(str) {
  const b = utf8Enc(str);
  const origLen = b.length;
  b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  const bits = origLen * 8;
  for (let i = 0; i < 8; i++) b.push(Math.floor(bits / Math.pow(2, i * 8)) & 255);
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const rol = (x, n) => ((x << n) | (x >>> (32 - n))) | 0;
  for (let off = 0; off < b.length; off += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) M[i] = b[off + i * 4] | (b[off + i * 4 + 1] << 8) | (b[off + i * 4 + 2] << 16) | (b[off + i * 4 + 3] << 24);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const K = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
      const tmp = D; D = C; C = B;
      B = (B + rol((A + F + K + M[g]) | 0, S[i])) | 0;
      A = tmp;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  return [a0, b0, c0, d0].map(v => {
    let s = "";
    for (let i = 0; i < 4; i++) { const byte = (v >>> (i * 8)) & 255; s += (byte < 16 ? "0" : "") + byte.toString(16); }
    return s;
  }).join("");
}

// ---------- HTTP ----------
function http(method, url, headers, body, extra) {
  return new Promise((resolve, reject) => {
    const params = Object.assign({ url, headers: headers || {}, timeout: 20000, node: "DIRECT", "auto-redirect": false, insecure: false }, extra || {});
    if (body !== undefined) params.body = body;
    $httpClient[method](params, (err, resp, data) => {
      if (err) return reject(new Error("网络请求失败：" + safeMsg(err.message || err)));
      // resp 为空时旧代码在回调里抛错、Promise 永不 settle，只能等脚本超时。
      if (!resp) return reject(new Error("网络请求无响应"));
      resolve({ status: resp.status != null ? resp.status : (resp.statusCode || 0), headers: resp.headers || {}, body: data || "" });
    });
  });
}
async function markApi(cookie, path, body) {
  const r = await http("post", MARK + path, {
    "Content-Type": "application/json;charset=UTF-8", "Accept": "*/*",
    "Origin": WX, "Referer": ACT, "User-Agent": H5_UA,
    "Cookie": cookie, "login-check": "1", "x-requested-with": "XMLHttpRequest"
  }, JSON.stringify(body || {}));
  let json = null;
  try { json = JSON.parse(r.body); } catch (e) {}
  return { status: r.status, json };
}

// ---------- 会话刷新（加密） ----------
async function mintSession(st) {
  const now = Date.now();
  if (st.silenceUntil && now < st.silenceUntil) throw new Error("风控静默中，暂不现签会话");
  if (st.lastMintAt && now - st.lastMintAt < MINT_COOLDOWN) throw new Error("现签冷却中");
  if (!st.template || !st.xk) throw new Error("尚无自动登录模板，请冷启动中国移动 App 一次");
  // 模板明文原样重放，不改 sysTime、不 parse/stringify：参考实现即如此，
  // 改 sysTime 可能破坏模板内与之绑定的签名/mac，序列化往返也会改变明文。
  const plain = st.tplPlain || JSON.stringify(st.template);
  const tplKeys = Object.keys(st.template || {}).join(",");
  const rbObj = isObj(st.template && st.template.reqBody) ? st.template.reqBody : null;
  log("现签诊断 tplKeys=" + tplKeys + " reqBodyKeys=" + (rbObj ? Object.keys(rbObj).join(",") : typeof (st.template || {}).reqBody) +
      " tplAgeMin=" + (st.templateAt ? Math.round((now - st.templateAt) / 60e3) : -1) + " hasTplUa=" + !!st.tplUa);
  // UA 必须与模板 cv/sv 一致（抓包 73：ChinaMobile/<cv> (iPhone; iOS <sv>; ...)）；
  // 写死旧版本与模板对不上同样会触发签名校验失败。
  const tplCv = st.template.cv ? String(st.template.cv) : "";
  const tplSv = st.template.sv ? String(st.template.sv) : "";
  const appUa = st.tplUa || (tplCv && tplSv ? "ChinaMobile/" + tplCv + " (iPhone; iOS " + tplSv + "; Scale/3.00)" : APP_UA);
  const jsid = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16);
  });
  const ts = String(now);
  const nonce = String(10000000 + Math.floor(Math.random() * 90000000));
  const mintUrl = st.autoUrl || (st.autoUrlPath ? "https://client.app.coc.10086.cn" + st.autoUrlPath : AUTO_URL);
  const path = mintUrl.replace(/^https?:\/\/[^/]+/, "").split(/[?#]/)[0];
  const token = AES.encStr(st.xk + "_" + path + "_" + ts + "_" + nonce, TOK_KEY, TOK_IV);
  st.lastMintAt = now; persist(st, true);
  const r = await http("post", mintUrl, {
    "x-qen": "14", "Accept": "*/*",
    "xs": md5(mintUrl + "_" + plain + "_" + SALT),
    "x-sign": md5(token + "_" + ts + "_" + nonce + "_" + jsid),
    "x-nonce": nonce, "x-token": token,
    "Content-Type": "application/Json", "x-time": ts,
    "Accept-Encoding": "deflate",
    "Accept-Language": "zh-Hans-CN;q=1",
    // x-sign 用 jsid 计算，服务端靠 Cookie 里的 JSESSIONID 取 jsid 验签；
    // 不带此头 jsid 无从传输，950102 x-sign错误（参考实现即如此发送）。
    "Cookie": "JSESSIONID=" + jsid + "; UID=placeholder",
    "User-Agent": appUa
  }, AES.encStr(plain, REQ_KEY, REQ_IV), { "auto-cookie": false });
  const dec = AES.decStr(r.body, RESP_KEY, REQ_IV);
  let resp = null;
  try { resp = JSON.parse(dec || ""); } catch (e) {}
  if (!resp || String(resp.retCode) !== "000000") {
    const code = resp && resp.retCode != null ? String(resp.retCode) : "";
    // 非 JSON 的 403/429 多为网关/风控拦截，同样静默，不能靠冷却过后反复现签。
    const silence = RISK_SILENCE[code] || (r.status === 403 || r.status === 429 ? 7200e3 : 0);
    if (silence) { st.silenceUntil = Date.now() + silence; persist(st); }
    throw new Error("现签会话失败 " + code + " " + safeMsg(resp ? resp.retDesc || "" : "HTTP " + r.status));
  }
  const rawSetCookie = hdr(r.headers, "set-cookie");
  const setCookie = Array.isArray(rawSetCookie) ? rawSetCookie.join("; ") : rawSetCookie;
  if (!/JSESSIONID=/.test(setCookie)) throw new Error("现签未返回会话 Cookie");
  // Set-Cookie 原样即 appTokenLogin 的 token（JSESSIONID/UID/Comment/Path/HTTPOnly/ticketID
  // 一整串，2026-12-23 抓包 73 确认）；不能用 cookiePairs 拆，会丢 UID/ticketID。
  const appCookie = String(setCookie).trim();
  log("已现签新会话 cookieNames=" + appCookie.split(";").map(x => x.split("=")[0].trim()).join(",") +
      " respKeys=" + Object.keys(resp).join(",") +
      (resp.data && typeof resp.data === "object" ? " dataKeys=" + Object.keys(resp.data).join(",") : ""));
  return { cookie: appCookie, resp };
}

async function exchange(st, minted) {
  const appCookie = typeof minted === "string" ? minted : minted.cookie;
  const act = st.channelId ? WX + "/qwhdhub/qwhdmark/1021122301?channelId=" + st.channelId : ACT;
  const loginUrl = WX + "/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(act);
  const login = await http("get", loginUrl,
    { "User-Agent": H5_UA, "Accept-Language": "zh-CN,zh-Hans;q=0.9" });
  const m = /loginPath\s*=\s*['"]([^'"]+)['"]/.exec(login.body) || /(\/appTokenLogin\?sid=[A-Za-z0-9\-_%]+)/.exec(login.body);
  // 响应体可能含 sid/凭证，绝不进日志与通知，只记状态与长度。
  if (!m) throw new Error("登录页未返回 sid HTTP " + login.status + " len=" + String(login.body).length);
  log("登录页 HTTP " + login.status + " sid路径 " + String(m[1]).split("?")[0].slice(0, 60));
  let p = m[1];
  if (/^https?:\/\//i.test(p)) {
    // 只接受 wx.10086.cn 的绝对地址，拒绝把会话 token POST 到其它主机。
    if (!/^https?:\/\/wx\.10086\.cn\//i.test(p)) throw new Error("登录页返回了非预期的兑换地址");
    p = p.replace(/^https?:\/\/wx\.10086\.cn/i, "");
  }
  if (p[0] !== "/") p = "/" + p;
  if (p.indexOf("/qwhdsso/") !== 0) p = "/qwhdsso" + p;
  const base = st.base || {};
  const tpl = st.template || {};
  let reqBody = {};
  try { reqBody = typeof tpl.reqBody === "string" ? JSON.parse(tpl.reqBody) : (tpl.reqBody || {}); } catch (e) {}
  const rsp = (minted && minted.resp && minted.resp.rspBody) || {};
  if (!base.provinceCode) base.provinceCode = String(rsp.provinceCode || tpl.prov || tpl.provinceCode || reqBody.provinceCode || reqBody.prov || "");
  if (!base.cityCode) base.cityCode = String(rsp.cityCode || tpl.city || tpl.cityCode || reqBody.cityCode || reqBody.city || "");
  if (!base.carrierOperator && rsp.carrierOperator) base.carrierOperator = String(rsp.carrierOperator);
  if (!base.appVersionCode && tpl.cv) base.appVersionCode = String(tpl.cv);
  if (!base.userCheckId && tpl.tel && /^\d+$/.test(String(tpl.tel)))
    base.userCheckId = parseInt(String(tpl.tel), 10).toString(16);
  const body = {
    provinceCode: base.provinceCode || "571", cityCode: base.cityCode || "0579",
    userCheckId: base.userCheckId || "", carrierOperator: base.carrierOperator || "002",
    appVersionCode: base.appVersionCode || "12.5.9",
    took: 120 + Math.floor(Math.random() * 780),
    jwtToken: null, token: appCookie
  };
  const rawLoginCookie = hdr(login.headers, "set-cookie");
  const loginCookie = cookiePairs(Array.isArray(rawLoginCookie) ? rawLoginCookie.join(", ") : rawLoginCookie).join("; ");
  const exchHeaders = { "Content-Type": "application/json;charset=UTF-8", "User-Agent": H5_UA, "Origin": WX, "Referer": loginUrl, "Accept": "*/*", "Accept-Language": "zh-CN,zh-Hans;q=0.9" };
  if (loginCookie) exchHeaders.Cookie = loginCookie;
  const r = await http("post", WX + p, exchHeaders, JSON.stringify(body));
  let json = null;
  try { json = JSON.parse(r.body); } catch (e) {}
  if (!json || json.code !== "SUCCESS" || !json.data || !json.data.url)
    throw new Error("兑换活动会话失败 HTTP " + r.status + " keys=" + (json ? Object.keys(json).join(",") : "non-json") + " code=" + safeMsg(json && json.code) + " msg=" + safeMsg(json && (json.msg || json.message || "")));
  let pageUrl = String(json.data.url);
  if (pageUrl[0] === "/") pageUrl = WX + pageUrl;
  if (!/^https?:\/\/wx\.10086\.cn\//i.test(pageUrl)) throw new Error("兑换返回了非预期的活动地址");
  const page = await http("get", pageUrl, { "User-Agent": H5_UA });
  const rawSc = hdr(page.headers, "set-cookie");
  // 按 cookie 名精确取对，避免合并 Set-Cookie 时正则把下一个 cookie 吞进值里。
  const pairs = cookiePairs(Array.isArray(rawSc) ? rawSc.join(", ") : rawSc);
  const qwhd = pairs.find(x => x.indexOf("QWHD_SESSION_TOKEN=") === 0);
  if (!qwhd) throw new Error("未取得活动会话 Cookie HTTP " + page.status);
  const parts = [];
  const router = pairs.find(x => x.indexOf("qwhd_center_router=") === 0);
  if (router) parts.push(router);
  parts.push(qwhd);
  return parts.join("; ");
}

// App 真实链路（2026-12-23 抓包 73 确认）：randcode 现签 → jsession 登记
// （字段全部来自现签 Set-Cookie：jsessionid/uid/comment=Comment/path=Path/ticketId，
// Origin/Referer 为 h.app.coc.10086.cn，不带 Cookie 头）→ qwhdsso/login 取 sid →
// appTokenLogin（token=现签 Set-Cookie 原样整串）→ data.url 打开取 QWHD_SESSION_TOKEN。
// jsession 返回的 authCode 后续请求并不消费，仅作登记/校验。
async function jsessionRegister(minted) {
  const appCookie = minted.cookie;
  if (!cookieVal(appCookie, "JSESSIONID") || !cookieVal(appCookie, "UID") || !cookieVal(appCookie, "ticketID"))
    throw new Error("现签 Cookie 缺少 jsession 登记字段，跳过登记");
  const r = await http("post", JSESSION_URL, {
    "Content-Type": "application/json;charset=UTF-8", "Accept": "*/*",
    "Origin": "https://h.app.coc.10086.cn", "Referer": "https://h.app.coc.10086.cn/",
    "User-Agent": H5_UA
  }, JSON.stringify({
    jsessionid: cookieVal(appCookie, "JSESSIONID"),
    uid: cookieVal(appCookie, "UID"),
    comment: cookieVal(appCookie, "Comment") || "SessionServer-unity",
    path: cookieVal(appCookie, "Path") || "/",
    ticketId: cookieVal(appCookie, "ticketID")
  }));
  let json = null;
  try { json = JSON.parse(r.body); } catch (e) {}
  const bean = (json && json.bean && typeof json.bean === "object") ? json.bean : {};
  log("jsession HTTP " + r.status + " rtnCode=" + (json && json.rtnCode) +
      " hasAuthCode=" + !!bean.authCode +
      " uidPresent=" + !!cookieVal(appCookie, "UID") +
      " ticketPresent=" + !!cookieVal(appCookie, "ticketID"));
  if (!json || String(json.rtnCode) !== "0")
    throw new Error("jsession 登记失败 rtnCode=" + (json && json.rtnCode));
}

async function refreshCookie(st) {
  const minted = await mintSession(st);
  try {
    await jsessionRegister(minted);
  } catch (e) {
    log("jsession 登记失败，仍尝试 appTokenLogin 兑换：" + safeMsg(e.message || e));
  }
  const cookie = await exchange(st, minted);
  st.cookie = cookie; st.capturedAt = Date.now(); persist(st);
  log("活动会话已刷新");
  return cookie;
}

// ---------- 签到 ----------
async function run() {
  const startedAt = Date.now();
  const st = load();
  const forceRefresh = typeof $script !== "undefined" && $script && /刷新测试/.test($script.name || "");
  try {
    let cookie = forceRefresh ? "" : (st.cookie || "");
    let status = cookie ? await markApi(cookie, "mark31/markstatus", {}) : null;
    if (!status || !status.json || status.json.code !== "SUCCESS") {
      // 429/5xx 是服务端或网关瞬时故障，不是凭证失效：绝不能因此触发一次真实登录。
      if (status && (status.status === 429 || status.status >= 500))
        throw new Error("签到服务暂时不可用 HTTP " + status.status + "，未触发凭证刷新");
      log("会话失效，尝试加密刷新");
      cookie = await refreshCookie(st);
      status = await markApi(cookie, "mark31/markstatus", {});
      if (!status.json || status.json.code !== "SUCCESS")
        throw new Error("刷新后状态查询仍失败 " + safeMsg(status.json ? status.json.code : status.status));
    }
    const data = isObj(status.json.data) ? status.json.data : {};
    const list = Array.isArray(data.markstatus) ? data.markstatus : [];
    const t = today();
    const item = list.find(i => i && String(i.date) === t);
    const accRaw = data.userinfo && data.userinfo.accumulateTimes;
    const acc = accRaw != null && /^\d+$/.test(String(accRaw)) ? parseInt(String(accRaw), 10) : null;
    const lines = [];
    if (item && (String(item.status) === "1" || String(item.status) === "2")) {
      lines.push("今日已签到（累计 " + (acc == null ? "?" : acc) + " 天）");
    } else {
      const mark = await markApi(cookie, "mark31/domark", { date: t });
      const mj = isObj(mark.json) ? mark.json : {};
      const already = mj.status === "HAVE_MARKED" || /已签/.test(mj.msg || "");
      if (!(mj.code === "SUCCESS" || already))
        throw new Error("签到失败 " + safeMsg(mj.code || "") + " " + safeMsg(mj.status || "") + " " + safeMsg(mj.msg || ""));
      const prize = mj.data && mj.data.markPrize && mj.data.markPrize.name ? String(mj.data.markPrize.name) : "";
      // acc 是签到前查到的累计数，新签成功后展示时 +1；HAVE_MARKED 时已包含今日。
      const shown = acc == null ? "?" : acc + (already ? 0 : 1);
      lines.push((already ? "今日已签到" : "签到成功") + "（累计 " + shown + " 天）" + (prize ? "，获得：" + prize : ""));
    }
    const chances = Array.isArray(data.taskAwardChance) ? data.taskAwardChance : [];
    const seen = {};
    let awardIdx = 0;
    for (const c of chances) {
      if (!c || c.id == null || c.id === "" || seen[String(c.id)]) continue;
      seen[String(c.id)] = 1;
      // 通用入口超时 180 秒：领奖不能把已成功的签到拖到超时被杀，剩余的下次补签再领。
      if (Date.now() - startedAt > 150e3) { lines.push("剩余奖励下次补签时再领"); break; }
      if (awardIdx++) await sleep(1200);
      try {
        const r = await markApi(cookie, "mark31/taskAward/" + encodeURIComponent(String(c.id)), {});
        const pn = r.json && r.json.data && r.json.data.prizeName;
        lines.push(r.json && r.json.code === "SUCCESS" && pn ? "领奖：" + pn
          : "领奖失败：" + safeMsg((r.json && (r.json.msg || r.json.code)) || r.status));
      } catch (e) {
        // 单个领奖网络失败只记一行，不能把整次签到报成失败。
        lines.push("领奖失败：" + safeMsg(e.message || e));
      }
    }
    st.lastDate = t; st.lastResult = lines.join("；"); delete st.lastFailNotify;
    persist(st);
    log(lines.join(" | "));
    notify(lines[0], lines.slice(1).join("\n"));
  } catch (e) {
    const msg = safeMsg(e.message || e);
    log("任务失败：" + msg);
    // 冷却/风控静默期间午间、晚间补签会重复撞同一堵墙：同一天只通知一次，
    // 手动点刷新测试则每次都给反馈。
    const quiet = /风控静默|现签冷却/.test(msg);
    const key = today() + "|" + msg;
    if (!forceRefresh && quiet && st.lastFailNotify === key) return;
    if (quiet) { st.lastFailNotify = key; persist(st); }
    notify("签到失败", msg.slice(0, 140));
  }
}

// ---------- 凭证检查（只读，不联网、不现签） ----------
function fmtTime(ts) {
  if (!(ts > 0)) return "未知";
  const d = new Date(ts + 8 * 3600e3), p = n => (n < 10 ? "0" : "") + n;
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
    " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
}
function runCheck() {
  const st = load(), now = Date.now(), lines = [];
  lines.push(st.template && st.xk
    ? "自动登录模板：已捕获（" + fmtTime(st.templateAt) + "）"
    : "自动登录模板：未捕获，冷启动中国移动 App 一次");
  if (st.cookie) {
    const ageH = st.capturedAt > 0 ? (now - st.capturedAt) / 3600e3 : null;
    lines.push("活动会话：已捕获（" + fmtTime(st.capturedAt) + "）" +
      (ageH != null && ageH >= 1 ? "，已 " + Math.floor(ageH) + " 小时，若过期将自动刷新" : ""));
  } else {
    lines.push("活动会话：未捕获，搜索「签到」进入签到页一次");
  }
  if (st.silenceUntil && now < st.silenceUntil)
    lines.push("风控静默：至 " + fmtTime(st.silenceUntil) + "，期间不现签");
  else if (st.lastMintAt && now - st.lastMintAt < MINT_COOLDOWN)
    lines.push("现签冷却：约 " + Math.ceil((MINT_COOLDOWN - (now - st.lastMintAt)) / 60e3) + " 分钟后可再现签");
  else
    lines.push("风控静默：无");
  if (st.lastDate) lines.push("上次签到日期：" + st.lastDate);
  const ready = !!(st.template && st.xk && st.cookie);
  log("凭证检查：" + lines.join(" | "));
  notify(ready ? "凭证已就绪" : "凭证未就绪", lines.join("\n"));
}

// ---------- 捕获 ----------
// 模板比较时忽略 sysTime：每次冷启动只有它在变，不能每次都写存储+发通知。
function tplFingerprint(plain) {
  try {
    const o = JSON.parse(plain || "");
    if (isObj(o)) {
      if (isObj(o.reqBody)) delete o.reqBody.sysTime;
      else if (typeof o.reqBody === "string") {
        try { const rb = JSON.parse(o.reqBody); if (isObj(rb)) { delete rb.sysTime; o.reqBody = JSON.stringify(rb); } } catch (e) {}
      }
      delete o.sysTime;
      return JSON.stringify(o);
    }
  } catch (e) {}
  return String(plain || "");
}
function capture() {
  const url = $request.url || "";
  const st = load();
  let changed = false, announce = false;
  const isResponse = typeof $response !== "undefined" && $response;
  if (isResponse) {
    // 响应脚本只收活动页 Set-Cookie 里的新会话；请求体捕获在 request 脚本里做，
    // 不能两边各跑一遍（旧版 appTokenLogin/autoLogin 双入口重复写存储、重复通知）。
    if (/\/qwhdhub\/qwhdmark\//i.test(url)) {
      const rawSc = hdr($response.headers, "set-cookie");
      const pairs = cookiePairs(Array.isArray(rawSc) ? rawSc.join(", ") : rawSc);
      const qwhd = pairs.find(x => x.indexOf("QWHD_SESSION_TOKEN=") === 0);
      if (qwhd) {
        const parts = [];
        const router = pairs.find(x => x.indexOf("qwhd_center_router=") === 0);
        if (router) parts.push(router);
        parts.push(qwhd);
        const cookie = parts.join("; ");
        if (st.cookie !== cookie) {
          announce = !st.cookie;
          st.cookie = cookie; st.capturedAt = Date.now(); changed = true;
        }
      }
    }
  } else if (/\/qwhdhub\/api\/mark\//.test(url)) {
    const cookie = hdr($request.headers, "cookie");
    if (typeof cookie === "string" && /QWHD_SESSION_TOKEN=/.test(cookie) && st.cookie !== cookie) {
      announce = !st.cookie; // Cookie 轮换静默更新，只在首次捕获时通知
      st.cookie = cookie; st.capturedAt = Date.now(); changed = true;
    }
  } else if (/\/qwhdsso\/appTokenLogin/i.test(url)) {
    let obj = null;
    try { obj = JSON.parse($request.body || ""); } catch (e) {}
    if (isObj(obj)) {
      // 合并而非整串替换：某次请求字段不全时不能把已捕获的完整 base 冲掉。
      const base = isObj(st.base) ? st.base : {};
      const hadBase = Object.keys(base).length > 0;
      ["provinceCode", "cityCode", "userCheckId", "carrierOperator", "appVersionCode"].forEach(k => {
        if ((typeof obj[k] === "string" || typeof obj[k] === "number") && String(obj[k]) !== "" && base[k] !== String(obj[k])) {
          base[k] = String(obj[k]); changed = true;
        }
      });
      if (changed) { st.base = base; announce = !hadBase; }
    }
  } else if (/\/biz-orange\/LN\/.+\/autoLogin/i.test(url)) {
    const plain = AES.decStr($request.body || "", REQ_KEY, REQ_IV);
    let tpl = null;
    try { tpl = JSON.parse(plain || ""); } catch (e) {}
    if (isObj(tpl) && tpl.xk) {
      const capUa0 = hdr($request.headers, "user-agent");
      if (typeof capUa0 === "string" && capUa0 && st.tplUa !== capUa0) { st.tplUa = capUa0; changed = true; }
      const same = st.xk === String(tpl.xk) && st.autoUrl === url &&
        tplFingerprint(st.tplPlain) === tplFingerprint(plain);
      if (!same) {
        announce = !st.template || st.xk !== String(tpl.xk) || st.autoUrl !== url;
        st.template = tpl; st.tplPlain = plain; st.xk = String(tpl.xk);
        const capUa = hdr($request.headers, "user-agent");
        if (typeof capUa === "string" && capUa) st.tplUa = capUa;
        st.autoUrl = url; st.autoUrlPath = url.replace(/^https?:\/\/[^/]+/, "").split(/[?#]/)[0];
        st.templateAt = Date.now();
        changed = true;
        log("自动登录模板已捕获 tplKeys=" + Object.keys(tpl).join(",") +
            " reqBodyType=" + typeof tpl.reqBody +
            (isObj(tpl.reqBody) ? " reqBodyKeys=" + Object.keys(tpl.reqBody).join(",") : "") +
            " hasUa=" + !!st.tplUa);
      }
    }
  }
  if (changed) {
    persist(st);
    if (announce) notify("凭证已捕获", "之后将自动签到，过期自动刷新");
  }
}

if (typeof $request !== "undefined" && $request) {
  try { capture(); } catch (e) { log("捕获失败：" + safeMsg(e.message || e)); }
  $done({});
} else if (typeof $script !== "undefined" && $script && /凭证检查/.test($script.name || "")) {
  try { runCheck(); } catch (e) { log("凭证检查失败：" + safeMsg(e.message || e)); }
  $done();
} else {
  run().then(() => $done(), () => $done());
}
