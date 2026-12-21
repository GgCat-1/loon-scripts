// T3 出行去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  if (obj && typeof obj === "object" && "data" in obj) {
    delete obj.data;
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
