# Ciel Windows x64 构建

本地和 GitHub Actions 共用 `scripts/msvc.cmd`。Windows 桌面版只支持 MSVC x64。Web 预览不需要 Visual Studio。

## 环境

| 组件 | 基线 | 来源 |
| --- | --- | --- |
| Node.js | 24.18.0 | `.node-version` |
| npm | 12.0.2 | `package.json` 的 `packageManager` |
| Rust | 1.100.0，x86_64-pc-windows-msvc | `rust-toolchain.toml` |
| C++ | Visual Studio 2022 Build Tools 或 VS 2022，MSVC v143 x64/x86 | VS Installer |
| Windows SDK | 建议 Windows 11 SDK 10.0.26100 | VS Installer |

Rustup 在项目目录自动选择工具链，保留系统默认值。其他项目可使用更新版本。桌面构建检查 Node、npm 和 Rust 的精确版本。MSVC 与 SDK 选取 VS 2022 实例提供的版本，构建日志会输出实际版本。不同机器的补丁、系统库和签名环境可能不同，不保证二进制逐字节一致。

## 首次准备

1. 安装 Node 和 rustup。用 Visual Studio Installer 安装上表中的 C++ 工具与 SDK。运行应用还需要 WebView2 Runtime。
2. 在 Ciel 根目录执行以下命令。已有对应 npm 版本时跳过第一行。全局 npm 的更改仅影响当前 Node 安装，建议使用独立 Node 环境。
3. 首次构建需要联网下载依赖和 NSIS。命令在 Windows PowerShell 或 cmd 中运行。

```powershell
npm install --global npm@12.0.2
rustup show active-toolchain
rustc -vV
npm ci --no-audit --no-fund
```

## 构建入口

| 命令 | 用途 |
| --- | --- |
| `npm run dev:desktop` | 启动桌面开发版 |
| `npm run build:desktop` | 编译前端和 Rust，输出 `src-tauri/target/release/ciel.exe` |
| `npm run build:installer` | 先执行 `npm run build:desktop`，再生成 `src-tauri/target/installer/release/bundle/nsis/*-setup.exe` |
| `npm run bundle:installer` | 只重打安装包，适用于只修改了安装向导且已有当前版本的 MSVC 程序 |

本机可选的 `build.cmd` 负责请求关闭当前项目的旧程序、输出日志和计时，实际调用 `npm run build:desktop`。运行其他构建命令前请保存并关闭占用目标路径的程序。不要直接调用打包脚本绕过工具链检查。

当前 webview2-com-sys 在 MSVC 下静态链接 WebView2 Loader。构建和打包前后通过 dumpbin 检查应用直接依赖，拒绝仍依赖 WebView2Loader.dll 或 MinGW 运行库的旧 exe。旧目录中残留的 DLL 不会装进安装包。Loader 与系统提供的 WebView2 Runtime 是两个组件。

## 升版与发布

在项目根目录执行 `npm version --no-git-tag-version <版本号>`，再运行 `node scripts/sync-version.mjs --check`。升版不会更新已有二进制文件。需要新安装包时必须完整构建。


- CI 在 windows-2022 上读取版本文件，执行 npm ci 和 npm run build:installer，仅上传 Ciel-Setup.exe。
- 发布流程签出指定标签。重跑旧标签不会带入 main 上的新修复。发布前检查标签对应的提交和 package.json 版本。

## 排错

- 如果检测到 GNU，检查 rustup 的目录覆盖和 PATH 中的 rustc。Git 自带的 link.exe 不能用来链接 Windows 程序。
- 如果找不到链接器或 kernel32.lib，检查 VS Installer 中 MSVC x64/x86 和 Windows SDK 是否都已装好，重新打开终端。
- 升级工具链时同步更新上表和对应版本文件，按需刷新锁文件，再分别验证桌面构建与安装包。不要用复制其他项目 DLL 的方式修复失败。
