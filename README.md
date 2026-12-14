# dsh-approval-radar

一键抵达「正在等你审批」或「刚跑完」的 DeepSeek Harness 会话。

> 页面内的待办雷达：不依赖系统通知权限，窗口有焦点时照样工作，落地即把键盘焦点放到审批卡片上 —— Enter 通过，Esc 拒绝。

## 它解决什么问题

同时开着好几个 session（好几个浏览器 tab）时，某个 session 需要访问 project 外的路径、或者要你确认计划、或者要你回答问题 —— 它只会在**它自己那个 tab** 里弹审批卡片。你得挨个 tab 点过去看，才知道谁在等你。

还有第二种情况：某个 session 跑完了，侧栏给它标了个绿点，可你正在别的 tab 里干活，看不见。

DeepSeek Harness 其实已经把两件事都投影到了浏览器：`sessionStatus` 表里，每个 session 都带 `pendingInteraction`（谁在等你）和 `completionUnread`（谁在你不在时跑完了）。这张表在 0.2.x 由 `@deepseek-ai/dsh-client-ui-session` 发布，0.3 起搬到 `@deepseek-ai/dsh-client-ui-session-status`；插件直接读 `uiSession.sessionStatus` 服务，两边都认。只是除了侧栏那个小圆点，没有任何地方消费它们。这个插件就消费它们。

和系统通知类插件的区别：本插件全程在页面里，不需要通知权限，也不依赖窗口是否在后台 —— 你正盯着这个窗口、只是在别的 tab 里时，它照样把待办摆在你眼前。系统通知在窗口处于前台时通常不会弹出，而「切 tab 找人」恰好就发生在这时候。

## 装上之后你会得到

1. **右侧浮标**：只要有会话在等你、或刚跑完，窗口右侧中部就出现一颗胶囊形徽标。点一下展开列表，每条显示会话标题、类型、工作目录。**点任意一条，直接跳进那个会话**；如果它是待审批，键盘焦点会落到审批卡片上 —— 落地后直接按 Enter 通过、Esc 拒绝，不用再点一下卡片。
2. **浏览器 tab 标题带 `⚠N` / `✓N`**：`⚠2 修复登录 bug — DeepSeek Harness`。切 tab 之前就知道哪个 tab 要你处理。
3. **快捷键**：`⌘⇧J`（Windows 是 `Ctrl+Shift+J`）跳到下一个**等你处理**的会话（跳过你正在看的那个）。可在 设置 → 快捷键 里改。Linux 浏览器上没有默认值（原因见下文「换快捷键」），浮标本身仍然可用。

### 两个计数是分开的

| 状态 | 胶囊 | tab 标题 | 面板分组 |
| --- | --- | --- | --- |
| 只有待办 | `1 个会话在等你`（琥珀色，脉动圆点） | `⚠1 …` | 等待你处理 |
| 只有刚跑完 | `2 个会话已完成`（绿色，静止圆点） | `✓2 …` | 已完成 |
| 两者都有 | `⚠1 · ✓2` | `⚠1 ✓2 …` | 两组都在，待办在上 |

**为什么不合成一个数**：待审批会把 agent 卡住，直到你回答；跑完了什么都不卡。合成一个数会让你分不清「现在必须去」和「回头看看」。面板里两组用不同颜色的圆点区分，快捷键只跳待办那一组。

浮标和 tab 标题的计数口径一致：都只算「当前 tab 没在看的」会话。你正在看的那个会话，卡片本来就在眼前，不必再提示；两处口径一致，才不会出现标题写着 `⚠1` 而浮标不显示的情况。

## 安装

```bash
dsh plugin --profile web add dsh-approval-radar
```

`dsh plugin add` 会自动把包名追加进 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles` 并跑 pnpm。装完重启 `dsh web`（或刷新页面）即可生效 —— 服务已经在跑时不必重启，刷新页面就够（约一两秒后启动图里才会带上新插件）。

从源码装（改代码时用这个，改完刷新页面即热重载）：

```bash
git clone https://github.com/LiuQhahah/dsh-approval-radar.git
dsh plugin --profile web add link:"$(git rev-parse --show-toplevel)"
```

第二条命令要在 **clone 出来的仓库目录里**执行（`git rev-parse --show-toplevel` 会自己找到仓库根目录，所以在仓库的任意子目录里也行）。如果你习惯先 `cd` 到上一层再执行，把 `"$(git rev-parse --show-toplevel)"` 换成 `"$PWD/dsh-approval-radar"`。

### 手动安装（等价）

1. 把包加进 web profile 的依赖里：
   ```jsonc
   // ~/.dsh/profiles/web/package.json
   {
     "dependencies": { "dsh-approval-radar": "^0.2.0" },
     "dsh": { "profile": { "bundles": [ /* … */, "dsh-approval-radar" ] } }
   }
   ```
2. 在 `~/.dsh/profiles/web` 下 `pnpm install`。
3. 重启 `dsh web`。

### 卸载

```bash
dsh plugin --profile web remove dsh-approval-radar
```

## 要求

- DeepSeek Harness `>= 0.2.2-rc.5 < 0.4.0-0`（`package.json` 的 `engines.dsh` 声明，装到范围外的版本会被直接拒绝，而不是静默出错）。0.2.x 与 0.3.x 都按各自的接口适配过：0.3 把状态表从 `ui-session` 挪到了 `dsh-client-ui-session-status`，插件改为直接读 `uiSession.sessionStatus` 服务，不再依赖由哪个包发布 root hook。**0.3 的适配来自包源码比对，没有在真实 0.3 实例上实测**。上界写成 `< 0.4.0-0` 而不是 `< 0.4.0`，是因为 DSH 用 `includePrerelease` 校验范围，`< 0.4.0` 会放进 `0.4.0-rc.1`。
- Node.js `>= 20`（`engines.node` 声明）。
- `pnpm` 在 `PATH` 上：`dsh plugin` 只是把参数转发给 pnpm，没装会报 `spawn pnpm ENOENT`（exit 127）。手动安装那一步的 `pnpm install` 也需要它。
- Web GUI（`dsh web` 或桌面版）。桌面版共用同一套前端，浮标与快捷键应当同样可用，但**未在桌面版实测**；系统通知不是本插件的路径。
- 不需要额外权限、不需要网络请求、不写任何文件。

## 换位置 / 换快捷键

- 位置：`client.js` 顶部 CSS 里的 `.approval-radar { top: 50%; right: 14px; }`。右下角已被 pet / whale 挂件占用，顶部是会话标题栏，底部是输入框，右侧中部是唯一常年空着的一条带。面板是 `position: absolute` 向上展开的，所以点开时胶囊本身不会移动。
- 快捷键：`client.js` 里 `SHORTCUT_ID` 对应的 `defaults`。注意 **不要给 `web:linux` 加条目**：`isWebBindingAllowed`（`dsh-client-shortcuts/src/binding.ts:96-112`）在 Linux Web 上只认 `Slash+primary`、`Comma+primary+shift`、`Period+primary+shift` 三种硬编码组合，而 `register`（`src/client/registry.ts:92`）遇到不合法 profile 会**抛异常** —— 那会让整条注册在所有平台上一起失效，不只是 Linux。官方 `settings.open` 同样没有 `web:linux` 条目。也可以装好后在设置里改。

## 实现要点

- 只读 `sessionStatus`，不改任何审批状态；审批的裁决仍然只能通过该会话的审批卡片（`PendingApproval.answer()`）完成 —— 插件只负责把你送过去。
- 宿主半侧（`index.js`）是空的：所有数据都已在浏览器里，不需要 Host 路由，不需要额外 IPC。
- 徽标挂在 `shell.overlay`（frame 级浮层，本身 click-through，条目各自 opt-in 指针事件），不与侧栏 / 右栏 / 底部栏抢座位。
- 「跑完了」不是审批的一种：它是 `completionUnread`，由 `UiSession.observeRunning` 在会话从 running 变为不 running 时置位，会话重新开始运行、或成为主视图时清除。两者天然互斥 —— 卡在审批上的会话仍在回合内，`running` 依然是 `true`，所以永远不会同时出现。
- 子代理（subagent）的完成不计入：委托出去的 child 是你派出去的活，跑完不需要人处理；宿主把它的 `approvalPolicy` 钉死为 `never`（`dsh-subagent/child-agent.d.ts`），所以它不会卡在审批上。判定只看列表行的 `origin === 'subagent'` —— **不能用 `parentId`**：宿主文档明确说普通 fork 也可能保留这个字段，按它过滤会把 fork 会话的完成一起吞掉。只过滤「已完成」这一组；万一别的待处理交互落到子会话上，它仍然会显示，`openSession` 接受 subagent 目标，点进去能处理。
- `document.title` 的处理：`dsh-client-ui-layout` 的 `DocumentTitle` 会在会话切换时重写整个标题，所以本插件把 `⚠N ✓M ` 前缀贴回剥离后的基名上。观察范围只限 `<title>` 元素本身（另有一个 `<head>` childList observer 负责在标题元素被整个替换时重挂），不监听 `<head>` 的子树内容 —— 否则样式表、`<meta>`、preload 的任何变动都会白跑一遍。自己写的那次按值识别，不触发回环。
- 纯 JS、免构建：`client.js` 直接是浏览器侧 bundle（`window.__ModuleLoader__.load`），改完文件刷新页面即生效。
- 快捷键是浮标的附加层，不是独立能力：`resolve()` 读的是浮标组件渲染时发布的行集合（`waitingSnapshot`），首帧之前为 `null`，此时快捷键直接放行。正常组合下浮标必然挂载，所以实际感知不到；但如果你把 `shell.overlay` 座位拿掉，快捷键会静默失效而不是另找数据源。

## 开发

```bash
npm test
```

clone 下来后跑一次 `git config core.hooksPath .githooks`，之后每次 commit 前会自动跑 `npm test`（`.githooks/pre-commit`，零依赖，不需要 install）。这条配置是本地的，不会被提交。

三个测试都在 Node 里跑，不需要 dsh 安装，也不需要浏览器。`test/` 会随 npm 包一起发布，所以从 npm 装下来的副本里跑 `npm test` 同样能过（不需要 `npm install` 装任何依赖）：

- `test/registrations.mjs` — 用 `node:vm` 加载 `client.js`，断言模块 id、导出、注入的服务、注册的 effect、双语字典、`shell.overlay` 座位以及它注入的状态表（0.2 的字段路径与 0.3 的子服务路径各一次）、快捷键的五个 profile 与绑定、`resolve()` 的跳转目标（并确认已完成的会话不是跳转目标），以及原型链污染（`kind: 'toString'`）被忽略。
- `test/render.mjs` — 用线性 hook 顺序的 React 桩渲染组件，断言胶囊文案的三种形态（只待办 / 只完成 / 两者都有）、无内容时不渲染、面板分组与行序（待办 approval → plan-review → question，完成组在其下）与每行内容，以及子代理的两种判据各自被过滤、子代理的待处理交互不被过滤、缺状态表时降级为不渲染。
- `test/engines.mjs` — 断言 `engines.dsh` 的上界写成 `<X.Y.Z-0`。DSH 用 `includePrerelease` 校验范围，裸的 `< 0.4.0` 会放进 `0.4.0-rc.1`；这条把「上界必须带 `-0`」锁成检查，避免下次又写回去。

## 已验证

在真实 `dsh web` 实例上用 headless Chrome + CDP 走过一遍（1440×900 视口）。三种状态都是**真跑出来的**，不是构造的 DOM：

| 状态 | 触发方式 | 实测结果 |
| --- | --- | --- |
| 只有待办 | 一个会话要写工作区外的路径 | 标题 `⚠1 …`，胶囊 `1 session needs you`，`approval-radar-pill` + 琥珀色脉动圆点 |
| 只有完成 | 在 A 会话里看，B 会话跑完一轮 | 标题 `✓1 Radar-one exact reply — …`，胶囊 `1 session finished`，类名带 `approval-radar-pill-done` / `approval-radar-dot-done`，绿色静止圆点 |
| 两者都有 | 一个卡在审批，另一个同时跑完 | 标题 `⚠1 ✓1 …`，胶囊 `⚠1 · ✓1`，面板两组 `Waiting for you` / `Finished`，待办在上 |

其它实测点：

- 插件进入浏览器启动图（`/plugins/??…dsh-approval-radar/client.js…&rev=…` 200），样式表注入成功，`donePillRule: true`；
- 面板几何：胶囊 `{x:1259, y:363, w:167, h:32}`，面板 `{x:1032, y:262, w:394, h:93}` 向上展开 —— 展开时胶囊不动，面板不压输入框（输入框 `y:637`）；
- `⌘⇧J` 在「一个待办 + 一个完成」时跳到了**待办**那个会话，`document.activeElement` 落在审批卡片内部（`focusInsideCard: true`），已完成的那个没有被跳；
- 全程 `exceptions: []`、`consoleErrors: []`。

「只有完成」那条要注意触发条件：**必须在同一个标签页里看着 A、让 B 跑完**。跑完的那一刻这个标签页才算「见过」B 结束 —— 如果 B 跑完时你正看着 B，宿主不会给它标绿，雷达也不会（这正是宿主对「已读」的定义，见下方已知边界）。

## 已知边界

- `sessionStatus` 是**本页自己**从 waterfall 收到的请求投影出来的，所以徽标反映的是这个 tab 已经收到的审批请求。计数是「本 tab 没在看的那些」—— 两个 tab 各自显示的会话不同，数字就**可以不同**，而且这是对的：那个数字就是本 tab 真正能一键跳过去的会话数。
- 如果某个会话的审批请求是在这个 tab 还没连接时发出的，这个 tab 的 `sessionStatus` 里就没有它 —— 需要刷新。这是 `ui-session` 的既定行为，不是本插件能改的。
- 「已完成」同理，而且更严格：`completionUnread` 只在**本 tab 亲眼看到**会话从运行中停下来时才置位。会话在你打开这个 tab 之前就已经跑完了，这个 tab 不会给它标绿 —— 需要刷新页面才会补上侧栏那份状态，而本插件读的正是侧栏同源的 `sessionStatus`。这是宿主的语义，不是本插件能改的。
- 自动聚焦是尽力而为：卡片在跳转后一两帧才挂载，插件用 `requestAnimationFrame` 轮询到 1500ms 为止；如果那之前用户已经在某个输入框里打字，就不抢焦点。

## License

MIT
