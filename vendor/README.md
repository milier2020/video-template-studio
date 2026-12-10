# vendor/ 第三方库（本地引入，离线可用）

为方便模板开发者与 AI Agent 直接使用成熟的动画 / 3D 能力，本目录本地打包了两个库，
仓库下载后不依赖 CDN、断网也能用。用法与导出兼容注意事项见
[docs/TEMPLATE_GUIDE.md](../docs/TEMPLATE_GUIDE.md) 的「动画与 3D 库」一节。

| 库 | 版本 | 文件 | 引入方式 | 许可证 |
| --- | --- | --- | --- | --- |
| GSAP | 3.15.1 | `gsap/gsap.min.js`（仅核心，插件未打包） | `index.html` 已用 `<script>` 全局引入，模板里直接用 `window.gsap` | GreenSock 专有标准许可证（免费含商用、非 OSI 开源），见 `gsap/LICENSE.md` |
| mp4-muxer | 5.2.2 | `mp4-muxer/mp4-muxer.mjs` | ES module，离线导出 MP4 封装 | MIT，见 `mp4-muxer/LICENSE` |
| webm-muxer | 5.1.4 | `webm-muxer/webm-muxer.mjs` | ES module，离线导出 WebM 封装 | MIT，见 `webm-muxer/LICENSE` |
| Three.js | 0.160.0 | `three/three.module.min.js` | ES module：`import * as THREE from "../../vendor/three/three.module.min.js"`（路径按模板目录层级调整） | MIT，见 `three/LICENSE` |

更新版本时：替换对应文件、同步改本表版本号，并跑 `node tests/vendor.test.mjs` 冒烟验证。
不要改 vendor 里的库文件本身；需要新库时同样本地打包并记录版本与许可证。
