# Ciel installer art

这些位图给 Windows NSIS（Tauri 的 MUI2 模板）做品牌外观，由 `make_art.py` 生成，BMP 入仓。

| 文件 | 尺寸 | 用途 |
| --- | --- | --- |
| `header.bmp` | 300×114 | 内页与卸载程序的页眉图（右侧） |
| `sidebar.bmp` | 328×628 | 欢迎页 / 完成页左侧的竖幅：Logo、Ciel 字标、四轨音符与长条 |

配色（与 `../hooks.nsh`、`../lang/*.nsh` 保持同步）：

- 欢迎页与完成页/页眉底 `#141927`（MUI 的 `MUI_BGCOLOR` 必须与 `header.bmp` 的底色一致，才能无缝）
- 欢迎页与完成页文字 `#F2F5FB`（`MUI_TEXTCOLOR`），页眉字标 `#F2F5FB`
- 强调色 `#7C93E8`，浅强调 `#9DB0F0`；侧栏是深色 `#141927 → #0C0D12` 渐变配 `#EEF3FF` 文字

图标直接取自 `src-tauri/icons/icon.png`（圆形 C 标），不另画。

重新生成（需要 Pillow + numpy，字体使用 Windows 自带的 Segoe UI）：

```bash
python src-tauri/installer/art/make_art.py
```

仅修改位图或文案且已有同版本 MSVC 程序时，运行 `npm run bundle:installer`。升级版本后运行 `npm run build:installer`。详见[构建指南](../../../docs/BUILD.md)。

目录页和底栏采用深色底，浏览与导航按钮保留原生样式。打包脚本在 Tauri 生成的 x64 脚本中插入 `directory.nsh` 及安装和卸载进度页样式，再运行 NSIS，目录页布局按可用高度缩放。保留 Tauri 内置语言包，额外文案在 hooks.nsh 的 NSIS_HOOK_PREFINISHPAGE 中加载，避免覆盖升级和卸载提示。
