// COCO 点单去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  if (obj && obj.data && typeof obj.data === "object") {
    delete obj.data.top_background_url;
    delete obj.data.bottom_banner_list;
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
