"use strict";
const http = require("node:http");
const playerFeedback = require("./feedback");
const { randomBytes, randomInt, createHash } = require("node:crypto");
const { Store } = require("./store");
const { actionDetails, completeActionDetails } = require("./audit");
const { readProfile, saveProfile, readAvatarUrls } = require("./profile");
const { playerStatsId, readRoomPlayerStats, readLeaderboardPlayerStats } = require("./player-stats");
const { Leaderboard } = require("./leaderboard");
const { MonthlyReport } = require("./monthly-report");
const partyReport = require("./party-report");
const { readMonthlyReset, acknowledgeMonthlyReset } = require("./monthly-reset");
const roomPassword = require("./room-password");
const { enabled: scoringEnabled, publicRules: scoreRules } = require("./scoring");
const fun = require("./fun");
const honors = require("./honors");
const avoidance = require("./avoidance");
const avoidanceRewards = require("./avoidance-rewards");
const BOARD_INFO = require("./board-info");
const recordShares = require("./record-shares");
const personality = require("./personality");
const {
  BOARDS,
  RuleError,
  newRoom,
  enter,
  command,
  restartPlaytest,
  publicView,
  invitationView,
  roomSummary,
  privateView,
} = require("./engine");
const hash = (s) => createHash("sha256").update(s).digest("hex");
// The catalogue is public and fixed for the lifetime of this release. Older
// mini-programs and the web client still expect all rules on the bare URL.
function catalogue(boards) {
  const json = JSON.stringify({ boards });
  return { json, etag: 'W/"' + hash(json) + '"' };
}
const detailedBoards = BOARDS.map(b => ({ ...b, detail: BOARD_INFO[b.id] || null }));
const boardList = catalogue(BOARDS);
const allBoards = catalogue(detailedBoards);
const boardDetails = new Map(detailedBoards.map(b => [b.id, catalogue([b])]));

function sendBoards(req, res, params, send) {
  const entry = params.has("board") ? boardDetails.get(params.get("board"))
    : params.get("view") === "summary" ? boardList : allBoards;
  if (!entry) return send(404, { error: "未找到该板子" });
  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("ETag", entry.etag);
  const tags = (req.headers["if-none-match"] || "").split(",");
  if (tags.some(tag => tag.trim() === "*" || tag.trim().replace(/^W\//, "") === entry.etag.slice(2))) {
    res.writeHead(304);
    return res.end();
  }
  return send(200, entry.json, true);
}
const check = (ok, message, status = 400) => {
  if (!ok) throw new RuleError(message, status);
};
async function body(req, maximum = 8192) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= maximum, "请求过大", 413);
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  try {
    const b = JSON.parse(text || "{}");
    check(b && !Array.isArray(b) && typeof b === "object", "请求格式错误");
    return b;
  } catch (e) {
    if (e instanceof RuleError) throw e;
    throw new RuleError("JSON格式错误");
  }
}
function createApp({
  database = "data/shadowtable.sqlite",
  devAuth = false,
  devPanel = false,
  appId = "",
  appSecret = "",
  adminOrigin = "",
  adminKey = "",
  webOrigin = "",
  webWechatLogin = false,
  wechatCode,
  exchangeCode,
  avatarUploads = false,
  avatarPublicOrigin = "",
  wechatMessageToken = "",
  wechatMessageAESKey = "",
  avatarReview,
  trustedProxies = "",
  logger = console,
  clock = () => Date.now(),
} = {}) {
  // Defense in depth: callers cannot enable development features in production.
  devAuth = devAuth && process.env.NODE_ENV !== "production";
  const panel = devAuth && devPanel ? require("./dev-panel") : null;
  const { serve: serveWeb, serveGameArt } = require("./web");
  const servePublicAsset = webOrigin ? serveWeb : serveGameArt;
  let webHost = "";
  if (webOrigin) {
    let url;
    try {
      url = new URL(webOrigin);
    } catch {
      throw new Error("WEB_ORIGIN 必须是完整的源地址");
    }
    if (url.origin !== webOrigin)
      throw new Error("WEB_ORIGIN 必须是完整的源地址，不含路径");
    if (
      url.protocol !== "https:" &&
      !(
        process.env.NODE_ENV !== "production" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      )
    )
      throw new Error("网页版必须使用 HTTPS");
    webHost = url.host;
  }
  const clientAddress = require("./network").clientAddressResolver(trustedProxies);
  const metrics = require("./network").createMetrics({ clock, logger });
  const store = new Store(database, { clock }),
    limits = new Map();
  const leaderboard = new Leaderboard(store);
  const monthlyReport = new MonthlyReport(store);
  recordShares.initialize(store);
  personality.initialize(store);
  function limit(key, max) {
    const now = clock(),
      old = limits.get(key);
    if (!old || now - old.at >= 60000) limits.set(key, { at: now, n: 1 });
    else {
      old.n++;
      if (old.n > max) {
        const error = new RuleError("请求过于频繁，请稍后重试", 429);
        error.retryAfter = Math.max(
          1,
          Math.ceil((60000 - (now - old.at)) / 1000),
        );
        throw error;
      }
    }
    if (limits.size > 10000)
      for (const [k, v] of limits) if (now - v.at > 60000) limits.delete(k);
  }
  async function wechatLogin(code) {
    check(
      typeof code === "string" && code.length > 0 && code.length < 256,
      "微信登录凭证无效",
    );
    if (exchangeCode) return exchangeCode(code);
    check(appId && appSecret, "服务器尚未配置微信登录", 503);
    const url = new URL("https://api.weixin.qq.com/sns/jscode2session");
    url.search = new URLSearchParams({
      appid: appId,
      secret: appSecret,
      js_code: code,
      grant_type: "authorization_code",
    });
    let data;
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      check(response.ok, "微信登录服务暂不可用", 502);
      data = await response.json();
    } catch {
      throw new RuleError("微信登录失败，请重试", 502);
    }
    check(data.openid && !data.errcode, "微信登录凭证已失效，请重新登录", 401);
    return data.openid;
  }
  let wechatAvatarReview;
  if (avatarUploads && appId && appSecret && avatarPublicOrigin && wechatMessageToken && wechatMessageAESKey) {
    const origin = new URL(avatarPublicOrigin);
    if (origin.protocol !== "https:" || origin.origin !== avatarPublicOrigin) throw new Error("AVATAR_PUBLIC_ORIGIN 必须是完整的HTTPS源地址，不含路径");
    wechatAvatarReview = require("./wechat-avatar-review").createWechatAvatarReview({ appId, appSecret, token: wechatMessageToken, aesKey: wechatMessageAESKey, clock });
  }
  const uploads = require("./avatar-uploads").createAvatarUploads({
    store, enabled: avatarUploads && !!(wechatAvatarReview || avatarReview || devAuth), publicOrigin: avatarPublicOrigin,
    review: avatarReview || wechatAvatarReview?.submit || (devAuth ? async () => ({ approved: true }) : null),
    exchangeCode: wechatLogin, devAuth, limit,
  });
  const webAuth = webOrigin ? require("./web-auth").createWebAuth({
    store, origin: webOrigin,
    enabled: !!(webWechatLogin && (wechatCode || (appId && appSecret))),
    qrCode: wechatCode || require("./wechat-code").createWechatCode({ appId, appSecret, clock }),
    body, limit, clientAddress, clock,
  }) : null;
  const admin =
    adminOrigin && adminKey
      ? require("./admin").createAdmin({
          store,
          origin: adminOrigin,
          key: adminKey,
          body,
          limit,
        })
      : null;
  const server = http.createServer(async (req, res) => {
    const began = clock();
    res.once("finish", () => metrics.observe(res.statusCode, Math.max(0, clock() - began)));
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (status, data, raw = false) => {
      res.writeHead(status);
      res.end(raw ? data : JSON.stringify(data));
    };
    try {
      const requestUrl = new URL(req.url, "http://localhost");
      const path = requestUrl.pathname;
      if (admin && (await admin.handle(req, res, path, send))) return;
      if (
        path === "/admin" ||
        path.startsWith("/admin/") ||
        path.startsWith("/api/admin/")
      )
        return send(404, { error: "管理平台未启用" });
      if (path === "/dev" || path.startsWith("/dev/")) {
        if (!panel?.serve(req, res, path))
          return send(404, { error: "接口不存在" });
        return;
      }
      if (servePublicAsset(req, res, path)) return;
      // Shared Wi-Fi and local companion players must fit under the IP ceiling.
      // Per-account read/write and login/create limits below apply independently.
      limit(`ip:${clientAddress(req)}`, 6000);
      if (path.startsWith('/assets/badges/monthly-points/') && await require('./monthly-badge-art').serve(req, res, path, began)) return;
      if (path === "/api/wechat/avatar-review" && wechatAvatarReview) {
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        if (req.method === "GET") return send(200, wechatAvatarReview.verify(requestUrl.searchParams), true);
        check(req.method === "POST", "接口不存在", 404);
        uploads.complete(wechatAvatarReview.event(requestUrl.searchParams, await body(req, 65536)));
        return send(200, "success", true);
      }
      const reviewMedia = path.match(/^\/api\/avatar-review-media\/([a-f0-9]{64})$/);
      if (req.method === "GET" && reviewMedia) {
        const bytes = uploads.media(reviewMedia[1]);
        res.setHeader("Content-Type", "image/jpeg");
        res.setHeader("X-Robots-Tag", "noindex");
        return send(200, bytes, true);
      }
      if (webAuth && await webAuth.handle(req, res, path, send)) return;
      if (req.method === "GET" && path === "/api/scoring/rules")
        return send(200, scoreRules());
      if (path.startsWith("/api/shares/")) {
        check(req.method === "GET" && !requestUrl.search, "分享不存在或已失效", 404);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex");
        return send(200, recordShares.read(store, path.slice("/api/shares/".length)));
      }
      if (path.startsWith("/api/personality/shares/")) {
        check(req.method === "GET" && !requestUrl.search, "分享不存在或已失效", 404);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Robots-Tag", "noindex");
        return send(200, personality.readShare(store, path.slice("/api/personality/shares/".length)));
      }
      const avatar = path.match(/^\/api\/avatars\/([a-f0-9]{64})$/);
      if (req.method === "GET" && avatar) {
        const stored = store.db.prepare("SELECT mime,data FROM avatars WHERE hash=?").get(avatar[1]);
        check(stored, "头像不存在", 404);
        res.setHeader("Content-Type", stored.mime);
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        res.writeHead(200); res.end(Buffer.from(stored.data)); return;
      }
      if (req.method === "GET" && path === "/health")
        return send(200, { ok: true });
      if (req.method === "GET" && path === "/api/boards")
        return sendBoards(req, res, requestUrl.searchParams, send);
      if (
        req.method === "POST" &&
        ["/api/login", "/api/dev-login", "/api/guest-login"].includes(path)
      ) {
        limit(`login:${clientAddress(req)}`, 60);
        const b = await body(req);
        let uid;
        if (path === "/api/dev-login") {
          check(devAuth, "开发登录未开启", 404);
          uid = `dev:${randomBytes(24).toString("hex")}`;
        } else if (path === "/api/guest-login") {
          check(webOrigin, "网页登录未开启", 404);
          check(
            req.headers.host === webHost &&
              req.headers.origin === webOrigin &&
              req.headers["sec-fetch-site"] !== "cross-site",
            "请求来源不匹配",
            403,
          );
          uid = `guest:${randomBytes(24).toString("hex")}`;
        } else uid = `wx:${hash(await wechatLogin(b.code))}`;
        const token = randomBytes(32).toString("hex");
        store.addSession(hash(token), uid);
        return send(200, { token });
      }
      const token = (req.headers.authorization || "").replace(/^Bearer /, "");
      const bearerSession = /^[a-f0-9]{64}$/.test(token)
        ? store.session(hash(token)) : null;
      // An expired companion token must never fall back to the browser's player cookie.
      if (req.headers["x-companion-actor"] === "1")
        check(
          bearerSession?.uid.startsWith("test:"),
          "陪测登录已失效，请清空陪测玩家后重新添加", 401,
        );
      // Companion actors share the browser's player cookies, but use their own identity.
      // Their administrator session, ownership and room are still checked below.
      const browserSession = bearerSession?.uid.startsWith("test:")
        ? null : webAuth?.authenticate(req);
      check(browserSession || /^[a-f0-9]{64}$/.test(token), "请重新登录", 401);
      const session = browserSession || bearerSession;
      check(session, "登录已过期，请重新登录", 401);
      const uid = session.uid;
      honors.settleOrphaned(store);
      if (uid.startsWith("test:")) {
        check(admin, "陪测平台未启用", 403);
        const adminSession = admin.authenticate(req, res);
        const [, code, owner] = uid.split(":");
        check(owner === adminSession.hash, "陪测账号不属于当前管理员会话", 403);
        const ownDataRead = req.method === "GET" && ([
          "/api/me/profile", "/api/me/stats", "/api/me/matches",
          "/api/me/score-adjustments", "/api/me/score-ledger", "/api/me/rooms", "/api/leaderboard", "/api/monthly-report", "/api/me/avoidance",
        ].includes(path) || /^\/api\/leaderboard\/badges(?:\/[a-z0-9_-]+)?$/.test(path) || /^\/api\/me\/matches\/[^/]+$/.test(path));
        const ownProfileWrite = req.method === "POST" && [
          "/api/me/profile", "/api/me/leaderboard-visibility",
        ].includes(path);
        check(
          path.startsWith(`/api/rooms/${code}/`) ||
            path === `/api/rooms/${code}` || ownDataRead || ownProfileWrite,
          "陪测账号只能访问绑定房间、本人数据和排行榜",
          403,
        );
        check(store.accessibleRoom(code)?.testRoom === true, "该房间未开启测试模式", 403);
      }
      limit(`${req.method === "GET" ? "read" : "write"}:${uid}`, req.method === "GET" ? 180 : 60);
      avoidance.ensureAccount(store, uid);
      if (path === "/api/me/personality" || path.startsWith("/api/me/personality/")) {
        check(!requestUrl.search, "人格测试参数无效");
        res.setHeader("Cache-Control", "no-store");
        if (req.method === "GET" && path === "/api/me/personality") return send(200, personality.account(store, uid));
        if (req.method === "POST" && path === "/api/me/personality/results") return send(200, personality.save(store, uid, await body(req)));
        if (req.method === "POST" && path === "/api/me/personality/shares") {
          limit(`personality-share:${uid}`, 20);
          return send(200, personality.share(store, uid, await body(req)));
        }
        const resultId = path.match(/^\/api\/me\/personality\/results\/([a-f0-9]{48})$/);
        if (req.method === "GET" && resultId) return send(200, personality.read(store, uid, resultId[1]));
        throw new RuleError("人格测试接口不存在", 404);
      }
      if (req.method === "POST" && path === "/api/me/shares") {
        check(!requestUrl.search, "分享参数无效");
        limit(`share:${uid}`, 20);
        return send(200, recordShares.create(store, uid, await body(req)));
      }
      if (req.method === "GET" && path === "/api/me/avoidance") return send(200, avoidance.wallet(store, uid));
      if (path === "/api/me/avoidance/notice" || path === "/api/me/cards/notice") {
        const includeFaction = path === "/api/me/cards/notice";
        if (req.method === "GET") return send(200, avoidance.grantNotice(store, uid, includeFaction));
        if (req.method === "POST") return send(200, avoidance.acknowledgeGrant(store, uid, await body(req), includeFaction));
      }
      if (path === "/api/me/feedback") {
        if (req.method === "GET") return send(200, playerFeedback.list(store, uid, requestUrl.searchParams));
        check(req.method === "POST", "接口不存在", 404);
        limit(`feedback:${uid}`, 10);
        return send(200, await playerFeedback.submit(store, uid, req.headers["idempotency-key"], await body(req, playerFeedback.maxBody)));
      }
      const feedbackImage = path.match(/^\/api\/me\/feedback\/(\d+)\/images\/([0-3])$/);
      if (feedbackImage && req.method === "GET") {
        const bytes = playerFeedback.image(store, uid, feedbackImage[1], feedbackImage[2]);
        res.setHeader("Content-Type", "image/jpeg");
        return send(200, bytes, true);
      }
      if (path === "/api/me/avatar-uploads") {
        if (req.method === "GET") return send(200, { enabled: uploads.enabled && (uid.startsWith("wx:") || devAuth && uid.startsWith("dev:")) });
        check(req.method === "POST", "接口不存在", 404);
        return send(202, await uploads.upload(req, uid));
      }
      const uploadStatus = path.match(/^\/api\/me\/avatar-uploads\/([a-f0-9-]{36})$/);
      if (req.method === "GET" && uploadStatus) return send(200, require("./avatar-uploads").readUpload(store, uid, uploadStatus[1]));
      const lookup = path.match(/^\/api\/leaderboard\/badges(?:\/([a-z0-9_-]+))?$/);
      if (req.method === 'GET' && lookup) {
        res.setHeader('Cache-Control', 'no-store');
        return send(200, require('./badge-lookup').read(store, lookup[1], requestUrl.searchParams, clock()));
      }
      const badgeRank = path.match(/^\/api\/badge-ranks\/(honor|fun)(?:\/(self|[0-9a-f]{32}))?$/);
      if (badgeRank) {
        const [, kind, player] = badgeRank;
        res.setHeader('Cache-Control', 'no-store');
        if (req.method === 'GET') return send(200, player
          ? store.badgeRanks.detail(uid, kind, player) : store.badgeRanks.list(uid, kind, requestUrl.searchParams));
        check(req.method === 'POST' && player === 'self', '接口不存在', 404);
        return send(200, store.badgeRanks.setVisibility(uid, kind, await body(req)));
      }
      const rankedPlayerStats = path.match(/^\/api\/leaderboard\/players\/([a-f0-9-]{36})\/(stats|badges)$/);
      if (req.method === "GET" && rankedPlayerStats) {
        res.setHeader("Cache-Control", "no-store");
        return send(200, readLeaderboardPlayerStats(store, rankedPlayerStats[1], uid, rankedPlayerStats[2]));
      }
      if (req.method === "GET" && path === "/api/leaderboard")
        return send(200, leaderboard.read(uid, requestUrl.searchParams, clock()));
      if (req.method === "GET" && path === "/api/monthly-report") {
        res.setHeader("Cache-Control", "no-store");
        return send(200, monthlyReport.read(requestUrl.searchParams, clock()));
      }
      if (path === "/api/me/profile" || path === "/api/me/leaderboard-visibility") {
        const visibilityOnly = path === "/api/me/leaderboard-visibility";
        if (req.method === "GET" && !visibilityOnly) return send(200, readProfile(store, uid));
        check(req.method === "POST", "接口不存在", 404);
        limit(`profile:${uid}`, 10);
        const b = await body(req), id = req.headers["idempotency-key"];
        check(typeof id === "string" && /^[a-zA-Z0-9_-]{16,100}$/.test(id), "缺少合法请求编号");
        const fingerprint = hash(JSON.stringify([path, b]));
        const result = store.transaction(() => {
          const cached = store.receipt(uid, id);
          if (cached) {
            check(cached.fingerprint === fingerprint, "请求编号已用于其他操作", 409);
            return JSON.parse(cached.result);
          }
          if (visibilityOnly) check(typeof b.leaderboardVisible === "boolean" && Object.keys(b).length === 1, "排行榜展示设置无效");
          const old = visibilityOnly ? readProfile(store, uid) : null;
          const profile = saveProfile(store, uid, visibilityOnly
            ? { nickname: old.nickname || "新朋友", version: old.version, leaderboardVisible: b.leaderboardVisible } : b,
            { confirmNickname: !visibilityOnly });
          store.addReceipt(uid, id, fingerprint, profile);
          return profile;
        });
        return send(200, result);
      }
      if (path === "/api/me/badges") {
        res.setHeader("Cache-Control", "no-store");
        const badges = require("./badges");
        if (req.method === "GET") return send(200, badges.readBadges(store, uid));
        check(req.method === "POST", "接口不存在", 404);
        limit(`badges:${uid}`, 30);
        const b = await body(req), id = req.headers["idempotency-key"];
        check(typeof id === "string" && /^[a-zA-Z0-9_-]{16,100}$/.test(id), "缺少合法请求编号");
        const fingerprint = hash(JSON.stringify([path, b]));
        const result = store.transaction(() => {
          const cached = store.receipt(uid, id);
          if (cached) {
            check(cached.fingerprint === fingerprint, "请求编号已用于其他操作", 409);
            return badges.readBadges(store, uid);
          }
          const value = badges.saveBadge(store, uid, b);
          store.addReceipt(uid, id, fingerprint, value);
          return value;
        });
        return send(200, result);
      }
      if (path === '/api/me/badges/notice') {
        res.setHeader('Cache-Control', 'no-store');
        const awards = require('./badge-awards');
        if (req.method === 'GET') return send(200, awards.notice(store, uid));
        check(req.method === 'POST', '接口不存在', 404);
        return send(200, awards.acknowledge(store, uid, await body(req)));
      }
      if (req.method === "GET" && path === "/api/me/stats") {
        res.setHeader("Cache-Control", "no-store");
        return send(200, { ...store.statsFor(uid), ...(!uid.startsWith("test:") ? { monthlyReset: readMonthlyReset(store, uid) } : {}) });
      }
      if (path === "/api/me/record-clearing") {
        res.setHeader("Cache-Control", "no-store");
        const clearing = require("./record-clearing");
        if (req.method === "GET") {
          for (const key of requestUrl.searchParams.keys()) check(key === "month" && requestUrl.searchParams.getAll(key).length === 1, "清理月份参数无效");
          return send(200, requestUrl.searchParams.has("month") ? clearing.preview(store, uid, requestUrl.searchParams.get("month")) : clearing.months(store, uid));
        }
        check(req.method === "POST" && !requestUrl.search, "接口不存在", 404);
        const b = await body(req), id = req.headers["idempotency-key"];
        check(typeof id === "string" && /^[a-zA-Z0-9_-]{16,100}$/.test(id), "缺少合法请求编号");
        const fingerprint = hash(JSON.stringify([path, b]));
        const result = store.transaction(() => {
          const cached = store.receipt(uid, id);
          if (cached) {
            check(cached.fingerprint === fingerprint, "请求编号已用于其他操作", 409);
            return JSON.parse(cached.result);
          }
          const value = clearing.clear(store, uid, b);
          store.addReceipt(uid, id, fingerprint, value);
          return value;
        });
        return send(200, result);
      }
      if (req.method === "POST" && path === "/api/me/monthly-reset") {
        const b = await body(req);
        check(b && Object.keys(b).length === 1 && typeof b.month === "string", "月份参数无效");
        return send(200, acknowledgeMonthlyReset(store, uid, b.month));
      }
      if (req.method === "GET" && path === "/api/me/score-ledger") {
        for (const key of requestUrl.searchParams.keys()) check(["offset", "revision"].includes(key) && requestUrl.searchParams.getAll(key).length === 1, "积分明细参数无效");
        const offset = requestUrl.searchParams.get("offset") || "0", revision = requestUrl.searchParams.get("revision");
        check(/^(0|[1-9]\d{0,6})$/.test(offset), "积分明细页码无效");
        check(revision === null || /^(0|[1-9]\d{0,14})$/.test(revision), "积分明细版本无效");
        return send(200, store.scoreLedger(uid, Number(offset), 20, revision === null ? null : Number(revision)));
      }
      const personalReplay = path.match(/^\/api\/me\/matches\/([^/]+)\/replay$/);
      if (req.method === "GET" && personalReplay) {
        check(!requestUrl.search, "复盘查询参数无效");
        return send(200, { replay: store.replayFor(uid, personalReplay[1]) });
      }
      const personalMatch = path.match(/^\/api\/me\/matches\/([^/]+)$/);
      if (req.method === "GET" && personalMatch)
        return send(200, { record: store.matchFor(uid, personalMatch[1]) });
      if (req.method === "GET" && path === "/api/me/score-adjustments") {
        const offset=requestUrl.searchParams.get("offset") || "0";
        check(/^(0|[1-9]\d{0,6})$/.test(offset),"积分调整页码无效");
        return send(200,store.scoreAdjustments(uid,Number(offset)));
      }
      if (req.method === "GET" && path === "/api/me/matches") {
        for (const key of requestUrl.searchParams.keys()) check(["offset","scored","fun","mode","role","period","board","matchRole","outcome","focus"].includes(key) && requestUrl.searchParams.getAll(key).length === 1, "对局记录筛选无效");
        const rawOffset = requestUrl.searchParams.get("offset") || "0";
        check(/^(0|[1-9]\d{0,6})$/.test(rawOffset), "对局记录页码无效");
        const focus = requestUrl.searchParams.get("focus");
        check(focus === null || focus.length > 0 && focus.length <= 128 && !/[\u0000-\u001f]/.test(focus) && rawOffset === "0", "定位对局参数无效");
        const scored = requestUrl.searchParams.get("scored") || "0";
        check(["0", "1"].includes(scored), "对局记录筛选无效");
        const metric = requestUrl.searchParams.get("fun"), mode = requestUrl.searchParams.get("mode") || "classic", role = requestUrl.searchParams.get("role") || null;
        check(!metric || Object.hasOwn(fun.metrics,metric) && fun.recordModeLabel(mode,metric) && (!role || /^[A-Za-z]{1,32}$/.test(role)), "趣味记录筛选无效");
        check(metric || !requestUrl.searchParams.has("mode") && !role, "趣味记录筛选无效");
        const filters = require("./match-filters").parseMatchFilters(requestUrl.searchParams, store.clock());
        const result=store.matchesFor(uid, Number(rawOffset), 20, scored === "1", metric ? {metric,mode,role} : null, filters, focus);
        if (rawOffset==="0") {
          result.filterOptions=store.matchFilterOptions(uid);
          // Keep adjustment payloads for older clients; the current UI uses score-ledger.
          if (!metric && filters.period === "all" && !filters.board && !filters.role && !filters.outcome)
            result.adjustments=store.scoreAdjustments(uid);
        }
        return send(200, result);
      }
      if (req.method === "GET" && path === "/api/me/rooms") {
        const rooms = store.personalRooms(uid).filter(r => r.available !== false && r.status !== "unavailable");
        return send(200, { rooms, hasRooms: rooms.length > 0 || store.hasHiddenRoom(uid), serverTime: store.clock() });
      }
      const playerStats = path.match(/^\/api\/rooms\/(\d{6})\/players\/([a-f0-9]{64})\/(stats|badges)$/);
      if (req.method === "GET" && playerStats) {
        const room = store.accessibleRoom(playerStats[1]);
        check(room, "房间不存在", 404);
        res.setHeader("Cache-Control", "no-store");
        return send(200, readRoomPlayerStats(store, room, uid, playerStats[2], playerStats[3]));
      }
      const setupCheck = path.match(/^\/api\/rooms\/(\d{6})\/verify-setting$/);
      if (req.method === "POST" && setupCheck) {
        const { stage, key, settingsPassword } = await body(req);
        const room = store.accessibleRoom(setupCheck[1]);
        check(room, "房间不存在", 404);
        check(room.host === uid, "只有房主可以修改设置", 403);
        check(room.phase === "lobby" && room.stage === stage, "房间状态已变化，请刷新后重试", 409);
        check(key === "badgeEnabled" || key === "scoreEnabled", "设置项无效");
        limit("room-password:" + uid, 12);
        const proof = roomPassword.verify(store, settingsPassword, room, key);
        res.setHeader("Cache-Control", "no-store");
        return send(200, { proof });
      }
      const personal = path.match(/^\/api\/me\/rooms\/(\d{6})$/);
      const match = path.match(
        /^\/api\/rooms\/(\d{6})(?:\/(join|commands|private|night-receipt|delete|management|invitation|avoidance|party-report))?$/,
      );
      if (req.method === "GET" && match) {
        const room = store.accessibleRoom(match[1]);
        check(room, "房间不存在", 404);
        if (match[2] === "party-report") {
          res.setHeader("Cache-Control", "no-store");
          return send(200, partyReport.read(store, room, uid, requestUrl.searchParams));
        }
        if (requestUrl.searchParams.has("instance"))
          check(requestUrl.searchParams.get("instance") === String(room.createdAt || 0), "该邀请已失效", 410);
        if (match[2] === "invitation") {
          res.setHeader("Cache-Control", "no-store");
          return send(200, invitationView(room, uid));
        }
        if (match[2] === "management") {
          check(room.host === uid, "只有房主可以管理牌桌", 403);
          return send(200, { ...roomSummary(room, uid), stage: room.stage });
        }
        if (match[2] === "night-receipt") {
          res.setHeader("Cache-Control", "no-store");
          return send(200, require("./queens").receipt(room, uid, requestUrl.searchParams.get("stage")));
        }
        if (match[2] === "avoidance") return send(200, avoidance.roomView(store, room, uid));
        check(!match[2] || match[2] === "private", "接口不存在", 404);
        if (match[2] === "private") {
          const identity = privateView(room, uid);
          const card = identity.factionCard || identity.avoidance;
          const result = card ? { ...card, balance: avoidance.balance(store, uid, !!card.faction) } : null;
          return send(200, { ...identity, avoidance: result?.faction ? null : result, ...(result?.faction ? { factionCard: result } : {}) });
        }
        // Authorize and build the existing allowlisted view before enriching presentation.
        const view = publicView(room, uid);
        const choice = room.phase === "lobby" && room.avoidanceChoices?.[uid];
        const refund = room.previousCardRefunds?.[uid];
        view.me.avoidance = { ...avoidance.entryBalances(store, uid), selected: !!choice,
          ...(choice?.allocations ? { selectedCount: avoidance.choiceSize(choice) } : {}),
          ...(refund ? { refund: { amount: refund.amount, cardType: refund.cardType } } : {}) };
        view.honors = honors.view(store, room, uid);
        const avatars = readAvatarUrls(store, room.players.map(p => p.uid));
        const avatarBySeat = new Map(room.players.map(p => [p.seat, avatars.get(p.uid) || null]));
        view.players = view.players.map(p => ({ ...p, avatarUrl: avatarBySeat.get(p.seat), statsId: playerStatsId(room, room.players.find(player => player.seat === p.seat)) }));
        const encoded = JSON.stringify(view), etag = '"' + hash(uid + "\n" + encoded) + '"';
        res.setHeader("ETag", etag);
        // Authorization and the viewer-specific projection always precede conditional responses.
        if (req.headers["if-none-match"] === etag) { res.writeHead(304); res.end(); return; }
        return send(200, encoded, true);
      }
      check(
        req.method === "POST" &&
          (path === "/api/rooms" || path === "/api/me/rooms/cleanup" || personal ||
            (match && ["join", "commands", "delete"].includes(match[2]))),
        "接口不存在",
        404,
      );
      const { settingsPassword, settingsProofs, ...b } = await body(req, path === "/api/me/rooms/cleanup" ? 65536 : 8192),
        id = req.headers["idempotency-key"];
      check(
        typeof id === "string" && /^[a-zA-Z0-9_-]{16,100}$/.test(id),
        "缺少合法请求编号",
      );
      const fingerprint = hash(JSON.stringify([path, b]));
      const result = store.transaction(() => {
        const cached = store.receipt(uid, id);
        if (cached) {
          check(
            cached.fingerprint === fingerprint,
            "请求编号已用于其他操作",
            409,
          );
          return JSON.parse(cached.result);
        }
        if (path === "/api/me/rooms/cleanup") {
          check(Array.isArray(b.rooms) && b.rooms.length > 0 && b.rooms.length <= 1000, "请选择有效的失效房间记录");
          check(b.rooms.every(r => r && typeof r.code === "string" && /^\d{6}$/.test(r.code) && Number.isSafeInteger(r.createdAt) && r.createdAt >= 0), "无效的房间记录");
          const candidates = new Map(b.rooms.map(r => [r.code, r.createdAt]));
          let removed = 0;
          for (const room of store.personalRooms(uid)) {
            // Recheck in the write transaction: rejoined rooms and reused codes survive.
            if (room.available === false && candidates.get(room.code) === room.createdAt)
              removed += store.db.prepare("UPDATE room_entries SET hidden=1 WHERE uid=? AND code=? AND hidden=0").run(uid, room.code).changes;
          }
          const response = { accepted: true, removed };
          store.addReceipt(uid, id, fingerprint, response);
          return response;
        }
        if (personal) {
          const code = personal[1], room = store.get(code);
          const member = room && (room.host === uid || [...room.players, ...(room.spectators || [])].some(p => p.uid === uid));
          if (member) store.trackRoom(room, uid);
          check(store.entry(uid, code), "没有这条个人牌桌记录", 404);
          check(["hide", "restore", "note", "visit"].includes(b.action), "未知记录操作");
          if (b.action === "visit") {
            check(member, "房间已失效，请刷新列表", 404);
            store.visitRoom(uid, code);
          } else if (b.action === "note") {
            check(typeof b.note === "string" && b.note.trim().length <= 30, "备注最多30个字符");
            store.db.prepare("UPDATE room_entries SET note=? WHERE uid=? AND code=?").run(b.note.trim(), uid, code);
          } else store.db.prepare("UPDATE room_entries SET hidden=? WHERE uid=? AND code=?").run(b.action === "hide" ? 1 : 0, uid, code);
          const response = { code, accepted: true };
          store.addReceipt(uid, id, fingerprint, response);
          return response;
        }
        let room, response, details, auditBefore;
        if (path === "/api/rooms") {
          limit(`create:${uid}`, 8);
          let code;
          do {
            code = String(randomInt(100000, 1000000));
          } while (store.get(code));
          room = newRoom(code, uid, b.name, b.board, b.capacity);
          details = actionDetails(room, uid, "create", b);
          response = { code };
        } else {
          room = store.accessibleRoom(match[1]);
          check(room, "房间不存在", 404);
          auditBefore = structuredClone(room);
          if ([...room.players, ...(room.spectators || [])].some((p) => p.uid === uid))
            details = actionDetails(
              room,
              uid,
              match[2] === "commands" ? b.type : match[2],
              b,
            );
          if (match[2] === "delete") {
            check(room.host === uid, "只有当前房主可以删除牌桌", 403);
            check(
              b.stage === room.stage,
              "牌桌状态已变化，请重新确认删除",
              409,
            );
            honors.closeForRoom(store, room);
            room.players = [];
          } else if (match[2] === "join") {
            if (Object.hasOwn(b, "createdAt")) {
              check(Number.isSafeInteger(b.createdAt) && b.createdAt >= 0, "房间邀请无效");
              check(b.createdAt === (room.createdAt || 0), "该邀请已失效", 410);
            }
            // A concurrent human join must not turn a fill operation into spectators.
            if (b.requireSeat === true) {
              const seated = room.players.some(p => p.uid === uid);
              check(seated || room.phase === "lobby", "本局已开始，只能加入旁观", 409);
              check(seated || room.players.length < room.capacity,
                "房间已满，请刷新后重试", 409);
            }
            enter(room, uid, b.name);
          } else if (b.type === "restartPlaytest") {
            const managedActor = uid.startsWith("test:") && room.testRoom === true;
            const localActor = uid.startsWith("dev:") && req.headers.origin && panel?.isLocalRequest(req);
            check(managedActor || localActor, "仅陪测台可快速重开", 403);
            check(room.players.some(p => p.uid === uid), "请先让陪测玩家入座", 403);
            check(b.confirm === true, "请确认本局不计战绩");
            check(b.stage === room.stage, "阶段已变化，请刷新后重新操作", 409);
            const discardedMatch = room.matchId;
            avoidance.refundUnrecordedMatch(store, room);
            const refunds = Object.fromEntries(Object.entries(room.previousCardRefunds || {}).filter(([, r]) => r.matchId === discardedMatch));
            restartPlaytest(room);
            if (Object.keys(refunds).length) room.previousCardRefunds = refunds;
            if (discardedMatch)
              store.db.prepare("DELETE FROM avoidance_reward_matches WHERE match_id=?").run(discardedMatch);
            avoidanceRewards.registerStart(store, room);
          } else if (["honorStart", "honorVote", "honorClose"].includes(b.type)) {
            honors.handle(store, room, uid, b);
            room = store.get(room.code);
          } else {
            if (b.type === "rematch") {
              honors.closeForRoom(store, room);
              room = store.get(room.code);
              if (room.phase === "terminated") avoidance.refundUnrecordedMatch(store, room);
            }
            if (b.type === "avoidance" && b.role !== null && room.phase === "lobby")
              check(avoidance.balance(store, uid, b.faction !== undefined) > 0, b.faction !== undefined ? "暂无阵营卡" : "暂无回避卡");
            if (b.type === "start") avoidance.prepare(store, room);
            command(room, uid, b);
            if (b.type === "avoidance" && b.allocations)
              check(avoidance.choiceSize(room.avoidanceChoices[uid]) <= avoidance.balance(store, uid), "回避卡余额不足");
            if (b.type === "updateSettings") {
              const required = [];
              if (room.badgeEnabled && !auditBefore.badgeEnabled) required.push("badgeEnabled");
              if (room.scoreEnabled && (!scoringEnabled(auditBefore) || room.board !== auditBefore.board || room.capacity !== auditBefore.capacity))
                required.push("scoreEnabled");
              if (required.length && settingsProofs === undefined) {
                limit("room-password:" + uid, 12);
                roomPassword.verify(store, settingsPassword);
              } else {
                for (const key of required) roomPassword.verifyProof(store, auditBefore, key, settingsProofs?.[key]);
              }
            }
            if (b.type === "start") {
              avoidance.settle(store, room);
              avoidanceRewards.registerStart(store, room);
            } else if (["finishTools", "closeOffline"].includes(b.type) && room.phase === "ended" && room.result.winner === null) {
              avoidance.refundUnrecordedMatch(store, room);
            }
          }
          if (!details) details = actionDetails(room, uid, match[2], b);
          response = { code: room.code, accepted: true };
        }
        details = completeActionDetails(details, auditBefore, room);
        if (match?.[2] === "delete") store.remove(room.code);
        else {
          store.save(room, { before: auditBefore ?? null, action: match?.[2] === "commands" ? b.type : match?.[2] });
          if (path === "/api/rooms" || match?.[2] === "join") {
            store.visitRoom(uid, room.code);
            if (b.confirmNickname !== undefined) {
              check(b.confirmNickname === true && Number.isSafeInteger(b.profileVersion) && b.profileVersion >= 0, "请刷新资料后确认玩家昵称");
              const old = readProfile(store, uid);
              // Another device may already have confirmed a personal nickname.
              response.profile = old.nicknameConfirmed ? old : saveProfile(store, uid, { nickname: b.name, version: b.profileVersion });
            }
          }
        }
        store.addReceipt(uid, id, fingerprint, response);
        if (!(match?.[2] === "commands" && b.type === "avoidance")) store.db
          .prepare(
            "INSERT INTO admin_audit(action,code,reason,created,details) VALUES(?,?,?,?,?)",
          )
          .run(
            uid.startsWith("test:") ? "companion" : "player",
            room.code,
            "",
            Date.now(),
            JSON.stringify(details),
          );
        return response;
      });
      // Receipts store no role, action, or old view. Client fetches a fresh scoped view.
      send(200, result);
    } catch (e) {
      if (e.status === 429)
        res.setHeader("Retry-After", String(e.retryAfter || 60));
      send(e instanceof RuleError ? e.status : 500, {
        error:
          e instanceof RuleError ? e.message : "服务器处理失败，请稍后重试",
      });
    }
  });
  const honorTimer = setInterval(() => {
    try { honors.settleOrphaned(store); } catch (error) { console.error("Honor settlement failed", error.message); }
  }, 1000);
  honorTimer.unref();
  server.on("close", () => clearInterval(honorTimer));
  const metricsTimer = setInterval(() => metrics.flush(), 60000); metricsTimer.unref();
  server.on("close", () => clearInterval(metricsTimer));
  server.requestTimeout = 15000;
  return { server, store };
}
module.exports = { createApp };
