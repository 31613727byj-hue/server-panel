/**
 * Cloud Mail 面板配套的状态检测 Worker（Cloudflare Workers 免费计划可用，
 * 不用 KV / D1 / R2，不含任何密钥）。
 *
 * 部署：把本文件内容粘贴到 Cloudflare Workers 新建一个 Worker 并部署，
 * 记下它的 workers.dev 地址，填到 index.html 顶部的 STATUS_API 常量里。
 *
 * 检测原理（启发式，见下）：
 *   每个节点都在 TCP 443 上跑 VLESS + REALITY（SNI www.microsoft.com），
 *   直接用 https://<IP>:443/ 去握手时，服务器会出示一张与 IP 不匹配的
 *   证书（REALITY 的证书是给 www.microsoft.com 的），于是 fetch 会因
 *   证书校验失败而快速报错。这个“快速失败”本身就证明：TCP 能连通、
 *   TLS 握手走到了证书交换这一步，即节点在线。
 *   反之，如果连接超时（5 秒无响应）、被拒绝（ECONNREFUSED）或被
 *   重置且耗时较长，说明端口不可达或主机宕机，即节点离线。
 *
 * 分类规则：
 *   - fetch 在 < 1500ms 内以证书/主机类错误失败  -> 在线（up），ms = 耗时
 *   - fetch 超时（AbortSignal.timeout 触发）    -> 离线（down）
 *   - fetch 耗时 >= 1500ms 才失败                -> 离线（down，慢失败视为不可达）
 *   - fetch 居然成功（200/301 等）               -> 在线（up），ms = 耗时
 *
 * 注意：ms 是从 Worker 机房到节点的握手耗时，不是 Quinn 在廊坊的延迟，
 * 只能用来判断在线/离线和粗略比较，不能当作廊坊的真实延迟。
 */

// ===== 节点列表（id 必须和 index.html 里 NODES 的 id 一一对应）=====
const NODES = [
  { id: "azure-jp", ip: "20.243.202.80" },
  { id: "azure-us", ip: "40.65.83.137" },
  { id: "vultr-tokyo", ip: "45.76.48.168" },
  { id: "vultr-singapore", ip: "149.28.144.129" },
  { id: "vultr-losangeles", ip: "207.246.104.19" },
  { id: "aws-sydney", ip: "13.211.227.141" },
];

const TIMEOUT_MS = 5000;      // 单个节点最长等待时间
const FAST_FAIL_MS = 1500;    // 快于此时失败 = 证书错误 = 在线

async function probe(node) {
  const started = Date.now();
  try {
    const resp = await fetch("https://" + node.ip + ":443/", {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // 居然成功返回（比如某天换了正常证书）：在线
    return { id: node.id, ip: node.ip, port: 443, up: true, ms: Date.now() - started, http: resp.status };
  } catch (err) {
    const elapsed = Date.now() - started;
    // 超时中断：离线
    if (err && err.name === "AbortError") {
      return { id: node.id, ip: node.ip, port: 443, up: false, ms: null };
    }
    // 快速失败（证书校验失败等）：TCP+TLS 可达，在线
    if (elapsed < FAST_FAIL_MS) {
      return { id: node.id, ip: node.ip, port: 443, up: true, ms: elapsed };
    }
    // 慢失败：视为不可达，离线
    return { id: node.id, ip: node.ip, port: 443, up: false, ms: null };
  }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // 允许面板跨域调用
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    if (url.pathname === "/api/status" && request.method === "GET") {
      const results = await Promise.all(NODES.map(probe));
      const body = JSON.stringify({
        checkedAt: new Date().toISOString(),
        nodes: results,
      });
      return new Response(body, {
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "no-store",
        },
      });
    }

    return new Response("Not found. Use GET /api/status", {
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  },
};
