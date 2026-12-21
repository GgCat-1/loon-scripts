// 特来电广告定位：只打印字段名，不打印值
try {
  const obj = JSON.parse($response.body || "{}");
  let inner = obj && obj.data && obj.data.ConfigContent;
  if (typeof inner === "string") { try { inner = JSON.parse(inner); } catch (e) { inner = null; } }
  const seen = [];
  (function walk(o, path, depth) {
    if (!o || typeof o !== "object" || depth > 5) return;
    Object.keys(o).forEach(k => {
      const p = path ? path + "." + k : k;
      seen.push(p + " (" + (Array.isArray(o[k]) ? "array" + o[k].length : typeof o[k]) + ")");
      walk(o[k], p, depth + 1);
    });
  })(inner, "ConfigContent", 0);
  console.log("[teld] inner keys: " + seen.slice(0, 100).join(" | "));
} catch (e) {
  console.log("[teld] parse fail: " + e.message);
}
$done({});
