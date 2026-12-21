// 茶颜悦色去广告：结构不符时原样放行；不再依赖第三方图片地址
try {
  let obj = JSON.parse($response.body);
  if (obj && obj.data && typeof obj.data === "object") {
    delete obj.data.INDEX_SLOT_01;
    delete obj.data.INDEX_SLOT_02;
    const banner = obj.data.INDEX_TOP_BANNER;
    if (banner && Array.isArray(banner.contents)) {
      banner.contents.forEach(item => {
        if (!item || typeof item !== "object") return;
        delete item.bubble;
        delete item.figure;
        item.value = ""; // 降级为空，不再指向第三方图片
      });
    }
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
