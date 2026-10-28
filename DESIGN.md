# DESIGN.md — chat-room 视觉规范

> 本文件是本项目视觉语言的唯一事实源。写任何 UI 前先读这里；改了视觉语言必须同步更新本文件。

## 1. 主题与基调

**Swiss Modernism 2.0 + Trust Blue**

- 专业、克制、清晰。不做拟物，不做玻璃拟态堆叠。
- 层级靠**颜色深浅**与**留白**建立，不靠字号打架、不靠阴影堆砌。
- 单一强调色纪律：一个主色贯穿全局，其余一律灰阶。

## 2. 色板（`src/styles/variables.scss`）

### 主色
| 变量 | 值 | 用途 |
|---|---|---|
| `$primary-color` | `#2563EB` | 主操作、链接、选中态 |
| `$primary-hover` | `#1E40AF` | 主操作悬停 |
| `$primary-light` | `#3B82F6` | 渐变、次级强调 |

### 功能色
| 变量 | 值 | 用途 |
|---|---|---|
| `$success-color` | `#10B981` | 成功、接听、在线 |
| `$warning-color` | `#F59E0B` | 警告 |
| `$danger-color` | `#EF4444` | 删除、挂断、拒接 |
| `$info-color` | `#6366F1` | 信息提示 |
| `$pink-color` | `#EC4899` | 私密房间专用 |

### 灰阶（浅色）
`$text-primary #0F172A` → `$text-regular #1E293B` → `$text-secondary #475569` → `$text-tertiary #64748B` → `$text-placeholder #94A3B8`

### 灰阶（深色）
`$text-primary-dark #F8FAFC` → `$text-regular-dark #E2E8F0` → `$text-secondary-dark #CBD5E1` → `$text-tertiary-dark #94A3B8` → `$text-placeholder-dark #64748B`

### 背景与边框
| 用途 | 浅色 | 深色 |
|---|---|---|
| 页面底色 | `$bg-color #FAFBFC` | `$bg-color-dark #0F172A` |
| 次级底 | `$bg-color-page #F1F3F5` | `$bg-color-page-dark #1E293B` |
| 卡片/弹层 | `$bg-color-elevated #FFFFFF` | `$bg-color-elevated-dark #1E293B` |
| 描边 | `$border-base #E2E8F0` | `$border-base-dark #334155` |

## 3. 字体

- 标题：`$font-family-heading`（Lexend）
- 正文：`$font-family-body`（Source Sans 3）
- 数字一律 `font-variant-numeric: tabular-nums`，计时、计数、时长必须对齐

### 字号阶梯（不新增档位）
| 变量 | 值 | 用途 |
|---|---|---|
| `$font-size-xs` | 12px | 标签、辅助说明、按钮文案 |
| `$font-size-sm` | 14px | 次级正文、状态 |
| `$font-size-base` | 15px | 正文 |
| `$font-size-lg` | 16px | 卡片标题 |
| `$font-size-xl` | 18px | 区块标题 |
| `$font-size-2xl` | 24px | 头像字符、大数字 |
| `$font-size-3xl` | 32px | 页面标题 |

### 字重
`400` 常规 / `500` 中强调 / `600` 标题 / `700` 仅用于极少数场景（避免滥用）

## 4. 间距（4px 网格）

`$spacing-xs 4px` / `$spacing-sm 8px` / `$spacing-md 16px` / `$spacing-lg 24px` / `$spacing-xl 32px` / `$spacing-2xl 48px` / `$spacing-3xl 64px`

同组元素用 `sm`~`md`，组间用 `lg`~`xl`。

## 5. 圆角

| 变量 | 值 | 用途 |
|---|---|---|
| `$border-radius-sm` | 8px | 小标签、头像 |
| `$border-radius-base` | 12px | 输入框、Toast |
| `$border-radius-lg` | 16px | 卡片 |
| `$border-radius-xl` | 20px | 弹窗 |
| `$border-radius-round` | 9999px | 胶囊、圆形按钮 |

## 6. 阴影与层级

`$box-shadow-sm` 微浮起 / `$box-shadow-base` 卡片 / `$box-shadow-lg` 浮层 / `$box-shadow-xl` 弹窗

z-index 一律引用变量，不写字面量：
`$z-index-modal-backdrop 1040` / `$z-index-modal 1050` / `$z-index-popover 1060` / `$z-index-tooltip 1070`

## 7. 组件形态

### 尺寸 token（新增）
| 变量 | 值 | 用途 |
|---|---|---|
| `$control-height-sm / md / lg` | `32 / 36 / 40px` | 小、中、大控件 |
| `$control-height-touch / xl` | `44 / 48px` | 触控目标、按住说话 |
| `$icon-inline / control / nav / empty` | `16 / 20 / 22 / 24px` | 行内、控件、导航、空态图标 |
| `$avatar-size-md / lg` | `40 / 48px` | 列表头像、空态图标底 |
| `$app-tabbar-height` | `58px` | 移动端底部 Tab |
| `$app-rail-width / -compact` | `76 / 64px` | PC 左侧 Rail |
| `$app-side-width / -compact` | `320 / 280px` | 消息列表列 |
| `$app-content-max` | `640px` | 我的内容宽度 |
| `$list-row-height` | `64px` | 列表行 / 设置行 |
| `$app-switch-width / height` | `44 / 26px` | 开关 |
| `$font-size-2xs` | `10px` | 仅计数徽标 |

组件内禁止再写这些字面量；没有合适档位时先补 token，再使用。

### 按钮
- 圆形图标按钮：`54px` 直径（窄屏 `48px`），内部 SVG 图标 `24px`
- 主操作：`$primary-color` 填充，白字
- 成功/接听：`$success-color`
- 破坏性（挂断/拒接/删除）：`$danger-color`
- 中性操作：`$bg-color-page` 底 + `$border-base` 描边 + `$text-secondary` 图标
- 激活态：`$primary-color` 填充 + 白字

### 弹窗 / 弹层
- 圆角 `$border-radius-xl`，底色 `$bg-color-elevated`，描边 `1px $border-base`
- 遮罩：`rgba(15, 23, 42, 0.55)` + `blur(6px)`
- 内边距 `$spacing-xl` 上 / `$spacing-lg` 下

### Toast
- 圆角 `$border-radius-base`，卡片底色，`$box-shadow-lg`
- 底部距视口 `96px`，水平居中

## 8. 动效

- 过渡一律 `$transition-fast 150ms` / `$transition-base 200ms` / `$transition-slow 300ms`
- 只过渡具体属性（`opacity`、`transform`、`color`、`box-shadow`），**禁止 `transition: all`**
- 循环动效（呼吸圈等）周期 `1.8s` 以上，避免焦躁感

## 9. 深色模式

所有组件必须有 `:global(.dark-mode)` 覆盖块，逐项替换：
- 文字 → `*-dark` 系列
- 背景 → `$bg-color-elevated-dark` / `$bg-color-page-dark`
- 描边 → `$border-base-dark`
- 阴影 → `$box-shadow-lg-dark`

**不允许**在深色模式下仍使用浅色硬编码值。

> 组件 scoped 样式统一写 `.dark-mode .foo`，**不要**写 `:global(.dark-mode) .foo`——当前构建会丢掉 `.foo`，只剩裸 `.dark-mode`，导致深色样式泄漏且不生效。

## 10. 硬规则（会被 review 打回）

1. 颜色、间距、圆角、字号、阴影、z-index **一律引用变量**，禁止字面量
2. 禁止 `transition: all`
3. 禁止在组件里写 `#fff` / `#000`（白色文字用 `#fff` 仅在深色底上允许，其余用变量）
4. 数字显示必须 `tabular-nums`
5. 每个新组件必须同时提供浅色与深色两套样式
6. 移动端断点统一 `480px`，弹窗宽度 `calc(100vw - 48px)`

## 11. App Shell / Tab 导航

一对一聊天 App 的壳层与导航规则：

- **Tab 只有「消息 / 我的」**。成员列表后续放在房间详情里，不单开一级 Tab。
- **≥ 769px**：左侧 Rail（76px；768–1023px 收窄为 64px）+ 内容页。
  - 消息页 = 列表列（320px；平板 280px）+ 聊天区。
  - 我的为整页内容，不再叠聊天区。
- **≤ 768px**：底部 Tab（58px + `safe-area-inset-bottom`）。
  - 消息列表是一级页；进入房间后聊天为二级页，隐藏 Tab，聊天头部显示返回。
  - 输入区自行处理底部安全区；Tab 不悬浮盖住输入框。
- Tab 项最小 44px 触控，图标 22px，标签 11px；激活态使用主色 + 3px 指示条。
- 同一份 `activeTab` 状态跨端共用；页面内不再出现第二套导航（原 Sidebar 已退役）。
- Tab / Rail 参与 flex 布局，不覆盖内容；通话全屏（1050）和 Toast（1070）仍在壳层之上。
- 列表页只允许一个滚动容器；聊天页只允许消息列表滚动，输入区固定。

## 12. 变更记录

- 2026-10-28 初版：从现有 `variables.scss` 与已落地组件（通话弹窗、消息气泡、房间列表）反推建立规范。确立 Swiss Modernism 2.0 + Trust Blue 基调，明确 4px 网格、变量强制、深色双模式、禁止 `transition: all`。
- 2026-10-28 App Shell：新增 Rail / 底部 Tab 的双端导航规则；消息、成员、我的三页结构；原 Sidebar 退役，不再使用假联系人数据。
- 2026-10-28 尺寸 token：补齐控件 / 图标 / 头像 / App 壳 / 列表行 / 开关档位，并统一新导航与聊天控件的尺寸；修复深色模式下返回按钮、Tab/Rail 激活指示等遗漏。
- 2026-10-28 深色修复：全量替换 72 处 `:global(.dark-mode)` 选择器为 `.dark-mode .foo`，修复构建后目标类丢失导致的深色样式失效/泄漏；刷新恢复 Tab 与聊天页状态，不再强行进房间。
- 2026-10-28 导航收敛：撤掉「成员」一级 Tab，只保留「消息 / 我的」；成员列表后续从房间详情进入（当前不做）。
