// 特来电广告定位：只打印响应字段名，不打印值
try {
  const obj = JSON.parse($response.body || "{}");
  const seen = [];
  (function walk(o, path, depth) {
    if (!o || typeof o !== "object" || depth > 4) return;
    Object.keys(o).forEach(k => {
      const p = path ? path + "." + k : k;
      if (depth < 2 || /ad|banner|pop|promo|coupon|activity|resource|config/i.test(k)) seen.push(p + " (" + (Array.isArray(o[k]) ? "array" + o[k].length : typeof o[k]) + ")");
      walk(o[k], p, depth + 1);
    });
  })(obj, "", 0);
  console.log("[teld] keys: " + seen.slice(0, 80).join(" | "));
} catch (e) {
  console.log("[teld] parse fail: " + e.message);
}
$done({});
