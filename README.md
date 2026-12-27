# Loon 插件合集

## ⚠️ 使用须知（导入前先看）

1. **MITM 证书**：去广告与链接解锁类插件需要开启 MITM 并在系统设置里信任 Loon 证书，否则规则不会生效；签到类捕获凭证同样需要。
2. **误伤排查**：某个 App 功能异常时，先关掉对应插件的开关（每个插件下方写了关哪个开关恢复什么），恢复正常即为该规则误伤；没有开关的插件整体关闭排查。
3. **凭证只存本地**：签到类插件捕获的 token/CK 只保存在本机 Loon 持久化存储中，不会出现在通知里，也不会上传。失效时按各插件说明重新打开对应页面即可重新捕获。
4. 导入前建议先备份当前 Loon 配置。
5. **插件权限（Loon 3.5.4+）**：每个插件有网络访问、修改请求目标、持久化存储、发送通知、访问 Loon 配置五项权限，默认全开，可在插件详情里逐项关。签到类（吉利/九号/拼多多/中国移动）需开网络访问+持久化存储+发送通知；知乎需开持久化存储；微信外部链接解锁需开修改请求目标+发送通知；其余去广告插件五项均可关。各插件 desc 里也写了同一口径。

## 签到打卡

### 四合一自动签到（推荐）
- 插件：[sign-all.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/sign-all.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fsign-all.lpx)
- 功能：九号/移动/吉利/拼多多四个签到整合为一个插件，脚本文件保持独立，凭证存储键不变。**与下面四个单插件不要同时启用**，避免重复签到。


### 吉利汽车自动签到
- 插件：[geely.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/geely.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fgeely.lpx)
- 脚本：geely-sign.js
- 功能：打开吉利汽车 App 自动捕获 token，每天 08:10 先社区点赞再签到、签到后自动取消点赞，13:10 与 21:10 自动补签（已签到自动跳过，时间可在插件页修改）。token 只存本地、不会出现在通知里；失效时重新打开 App 即可重新捕获。
- 开关：`定时签到` 关闭后停止全部定时与补签；`捕获凭证` 关闭后不再更新 token（凭证失效后需重新打开）。
- 凭证失效：通知提示凭证失效时，打开吉利汽车 App 任意页面触发重新捕获，再用插件页「凭证检查」确认。

### 九号出行自动签到
- 插件：[ninebot.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/ninebot.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fninebot.lpx)
- 脚本：ninebot-sign.js
- 功能：打开九号出行签到页自动捕获凭证，每天 08:05 自动签到、13:05 与 21:05 自动补签（已签到自动跳过，时间可在插件页修改）。凭证只存本地、不会出现在通知里；失效时重新打开签到页即可重新捕获。
- 开关：`定时签到` 关闭后停止全部定时与补签；`捕获凭证` 关闭后不再更新凭证（失效后需重新打开）。
- 凭证失效：通知提示凭证失效时，打开九号出行签到页触发重新捕获，再用插件页「凭证检查」确认。

### 拼多多百亿补贴会员打卡
- 插件：[pdd.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/pdd.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fpdd.lpx)
- 脚本：pdd.js
- 功能：打开拼多多百亿补贴会员打卡页自动捕获 CK，每天 08:18 定时打卡领积分，13:10 自动补打（已打卡自动跳过，时间可在插件页修改）。CK 只存本地；失效时重新打开打卡页即可重新捕获。
- 开关：`定时打卡` 关闭后停止定时与补打；`捕获 CK` 关闭后不再更新 CK（失效后需重新打开）。
- 凭证失效：通知提示凭证失效时，打开百亿补贴会员打卡页触发重新捕获，再用插件页「凭证检查」确认。

### 中国移动自动签到
- 插件：[cmcc.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/cmcc.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fcmcc.lpx)
- 脚本：cmcc-sign.js（自研，真机抓包分析）
- 功能：冷启动中国移动 App 后搜索「签到」进入签到页自动捕获凭证，每天 08:05 自动签到并领奖、13:05 与 21:05 自动补签（已签到自动跳过，时间可在插件页修改）。凭证过期自动刷新（等同一次一键登录，带冷却、勿频繁手动刷新）；凭证只存本地、不会出现在通知里。
- 开关：`定时签到` 关闭后停止全部定时与补签；`捕获凭证` 关闭后不再更新凭证（失效后需重新打开）。
- 凭证失效：自动刷新失败时，冷启动 App 并重新进入签到页触发重新捕获。注意自动刷新本质是一键登录，脚本已做冷却与风控静默。插件页「中国移动凭证检查」可只读查看模板/会话/风控静默状态（不联网、不现签）；「中国移动签到（手动测试）」可立即签到；「中国移动刷新测试」仅排查凭证刷新时用，不要频繁点。

## 去广告

### 知乎去广告
- 插件：[zhihu.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/zhihu.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fzhihu.lpx)
- 脚本：zhihu.js
- 功能：移除开屏/首页 Banner/信息流/搜索/回答/评论/我的页面/侧边栏广告与推广，54 项细分开关可在插件页或 App 内「首页/我的页-侧边栏-Zhihu」控制隐藏/恢复。需开启 MITM 并信任证书。
- 开关：54 项按首页/搜索/信息流/回答/评论/我的页面/侧边栏分组，关闭任一开关即恢复对应位置的原内容；某页面功能异常时先关该分组开关排查。

### 高德地图去广告
- 插件：[amap/amap.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/amap/amap.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Famap%2Famap.lpx)
- 脚本：amap/amap.js
- 功能：移除开屏广告、首页/打车/导航/搜索推广，精简我的页面。4 项开关可调，功能异常时关对应开关恢复。需开启 MITM 并信任证书。
- 开关：`开屏广告`/`搜索推广`/`首页与我的精简`/`打车导航酒店推广`，关闭任一开关恢复对应位置原内容。

### 微信小程序去广告
- 插件：[wechat/wechat.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/wechat/wechat.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fwechat%2Fwechat.lpx)
- 脚本：wechat/scripts/
- 功能：常用微信小程序开屏/弹窗/横幅去广告（微快递、茶颜悦色、CoCo、一点点、古茗、罗森、全家、EMS、T3 出行等）。2 项开关可调，功能异常时关对应开关恢复。需开启 MITM 并信任证书。
- 开关：`广告视频素材路径` 关闭后恢复 ads_svp 广告视频素材；整域名广告素材为规则层拦截免解密，不受开关控制，异常时整体关闭插件。`高误伤规则` 默认关闭（新装），开启后拦截整域名与功能接口（极兔/猫眼/货拉拉/中通等），对应小程序功能异常时关。

### 微信公众号去广告
- 插件：[wechat-official/wechat-official.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/wechat-official/wechat-official.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fwechat-official%2Fwechat-official.lpx)
- 功能：过滤公众号文章内广告、相关推荐、推荐搜索与广告素材域名。2 项开关可调，「广告素材域名」默认关闭，开启可能误伤文章图片视频，需要时再开。需开启 MITM 并信任证书。
- 开关：`公众号广告接口` 关闭后恢复文章广告、相关文章与推荐搜索接口；`广告素材域名` 默认关闭，开启后拦截 wxs.qq.com 全部子域名，若文章图片视频异常请关回。

### 36氪去广告
- 插件：[36kr/36kr.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/36kr/36kr.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2F36kr%2F36kr.lpx)
- 功能：拦截 36氪广告展示接口（开屏与信息流广告下发）。1 项开关可调，内容异常时关「广告接口」恢复。需开启 MITM 并信任证书。
- 开关：`广告接口` 关闭后恢复广告展示接口。

## 功能增强

### 微信外部链接解锁
- 插件：[wechat-unlock/wechat-unlock.lpx](https://www.nsloon.com/openloon/import?plugin=https://raw.githubusercontent.com/GgCat-1/loon-scripts/main/wechat-unlock/wechat-unlock.lpx)
- 一键导入：[导入到 Loon](loon://import?plugin=https%3A%2F%2Fraw.githubusercontent.com%2FGgCat-1%2Floon-scripts%2Fmain%2Fwechat-unlock%2Fwechat-unlock.lpx)
- 脚本：wechat-unlock/wechat-unlock.js
- 功能：跳过微信外部链接拦截中间页，支付宝链接弹窗跳转。仅跳过中间页，打开前请自行核对链接域名，谨防钓鱼。需开启 MITM 并信任证书。
- 开关：`外部链接解锁` 关闭后恢复微信拦截中间页。

## 更新说明（2026-12-25）

- 10 个插件 desc 注明 Loon 3.5.4 五项权限需求（见上方使用须知第 5 条），每个插件新增 `loon://import?plugin=` 一键导入链接。
- 四个签到脚本的接口请求显式 `insecure: false`（校验服务器证书；此前走 Loon 默认值 true 允许不受信证书），脚本缓存版本同步递增。
- 自检新增机械项：[Rule] 必须显式策略、无 [IP Rewrite]、[General] 白名单、无 PROCESS 规则、README 导入链接与 `#!source` 哈希一致。

## 更新说明（2026-12-24）

- 微信小程序：整域名广告素材改规则层拦截免 MitM 解密（解密主机 102→93），高误伤规则默认关闭（新装）。
- 拼多多：CK 捕获收窄到打卡页与代理/API 路径，不再全路径捕获。
- 高德：搜索列表适配新结构 `list_data`（明确广告标记才删），新增 4 项功能开关。

## 更新说明（2026-12-23）

- 新增中国移动自动签到（自研，真机抓包分析）：签到页捕获凭证、定时签到并领奖、午间/晚间补签，凭证过期自动刷新。

## 更新说明（2026-12-21）

- 知乎插件脚本参数改回官方简写语法，54 项开关应能真实传入脚本（此前可能被脚本默认值掩盖）。
- 各插件参数由 arg1..arg5 改为语义命名，并补齐 openUrl、统一图标规格、添加 `#!source` 来源哈希。**参数改名后，Loon 里已保存的开关与签到/打卡时间会重置为默认值**，自定义过时间的请重新设置。
- 新增自检脚本 `tools/check_plugins.py` 与维护约定 `docs/维护清单.md`。

## 致谢与许可证

- 高德 `amap.js` 来源 ishowshu/qx（经 IU19930516YPF/Loon-AdBlock 并入）；拼多多 `pdd.js` 原作者 TG@ZenMoFiShi；吉利签到接口与签名方式参考公开的社区脚本整理。详见各文件头。
- 仓库原创部分采用 MIT 许可证（见 [LICENSE](LICENSE)）；第三方脚本版权仍归原作者，不随本仓库许可证重新授权。

## 导入方式

每个插件下方有两种一键导入：「插件」链接是通用链接
`https://www.nsloon.com/openloon/import?plugin=<插件链接>`；
「一键导入」是 Loon URL Scheme `loon://import?plugin=<URL 编码后的插件链接>`
（GitHub 网页可能拦截自定义 scheme 链接点按，可复制链接文本到浏览器打开）。
也可以复制插件 raw 链接，在 Loon 插件页手动添加。导入链接里的 raw 地址与
各插件 `#!source` 哈希（下载 URL 字符串的 SHA-256，非文件内容哈希）一致，
改 desc/脚本不影响哈希，插件改名或移动路径时才需重算。

## ⚠️ 免责声明

1. 本仓库插件与脚本仅供学习研究、个人自动化测试使用，不得用于任何商业用途或违反应用服务条款的行为。
2. 使用本仓库内容需自行评估风险并**承担全部责任**。使用者应确保自己的行为符合当地法律法规及对应应用的服务条款。
3. 请勿将本仓库内容用于任何**商业用途、批量自动化、绕过付费、薅羊毛**等违反应用服务条款的行为。如因此引发的任何法律纠纷，使用者自行**承担全部责任**。
4. 本仓库部分脚本基于社区开源项目改造，版权归原作者所有。本仓库仅做适配性修改与维护，不主张对原始内容的版权。
5. 若任何单位或个人认为本仓库中的内容可能涉嫌侵犯其权利，可通过 GitHub Issue 联系维护者，**提供有效的身份证明与权利证明后**，将在确认后及时删除相关内容。
