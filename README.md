# Between · 字里行间

Between（字里行间）是一款**本地优先（Local-First）**的英语电子书精读与复习应用，提供 **Android 原生客户端（Kotlin + Jetpack Compose + WebView）** 以及同源的**浏览器端核心阅读模块**。

---

## 核心功能

- **多格式电子书阅读**
  - 支持导入本地 `EPUB`、`TXT`、`FB2`、`HTML`、`Markdown`，以及无 DRM 的 `MOBI` / `AZW3` / `AZW`（基于 `foliate-js` 提取文本）。
  - 支持滚动阅读与横向分页、沉浸模式、主题（纸张 / 夜间等）与字体字号行距自定义，自动保存并恢复阅读进度与书签。
- **离线词典 + 可选 AI 语境辅助**
  - 内置离线简明英汉词典与词形变化表，点击单词即可秒查释义与音标，并支持直接加入单词/义项收藏。
  - 接入兼容 OpenAI `Chat Completions` 协议的 HTTPS 接口后，支持语境查词、搭配高亮、划线/长句翻译、句子主干拆解、AI 追问、整章双语、整章精读与章节学习报告。
- **分级辅助与 FSRS-5 复习**
  - 支持按 `A1`–`C2` 目标词汇等级自动在章节中标注难词中文注释（`<ruby>`），并支持导入自定义 CEFR/词级表。
  - 内置基于 FSRS-5 的闪卡复习、语境填空（Cloze）与多场景例句辅助理解，并在收藏界面直接查词与巩固。
- **英语听读与学习统计**
  - 基于 Android 系统 TTS 与前台 `ListeningService` 通知栏/锁屏控制，支持语速调整、逐句跟随、AB 复读与自然音色筛选。
  - 统计每日阅读时长、阅读单词数、**阅读速度（词/min）**、新学/复习量、连续学习天数与本周阅读趋势。
- **本地存储与数据迁移**
  - 所有书籍、进度、标注、收藏、复习记录与统计均保存在本地（IndexedDB 与应用私有存储），支持标准 ZIP 全量备份、SHA-256 校验与恢复前检查点回滚。

---

## 环境要求与运行方式

### 1. Android 构建与检查

- **依赖环境**：JDK 17+、Android SDK Platform 35（Build Tools 35.0.0）、Gradle 8.9+（`minSdk = 26`，`targetSdk = 35`）。
- 在仓库根目录执行（Windows PowerShell）：
  ```powershell
  powershell -ExecutionPolicy Bypass -File tools/build-android.ps1
  ```
- 或直接使用 Gradle 执行单元测试、Android Lint 与构建：
  ```powershell
  gradle --no-daemon :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  ```
  > 提示：若在 Windows 中文用户名路径下遇到 Gradle Test Executor classpath 问题，可将 `GRADLE_USER_HOME` 指向纯 ASCII 路径后再运行。

### 2. 浏览器核心体验与自动化测试

- 启动本地静态预览服务器（`http://localhost:8765/`）：
  ```powershell
  python tools/preview.py
  ```
- 运行领域逻辑单测（Node.js）：
  ```powershell
  node tests/domain_test.mjs
  node tests/m45_domain_test.mjs
  node tests/m67_domain_test.mjs
  node tests/m12_m13_domain_test.mjs
  node tests/m14_m15_domain_test.mjs
  node tests/m16_domain_test.mjs
  ```
- 运行完整 Web 回归套件（需配置本机 Python / Playwright 与 Chromium 路径）：
  ```powershell
  python tools/test_all.py
  ```

---

## 目录结构

```text
.
├── .github/workflows/          # Android 构建、单测与 Lint CI 配置
├── app/
│   ├── build.gradle.kts        # Android 应用模块配置
│   └── src/
│       ├── main/assets/www/    # 阅读器前端核心模块与离线词表资源
│       ├── main/java/          # Compose + WebView 宿主、密钥库、TTS 与备份桥接
│       └── test/               # JVM 单元测试（NativeValidationTest）
├── fixtures/                   # 自动化测试用的多格式示例文本
├── licenses/                   # 词表来源与开源授权说明
├── tests/                      # Node 领域测试与 Python 浏览器回归脚本
├── tools/                      # 本地预览、构建与回归运行脚本
├── build.gradle.kts
├── gradle.properties
└── settings.gradle.kts
```

---

## 开源许可与第三方致谢

- 离线词典与词形表摘自 [ECDICT](https://github.com/skywind3000/ECDICT)（MIT License，见 [ECDICT-LICENSE.txt](app/src/main/assets/www/ECDICT-LICENSE.txt)）。
- MOBI / KF8 解析使用了 [foliate-js](https://github.com/johnfactotum/foliate-js)（MIT License，见 [LICENSE](app/src/main/assets/www/vendor/foliate-js/LICENSE)）。
- 词汇分级数据基于 [CEFR-J Wordlist 1.5](http://www.cefr-j.org/) 与 [Octanove Vocabulary Profile C1/C2 v1.0](https://github.com/openlanguageprofiles/olp-en-cefrj)（CC BY-SA 4.0，详参 [licenses/VOCABULARY.md](licenses/VOCABULARY.md)）。
