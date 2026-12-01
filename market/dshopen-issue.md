# dsh-stand-reminder 市场收录申请草稿

材料更新：2026-12-01。**这是待提交草稿，不是已收录、已审查或已完成发版的证明。**

提交前需确认以下事项：

- [x] 修复当前源码的读档覆盖、慢读档累计合并和多标签重复计时问题，并增加回归测试。
- [x] 修复真实 Web Locks 空锁回调、唯一 / 全隐藏页计时归属和错峰成功 GET 基线重复叠加，并增加规范 mock、Node 原生锁与独立页面回归。
- [x] 修复慢 GET 显式清零 / 喝水 / 设置 / 拖拽意图在 owner 隐藏、关闭或重启交接后丢失，并补组合回归与反向变异。
- [x] 修复未水合 `pagehide` 不释放计时锁的问题；非活动页不经 Promise / presence 重抢，`pageshow` 可恢复，并补原生锁与冻结页回归。
- [x] 修复迷你模式跨天、交互边界计时和提醒卡片越界。
- [x] 为本机接口接入宿主 `connection.requestRejection(req)` 准入；服务缺失或抛错时拒绝请求，完成认证测试。
- [x] 在当前 DSH desktop profile 实机验证：安装、启用、站立提醒、音效、喝水记录、设置 / 位置 / 当天进度的存档与跨重启恢复、迷你杯排（2026-12-01，Windows 11，本地链接工作区源码，即 1.1.2）。
- [x] 更新版本号、提交源码并发布对应 npm 版本（1.1.2，2026-12-01）；以下来源、功能与测试证据应与提交版本一致。
- [ ] 可选：提供 1–6 张真实使用截图，每张附说明，遮盖个人信息和密钥。

2026-12-01 已发布 npm **1.1.2**，本文的本地验证与实机验收结果对应该版本源码。

---

以下四节对应市场 Issue 模板；准备完成后复制填写。

### 插件地址 / Plugin link

`dsh-stand-reminder`

- 源码 / Repository: https://github.com/zjhWater/BigWater4Workers
- npm: https://www.npmjs.com/package/dsh-stand-reminder
- 提交版本 / Submitted version: **1.1.2**（2026-12-01 发布，与公开源码一致）。

### 简短说明 / Summary

DSH 桌面端像素工位挂件：默认每 30 分钟提醒起身活动，独立记录喝水进度；可收成迷你杯排，支持中英双语和本地存档，不发送聊天消息、不调用模型、不消耗 token。

A pixel-art desk widget for DSH desktop: stand-up reminders default to every 30 minutes, with separate hydration tracking, a mini cup row, Chinese/English UI, and local storage. No chat messages, model calls, or token usage.

与单纯定时消息提醒的区别：计时与界面在页面内运行，通过小人、显示器和水杯直接交互；无需后台 agent 或外部服务。

Unlike message-based reminders, timing and UI run in the page with interactive worker, monitor, and glass controls, without a background agent or external service.

### 插件实际效果 / Plugin screenshots

暂未提供当前版本的 DSH 实机截图。截图是可选项，准备好后填写，不能用 Logo、广告图或 SVG 栅格示意替代。

No current-version DSH usage screenshots are attached. This field is optional; add genuine, redacted screenshots when available, not a logo, advertisement, or rasterized SVG illustration.

建议展示：

1. 完整挂件在实际 DSH 页面里工作，以及站立提醒卡片。
2. 迷你杯排在实际输入框旁的位置与喝水进度。
3. 可选：设置面板展示语言、提醒间隔、音量、喝水目标和工时。

仓库 `docs/preview-main.png` 和 `docs/preview-mini.png` 是早期像素渲染参考，不是运行中的 DSH 截图，故未放入本节。

### 补充信息 / Additional details

- **安装 / Install:** 在 DSH 会话中调用 `plugin_manager install_bundle`，`target = dsh-stand-reminder`，随后完全退出并重开客户端。该语法是宿主工具调用示意，不是 shell 命令。
- **挂载 / Bundle:** `dsh.bundle.patch` 指向 `cordis.patch.yml`，入口为 `lib/index.js`；发布包包含宿主入口、前端资源、补丁和 MIT 许可证，无第三方运行时依赖。
- **兼容性 / Compatibility:** 声明 `engines.dsh >= 0.2.0`，适用 desktop profile。已对照 `@deepseek-ai/dsh-client-connection@0.2.0-rc.1`，确认 `requestRejection(request)` 的契约为 `401 | 403 | undefined`，因此未改动兼容范围。早期材料记录 Windows 11 / DSH 0.2.2-rc.1 测试；2026-12-01 已在 Windows 11 当前 DSH desktop profile 完成实机验收（安装、提醒、音效、存档、迷你杯排），仍不代表所有版本、操作系统或其他宿主均已验证。
- **1.1.0 的变化 / Changes in 1.1.0:** 取消固定工作时段与午休、按 60 分钟在座时长蓄满一杯、满杯忽略 10 分钟再提示一次、迷你形态不落盘；修复读档失败回写、慢读档合并、同源多标签重复计时、真实 Web Locks 空锁回调、唯一 / 全隐藏页计时归属、错峰成功 GET 基线重复叠加、迷你跨天、操作边界结算和浮层越界；状态路由接入宿主 Connection 准入。慢 GET 的显式清零 / 喝水 / 设置 / 拖拽意图现在随未完成水合快照跨隐藏、关闭和重启交接，并保留最早本地基线；意图按日隔离，成功水合后移除。`pagehide` 现在无论是否水合都结算并释放计时锁，非活动页不会经锁 Promise 或 presence 事件重新抢锁，`pageshow` 后恢复；未水合时仍禁止 PUT。这些改动均不包含在 1.0.1 及更早版本。1.1.1 将 README 重写为面向用户的功能与操作指南；1.1.2 移除设置面板中的"立即测试"调试按钮和蓄水说明行。
- **验证 / Verification:** 2026-12-01 在本地源码运行四组测试，全部通过且无跳过：105 项 DOM 检查、宿主路由测试、14 个读档场景和 71 个行为场景；针对用户意图交接的四次临时变异分别移除未消费元数据、改回单页基线、取消启动时意图恢复、保留成功水合后的过期意图，对应测试全部失败。第五次变异恢复条件式 `pagehide` 分支，两个原生 close 回归和冻结页回归均失败。新增 pending GET 退出回归覆盖 spec / native / lease × owner / follower × 隐藏 / 关闭的 12 种清零交接组合，并以 Node 原生锁验证不销毁页面的 `pagehide` 冻结语义、`pageshow` 恢复、水合前零 PUT、读档后正确 PUT 和退出 owner 的延迟 GET 不回写。Node 不会随文档销毁自动释放锁，因此该结果证明客户端主动释放与夹具内交接，不能夸大为所有真实浏览器关闭都会泄漏，也不能替代浏览器 / DSH 生命周期验收。既有组合覆盖 owner / follower 的喝水、清零、设置、拖拽，隐藏 / 关闭交接，晚打开页面的 15 / 45 秒自然增量，未水合重启，下次加载与跨日过期意图，以及读取失败恢复。源码与测试通过 `node --check`，`git diff --check` 通过，`npm pack --dry-run` 恰好包含预期 9 个文件。全新临时 `DSH_HOME` 的隔离 loopback 验收使用实际 `lib/index.js` 路由和符合 Connection 契约的验证器；未认证方法返回 401，不可信 Host 返回 403，均在正文 / 磁盘访问前拒绝，认证后的 GET / HEAD / PUT / POST / DELETE 行为符合约定。in-app Browser 已通过实际路由加载页面、读取 Shadow DOM 结构且控制台无错误；因当前对话 Browser 视口不可用，原生指针验收尚未完成。模拟测试和结构预览不等于 DSH 实机验证或稳定性认证。2026-12-01 已在 Windows 11 当前 DSH desktop profile 完成实机验收：链接安装后挂件正常启用，站立提醒卡片与提示音、喝水记录、设置 / 位置 / 当天进度的存档及完全退出重开后的恢复、迷你杯排均通过。
- **数据 / Storage:** 浏览器 `localStorage` 加宿主目录 `dsh-stand-reminder.json`；存档经本机 HTTP 路由读写，所有方法在正文 / 磁盘访问前经过宿主 Connection 准入，不上传外部服务，不应表述为“没有任何网络请求”。同源标签页只有一个计时归属，跨端口不提供实时同步。
- **范围 / Scope:** 页面必须在运行；无系统级通知、自动在座检测、饮水量测量、历史日报或云同步。迷你模式只保留喝水提醒，默认视为在座。
- **许可证 / License:** MIT；仓库含 LICENSE，package.json 声明 repository 与 license。
- **建议分类 / Suggested category:** 健康 / 效率（Health / productivity）。

---

## 规范依据

- 收录模板：https://github.com/polang233/dsh-plugin-index/issues/new?template=plugin-add.yml
- 贡献指南：https://github.com/polang233/dsh-plugin-index/blob/main/.github/CONTRIBUTING.md

按 2026-12-01 读取的规范：需要公开可安装的 npm 版本或固定 Git 提交、完整 bundle 补丁与入口、公开源码和许可证；本机接口需要显式宿主认证，截图应为脱敏的实际使用截图。市场审核不等于完整代码审计或安装测试。
