# 桌面版个人工作台 设计文档

- 日期：2027-01-01
- 项目代号：personal-workbench
- 工程根目录：`f:\pxk_work\Personal_Workspace\personal-workbench`


## 1. 意图与背景

把平时散落在浏览器标签、文件夹、便签和小工具里的个人事务，收进一个常驻本机的统一入口：
打开就能看到今天要做什么、随手记的笔记、专注投入了多少时间、常用网址和文件一键打开。

**为什么是桌面版**：需要常驻、秒开、离线可用、数据留在自己机器上，不做成网页。

**使用者**：本人，单机单人使用，数据不出本机。


## 2. 目标

1. 四个模块第一版全部可用，且高频操作（记一条待办、记一条笔记、开一个番茄、点开一个快捷入口）不超过两次点击。
2. 数据纯本地存储，无任何网络依赖，断网状态下全功能可用。
3. 打包为 Windows 安装包（NSIS），双击安装即用，用户无需再装任何运行时。
4. 界面简洁：主内容区完整展示，不人为裁切文字；内容超出时滚动，统计图自适应宽度。
5. 任何一次异常（数据文件损坏、写入中断、目录不存在）都不能导致应用打不开或白屏。


## 3. 非目标（第一版明确不做）

- 云同步、账号体系、多人协作
- 移动端、macOS / Linux 适配承诺
- 全局快捷键唤出、托盘常驻、开机自启（留作 v2 扩展位）
- 数据导入导出界面（v2；底层是明文 JSON，可直接手工备份）
- 主题切换（第一版只有暗色一套，CSS 变量已预留接口）
- 提醒 / 通知弹窗（依赖系统通知权限，第一版用界面内提示 + 蜂鸣声）


## 4. 反目标

只要做了其中任意一条，就算这个项目失败：

- 任何形式的联网请求、上报、遥测。
- 因为一个数据文件损坏，导致应用启动白屏、崩溃或数据被静默清空。
- 计时靠前端累加秒数，切后台、系统休眠后时间漂移。
- 数据写入非原子，异常中断后 JSON 被写坏。
- 引入重型依赖（UI 组件库、图表库、多状态库叠加）。


## 5. 约束

### 5.1 本机环境（已实测）

| 组件 | 版本 / 状态 |
|---|---|
| Node | v20.19.2 |
| npm / pnpm | 10.8.2 / 10.12.1 |
| Visual Studio 生成工具 2022（含 VC Tools） | 已安装 |
| Windows SDK | 10.0.26100.0 |
| Rust（rustup，stable minimal） | 本次新增安装，rustc / cargo 1.101.0 |
| git | 2.50.0 |

### 5.2 工程约束

- 全部代码为新建，无既有代码需要兼容。
- 平台目标为 Windows（内网分发，不走应用商店）。
- 所有用户输入必须校验；所有磁盘 / 进程调用必须处理错误分支。


## 6. 方案比较

### 6.1 运行形态

| 方案 | 取舍 | 结论 |
|---|---|---|
| Tauri 2 + React + TS + 本地 JSON | 安装包约 10MB，内存占用低，Rust 侧可直接做文件与进程控制；需要 Rust 工具链 | **已选** |
| Electron + React + 本地 JSON | 生态最成熟、纯前端即可开发；安装包 150MB+，常驻内存高 | 放弃，体积与占用不划算 |
| 单文件本地网页 | 零安装；不是独立程序，数据受浏览器存储策略限制，无法可靠唤起本地文件 | 放弃，达不到"桌面工作台"的定位 |

### 6.2 存储形态

| 方案 | 取舍 | 结论 |
|---|---|---|
| JSON 分文件，Rust 侧统一读写 | 数据量在几千条以内完全够用；明文可读、可手改、可备份；零额外插件依赖 | **已选** |
| SQLite（tauri-plugin-sql） | 查询能力更强，但要引入插件与迁移脚本；数据不便人工查看 | 放弃，第一版数据规模和查询复杂度都用不上 |


## 7. 已确定的实现约束

### 7.1 技术选型

| 项 | 选择 | 理由 |
|---|---|---|
| 壳 | Tauri 2.x | 见 6.1 |
| 前端 | Vite 8 + React 19 + TypeScript 7 | 构建快、类型安全（按实际安装版本） |
| 状态管理 | zustand | 单个轻量 store 足够，不引 Redux 全家桶 |
| 样式 | 手写 CSS + CSS 变量（暗色） | 体积最小、样式完全可控 |
| 图标 | 内联 SVG 组件 | 不引图标库 |
| 图表 | 手写 SVG 矩形柱状图 | 不引图表库 |
| Markdown 渲染 | marked + DOMPurify | 成熟组合，渲染前后各把一道关，防 XSS |
| 打开链接 / 文件 / 程序 | Rust 侧 `open` crate（ShellExecuteW） | 前端不暴露 shell 权限，安全校验集中在 Rust |
| 单实例 | tauri-plugin-single-instance | 防止两个实例同时写 JSON 互相覆盖 |

### 7.2 数据落盘位置与文件布局

数据目录取 Tauri 的 `app_data_dir()`（Windows 为 `%APPDATA%\<identifier>`，identifier 定为 `com.pxk.workbench`）。

```
<appDataDir>/data/
    tasks.json       待办
    notes.json       笔记
    focus.json       专注记录
    shortcuts.json   快捷入口
    settings.json    设置
```

每个文件伴生两类临时文件：

- `xxx.json.tmp`：写入中间态。写完后再原子 rename 覆盖正式文件。
- `xxx.json.bak`：上一次成功保存的完整内容，用于损坏时回滚。

### 7.3 数据模型

时间约定：

- **时间点**（createdAt / updatedAt / completedAt / startedAt / endedAt）：UTC 的 ISO 8601 字符串（`2027-01-01T09:30:00.000Z`）。
- **日期**（dueDate）：本地时区日期字符串 `YYYY-MM-DD`。
- 一切"今日 / 本周"归类，均把时间点转回**本地时区**再取日期，避免跨零点错位。

```
Task {
    id: string            // crypto.randomUUID()
    title: string         // 1..200 字符，已 trim
    note: string          // 补充说明，可为空，上限 2000
    priority: 'high' | 'medium' | 'low'   // 默认 medium
    dueDate: string | null               // 'YYYY-MM-DD'
    done: boolean
    createdAt: string
    completedAt: string | null
}

Note {
    id: string
    title: string         // 空则落库为 '未命名笔记'，上限 100
    content: string       // Markdown，上限 100000
    tags: string[]        // 去重、已 trim，最多 10 个，每个 1..20 字符
    pinned: boolean
    createdAt: string
    updatedAt: string
}

FocusSession {
    id: string
    startedAt: string     // 本轮开始时间点
    endedAt: string
    durationMin: number   // 实际投入分钟数（向上取整，最小 1）
    label: string         // 本轮标签，可为空
}

ActiveRound {             // 进行中的轮次，落盘保存，应用重启后可恢复
    phase: 'focus' | 'break'
    startedAt: string
    endAt: string | null  // running 时有效 = 应结束时间点
    remainingMs: number   // paused 时有效 = 剩余毫秒
    durationMin: number   // 本轮设定时长
    label: string
}

Shortcut {
    id: string
    name: string          // 1..50
    type: 'url' | 'folder' | 'file' | 'app'
    target: string        // url 为规范化后的完整链接；其余为 Windows 绝对路径
    group: string         // 分组名，空字符串表示未分组
}

Settings {
    pomodoroFocusMin: number   // 1..180，默认 25
    pomodoroBreakMin: number   // 1..60，默认 5
}
```

所有数据文件顶层统一为同一个信封，便于以后做结构迁移：

```json
{ "version": 1, "updatedAt": "2027-01-01T09:30:00.000Z", "data": [] }
```

- `tasks.json` / `notes.json` / `shortcuts.json` 的 `data` 是数组。
- `focus.json` 的 `data` 是对象 `{ "sessions": FocusSession[], "active": ActiveRound | null }`。
- `settings.json` 的 `data` 是对象 `{ "pomodoroFocusMin": 25, "pomodoroBreakMin": 5 }`。
- `version` 用于以后结构变化时做迁移判断。


### 7.4 Rust 侧接口（Tauri command）

前端不直接碰文件系统，全部经下面三个命令：

| 命令 | 入参 | 返回 | 行为 |
|---|---|---|---|
| `store_load` | `kind: string` | `{ data: string, recovered: boolean, notice: string \| null }` | 见 7.5 读取链路 |
| `store_save` | `kind: string, json: string` | `Result<(), string>` | 见 7.5 写入链路 |
| `open_target` | `kind: string, target: string` | `Result<(), string>` | 见 7.6 安全规则 |
| `path_exists` | `path: string` | `boolean` | 绝对路径存在性校验，供快捷入口添加时提示 |

`kind` 只接受白名单：`tasks` / `notes` / `focus` / `shortcuts` / `settings`。其它值一律拒绝并返回错误，防止路径穿越。

### 7.5 存储读写链路（关键防护）

**读取 `store_load`**

1. 数据目录不存在 → 递归创建，写入该 kind 的默认空结构（settings 写默认设置），返回正常数据。
2. 主文件不存在 → 写入默认空结构，返回正常数据。
3. 主文件存在且 JSON 合法 → 返回其内容。
4. 主文件 JSON 非法（被手改坏、半写）：
   1. 尝试读 `.bak`：若合法，用它覆盖回主文件，返回 `.bak` 数据，`recovered = true`，notice 说明"检测到数据文件异常，已从最近一次备份恢复"。
   2. `.bak` 也不可用 → 把损坏文件重命名为 `xxx.json.corrupt-<时间戳>` 保留证据，写入默认空结构，`recovered = true`，notice 说明"数据文件已损坏，原文件已备份为 xxx，已重置为空"。
5. 第 4 步的两条路径都**不删除**任何数据，只改名留档。

**写入 `store_save`**

1. 校验 `kind` 在白名单内。
2. 校验 `json` 能被 `serde_json::from_str` 解析（防写坏），且字节数不超过 20MB（防异常膨胀打满磁盘）。
3. 若当前主文件已存在，先复制一份为 `.bak`（这一步失败只记录日志，不阻断保存）。
4. 写入 `xxx.json.tmp`，`flush` + `sync_all` 落盘。
5. `rename` 覆盖主文件（Windows 下 rename 覆盖用 `fs::rename`，目标存在时由标准库替换）。
6. 任何一步失败 → 清理 `.tmp` 并返回错误字符串，**主文件保持原样**。

**前端配合**

- 所有写操作先改 zustand 内存状态（界面立即响应），再 200ms 防抖落盘。
- 落盘失败 → 顶部 toast 提示"保存失败：…"，并保留重试按钮，不清空内存中的修改。
- 关窗不依赖 `beforeunload`（WebView2 下异步写盘完成不了）：
  Rust 侧拦截 `CloseRequested` 并阻止关闭 → 向前端发 `app://close-requested` → 前端 flush 完待写数据后调用窗口 `destroy()`。
  Rust 侧同时起 3 秒兜底线程，超时后强行关闭窗口，避免前端异常时窗口关不掉。

### 7.6 `open_target` 安全规则

这是唯一会调用系统能力的入口，规则从严：

1. `kind == "url"`：必须能被解析为 URL，且 scheme 只能是 `http` 或 `https`（拒绝 `file:` / `javascript:` / `shell:` 等）。
2. `kind` 为 `folder` / `file` / `app`：必须是 Windows 绝对路径（形如 `C:\...` 或 `F:\...`），且路径必须真实存在。
3. 拒绝相对路径、拒绝 `..` 片段、拒绝非盘符开头的路径（如 `\\host\share` 网络路径第一版不支持）。
4. 全程不经过 `cmd.exe` / `powershell`，不做字符串拼接执行，只用 ShellExecuteW（`open` crate）。
5. 失败一律返回可读中文错误，前端以 toast 展示。

### 7.7 模块业务规则

**待办与今日视图**

- 新建 / 编辑校验：标题 trim 后 1..200 字符，超长截断并提示；补充说明上限 2000。
- 勾选完成写 `completedAt`；取消完成置回 `null`。
- 排序：未完成在前 → `dueDate` 升序（无截止日排在本组最后）→ 优先级 高→中→低 → `createdAt` 降序。
- 日期状态：`dueDate < 今天` 且未完成 = 逾期（红色）；`dueDate == 今天` = 今日（高亮）。
- 视图过滤：全部 / 今天 / 未完成 / 已完成，可叠加标题关键词搜索。
  - 「今天」= 未完成且 `dueDate <= 今天`，**包含逾期项**（打开就想看到该处理的全部事项）。
  - 「未完成」= 全部未完成（含无截止日的）；「已完成」= 全部已完成。
- 顶部信息条：今日到期数（`dueDate == 今天` 且未完成）、逾期数（`dueDate < 今天` 且未完成）、今日已完成数（`completedAt` 的本地日期 == 今天）。
- 删除需二次确认。

**笔记与资料整理**

- 标题留空 → 落库为「未命名笔记」；内容上限 100000 字符。
- 标签：输入按逗号 / 中文逗号 / 空格分隔，trim 后去重，最多 10 个，单标签最长 20 字符，超限忽略多余项并提示。
- 预览：marked 解析 → DOMPurify 净化后注入，禁止 `<script>`、事件属性、`javascript:` 链接。
- 列表排序：置顶优先 → `updatedAt` 降序。
- 搜索：标题 + 内容 + 标签，忽略大小写。
- 布局：左侧列表、右侧编辑器；预览与编辑用同一面板内切换（避免三栏在 1200px 宽度下挤压）。编辑区自动高度、整体滚动，不裁切内容。
- 删除需二次确认。

**专注计时与统计**

- 状态机：`idle` → `running` ↔ `paused` → `idle`。
- 计时基准：进入 `running` 时记录 `endAt = now + remainingMs`，界面每秒只做 `endAt - now` 的显示换算；因此切后台、系统休眠唤醒后不会漂移。
- 进行中的轮次随 `focus.json` 的 `active` 落盘，应用重启后恢复：
  - `running` 且 `now < endAt` → 接着倒计时；
  - `running` 且 `now >= endAt` → 直接落一条完成记录并回到 `idle`；
  - `paused` → 恢复为暂停态，显示上次的剩余时间；
  - `active` 为 `null` → 正常从 `idle` 开始。
  - 若 `active` 结构不合法（被手改坏）→ 丢弃 `active` 回到 `idle`，已完成的 `sessions` 不受影响。
- 到达 `endAt` → 落一条 `FocusSession`（`durationMin` 为设定时长），提示"本轮专注完成"并蜂鸣。
- 暂停 → 存 `remainingMs`，`endAt` 置空。
- 手动「结束并记录」→ 实际投入 ≥ 1 分钟才写库（分钟数向上取整），否则提示时间太短不记录。
- 手动「放弃」→ 不写库，状态回 `idle`。
- 统计口径：今日完成轮数、今日分钟数、本周分钟数（周一为一周起点，本地时区）。最近 7 天柱状图，按本地日期聚合，零值也占位。
- 休息阶段只做倒计时提示，不落库。

**快捷启动聚合**

- 添加校验：`name` trim 后 1..50 字符；`target` 必填。
- `url`：缺协议自动补 `https://`；补完仍不合法则拒绝。
- `folder` / `file` / `app`：必须是存在的绝对路径（先过 `path_exists`），不存在则拒绝并提示。
- 重复检测：同 `type` + 同 `target`（忽略大小写与末尾斜杠）拒绝添加。
- 展示：按 `group` 分组，未分组的归入「未分组」；卡片点击即打开，失败弹 toast。
- 删除需二次确认。

**设置**

- `pomodoroFocusMin` 1..180、`pomodoroBreakMin` 1..60，越界回落到边界值并提示。
- 设置在专注 `running` 状态下修改，只影响下一轮，不干扰当前轮。

### 7.8 界面结构

```
+----------------------------------------------------------+
| 顶部：应用名 + 今日概览（今日到期 / 逾期 / 今日完成 / 今日专注） |
+----------------------------------------------------------+
| 待办  笔记  专注  快捷         <- 侧边 / 顶部分页          |
+----------------------------------------------------------+
|                                                          |
| 当前模块主体（内容完整展示，超出滚动）                       |
|                                                          |
+----------------------------------------------------------+
| 底部 / 浮层：toast 提示（保存结果、校验失败、恢复提示）        |
+----------------------------------------------------------+
```

- 窗口默认 1200x800，最小 960x640。
- 分页用 URL hash 记忆，重启后回到上次所在模块。
- 暗色主题：背景 `#14161a`、面板 `#1c1f26`、强调色 `#4d8bff`，文字 `#e6e9ef` / 次要 `#8b93a7`，危险色 `#e5534b`。全部走 CSS 变量。
- 空状态给引导文案（如"还没有待办，先记第一条"），不给空白页。
- 所有删除操作弹确认；所有 toast 3 秒自动消失，可手动关闭。

### 7.9 工程目录结构

```
personal-workbench/
├─ docs/superpowers/specs/2027-01-01-personal-workbench-design.md
├─ index.html
├─ package.json
├─ tsconfig.json
├─ vite.config.ts
├─ src/
│  ├─ main.tsx
│  ├─ App.tsx
│  ├─ types.ts                 全局数据模型与类型
│  ├─ api/
│  │  └─ store.ts              invoke 封装：store_load / store_save / open_target / path_exists
│  ├─ store/
│  │  └─ useWorkbench.ts       zustand store，含防抖落盘与失败回滚提示
│  ├─ components/              通用组件：Toast、ConfirmDialog、空状态、图标
│  ├─ modules/
│  │  ├─ todo/                 待办与今日视图
│  │  ├─ notes/                笔记与资料整理
│  │  ├─ focus/                专注计时与统计
│  │  └─ shortcuts/            快捷启动聚合
│  └─ styles/
│     └─ global.css            CSS 变量 + 全局样式
└─ src-tauri/
   ├─ Cargo.toml
   ├─ tauri.conf.json
   ├─ build.rs
   ├─ capabilities/default.json
   ├─ icons/
   └─ src/
      ├─ main.rs
      ├─ lib.rs                插件注册、窗口尺寸、单实例
      └─ store.rs              store_load / store_save / open_target / path_exists
```

### 7.10 验证方式

- `pnpm tauri dev` 启动，四个模块逐一手工走查（正常 / 异常 / 边界路径见第 8 节）。
- `pnpm tauri build` 打出 NSIS 安装包，安装后实机启动一次。
- 存储层专项：手工清空数据目录、手工把 `tasks.json` 写成非法 JSON、手工删除 `.bak`，验证三种情况都能正常启动。

### 7.11 留给构建者的部分

以下细节由实现时自行决定，不影响已验证的设计：

- 组件拆分粒度与具体文件名（除 7.9 已列出的目录职责）。
- Markdown 渲染的样式细节、toast 动画、柱状图配色层次。
- 校验提示的具体措辞（需为中文、能说清原因）。
- 单元测试是否补充（第一版以实机走查为准）。


## 8. 实现与实测记录（2027-01-01）

### 8.1 实际依赖版本

Tauri 2.13.1 / @tauri-apps/cli 2.13.1 / React 19.3.1 / Vite 8.4.6 / TypeScript 7.1.2 /
zustand 5.1.1 / marked 18.4.5 / DOMPurify 3.5.3 / Rust 1.101.0 / chrono 0.4 / open 5.4。

Rust 工具链安装说明：官方源在下载组件阶段停滞，改用 rsproxy.cn 镜像一次装成；
crates.io 同样配置了 rsproxy 稀疏镜像（`~/.cargo/config.toml`）。

### 8.2 实测结果

| 验证项 | 验证方法 | 结果 |
|---|---|---|
| 首次启动初始化 | 清空数据目录后启动 release 版 | 5 个 JSON 自动生成，结构符合 7.3 |
| 数据落盘 | 界面新增一条待办 | tasks.json 写入成功，字段与时间戳格式正确，.bak 同步生成 |
| 损坏恢复（有备份） | 写坏 tasks.json + 放入合法 .bak | 主文件被 .bak 内容覆盖，中文内容无乱码 |
| 损坏恢复（无备份） | 删除 .bak + 写坏 tasks.json | 留档为 tasks.json.corrupt-1798782402，主文件重建为空，应用不崩溃 |
| 关窗落盘 | 关闭主窗口 | 426～647ms 内落盘并退出，未触发 3 秒兜底 |
| 笔记模块 | 新建 + 标题 / 标签 / 正文 + 切预览 | 标题与标签失焦提交；Markdown 正确渲染标题、加粗、列表、行内代码 |
| 专注模块 | 开始 → 计时 → 结束并记录 | 计时按秒走动；今日轮数 / 分钟 / 本周分钟 / 柱状图 / 最近记录同步更新 |
| 专注跨重启恢复 | 进行中关闭并重启 | 恢复为「专注中」，剩余时间接着走（24:22） |
| 快捷入口 | 网址 / 文件夹 / 非法网址 | 自动补全 `https://`；文件夹路径校验通过；`javascript:` 被拒并提示 |
| 内存占用 | 任务管理器读数 | release 版约 26～42MB |

### 8.3 尚未覆盖的验证项

- 单实例唤起已有窗口（需人工重复启动二次确认）
- 休息阶段到点结算与提示音（需等待整段时长）
- 通过系统浏览器打开网页链接（仅验证到调用未报错，未确认浏览器落点）

### 8.4 交付产物

- 安装包：`src-tauri/target/release/bundle/nsis/PersonalWorkbench_0.1.0_x64-setup.exe`（1.98 MB）
- 免安装可执行文件：`src-tauri/target/release/personal-workbench.exe`（8.51 MB）
- 数据目录：`%APPDATA%\com.pxk.workbench\data\`


## 9. 二期：界面改版为浅色仪表盘（2027-01-01）

### 9.1 改版原因

第一版是「暗色 + 顶部四标签 + 单列表」的极简风格，信息密度低，与使用者期望的
「信息密集的浅色仪表盘」差距明显。使用者提供参考图后整体推翻重做界面。

### 9.2 新的视觉方案

| 项 | 一期（作废） | 二期（现行） |
|---|---|---|
| 主题 | 暗色 `#14161a` | 浅色 `#eef2f7` + 白色圆角卡片 |
| 导航 | 顶部四个 tab | 左侧深蓝渐变侧边栏（8 项）+ 顶部品牌条 |
| 图标 | 内联 SVG | emoji |
| 首页 | 待办列表 | 仪表盘：搜索框 + 标题 + 时间范围 + 4 统计卡 + 6 张数据卡 |
| 主色 | 蓝色 `#4d8bff` | 深蓝 `#14375f` + 中蓝 `#2563ab` + 绿色点缀 `#22a06b` |

### 9.3 新增数据模型

```
Task       新增 category: string             // 分类，用于仪表盘「任务分类进度」，空则落为「未分类」

Schedule {                                   // schedules.json
    id, title,
    date: 'YYYY-MM-DD',
    time: 'HH:mm',
    done: boolean,
    createdAt: string
}

Goal {                                       // goals.json
    id, title,
    done: boolean,
    weekStart: 'YYYY-MM-DD',                 // 归属周的周一，用于按周归档
    createdAt: string
}
```

Rust 侧 `STORE_KINDS` 白名单由 5 项扩到 7 项（新增 `schedules` / `goals`），
默认结构均为 `[]`，一期已有的数据文件无需迁移（缺字段由前端归一化补默认值）。

### 9.4 仪表盘口径定义（全部由真实数据算出，无写死值）

| 卡片 | 口径 |
|---|---|
| 待办事项 | 未完成任务总数；附注「本周新增 N 条」 |
| 进行中 | 未完成且未逾期（`dueDate` 为空或 `>= 今天`）；附注「逾期 M 条」 |
| 已完成 | 所选时间范围内 `completedAt` 命中的数量；附注「累计完成 X 条」 |
| 完成率 | 本周期完成 ÷（本周期完成 + 本周期新建且仍未完成）；附注「较上一周期 ±N%」 |
| 任务分类进度 | 按 `category` 分组，取任务数最多的前 5 个分类的完成率 |
| 时间分布 | 按专注记录 `label` 聚合所选范围的时长，环形图 + 占比图例，中心显示总小时数 |
| 今日待办 | 未完成且 `dueDate <= 今天`（含逾期），最多 5 条，按截止日升序 |
| 今日日程 | `date == 今天` 的日程，按时间升序 |
| 本周目标 | `weekStart == 本周一` 的目标，环形图显示完成率 + 复选清单 |
| 快捷工具 | 前 5 个快捷入口 + 一个「添加入口」占位格（3 列网格） |

时间范围切换（今天 / 近7天 / 本月）会影响「已完成」「完成率」「时间分布」三项；
上一周期定义为：今天→昨天，本周→上一整周，本月→上一整月。

### 9.5 导航菜单（8 项，全部可用）

日常工作站 / 任务管理 / 日程安排 / 工作计划 / 文档资料 / 专注计时 / 快捷工具 / 系统设置。

参考图里的「项目进度 / 内容创作 / 协作沟通 / 个人知识库」在本项目数据模型下没有真实
内容支撑，**没有做成空壳菜单**；需要的话再按同样方式补对应功能与页面。

### 9.6 新增/改动文件

- 新增：`src/pages/DashboardPage.tsx`、`src/navigation.ts`、
  `src/modules/schedules/SchedulesModule.tsx`、`src/modules/goals/GoalsModule.tsx`、
  `src/modules/settings/SettingsModule.tsx`
- 重写：`src/App.tsx`（侧边栏布局）、`src/styles/global.css`（浅色主题）、
  四个旧模块页（改为新类名与新样式）
- 扩展：`src/types.ts`、`src/store/useWorkbench.ts`、`src-tauri/src/store.rs`

### 9.7 二期实测结果

| 验证项 | 结果 |
|---|---|
| 打包 | `PersonalWorkbench_0.1.0_x64-setup.exe`（1.99 MB）构建成功 |
| 仪表盘渲染 | 四张统计卡 / 分类进度 / 时间分布环形图 / 今日待办 / 今日日程 / 本周目标 / 快捷工具 全部渲染，数值与构造数据一致 |
| 统计口径 | 待办 8、进行中 7（逾期 1）、已完成 6、完成率 50%、时间分布 10.0h（33/25/20/13/8%）均与手工计算一致 |
| 侧边栏导航 | 8 项可切换，任务管理带未完成数量徽标 |
| 任务管理页 | 新表单（含分类）+ 筛选芯片 + 优先级胶囊 + 分类/日期标签渲染正常 |
| 专注计时页 | 圆环、控制按钮、统计三卡、7 天柱状图、最近记录渲染正常 |

演示数据：数据目录里保留了一套覆盖各卡片的示例数据（14 任务 / 5 日程 / 4 目标 /
14 条专注记录 / 6 快捷入口 / 2 笔记），删除 `%APPDATA%\com.pxk.workbench\data\`
整个目录后重启应用即可回到干净状态。

### 9.8 二期的全功能实测（补测）

二期的首轮验证只覆盖了渲染，交互是事后补测的，结果如下：

| 模块 | 操作 | 结果 |
|---|---|---|
| 数据初始化 | 删除 `goals.json` / `schedules.json` 后启动 | 自动重建为空数组，结构正确 |
| 日程安排 | 添加（标题 + 今天 14:01） | 列表出现，落盘字段完整（含 UUID、date、time、done、createdAt） |
| 日程安排 | 勾选完成 | 圆形变绿 ✓、标题加删除线，`done=true` 落盘 |
| 日程安排 | 删除 | 二次确认弹窗出现 → 确认后行移除，`schedules.json` 清空为 `[]` |
| 工作计划 | 连续添加 2 条目标 | 均入列，`weekStart` 写入本周一（2026-12-28） |
| 工作计划 | 勾选其中一个 | 页头「本周 1 / 2 项 · 完成率 50%」同步更新，已完成项排到末尾 |
| 文档资料 | 新建 + 输入 Markdown + 切预览 | H1、加粗、行内代码、无序列表渲染正确，列表与「共 3 篇笔记」同步 |
| 快捷工具 | 添加 `example.com` | 自动补全为 `https://example.com/`，分组「未分组」排最后 |
| 快捷工具 | 添加 `javascript:alert(1)` | 弹出「网址格式不对，请检查后重试」，7 个入口数据中无该条 |
| 系统设置 | 键盘改专注时长 → 失焦 | `settings.json` 写入新值（updatedAt 刷新） |
| 任务管理 | 添加带分类的任务「测试任务 / 测试分类」 | 入列，侧边栏徽标 8 → 9 |
| 任务管理 | 编辑第一行标题 | 保存后标题变为「更新模板库（已编辑）」 |
| 任务管理 | 删除第一行 | 确认弹窗 → 行移除，徽标 9 → 8 |
| 任务管理 | 勾选唯一逾期任务 | 仪表盘联动：待办 8→7、已完成 6→7、完成率 50%→58%、分类进度与今日待办同步重算 |
| 仪表盘 | 切「今天」/「本月」 | 标题随范围变（本月完成率），时间分布按新范围重算（本月 0.8h） |
| 仪表盘 | 搜索「项目」 | 命中 6 条（任务 2 / 笔记 2 / 目标 2），带类型标签与摘要 |
| 专注计时 | 开始 → 2.5 秒 → 结束并记录 | 计时 05:00→04:58 真实走动，toast「已记录本次专注 1 分钟」，今日轮数/分钟/本周/柱状图/最近记录同步更新 |
| 关窗落盘 | 关闭主窗口 | 403 ms 内退出，全部数据文件写入完成 |

**本轮未覆盖**：搜索结果点击跳转、快捷入口卡片的实际打开（一期已验证过）、
休息阶段到点结算、越界数值的 clamp 提示、单实例唤起。

**测试中发现的一点**：通过 UIA 强制改输入框值（`set_value`）不一定会触发 React 的
`onChange`；用真实键盘输入才能走通「输入 → 失焦提交 → 落盘」。这不是应用缺陷，
但说明设置类输入框的行为依赖真实输入事件。

测试过程中产生的脏数据（测试任务、测试站点、测试笔记、临时目标、被误改的设置值）
已全部清除，数据目录已还原为演示数据，设置恢复为 25 / 5。

### 9.9 剩余项补测

| 验证项 | 验证方法 | 结果 |
|---|---|---|
| 单实例 | 应用运行时再次启动同一个 exe | 第二个进程立即退出，进程数仍为 1，已打开窗口保留 |
| 搜索结果跳转 | 搜「项目」后点击第一条任务结果 | hash 变为 `#tasks`，跳到任务管理页，搜索框自动清空 |
| 快捷入口打开（文件夹） | 点击「项目目录」卡片 | 无「打开失败」提示，卡片进入 hover 态 |
| 快捷入口打开（程序） | 新增 `app` 类型入口指向 `C:\Windows\System32\notepad.exe` 并点击 | 记事本进程被拉起（PID 32380，启动时刻与点击时刻一致），验证前进程数为 0 |
| 越界 clamp（上限） | 专注时长输入 999 后失焦 | 输入框自动回填 180，休息时长不受影响 |
| 越界 clamp（下限） | 专注时长输入 0 后失焦 | 回填 1 |
| 专注到点自动结算 | 设置 1 分钟，开始专注并等到点 | `focus.json` 自动新增一条 1 分钟记录（14→15），`active` 清空，界面回到 idle，统计变为 3 轮 / 51 分钟 / 601 分钟 |
| 休息到点结算 | 开始休息并等到点 | 界面回到 idle，`active` 清空，`sessions` 保持 15（休息不写库），统计不变 |

自动落到 `endedAt - startedAt` 正好 60 秒，说明计时基准确实是时间戳而不是前端累加。

**补测时的两点观察**：

1. 休息结束时那 3 秒的 toast 文案没能被自动化捕捉到（观察时机刚好错过），
   但状态切换、`active` 清空、不写库三项均已确认；toast 机制本身在专注结算里验证过。
2. 用 UIA 键盘导航操作 `<select>` 时，出现过「DOM 值已变但 React state 没跟上」的中间态
   （placeholder 未随类型切换）。真实鼠标点选不受影响；因此「程序」类型入口改用直接写
   数据文件的方式构造后再点击验证。


## 10. 三期：多端在线版（2027-01-01）

### 10.1 需求与选型

从「单机桌面应用」升级为「三端共享一份数据」：手机浏览器、电脑浏览器、Windows 桌面客户端，
部署在自己的 Linux 服务器上，网页版提供桌面端安装包下载。

| 决策点 | 选择 | 影响 |
|---|---|---|
| 认证方式 | 多用户注册 | 需要账号体系、数据按用户隔离；加「邀请码」防陌生人注册 |
| 桌面端数据 | 服务器 + 本地离线缓存 | 需要缓存层 + 冲突处理，复杂度显著上升 |
| 有无域名 | 只有 IP | 走自签证书（浏览器会警告），或临时用 HTTP |

### 10.2 架构

```
 手机浏览器 ─┐
 PC 浏览器  ─┼─► Nginx(80/443) ─► Node(127.0.0.1:8787) ─┬─ /           前端 dist
 桌面客户端 ─┘                                          ├─ /api        后端接口
                                                        └─ /downloads  NSIS 安装包
                                                              │
                                                              ▼
                                              server/data/*.json（按用户隔离）
```

- 后端：Fastify 5 + TypeScript，**不用 SQLite**（`better-sqlite3` 原生模块在开发机加载崩溃），
  改为 JSON 文件存储：原子写（先写 .tmp 再 rename），对当前规模完全够用，部署零编译。
- 认证：bcrypt 哈希密码 + Bearer 令牌（localStorage），30 天有效期。
- 三端共用同一套前端代码，`api/remote.ts` 判断运行环境：浏览器同源请求，桌面端请求用户配置的地址。

### 10.3 后端接口

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/api/health` | 否 | 存活检查 |
| POST | `/api/register` | 否 | 用户名 3~32 位、密码 ≥8 位、邀请码 |
| POST | `/api/login` | 否 | 账号不存在与密码错误返回同一文案 |
| POST | `/api/logout` | 是 | 删除当前会话 |
| GET | `/api/me` | 是 | 当前用户 |
| GET | `/api/docs` | 是 | 一次取回 7 类数据 |
| PUT | `/api/docs/:kind` | 是 | `{baseVersion,updatedAt,data,force?}`，版本不符返回 409 + 远端数据 |
| GET | `/api/downloads` | 否 | 安装包列表 |

数据文件：`server/data/users.json`（账号）、`sessions.json`（会话）、`users/<id>/<kind>.json`（每类数据）。

### 10.4 同步与冲突规则

- **读**：`GET /api/docs`；失败（服务器不可达）则退回 localStorage 缓存，顶栏显示「离线」。
- **写**：先写缓存并标 dirty → 再 `PUT`；成功清 dirty，断网则保留 dirty 待下次启动补传。
- **冲突**：`baseVersion` 不匹配返回 409，客户端比较 `updatedAt`：
  - 本地这次改动更新 → `force: true` 强推覆盖云端；
  - 云端更新 → 采用云端数据刷新界面并提示「已在其他设备更新」。
- 缓存按 `userId` 分开存，避免切换账号串数据。

### 10.5 新增/改动

- 后端：`server/src/{config,storage,auth,docs,index}.ts`、`server/deploy/*`、`server/README.md`
- 前端新增：`api/remote.ts`、`store/useSession.ts`、`components/LoginPage.tsx`、`components/ServerSetupPage.tsx`
- 前端改动：`api/store.ts`（invoke → 远程+缓存）、`store/useWorkbench.ts`（bootstrap/flush 走远程）、
  `App.tsx`（登录守卫、用户区、下载按钮、离线标记）、`global.css`（登录页 + 手机端响应式）
- `tauri.conf.json`：CSP 的 `connect-src` 放开 `http: https:`，否则桌面端连不上服务器

### 10.6 实测记录

| 验证项 | 方法 | 结果 |
|---|---|---|
| 注册/登录/鉴权 | curl 打 17 个接口用例 | 邀请码错误 403、重名 409、用户名过短 400、密码错 401、未登录 401、令牌失效 401 全部符合预期 |
| 版本冲突 | 用旧 baseVersion 重复 PUT | 返回 409 + 远端数据；`force: true` 可强制覆盖 |
| 空请求体容错 | POST /api/logout 带 JSON 头但无 body | 原本 400，加自定义 JSON 解析器后正常 200 |
| 网页版注册登录 | 浏览器打开 `http://127.0.0.1:8787` | 注册后进入主界面，侧边栏显示当前用户与退出按钮，顶栏出现「⬇ 下载桌面端」 |
| 网页版持久化 | 浏览器新增待办后刷新 | `PUT /api/docs/tasks` 200，刷新后 `GET /api/docs` 取回，待办仍在 |
| 静态资源与下载 | curl 首页 / 资源 / `/api/downloads` / 安装包 | 首页 HTML 200、JS 200、下载列表有安装包、下载头 `content-length` 2084005 |
| 桌面端配服务器 | 新版 exe 首次启动 | 显示「连接你的服务器」页，填地址后刷新进登录页 |
| 三端数据打通 | 桌面端登录网页版注册的账号 | 仪表盘待办 1、任务管理页显示「浏览器端创建的待办」 |

### 10.7 已知限制

- 自签证书下浏览器/手机首次访问会有安全警告，需手动点「继续访问」。
- 离线期间的改动只在本机缓存中，需要在下次联网启动时才会补传（没有后台定时重试）。
- 冲突按整类数据（如整个 tasks）比较更新时间，粒度较粗；两人同时改不同任务也可能发生整类覆盖。
- 网页版无法打开本机文件夹/程序（浏览器限制），桌面端不受影响。
- 没有找回密码功能，忘记密码需在服务器上处理（见 `server/README.md` 常见问题）。

### 10.8 实际部署记录

| 项 | 值 |
|---|---|
| 访问地址 | `https://150.158.35.28`（自签证书，首次访问需点「高级 → 继续访问」） |
| 代码仓库 | `https://github.com/xiaokai169/personal_workspace`，`main` 分支 |
| 服务器 | 150.158.35.28，Ubuntu 24.04.4，root 用 `~/.ssh/id_rsa` 免密登录 |
| 代码位置 | `/opt/workbench`（git 仓库，`git pull` 即可更新） |
| 运行环境 | Node v20.19.0（`/usr/local/bin`，系统自带的 18 不满足 Fastify 5）；依赖用 npm 装，`package-lock.json` 已入库 |
| 服务 | `workbench.service`，`journalctl -u workbench -f` 看日志 |
| 反向代理 | `/etc/nginx/conf.d/workbench.conf` 监听 **443**（服务器 80/81 已被 snack-expiry、onlyoffice 占用，未改动） |
| 证书 | `/etc/nginx/ssl/workbench.crt` / `.key`，自签 10 年，SAN 为 IP |
| 注册邀请码 | `cd0c4835`（写在 `/opt/workbench/server/.env` 的 `REGISTER_CODE`，可改） |
| 数据目录 | `/opt/workbench/server/data`（备份 `tar czf wb.tar.gz -C /opt/workbench/server data`） |
| 前端与安装包 | `/opt/workbench/dist` 不在 git 里需单独上传；**桌面端安装包发布在 GitHub Release（`v0.1.0`）**，网页按钮直接指向 `releases/download/v0.1.0/...exe`，服务器上的 `downloads/` 已不再使用 |

**部署过程中踩到的坑**：

1. 服务器 `apt update` 被 onlyoffice 仓库的 GPG 错误卡住，NodeSource 源装不上 → 改用 nodejs.org 官方二进制包解压到 `/usr/local`。
2. 服务器访问 github.com 时通时不通（首次超时，复测 200）→ 第一次用 `git archive` + scp 传代码，通了之后又把目录改造成 git 仓库。
3. 腾讯云安全组只放行了 22 和 80，443 需要手动加规则（加完才通）。
4. **WebView2 拒绝自签证书**，桌面端连 `https://IP` 直接报「连不上服务器」→ 在 `tauri.conf.json` 的窗口配置加 `additionalBrowserArgs: "... --ignore-certificate-errors"` 后正常，代价是该桌面端会忽略所有证书错误（个人自用场景可接受）。
