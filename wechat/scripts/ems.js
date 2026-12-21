// EMS 去广告：结构不符时原样放行
try {
  let obj = JSON.parse($response.body);
  const modules = obj && obj.info && typeof obj.info.moduleJson === "string"
    ? JSON.parse(obj.info.moduleJson) : null;
  if (Array.isArray(modules)) {
    obj.info.moduleJson = JSON.stringify(
      modules.filter(item => !(item && typeof item.moduleName === "string" && item.moduleName.includes("广告")))
    );
    $done({ body: JSON.stringify(obj) });
  } else $done({});
} catch (e) { $done({}); }
