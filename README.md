# 服务器监看面板 — 部署说明

面板域名：**panel.byj.cc.cd**（Cloudflare Pages 托管）
实时状态 API：Cloudflare Worker（免费计划，无需 KV / D1 / R2）

页面不含任何代理链接、密码或密钥，只展示公开的服务器信息（名称、地区、IP、端口、费用、参考延迟）。

## 文件

| 文件 | 用途 |
| --- | --- |
| `index.html` | 面板页面（自包含，无构建步骤，直接部署） |
| `worker.js` | 状态检测 Worker，暴露 `GET /api/status` |
| `README.md` | 本说明 |

## 部署步骤

### 1. 把页面推到 GitHub，导入 Cloudflare Pages

1. 在 GitHub 新建一个公开或私有仓库（例如 `server-panel`），把 `index.html` 推上去。
2. Cloudflare 控制台 → Workers 和 Pages → 创建 → Pages → 连接 GitHub 仓库。
3. 构建设置：框架选 None，构建命令留空，输出目录留空（根目录就是 `index.html`）。
4. 部署成功后，在 Pages 项目的「自定义域」里添加 `panel.byj.cc.cd`。
   `byj.cc.cd` 已在 Cloudflare 托管，添加后会自动配好 DNS，访问 `https://panel.byj.cc.cd` 即可看到面板。

### 2. 部署状态检测 Worker

1. Cloudflare 控制台 → Workers 和 Pages → 创建 → Worker，把 `worker.js` 的内容粘贴进去，部署。
2. 记下 Worker 的地址，例如 `https://server-status-xxxx.<你的子域>.workers.dev`。
3. 打开 `index.html`，把顶部 `STATUS_API` 常量改成：
   ```js
   const STATUS_API = "https://server-status-xxxx.<你的子域>.workers.dev/api/status";
   ```
   （可选：也可以在 Worker 的「触发器 → 自定义域」里绑 `server-status.byj.cc.cd`，然后把常量改成 `https://server-status.byj.cc.cd/api/status`。）
4. 把改好的 `index.html` 重新推到 GitHub，Pages 会自动重新部署。

### 3. 验证

打开 `https://panel.byj.cc.cd`，点「刷新状态」：
- 每个节点的状态点变绿并显示实时延迟 → Worker 正常工作。
- 全部显示「未知」→ Worker 地址填错了或 Worker 没部署好，先检查 `STATUS_API` 和 Worker 日志。

## 实时状态是怎么判断的

Worker 对每个节点的 `https://<IP>:443/` 做一次握手（5 秒超时）：

- 节点跑的是 VLESS + REALITY，证书是给 `www.microsoft.com` 的，直接访问 IP 会因证书不匹配而**快速报错**——这个快速失败本身就证明 TCP + TLS 可达，判为**在线**，耗时记为延迟。
- 超时、连接被拒、或耗时超过 1.5 秒才失败 → 判为**离线**。
- Worker 测的是从 Cloudflare 机房到节点的耗时，不是廊坊的延迟，只能用来判断在线/离线和粗略比较。

如果 Worker 不可达，页面不会伪造绿点，全部显示「未知」，只展示 2026-12-04 的参考延迟。

## 扩展：加一个节点

1. `index.html` 的 `NODES` 数组里加一条（id、名称、地区、IP、配置、费用、服务端口、参考延迟、备注、控制台链接；AWS 以外不要加 SSH 按钮）。
2. `worker.js` 顶部的 `NODES` 数组里加一行 `{ id: "新节点的 id", ip: "新 IP" }`，id 必须和 `index.html` 里的一致。
3. 重新部署 Pages 和 Worker。

## 费用与到期提醒

- 合计 $217.31/月：Azure $140.31 + Vultr $72 + AWS $5，全部在试用金/免费额度内。
- Azure 试用金、Vultr $300 推广金均在 **2027-01-03** 前后到期；AWS $100 额度 **2027-12-01** 到期。到期前请删除对应服务器，否则可能开始扣费。面板顶部有倒计时提醒。

> 部署记录：2026-12-08，Worker `server-status` 已连接本仓库，推送即自动部署。
