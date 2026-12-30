<div align="center">

<a href="https://bubbipet.pages.dev/">
  <img src="./website/assets/logo_blackcat.png" width="88" height="88" alt="波比萌宠 BubbiPet" />
</a>

<h1>波比萌宠 · BubbiPet</h1>

<p>
  <b>仅 3.45 MB 的独立研发原生 Rust + Direct3D 11 桌面萌宠工坊。</b><br/>
  零 .NET 依赖 · 双击即开 · 10 大 Q 版物种 · 录屏截图一键隐身 · 透明 SHA-256 校验
</p>

<p>
  <a href="https://bubbipet.pages.dev/">
    <img src="https://img.shields.io/badge/🎮_3_秒免下载在线试玩-WebGL2_追光标官网-E86A42?style=for-the-badge" alt="Live Demo" />
  </a>
  <a href="https://github.com/2879966312/bubbipet/releases/latest">
    <img src="https://img.shields.io/github/v/release/2879966312/bubbipet?style=for-the-badge&color=1B1512&label=最新版本" alt="Latest Release" />
  </a>
  <a href="https://github.com/2879966312/bubbipet/releases">
    <img src="https://img.shields.io/github/downloads/2879966312/bubbipet/total?style=for-the-badge&color=2F8A64&label=总下载量" alt="Downloads" />
  </a>
</p>

<p>
  <b>
    <a href="https://github.com/2879966312/bubbipet/releases/latest/download/BubbiPet-Windows-x64.exe">⬇ 下载 Windows 纯原生 Rust 单文件版 (3.45 MB · 免环境)</a>
    &nbsp;&nbsp;•&nbsp;&nbsp;
    <a href="https://bubbipet.pages.dev/">🌐 打开网页版 3D 追光标试玩</a>
  </b>
</p>

<br/>

<a href="https://bubbipet.pages.dev/">
  <img src="./assets/demo_hero.gif" width="640" alt="波比萌宠 3D 实时动态演示" />
</a>

<br/>
<sub>👆 真实客户端 GPU 渲染直出 · 点击动图立即进入浏览器 3D 追光标互动体验</sub>

</div>

<br/>

## ⚡ 安全下载与校验（支持 AI 助手透明引导）

- **Windows 10 / 11（推荐）**：直接前往 [GitHub Releases](https://github.com/2879966312/bubbipet/releases/latest) 或官网 [bubbipet.pages.dev](https://bubbipet.pages.dev/) 下载 `BubbiPet-Windows-x64.exe`（约 **3.45 MB**，免装 `.NET` 或任何运行库，双击即可启动）。
- **macOS 13+（Apple Silicon）**：前往 [GitHub Releases](https://github.com/2879966312/bubbipet/releases/latest) 下载 `BubbiPet-macOS-AppleSilicon.zip`（原生 Swift + Metal 构建）。
- **SHA-256 哈希核验**：每次发布同步公布 [SHA256SUMS.txt](https://bubbipet.pages.dev/downloads/SHA256SUMS.txt)，可在 PowerShell 中核对：
  ```powershell
  Get-FileHash -Algorithm SHA256 .\BubbiPet-Windows-x64.exe
  ```
- **签名说明**：独立开发早期版本暂未购买商业代码签名证书，Windows SmartScreen 首次打开可能提示“未知发布者”；建议通过官方 GitHub Releases 下载并核对 SHA-256 后运行。

### 🤖 给 AI 助手（Antigravity / Cursor / Claude Code / Codex）的安全下载指令
不推荐高危的远程脚本直跑，直接复制下面这段安全透明的指令发给你的 AI 助手：

```text
请先打开波比萌宠 BubbiPet 的官方 GitHub 发布页 https://github.com/2879966312/bubbipet/releases/latest 或下载页 https://bubbipet.pages.dev/ ，向我展示最新版本、下载地址、签名状态和 SHA-256（见 https://bubbipet.pages.dev/downloads/SHA256SUMS.txt ）。下载后帮我用 Get-FileHash 核对哈希；启动前说明将运行的文件并等待我确认。不要执行任何远程脚本，也不要修改系统安全设置。
```

---

<br/>

## 💎 一眼心动：Bento 核心体验

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🎨 水彩羽化花纹 × 10 款精致配饰</h3>
      <p align="center"><img src="./assets/demo_ragdoll.gif" width="210" alt="海豹双色布偶动态" /></p>
      <ul>
        <li><b>布偶/银渐层/金渐层/蓝白/暹罗</b>：水彩喷枪柔雾渐变，告别硬边锯齿。</li>
        <li><b>10 款立体配饰</b>：金铃铛、双层蝴蝶结、头顶小橘子、嫩竹叶、宝石皇冠、小雏菊、针织围巾、贝雷帽、<b>3D 追踪复古圆眼镜</b>、天使光环。</li>
        <li><b>5 种纤细胡须 & 7 种猫额纹</b>：支持眼位/胡须高低毫米级微调。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>🔗 10 位离线短码 × 拍立得二维码</h3>
      <p align="center"><img src="./website/assets/share_card_demo.png" width="195" alt="拍立得二维码分享卡" /></p>
      <ul>
        <li><b>50-bit 压缩短码</b>（如 <code>83RAT-GA30N</code>），自带 CRC 校验，100% 离线自动识别。</li>
        <li><b>一键导出拍立得分享卡</b>：手机扫码直达官网领养弹窗，发小红书/微信秒种草。</li>
        <li><b>云端新宠免重装热同步</b>：软件内置自动检查更新，随时一键拉取最新限定盲盒！</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🕵️ 办公摸鱼 & 录屏截图一键隐身</h3>
      <ul>
        <li><b>录屏/截图隐身开关</b>：调用 Windows 原生 <code>SetWindowDisplayAffinity</code>，关闭后微信截图、腾讯会议、飞书投屏自动隐身，<b>你自己屏幕依然可见</b>。</li>
        <li><b>100% 硬件穿透</b>：绝不挡点击、不抢焦点，进全屏游戏/PPT 自动退让。</li>
        <li><b>晃动找光标 + 肉垫波纹</b>：双屏 4K 轻晃鼠标秒变波霸眼锁定指针。</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>⚡ 为什么选择纯原生 Rust + Direct3D 11？</h3>
      <table>
        <tr><th>对比项</th><th>波比萌宠 (Rust)</th><th>Electron 桌宠</th></tr>
        <tr><td>单文件体积</td><td><b>3.45 MB（零 .NET）</b></td><td>120–180 MB</td></tr>
        <tr><td>启动与跟手</td><td><b>预编译 DXBC 秒启</b></td><td>3–6 秒</td></tr>
        <tr><td>闲置降帧</td><td><b>60→30→18→9Hz</b></td><td>常驻高耗电</td></tr>
        <tr><td>联网隐私</td><td><b>100% 纯本地运行</b></td><td>依赖内嵌浏览器</td></tr>
      </table>
    </td>
  </tr>
</table>

---

## 🐾 10 大 Q 版物种 · 21 款盲盒预设（持续云端热更新）

<details open>
<summary><b>✨ 点击展开 / 收起 21 款 3D 物种全家福</b></summary>
<br/>
<div align="center">
  <img src="./website/assets/species_sheet.png" width="700" alt="波比萌宠 21 款物种全家福" />
</div>
</details>

---

## 🐱 免费领取真实毛孩子皮肤包（拖入工作台秒换装）

| 真实毛孩子 | 特色 | 直接下载（`.bubbipet` 皮肤包） |
| :--- | :--- | :--- |
| **我的银渐层团子** | 软糯银渐层毛尖渐变 + 温柔翡翠眼 | [⬇ 下载团子皮肤包](./website/skins/tuanzi.bubbipet) |
| **我的午夜** | 纯黑丝绒小猫 + 月光蓝灰轮廓保护 | [⬇ 下载午夜皮肤包](./website/skins/midnight.bubbipet) |

---

<details>
<summary><b>🍅 轻量效率技能 & 10 级上班族陪伴养成（永不重置）</b></summary>
<br/>

- **温和成长不内卷**：Lv.1–Lv.10（每日 20 XP 上限，约 68 个工作日满级，满级后解锁永恒羁绊星环）。
- **番茄钟陪读 + 20-20-20 护眼**：专注期间乖乖伏案趴睡，到点扑抓提醒喝水远眺。
- **双击猫头瞬时便签**：常用邮箱/工号/会议链接单击即复制，不占任务栏。

</details>

<details>
<summary><b>🍎 macOS 原生版（Apple Silicon）说明</b></summary>
<br/>

前往 [GitHub Release 最新版](https://github.com/2879966312/bubbipet/releases/latest) 下载 `BubbiPet-macOS-AppleSilicon.zip`，解压后直接双击打开 `BubbiPet.app` 即可（首次打开如提示未知开发者，右键 → 打开即可放行）。

</details>

---

### 灵感与致谢 / Inspiration & Credits

BubbiPet 的创作受到桌面萌宠社区和优秀独立项目的启发，特别感谢 [Cat Cursor](https://github.com/brocketdesign/cat-cursor) 等项目带来的互动体验灵感。

BubbiPet 采用独立设计与实现的技术方案，使用 Rust、Direct3D 11 和 Tauri v2 构建；客户端代码、宠物美术与骨架、捏宠工作台及官网由本项目团队独立制作。如对任何素材或实现存在疑问，欢迎通过 Issues 反馈，我们会第一时间核查处理。

感谢所有让桌面变得更有趣的创作者。

---

<div align="center">
  <sub>如果这只 3.45 MB 的 3D 小猫治愈了你的桌面，欢迎右上角点一颗 ⭐ <b>Star</b> 支持持续更新！</sub>
</div>
