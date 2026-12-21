// 古茗去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  if (obj && typeof obj === "object" && "data" in obj) {
    obj.data = [];
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
