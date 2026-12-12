# Misaki Shop 后台 · 微信小程序版

把 `shop_go` 的中文后台管理端搬到微信小程序里，让店主在手机上处理订单、确认选品、发付款单。

界面沿用 A 版原型「暖纸墨粉」：与后台 CSS 同源的樱粉主色，按手机阅读密度重新定标。

---

## 目录

- [能做什么](#能做什么)
- [快速开始](#快速开始)
- [后端改动（补齐只读接口）](#后端改动补齐只读接口)
- [项目结构](#项目结构)
- [测试](#测试)
- [设计约定](#设计约定)
- [已知边界](#已知边界)

---

## 能做什么

| 模块 | 能力 |
| --- | --- |
| **工作台** | 累计销售额（净额）、订单状态分段条、待办队列、最近成交、关键指标 |
| **订单** | 搜索、状态筛选、归档筛选、分页加载、批量归档陈旧待支付订单 |
| **订单详情** | 金额与退款余额、支付凭证复制、流转时间线、邮件重发、发起退款（含管理员密码二次确认）、内部备注、同 IP 订单、关联订单 |
| **选品** | 选品单列表、客户链接复制、跨选品单汇总的提交列表、提交明细与进货勾选、状态确认 |
| **商品** | 列表、编辑名称/文案/金额/主图/开关、发布状态、链接复制 |
| **付款单** | 按状态筛选、新建、复制付款链接、作废 |
| **账单** | 列表与净利润汇总、美元/人民币切换；新建/编辑：关联已支付订单、自定义成本行（USD/CNY）、其他收入、实时结算与成本构成、删除 |
| **资料** | 资料夹列表（可搜索）、关联订单、资料文件 |
| **文章** | 列表、编辑（Markdown）、存草稿 / 发布 |
| **资源库** | 图片网格、上传、复制地址、删除 |
| **通知** | 列表、新建 / 编辑、发布开关 |
| **抽奖** | 活动列表、奖品 / 链接 / 记录三个视图、失败重试、链接复制 |
| **浮窗** | 列表、新建 / 编辑（位置、形状、图片、链接） |
| **首页配置** | 首屏 / 作品集 / 引导 / 页脚四段，图片可上传 |
| **设置** | 站点、PayPal、邮件三组配置，测试邮件；账号安全中绑定、启用和关闭两步验证 |
| **统计** | 窗口内销售、PV/UV、销售趋势、商品 TOP 5、地域分布、邮件送达 |

---

## 快速开始

1. 微信开发者工具 → 导入项目 → 选择本目录。
2. 用自己的 AppID 替换 `project.config.json` 里的 `touristappid`。
3. 编译运行。首次进入在登录页填账号密码，并确认「服务器地址」指到你的 shop_go 后端。
4. 正式环境：把后端域名加到小程序后台的 **request 合法域名** 与 **uploadFile 合法域名**，必须是 HTTPS。

首次安装不预填服务器地址，请填写自己已部署的 HTTPS 域名。当前 `project.config.json` 中 `urlCheck: false` 仅用于本地调试；正式验收应开启合法域名校验，并在微信开发者工具和真机分别验证。

2026-12-08 契约对接修改及验收记录见 [docs/backend-contract-2026-12-08.md](docs/backend-contract-2026-12-08.md)。

---

## 后端改动（补齐只读接口）

`shop_go` 里有 8 个模块的后台页面是服务端渲染的，没有对应的 JSON 读接口，小程序无法取数。已在 shop_go 侧补齐 **只读接口**，不改任何既有逻辑：

新增文件 `shop_go/internal/handler/admin_read_apis.go`，测试 `admin_read_apis_test.go`，路由在 `handler.go` 的 `adminAPI` 组内注册。

| 接口 | 说明 |
| --- | --- |
| `GET /api/admin/selection/lists` | 选品单列表（含商品数、提交数） |
| `GET /api/admin/selection/items?category_id=` | 选品项列表 |
| `GET /api/admin/selection/categories` | 选品品类 |
| `GET /api/admin/selection/submissions?list_id=` | 某选品单的客户提交 |
| `GET /api/admin/profiles?page=&per_page=&search=` | 资料夹分页列表 |
| `GET /api/admin/payment-slips?status=` | 付款单列表（`display_status` 区分过期） |
| `GET /api/admin/floating-widget` | 浮窗列表 |
| `GET /api/admin/lottery/campaigns?include=detail` | 抽奖活动；带 `include=detail` 时附奖品/链接/记录 |

### 认证：为什么加了 Bearer

小程序**拿不到服务端下发的 HttpOnly Cookie**（`Set-Cookie` 在 `wx.request` 里不生效），
浏览器后台那套会话机制对小程序的开发者工具实测无效。因此补充了两处最小改动：

| 改动 | 位置 | 说明 |
| --- | --- | --- |
| JSON 登录 | `internal/handler/admin_auth_api.go` | `POST /api/admin/login` 返回 bearer token，校验逻辑与表单登录完全一致 |
| Bearer 认证 | `internal/middleware/auth.go` | `AdminAuth` 同时接受 Cookie 与 `Authorization: Bearer`，待验证 2FA 的 token 仍被拦截 |
| CSRF 白名单 | `internal/middleware/security.go` | 放行 `servicewechat.com` 及其子域（小程序固定用这个 Origin）；仿冒域名仍拒绝 |

每项都有独立测试：`csrf_test.go`（6 项，含仿冒域名拒绝）、`bearer_test.go`（6 项，含 2FA 不可绕过）。

三个设计取舍：

- **空集合返回 `[]` 而不是 `null`**，否则小程序 `wx:for` 会拿到 `undefined`。
- **斜杠参数做校验**：缺 `list_id` 直接 400，不让它变成一次全表扫描。
- **分页参数夹回安全值**：`per_page` 超过 100 按 20 处理。

---

## 项目结构

```
miniprogram/
├── app.js / app.json / app.wxss     入口、页面注册、设计令牌
├── api/admin.js                     全部后端接口封装
├── utils/
│   ├── request.js                   统一请求：401 处理、错误码、资源地址拼接
│   ├── auth.js                      登录、两步验证、会话探测
│   ├── format.js                    金额 / 时间 / 状态文案
│   ├── bills.js                     账单结算口径、币种换算与校验（纯函数）
│   ├── dashboard.js                 工作台数据装配（累计口径在客户端算）
│   ├── orders.js                    订单列表装配、分页去重、归档提示
│   ├── orderDetail.js               退款校验、时间线、风险信息
│   ├── selection.js                 选品聚合
│   ├── tabbar.js                    自定义 tabBar 状态同步
│   └── ui.js                        toast / 确认 / 密码输入
├── components/nav-bar/              自定义导航栏（适配胶囊高度）
├── custom-tab-bar/                  自定义底部导航
└── pages/                           27 个页面

scripts/                             测试与预览工具
tests/                               单元测试
prototypes/                          设计原型（A/B/C 三版）与页面预览截图
```

---

## 测试

```bash
npm run test:guard  # 安全护栏：断言测试脚本不会改动真实数据
npm run test        # 单元测试（纯逻辑，无需后端）
npm run test:pages  # 静态检查：文件完整、方法绑定、组件引用、导航 API、样式配平
npm run test:api    # 接口冒烟：需要后端在跑
npm run test:sim    # 页面仿真：需要后端在跑
npm run test:all    # 全部（含护栏）

# 真机：在开发者工具里跑（需先 cli.bat auto --auto-port 9420）
node scripts/official-e2e.js
```

需要后端的测试必须显式提供目标地址和账号密码；不内置凭据。未配置时 `test:all` 明确跳过真实后端环节；配置后测试失败会让整体失败。PowerShell 示例（密码在本机环境中设置，不写入源码）：

```powershell
$env:SIM_BASE = 'https://你的实际域名'
$env:SIM_USER = '你的管理员账号'
# 在当前环境中设置 SIM_PASS 后运行
npm run test:all
```

### 这几层测试分别在防什么

- **安全护栏**：这套测试跑的是真实后端与真实数据库副本，订单详情页有退款按钮。护栏会扫描 `tests/` 与 `scripts/`，一旦出现 `submitRefund`、`refundOrder`、`/refund`、归档、删除等调用就阻断。已验证：人为加一行 `refundOrder` 会被立刻拦下。
- **本地测试**：金额与时间格式、退款金额边界、订单净额、分页去重，以及内存 wx 运行时中的登录、两步验证、列表契约；内存运行时没有网络能力。
- **静态检查**：漏文件、`bindtap` 绑了不存在的方法、组件路径写错、样式括号不配平 —— 这些在真机上表现为静默无响应。
- **接口冒烟**（30 项）：对着真实后端验证契约，特别是空集合返回 `[]`、`display_status` 判定、未登录 401。
- **页面仿真**（56 项）：在 Node 里垫上 `wx.*` 和 `Page()`，用真实数据跑每个页面的 `onLoad`/`onShow` 与主要交互，再校验 WXML 引用的字段都在 `data` 里。
- **真机 E2E**（35 项，`official-e2e.js`）：通过微信开发者工具的自动化通道，在真实模拟器里登录、逐页加载、点筛选、进详情，读回真实数据断言。覆盖全部 15 个页面。

### 视觉预览

```bash
npm run preview home orders order-detail   # 输出到 prototypes/preview/
```

这不是模拟器：它把 wxss 转成 CSS、用页面真实数据渲染 wxml，再用 headless Chrome 截图，用来目检排版。交互不会发生。

---

## 设计约定

- **口径不混用**：`/api/admin/stats` 的销售额只统计窗口内，工作台的「累计销售额」由客户端基于全量订单算净额（已收 − 已退），两个数字在界面上都标了范围。
- **状态色只表达状态**：绿=已支付、黄=待支付、灰=已退款/已归档，不做装饰。
- **确认有代价的操作**：退款要管理员密码，批量归档、作废付款单都走确认。
- **空态说人话**：不是「暂无数据」，而是「这个筛选下还没有订单」「没有待处理的事」。

---

## 已知边界

| 项 | 说明 |
| --- | --- |
| 两步验证 | 支持 TOTP 动态码和一次性恢复码登录；设置 → 账号安全中手工密钥绑定、启用、一次性显示恢复码、关闭；Passkey 不在本次适配范围 |
| 新建抽奖活动 | 奖品与中奖概率配置项多，手机上只做查看与重试，新建请用电脑后台 |
| 资料夹文件上传 | 只做浏览与复制链接，上传请在电脑后台 |
| 首页导航/页脚链接 | 可增删排序的链接数组只在电脑后台编辑，手机改文案与图片 |
| 大订单量 | 工作台与筛选计数需要全量订单，当前限制最多取 400 条（20 页）；超过后数字会截断 |
