# sip-plugin-zlib-opds

把 [heartleo/zlib](https://github.com/heartleo/zlib) 提供的 **OPDS 1.2 目录服务**（`zlib opds`）接入 [Sip（细品）](https://github.com/joeseesun/sip) 书库工作台的目录插件（`sip-plugin/v2.2` · `catalog`）。

> 这个插件只负责「把本地已经跑起来的 zlib OPDS 服务接进 Sip」，本身不带 Z-Library 账号、不包含任何服务端代码。使用前需要在本机或局域网跑好 `zlib opds`（见下方「前置条件」）。

## 功能

- 浏览 **推荐 / 热门 / 收藏 / 下载历史** 四个 OPDS 目录
- 关键词搜索（`/search?q=`），支持翻页（`nextCursor` 游标）
- 列表项展示封面、作者、年份、语言、出版社、格式；详情面板带简介
- 一键「加入书架 / 导入并立即阅读」：由 Sip 通过插件返回的下载直链拉取 EPUB/PDF/MOBI 并入库
- 界面文案中文化：目录名、搜索标题、`评分 / 语言 / 格式` 等
- 支持 HTTP Basic 认证（`ZLIB_OPDS_PASSWORD`）

## 前置条件

1. 安装并登录 [heartleo/zlib](https://github.com/heartleo/zlib)（`zlib login`，会话保存在 `~/.config/zlib/session.json`）。
2. 启动它的 OPDS 服务，默认监听 `http://127.0.0.1:8080`：

   ```sh
   zlib opds --addr 127.0.0.1:8080
   ```

   想让局域网里的其他设备（手机/另一台电脑上的 Sip）访问，可监听 `0.0.0.0:8080` 并设置
   `ZLIB_OPDS_PASSWORD` 环境变量；此时在插件设置里填好地址、用户名（默认 `zlib`）和该密码。

## 安装

在 Sip 中安装插件（需要 Sip 桌面端已开启社区插件）：

```sh
# 从本地目录安装
sip plugin install ./sip-plugin-zlib-opds

# 或直接从 GitHub 上的 manifest 安装（打完 tag 后可用）
sip plugin install https://raw.githubusercontent.com/zhuoyuan32/sip-plugin-zlib-opds/v1.0.0/manifest.json
```

也可以把仓库目录复制到 `~/Library/Application Support/ai.qiaomu.sip/plugins/zlib-opds/` 后在 Sip 插件页启用。

## 设置项

| key | 默认值 | 说明 |
| --- | --- | --- |
| `serverUrl` | `http://127.0.0.1:8080` | `zlib opds` 的地址 |
| `username` | `zlib` | 开启 Basic 认证时的用户名 |
| `password` | 空 | 服务端 `ZLIB_OPDS_PASSWORD` 的值，按 `secret` 加密保存在本机 |

## 权限声明

| 权限 | 值 | 原因 |
| --- | --- | --- |
| `domains` | `["*"]` | 用户可把 `serverUrl` 指向任意自建/局域网地址，无法预先限定域名 |
| `localNetwork` | `true` | 默认连接 `127.0.0.1` / 局域网内的 OPDS 服务 |
| `fs` | `"none"` | 不读写本地文件 |
| `secrets` | `["password"]` | OPDS Basic 认证密码 |

## 服务和 Sip 的兼容说明

- 插件把 OPDS `atom:entry` 的 `summary`（简介）和 `content`（格式/大小/年份等元数据行）分开使用；Sip 的目录详情面板只渲染 `summary/description`，元数据行放在副标题与 `meta` 字段。
- 如果服务端在每条 `entry` 里把 `<dcterms:issued>` 放在 `<updated>` 之前，Sip 内置的「书库搜索」才能拿到正确的出版年份（它按 `issued → updated → published` 顺序取第一个）。
- **可选的 zlib 服务端增强**：仓库里的 [`server/zlib-opds.patch`](server/zlib-opds.patch) 给 heartleo/zlib 补了三处 OPDS 相关改动——
  1. feed 的 `entry` 输出 `summary` 简介（去掉 HTML 标签，截断 600 字）；
  2. 「推荐 / 热门」列表按需并发（8 路）补全单本详情（简介、格式、大小、语言、年份、评分），内存缓存 30 分钟；
  3. `<dcterms:issued>` 放到 `<updated>` 之前，并把年份拼进 `dcterms:publisher`（如 `上海文化出版社 · 2021`），让 Sip 的「书库搜索」能显示年份；
  4. 插件端会把 `publisher` 里的年份还原出来，另起一栏「年份」显示，不会重复。

  在 zlib 源码目录执行：

  ```sh
  git apply /path/to/server/zlib-opds.patch
  go build -o ~/.local/bin/zlib ./cmd/zlib
  ```

  不打这个补丁也能用，只是推荐/热门没有简介、Sip「书库搜索」看不到年份。

## 开发与校验

```sh
sip plugin validate ./sip-plugin-zlib-opds
sip plugin test ./sip-plugin-zlib-opds --action testConnection --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogList --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"path":"/popular"}'
sip plugin test ./sip-plugin-zlib-opds --action catalogSearch --config '{"serverUrl":"http://127.0.0.1:8080","username":"zlib"}' --input '{"query":"dune"}'
sip plugin pack ./sip-plugin-zlib-opds --repo zhuoyuan32/sip-plugin-zlib-opds --tag v1.0.0
```

## 已知限制

- Sip 的**卡片视图**模板本身不渲染封面（列表视图和右侧详情面板正常显示）；插件已经在每个条目上提供 `coverUrl`。
- Sip 的目录插件协议没有「单项点击」回调，所以简介采用「进列表时服务端按需补全」的方式。
- 下载会消耗 Z-Library 账号的每日下载额度（`zlib profile` 可查看）。

## 免责声明

本项目插件只做 OPDS 客户端协议适配，不提供、不分发任何电子书内容。电子书数据来自你自己运行并按 Z-Library 条款使用的账号；请自行确认使用场景的合法性。

## License

[MIT](LICENSE)
