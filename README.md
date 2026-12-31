# sip-plugin-zlib-opds

把 [heartleo/zlib](https://github.com/heartleo/zlib) 提供的 **OPDS 1.2 目录服务**（`zlib opds`）接入 [Sip（细品）](https://github.com/joeseesun/sip) 书库工作台的声明式目录插件（`sip-plugin/v2.2` · `catalog`）。

> 这个插件只负责「把本地已经跑起来的 zlib OPDS 服务接进 Sip」，本身不带 Z-Library 账号、不包含任何服务端代码。使用前需要在本机或局域网跑好 `zlib opds`（见下方「前置条件」）。

## 功能亮点（v1.1.0）

- **封面书店式总览页**：顶部固定 `总览 / 推荐 / 热门 / 收藏 / 下载历史` 导航条，内置焦点推荐横幅、「为你推荐」「当下热门」横向封面书架（`sip.kv` 缓存 3 分钟）以及带封面缩略图的分类入口。
- **三种视图自由切换**：默认采用「封面墙（书架模式）」，可一键切换为「封面卡片（左封右文）」或「紧凑列表」，并在插件设置中自定义默认视图。
- **封面认证代理兼容**：所有列表、搜索与总览响应均携带 `defaultHeaders`（含 HTTP Basic 认证头），由 Sip 宿主安全代理并剥离敏感头，确保开启 `ZLIB_OPDS_PASSWORD` 时封面也能正常加载。
- **完整 HTML/XML 实体解码**：正确解码 `&#34;`、`&#x27;`、`&nbsp;`、`&mdash;` 等实体，避免标题与简介出现原始转义字符。
- **筛选、排序与语言偏好**：支持按语言与格式快速筛选，按「默认 / 最新出版 / 评分最高」排序，支持在设置里开启「中文优先 / 英语优先」。
- **多格式下载与按需详情**：自动解析同一本书的多个 OPDS 下载链接（EPUB / PDF / MOBI / AZW3），在详情面板切换格式；实现 `catalogDetail`（按需补全与无简介提示）与 `catalogAction`（一键「搜同作者」与「刷新缓存」）。
- **一键「加入书架 / 导入并立即阅读」**：由 Sip 拉取文件并导入本地书架。

## 前置条件

1. 安装并登录 [heartleo/zlib](https://github.com/heartleo/zlib)（`zlib login`，会话保存在 `~/.config/zlib/session.json`）。
2. 启动它的 OPDS 服务，默认监听 `http://127.0.0.1:8080`：

   ```sh
   zlib opds --addr 127.0.0.1:8080
   ```

   想让局域网里的其他设备（手机/另一台电脑上的 Sip）访问，可监听 `0.0.0.0:8080` 并设置
   `ZLIB_OPDS_PASSWORD` 环境变量；此时在插件设置里填好地址、用户名（默认 `zlib`）和该密码。

## 安装

在 Sip 中安装插件（需要 Sip 桌面端已开启社区插件，封面墙与 `catalogDetail` / `catalogAction` 需新版 Sip 桌面端）：

```sh
# 从本地目录安装
sip plugin install ./sip-plugin-zlib-opds

# 或直接从 GitHub 上的 manifest 安装（打完 tag 后可用）
sip plugin install https://raw.githubusercontent.com/zhuoyuan32/sip-plugin-zlib-opds/v1.1.0/manifest.json
```

也可以把仓库目录复制到 `~/Library/Application Support/ai.qiaomu.sip/plugins/zlib-opds/` 后在 Sip 插件页启用。

## 设置项

| key | 默认值 | 说明 |
| --- | --- | --- |
| `serverUrl` | `http://127.0.0.1:8080` | `zlib opds` 的地址 |
| `username` | `zlib` | 开启 Basic 认证时的用户名 |
| `password` | 空 | 服务端 `ZLIB_OPDS_PASSWORD` 的值，按 `secret` 加密保存在本机 |
| `defaultView` | `bookshelf` | 默认浏览视图：`bookshelf`（封面墙）/ `grid`（封面卡片）/ `list`（紧凑列表） |
| `preferredLanguage` | `all` | 偏好语言：`all` / `chinese`（中文优先）/ `english`（英语优先） |
| `showOverviewShelves` | `true` | 总览页是否显示「为你推荐」「当下热门」横向封面书架 |

## 权限声明

| 权限 | 值 | 原因 |
| --- | --- | --- |
| `domains` | `["*"]` | 用户可把 `serverUrl` 指向任意自建/局域网地址，且封面可能托管在不同 CDN 域名 |
| `localNetwork` | `true` | 默认连接 `127.0.0.1` / 局域网内的 OPDS 服务 |
| `fs` | `"none"` | 不读写本地文件 |
| `secrets` | `["password"]` | OPDS Basic 认证密码 |

## 服务和 Sip 的兼容说明

- 插件把 OPDS `atom:entry` 的 `summary`（简介）和 `content`（格式/大小/年份/评分等元数据行）分开解析；提取 `rating`（如 `4.8`）、`stats`（如 `2.3 MB`）、`variants`（多格式）和干净的 `meta` 字段。
- 如果服务端在每条 `entry` 里把 `<dcterms:issued>` 放在 `<updated>` 之前，Sip 内置的「书库搜索」才能拿到正确的出版年份（它按 `issued → updated → published` 顺序取第一个）。
- **可选的 zlib 服务端增强**：仓库里的 [`server/zlib-opds.patch`](server/zlib-opds.patch) 给 heartleo/zlib 补了 OPDS 相关增强（简介、`recommended`/`popular` 并发补全、年份字段顺序）。不打补丁也能正常使用封面书架与筛选排序，未带简介的条目在右侧详情面板会温和提示。

## 开发与校验

```sh
sip plugin validate ./sip-plugin-zlib-opds
sip plugin test ./sip-plugin-zlib-opds --action testConnection --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogList --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"path":"/"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogList --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"path":"/recommended"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogSearch --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"query":"dune"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogDetail --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"id":"http://127.0.0.1:8080/dl/1.epub","item":{"id":"http://127.0.0.1:8080/dl/1.epub","name":"Dune"}}'
sip plugin test ./sip-plugin-zlib-opds --action catalogAction --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"actionId":"clear-cache"}'
sip plugin pack ./sip-plugin-zlib-opds --repo zhuoyuan32/sip-plugin-zlib-opds --tag v1.1.0
```

## 说明

- 新版 Sip 桌面端已支持卡片视图、封面墙（书架）视图、横向精选书架、`catalogDetail` 按需详情以及 `catalogAction` 自定义操作按钮。
- 下载会消耗 Z-Library 账号的每日下载额度（`zlib profile` 可查看），总览页顶部已加入温和提示。

## 免责声明

本项目插件只做 OPDS 客户端协议适配，不提供、不分发任何电子书内容。电子书数据来自你自己运行并按 Z-Library 条款使用的账号；请自行确认使用场景的合法性。

## License

[MIT](LICENSE)
