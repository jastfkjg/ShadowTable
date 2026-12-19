const config = require("./config");
const connection = require("./page-connection");
let retryAt = 0, cacheEpoch = 0;
const roomCache = new Map();
const copy = value => JSON.parse(JSON.stringify(value));
// Only the public catalogue is shared across pages and account changes.
const boardCache = new Map(), boardRequests = new Map();
function readBoards(board) {
  const url = "/api/boards?" + (board ? "board=" + encodeURIComponent(board) : "view=summary");
  const cached = boardCache.get(url);
  if (cached && Date.now() < cached.until) return Promise.resolve(copy(cached.data));
  if (!boardRequests.has(url)) {
    const entry = { ...cached };
    const reading = performRequest(url, "GET", undefined, undefined, true, "text", entry)
      .then(result => {
        if (!Array.isArray(result?.boards)) throw new Error("板子资料加载失败");
        // A pre-upgrade server ignores query parameters and returns all rules.
        const boards = board ? result.boards.filter(b => b.id === board)
          : result.boards.map(({ detail, ...summary }) => summary);
        entry.data = { boards };
        entry.until = Date.now() + 300000;
        boardCache.set(url, entry);
        if (boardCache.size > 16) boardCache.delete(boardCache.keys().next().value);
        return entry.data;
      }).finally(() => boardRequests.delete(url));
    boardRequests.set(url, reading);
  }
  return boardRequests.get(url).then(copy);
}
function request(path, method = "GET", data, requestId, publicRead = false) {
  const observation = connection.begin(path, method);
  const reading = path === "/api/boards" && method === "GET"
    ? readBoards(data?.board) : performRequest(path, method, data, requestId, publicRead);
  return reading.then(value => {
    connection.finish(observation);return value;
  }, error => { connection.finish(observation, error);throw error; });
}
function performRequest(path, method = "GET", data, requestId, publicRead, responseType = "text", boardEntry) {
  if (Date.now() < retryAt)
    return Promise.reject(
      Object.assign(new Error("请求冷却中，请稍后重试"), {
        status: 429,
        retryAfterMs: retryAt - Date.now(),
      }),
    );
  const token = publicRead ? "" : wx.getStorageSync("session") || "";
  const cacheKey = token + path, cacheable = method === "GET" && /^\/api\/rooms\/\d{6}(?:\?instance=\d+)?$/.test(path);
  if (method !== "GET") { roomCache.clear(); cacheEpoch++; }
  const cached = boardEntry?.etag ? boardEntry : cacheable && roomCache.get(cacheKey), epoch = cacheEpoch;
  return new Promise((resolve, reject) =>
    wx.request({
      url: config.baseUrl + path,
      method,
      data,
      responseType,
      timeout: path === "/api/me/feedback" && data?.images?.length ? 45000 : 10000,
      header: {
        "content-type": "application/json",
        ...(!publicRead ? { Authorization: "Bearer " + token } : {}),
        ...(cached ? { "If-None-Match": cached.etag } : {}),
        ...(requestId ? { "Idempotency-Key": requestId } : {}),
      },
      success(res) {
        if (res.statusCode === 304 && cached) { resolve(copy(cached.data)); return; }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          const headers = res.header || {}, key = Object.keys(headers).find(k => k.toLowerCase() === "etag");
          if (boardEntry) boardEntry.etag = headers[key];
          if (cacheable && headers[key] && epoch === cacheEpoch && token === (wx.getStorageSync("session") || "")) {
            roomCache.set(cacheKey, { etag: headers[key], data: copy(res.data) });
            if (roomCache.size > 4) roomCache.delete(roomCache.keys().next().value);
          }
          resolve(res.data);
        }
        else {
          const e = new Error(res.data?.error || "请求失败");
          e.status = res.statusCode;
          if (e.status === 429) {
            const headers = res.header || {};
            const key = Object.keys(headers).find(
              (k) => k.toLowerCase() === "retry-after",
            );
            const value = headers[key], seconds = value == null ? NaN : Number(value);
            const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
            e.retryAfterMs = Math.max(1000, Number.isFinite(wait) ? wait : 60000);
            retryAt = Date.now() + e.retryAfterMs;
          }
          if (!publicRead && e.status === 401 && token === (wx.getStorageSync("session") || "")) { wx.removeStorageSync("session"); roomCache.clear(); cacheEpoch++; }
          reject(e);
        }
      },
      fail(error) {
        const detail = (error && error.errMsg) || "";
        let message = "网络未确认，请检查连接后重试原请求";
        if (/url not in domain list|不在.*合法域名/i.test(detail))
          message = "服务地址未通过微信域名校验，请联系房主检查服务配置";
        else if (/timeout|超时/i.test(detail))
          message = "请求超时，结果尚未确认，请重试原请求";
        else if (
          /connection[ _]refused|connection[ _]reset|name[ _]not[ _]resolved/i.test(
            detail,
          )
        )
          message = "暂时无法连接游戏服务，请检查网络或稍后重试原请求";
        const failure = new Error(message);
        if (/url not in domain list|不在.*合法域名/i.test(detail)) failure.retryable = false;
        else if (/timeout|超时|connection[ _](refused|reset)|network/i.test(detail)) failure.retryable = true;
        reject(failure);
      },
    }),
  );
}
let loginPromise;
async function login() {
  if (loginPromise) return loginPromise;
  const observation = wx.getStorageSync("session") ? null : connection.begin("/api/login", "AUTH");
  loginPromise = loginOnce();
  try { const result = await loginPromise;connection.finish(observation);return result; }
  catch (error) { connection.finish(observation, error);throw error; }
  finally { loginPromise = null; }
}
async function loginOnce() {
  if (wx.getStorageSync("session")) return;
  const data = config.devAuth
    ? await request("/api/dev-login", "POST", {})
    : await new Promise((resolve, reject) =>
        wx.login({
          success: (r) =>
            r.code ? resolve(r.code) : reject(new Error("微信登录失败")),
          fail: () => reject(new Error("微信登录失败")),
        }),
      ).then((code) => request("/api/login", "POST", { code }));
  wx.setStorageSync("session", data.token);
}
function requestId() {
  return (
    "v1_" + Date.now().toString(36) +
    "_" +
    Math.random().toString(36).slice(2) +
    Math.random().toString(36).slice(2)
  );
}
function uploadAvatar(filePath, code, id, onProgress) {
  if (Date.now() < retryAt) return Promise.reject(Object.assign(new Error("请求冷却中，请稍后重试"), { status: 429 }));
  const token = wx.getStorageSync("session") || "";
  return new Promise((resolve, reject) => {
    const task = wx.uploadFile({
      url: config.baseUrl + "/api/me/avatar-uploads", filePath, name: "file", timeout: 45000,
      header: { Authorization: "Bearer " + token, "Idempotency-Key": id },
      formData: code ? { code } : {},
      success(res) {
        let data;
        try { data = typeof res.data === "string" ? JSON.parse(res.data) : res.data; }
        catch { return reject(new Error("上传结果尚未确认，请重试上传")); }
        if (res.statusCode >= 200 && res.statusCode < 300 && data?.id && data?.status) return resolve(data);
        const error = Object.assign(new Error(data?.error || "上传失败，请重试"), { status: res.statusCode });
        if (error.status === 429) {
          const headers = res.header || {}, key = Object.keys(headers).find(k => k.toLowerCase() === "retry-after");
          const seconds = Number(headers[key]);
          retryAt = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60000);
        }
        if (error.status === 401 && token === (wx.getStorageSync("session") || "")) { wx.removeStorageSync("session"); roomCache.clear(); cacheEpoch++; }
        reject(error);
      },
      fail(error) {
        const domain = /url not in domain list|不在.*合法域名/i.test(error?.errMsg || "");
        reject(new Error(domain ? "上传地址未通过微信域名校验，请联系管理员检查配置" : "上传结果尚未确认，请检查网络后重试上传"));
      },
    });
    task?.onProgressUpdate?.(value => onProgress?.(value.progress));
  });
}
// Public rules must also work in Moments single-page mode, without shared storage.
function publicRequest(path, params) {
  if (!["/api/boards", "/api/scoring/rules"].includes(path)) return Promise.reject(new Error("不支持的公开内容"));
  return request(path, "GET", params, undefined, true);
}
// Gallery failures are shown per image, independently of page-wide network feedback.
function feedbackImage(id, index) {
  return performRequest("/api/me/feedback/" + id + "/images/" + index, "GET", undefined, undefined, false, "arraybuffer");
}
function assetUrl(path) {
  if (path.startsWith('/assets/badges/') && path.endsWith('.png')) path = require('./badges').versionedArtPath(path);
  return config.baseUrl.replace(/\/$/, "") + path;
}
module.exports = { request, publicRequest, feedbackImage, login, requestId, uploadAvatar, assetUrl };
