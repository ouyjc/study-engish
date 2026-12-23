# ARCH.md — 英语学习工具架构说明

纯原生 HTML/CSS/JS，无框架、无打包工具。双击 index.html 可直接运行（无 ES6 import/export，无 CORS 问题）。

## 1. 目录结构

```
study engish/
├── index.html          # 主外壳：左侧主内容容器 #main-content，右侧导航栏 #side-nav（移动端适配）
├── ARCH.md             # 本文件
├── css/
│   ├── base.css        # 通用：CSS 变量（配色/间距/圆角）、字体、重置、通用组件类
│   ├── desktop.css     # 仅 min-width:769px 生效：右侧固定导航 + 宽屏双栏布局
│   └── mobile.css      # 仅 max-width:768px 生效：单列卡片、基础可用样式；预留底部导航栏定制空间
├── js/
│   ├── storage.js      # 数据层：A/B/C 三人数据 + 登录状态（localStorage，预留云数据库接口）
│   ├── app.js          # 外壳：页面注册表、导航高亮、内容区切换渲染
│   ├── home.js         # 子页面：首页进度看板（三张卡片 + 口令登录）
│   ├── words.js        # 词库数据：多本词书（核心基础词 20 / 高频进阶词 15），含音标/例句/同根词
│   └── study.js        # 子页面：背单词（选词配置 → 三步连环答题 → 本轮结算）
└── pages/              # （可选备用目录，第一版 JS 放 js/，保持单一来源）
```

> 说明：子页面 JS 统一放 `js/` 目录（home.js、study.js），避免 js/ 与 pages/ 两处存放造成混乱。

## 2. 全局对象 window.App 接口规范

所有模块挂载到 `window.App`，加载顺序（index.html 中按序 `<script>`）：

```
storage.js → app.js → home.js → words.js → study.js
```

### App.storage（storage.js 提供，数据读写方法全部异步、统一返回 Promise）
```js
App.storage.getUsers()                 // => Promise<{ A: {...}, B: {...}, C: {...} }>
App.storage.getUser(name)              // => Promise<user | null>
App.storage.addLearnedWord(name, word) // => Promise<user>，向 learnedWords 追加（去重）
App.storage.toggleCheckIn(name)        // => Promise<user>，切换今日打卡
App.storage.getLogin()                 // 同步 => 'A' | 'B' | 'C' | null
App.storage.setLogin(name)             // => Promise
App.storage.PASSPHRASES                // { A:'1111', B:'2222', C:'3333' }
App.storage.verifyPass(name, code)     // 同步 => boolean
// 预留：未来换云数据库只需把以上方法改为 async 实现替换此对象，调用方无需改动
```

用户数据结构：`{ name, learnedWords: string[], total, checkedIn }`。已学数量一律取 `learnedWords.length`，不再存纯数字 learned。

### App.words（words.js 提供，纯数据，同步访问）
```js
App.words.books   // [{ id, name, words: [ { word, phonetic, meaning, sentence, sentenceCn,
//                  related: [{ word, phonetic, meaning }] } ] }]
// 新增词书：向 books 追加对象即可，study.js 自动识别；related 可为空数组
```

### App.pages（app.js 维护的页面注册表）
```js
App.pages.register({
  id: 'home',            // 唯一 id，同时是导航 data-page 值
  title: '首页',
  icon: '🏠',            // 导航图标（emoji）
  render: function(container) { ... }  // 渲染到左侧内容区
})
App.pages.go(id)         // 切换页面：更新导航高亮类名 + 调 render
App.pages.current        // 当前页面 id
```

### 子页面约定
- home.js / study.js 通过 `App.pages.register({...})` 自注册。
- 子页面只允许：创建 DOM、切换 CSS 类名、调用 App.storage / App.pages。
- **禁止** element.style 内联样式、固定像素宽度；状态一律用类名（如 `.is-active`、`.is-logged-in`）。
- 交互全部基于点击（click），核心功能不依赖 hover。

## 3. CSS 加载方式（index.html）

```html
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="css/base.css">
<link rel="stylesheet" href="css/desktop.css" media="(min-width: 769px)">
<link rel="stylesheet" href="css/mobile.css"  media="(max-width: 768px)">
```

## 4. 背单词页（study.js）流程说明

- 视图 1 选词配置：切词书 → 勾词（全选未学 / 前 10 个 / 清空，已学词标绿）→ 选每轮词数（5/10/15/20）→ 开始学习。
- 视图 2 答题：队列内每词带阶段 0/1/2。阶段 0 认识→确认过关写入已学，记错了→阶段 1；不认识→阶段 1 插回队列后 2~3 位。阶段 1 四选一对→阶段 2 插回后 2~3 位，错→保持阶段 1 插队尾。阶段 2 想起→写入已学，忘记→退回阶段 1。单词/例句/同根词均可点击用 speechSynthesis（en-US）朗读。
- 视图 3 结算：学习词数、首次通过率、错词列表（带发音），可开始下一轮或返回首页。

## 5. 未来新增子页面步骤

1. 新建 `js/xxx.js`，内容为一个 `App.pages.register({ id, title, icon, render })`。
2. 在 index.html 底部按顺序加一行 `<script src="js/xxx.js"></script>`。
3. 完成。导航栏由注册表自动生成，无需改 app.js / HTML。

## 6. 初始测试数据

- A：learnedWords 预填 12 个占位词（word-01 … word-12）/ 总 100，口令 1111
- B：预填 30 个（word-01 … word-30）/ 总 100，口令 2222
- C：预填 5 个（word-01 … word-05）/ 总 100，口令 3333
- 登录状态存 localStorage key：`engLogin`；用户数据 key：`engUsers`。