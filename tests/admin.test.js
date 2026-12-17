"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { createApp } = require("../server/app");
const { Companion } = require("../server/dev-panel/panel");
const key = "test-admin-key-" + "a".repeat(40);
const origin = "https://admin.example.com";
async function setup(t, opts = {}) {
  const app = createApp({
    database: ":memory:",
    adminOrigin: origin,
    adminKey: key,
    exchangeCode: async (code) => code,
    ...opts,
  });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await new Promise((r) => app.server.close(r));
    app.store.close();
  };
  t.after(close);
  let cookie = "";
  async function raw(path, data, extra = {}) {
    const r = await new Promise((resolve, reject) => {
      const request = require("node:http").request(
        {
          hostname: "127.0.0.1",
          port: app.server.address().port,
          path,
          method: data ? "POST" : "GET",
          headers: {
            Host: "admin.example.com",
            Origin: origin,
            Cookie: cookie,
            "Content-Type": "application/json",
            "Idempotency-Key": randomUUID(),
            ...extra,
          },
        },
        (response) => {
          let text = "";
          response.on("data", (chunk) => (text += chunk));
          response.on("end", () =>
            resolve({
              status: response.statusCode,
              ok: response.statusCode < 400,
              headers: {
                get(name) {
                  const value = response.headers[name];
                  return Array.isArray(value) ? value[0] : value;
                },
              },
              json: async () => JSON.parse(text),
            }),
          );
        },
      );
      request.on("error", reject);
      request.end(data ? JSON.stringify(data) : undefined);
    });
    if (r.headers.get("set-cookie"))
      cookie = r.headers.get("set-cookie").split(";")[0];
    return r;
  }
  async function api(path, data, extra) {
    const r = await raw(path, data, extra);
    const b = await r.json();
    if (!r.ok) throw Object.assign(new Error(b.error), { status: r.status });
    return b;
  }
  const login = () => api("/api/admin/login", { key });
  const player = async (name) =>
    (await api("/api/login", { code: name })).token;
  const auth = (token) => ({ Authorization: "Bearer " + token });
  const room = async () => {
    const token = await player(randomUUID());
    const { code } = await api("/api/rooms", { name: "真人" }, auth(token));
    return { code, token };
  };
  const action = (code, type, extra = {}) =>
    api("/api/admin/rooms/" + code, {
      action: type,
      stage: app.store.get(code)?.stage,
      ...(["test-on", "clear-testers"].includes(type) ? {} : { confirm: true }),
      reason: "验证管理操作",
      ...extra,
    });
  return { app, raw, api, login, player, auth, room, action, close };
}

function managedPanel(a, options = {}, cookie) {
  return new Companion({
    managed: true,
    request: (path, token, data, id) =>
      a.api(path === "/api/dev-login" ? "/api/admin/actors" : path, data, {
        ...(token ? { ...a.auth(token), "X-Companion-Actor": "1" } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...(id ? { "Idempotency-Key": id } : {}),
      }),
    ...options,
  });
}

test("重新部署保留管理员和陪测归属、未确认请求；退出和更换密钥仍撤销管理会话", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shadowtable-companion-restart-"));
  const database = join(dir, "test.sqlite");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const a = await setup(t, { database });
  const cookie = (await a.raw("/api/admin/login", { key })).headers.get("set-cookie").split(";")[0];
  const { code } = await a.room();
  await a.action(code, "test-on");
  let saved;
  const c = managedPanel(a, { save: state => { saved = structuredClone(state); } });
  const actor = await c.add(code);
  const request = c.request;
  c.request = async (...args) => {
    await request(...args);
    throw new Error("回执丢失");
  };
  await assert.rejects(c.command(actor, "ready", { ready: true }), /回执丢失/);
  const pendingId = saved.actors[0].pending.id;
  await a.close();

  const b = await setup(t, { database });
  assert.equal((await b.api("/api/admin/session", undefined, { Cookie: cookie })).authenticated, true);
  const restored = managedPanel(b, { state: saved }, cookie);
  await restored.refresh();
  assert.equal(restored.actors[0].room.me.ready, true);
  assert.equal(restored.actors[0].pending.id, pendingId);
  await restored.retry(restored.actors[0]);
  assert.equal(restored.actors[0].pending, null);
  assert.equal(b.app.store.db.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='companion' AND json_extract(details,'$.command')='ready'").get().n, 1);
  await b.api("/api/admin/logout", {}, { Cookie: cookie });
  await b.close();

  const d = await setup(t, { database });
  assert.equal((await d.raw("/api/admin/rooms", undefined, { Cookie: cookie })).status, 401);
  const otherCookie = (await d.raw("/api/admin/login", { key })).headers.get("set-cookie").split(";")[0];
  await d.close();
  const rotated = await setup(t, { database, adminKey: key + "rotated" });
  assert.equal((await rotated.raw("/api/admin/rooms", undefined, { Cookie: otherCookie })).status, 401);
  await rotated.close();
  const reverted = await setup(t, { database });
  assert.equal((await reverted.raw("/api/admin/rooms", undefined, { Cookie: otherCookie })).status, 401);
  await reverted.close();
});

test("后台登录和每次使用都将会话与 Cookie 的有效期延至 30 天后", async (t) => {
  const day = 86400000;
  let now = Date.now();
  const a = await setup(t, { clock: () => now });
  const expiry = () => a.app.store.db.prepare("SELECT expires FROM admin_sessions").get().expires;
  const login = await a.raw("/api/admin/login", { key });
  const cookie = login.headers.get("set-cookie");
  assert.match(cookie, /Max-Age=2592000(?:;|$)/);
  assert.equal(expiry(), now + 30 * day);

  // A still-valid session from the previous eight-hour policy renews on first use.
  a.app.store.db.prepare("UPDATE admin_sessions SET expires=?").run(now + 8 * 3600000);
  now += 3600000;
  for (const path of ["/api/admin/session", "/api/admin/rooms"]) {
    const response = await a.raw(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("set-cookie"), cookie);
    assert.equal(expiry(), now + 30 * day);
    now += 29 * day;
  }

  const expires = expiry();
  const denied = await a.raw("/api/admin/rooms", undefined, { "Sec-Fetch-Site": "cross-site" });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("set-cookie"), undefined);
  assert.equal(expiry(), expires);
  now = expires;
  const expired = await a.raw("/api/admin/session");
  assert.equal((await expired.json()).authenticated, false);
  assert.equal(expired.headers.get("set-cookie"), undefined);
  assert.equal(expiry(), expires);
});

test("旧版管理员会话过期后，原 Cookie 与陪测令牌不能继续操作", async (t) => {
  let now = Date.now();
  const a = await setup(t, { clock: () => now });
  await a.login();
  const { code } = await a.room();
  await a.action(code, "test-on");
  const c = managedPanel(a);
  const actor = await c.add(code);
  a.app.store.db.prepare("UPDATE admin_sessions SET expires=?").run(now + 8 * 3600000);
  now += 8 * 3600000;
  assert.equal((await a.api("/api/admin/session")).authenticated, false);
  await assert.rejects(c.command(actor, "ready", { ready: true }), error => error.status === 401);
  await a.login();
  await assert.rejects(c.retry(actor), error => error.status === 403);
  await c.clearPlayers();
  assert.equal(a.app.store.get(code).players.length, 1);
});

test("失效陪测与未确认请求可通过管理权限清空，保留真人及其他房间，空本地记录也可清理服务器", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  const other = await a.room();
  await a.action(code, "test-on");
  await a.action(other.code, "test-on");
  const c = managedPanel(a), d = managedPanel(a);
  const actor = await c.add(code), otherActor = await d.add(other.code);
  const spectator = await a.player("spectator");
  await a.api(`/api/rooms/${code}/join`, { name: "真人围观", requireSeat: false }, a.auth(spectator));
  const room = a.app.store.get(code);
  const human = room.players.find(p => p.uid === room.host);
  // Mark an existing real player as a spectator to cover both collections.
  const watcher = room.players.find(p => p.uid !== human.uid && !p.uid.startsWith("test:"));
  room.players = room.players.filter(p => p !== watcher);
  room.spectators = [watcher];
  a.app.store.save(room);
  const request = c.request;
  c.request = async (...args) => { await request(...args); throw new Error("回执丢失"); };
  await assert.rejects(c.command(actor, "ready", { ready: true }), /回执丢失/);
  c.request = request;
  a.app.store.db.prepare("UPDATE sessions SET expires=? WHERE uid LIKE ?").run(Date.now() - 1, `test:${code}:%`);
  await a.login();
  await c.refresh();
  assert.equal(actor.unavailable, true);
  assert.ok(actor.pending);
  await c.clearPlayers();
  const cleared = a.app.store.get(code);
  assert.equal(cleared.host, human.uid);
  assert.deepEqual(cleared.players, [human]);
  assert.equal(cleared.spectators.length, 1);
  assert.equal(cleared.spectators[0].name, "真人围观");
  assert.equal(c.actors.length, 0);
  assert.equal(a.app.store.db.prepare("SELECT count(*) AS n FROM sessions WHERE uid LIKE ?").get(`test:${code}:%`).n, 0);
  assert.ok(a.app.store.get(other.code).players.some(p => p.name === otherActor.name));
  await c.add(code);
  const noLocalActors = managedPanel(a, { state: { code, actors: [] } });
  await noLocalActors.clearPlayers();
  assert.equal(a.app.store.get(code).players.length, 1);
  assert.equal((await a.api(`/api/rooms/${code}`, undefined, a.auth(token))).me.isHost, true);
  await c.add(code);
  await a.action(code, "delete");
  await c.clearPlayers();
  assert.deepEqual(c.actors, []);
});

test("清空响应丢失后跨刷新重试原编号，不重复清理新陪测或重复审计", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code } = await a.room();
  await a.action(code, "test-on");
  let saved;
  const c = managedPanel(a, { save: state => { saved = structuredClone(state); } });
  await c.add(code);
  const request = c.request;
  c.request = async (...args) => {
    const result = await request(...args);
    if (args[2]?.action === "clear-testers") throw new Error("回执丢失");
    return result;
  };
  await assert.rejects(c.clearPlayers(), /回执丢失/);
  const id = saved.cleanup.requestId;
  assert.equal(c.actors.length, 1);
  await assert.rejects(c.add(code), /重试清空/);
  const newPanel = managedPanel(a);
  await newPanel.add(code);
  await a.login();
  const restored = managedPanel(a, { state: saved });
  assert.equal(restored.cleanup.requestId, id);
  await restored.clearPlayers();
  assert.equal(restored.cleanup, null);
  assert.deepEqual(restored.actors, []);
  assert.equal(a.app.store.get(code).players.length, 2);
  assert.equal(a.app.store.db.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='clear-testers'").get().n, 1);
  const invalidReuse = { ...saved.cleanup, stage: "different-stage" };
  await assert.rejects(a.api(`/api/admin/rooms/${code}`, invalidReuse), error => error.status === 409);
});

test("陪测台可在真人房主的十二骑士局中重新发牌，回执重试不重复开局，放弃的局不入战绩", async t => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  const room = () => a.app.store.get(code);
  const path = `/api/rooms/${code}/commands`;
  const host = (type, extra = {}) => a.api(path, { type, stage: room().stage, ...extra }, a.auth(token));
  await host("configure", { board: "knights", capacity: 12 });
  await a.action(code, "test-on");
  const panel = managedPanel(a);
  const actor = await panel.add(code);
  const restart = () => panel.command(actor, "restartPlaytest", { confirm: true });
  await assert.rejects(restart, e => e.status === 409);
  await panel.fill();
  await panel.batch("ready");
  await host("ready", { ready: true });
  await host("start");
  await host("beginActivity", { kind: "vote", team: [1, 2, 3] });
  await panel.refresh();
  await panel.command(actor, "submit", { value: "approve" });
  const before = room();
  assert.equal(before.submissions[before.players[1].uid], "approve");
  await assert.rejects(host("restartPlaytest", { confirm: true }), e => e.status === 403);
  await assert.rejects(panel.command(actor, "restartPlaytest"), /请确认/);
  assert.equal(room().stage, before.stage);
  const request = panel.request;
  panel.request = async (...args) => {
    await request(...args);
    throw new Error("回执丢失");
  };
  await assert.rejects(restart, /回执丢失/);
  panel.request = request;
  assert.equal(panel.restartActor(), actor);
  await panel.retry(actor);
  await panel.refresh();
  const next = room();
  assert.equal(next.game, before.game + 1);
  assert.notEqual(next.stage, before.stage);
  assert.notEqual(next.matchId, before.matchId);
  for (const field of ["host", "board", "capacity", "players", "recordPurpose", "scoreEnabled", "fairyEnabled", "flexible"])
    assert.deepEqual(next[field], before[field]);
  assert.equal(next.phase, "tools");
  assert.equal(next.round, 1);
  assert.equal(next.activity, null);
  assert.deepEqual(next.history, []);
  assert.deepEqual(next.submissions, {});
  assert.deepEqual(next.knights.initialRoles, next.roles);
  assert.deepEqual(next.replay.events, []);
  assert.ok(panel.actors.every(p => p.room.game === next.game && p.secret.stage === next.stage));
  await assert.rejects(panel.request(path, actor.token, { type: "restartPlaytest", confirm: true, stage: before.stage }), e => e.status === 409);
  await host("finishTools", { winner: "good" });
  await panel.refresh();
  await assert.rejects(restart, e => e.status === 409);
  const db = a.app.store.db;
  assert.deepEqual(db.prepare("SELECT id FROM matches").all().map(m => m.id), [next.matchId]);
  for (const table of ["match_players", "match_scores", "match_events", "match_fun_stats", "avoidance_reward_matches"])
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE match_id=?`).get(before.matchId).n, 0, table);
  assert.equal(db.prepare("SELECT count(*) AS n FROM avoidance_reward_matches WHERE match_id=?").get(next.matchId).n, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM admin_audit WHERE json_extract(details,'$.command')='restartPlaytest'").get().n, 1);
});

test("失效陪测房主可结束并重开后清空，真人房主的进行中对局及唯一陪测房主保持不变", async (t) => {
  const a = await setup(t);
  await a.login();
  for (const phase of ["tools", "terminated", "ended", "human-host", "no-human"]) {
    const { code, token } = await a.room();
    await a.action(code, "test-on");
    const c = managedPanel(a);
    const bot = await c.add(code);
    await c.fill();
    const hostCommand = (type, extra = {}, actorToken = token) => a.api(`/api/rooms/${code}/commands`, {
      type, stage: a.app.store.get(code).stage, ...extra,
    }, a.auth(actorToken));
    await hostCommand("ready", { ready: true });
    await c.batch("ready");
    if (phase !== "human-host") await hostCommand("transfer", { seat: bot.room.me.seat });
    if (phase === "no-human") await hostCommand("leave");
    else {
      const hostToken = phase === "human-host" ? token : bot.token;
      await hostCommand("start", { flexible: true }, hostToken);
      if (["ended", "terminated"].includes(phase))
        await hostCommand(phase === "ended" ? "finishTools" : "terminate", { winner: "good" }, hostToken);
    }
    const before = a.app.store.get(code);
    if (["human-host", "no-human"].includes(phase)) {
      const path = `/api/admin/rooms/${code}`;
      const input = { action: "clear-testers", stage: before.stage,
        requestId: randomUUID(), resetCompanionHost: true };
      await assert.rejects(a.api(path, input), error => error.status === 400);
      await assert.rejects(a.api(path, { ...input, confirm: true, stage: "stale" }), error => error.status === 409);
      await assert.rejects(c.clearPlayers(), /请先/);
      assert.deepEqual(a.app.store.get(code), before);
      assert.equal(c.actors.length, 5);
      assert.equal(a.app.store.db.prepare("SELECT count(*) AS n FROM sessions WHERE uid LIKE ?").get(`test:${code}:%`).n, 5);
    } else {
      a.app.store.db.prepare("DELETE FROM sessions WHERE uid LIKE ?").run(`test:${code}:%`);
      await c.clearPlayers();
      const room = a.app.store.get(code);
      assert.equal(room.phase, "lobby");
      assert.equal(room.players.length, 1);
      assert.equal(room.host, room.players[0].uid);
      assert.equal(room.players[0].ready, false);
      await c.add(code);
      assert.equal(c.actors.length, 1);
    }
  }
});
test("管理平台默认关闭，生产配置要求 HTTPS 和长密钥", async (t) => {
  const a = await setup(t, { adminKey: "" });
  assert.equal((await a.raw("/admin")).status, 404);
  assert.throws(
    () =>
      createApp({
        database: ":memory:",
        adminOrigin: origin,
        adminKey: "short",
      }),
    /至少32/,
  );
});
test("管理员认证、来源校验、安全 Cookie、退出失效；玩家令牌不能访问管理接口", async (t) => {
  const a = await setup(t);
  assert.equal((await a.raw("/admin")).status, 200);
  assert.equal((await a.raw("/api/admin/rooms")).status, 401);
  assert.equal(
    (
      await a.raw(
        "/api/admin/login",
        { key },
        { Origin: "https://evil.example" },
      )
    ).status,
    403,
  );
  assert.equal((await a.raw("/api/admin/login", { key: "wrong" })).status, 401);
  const r = await a.raw("/api/admin/login", { key });
  assert.match(
    r.headers.get("set-cookie"),
    /HttpOnly; SameSite=Strict.*Secure/,
  );
  assert.equal((await a.raw("/api/admin/rooms")).status, 200);
  assert.equal(
    (await a.raw("/api/admin/rooms", undefined, { Host: "evil.example" }))
      .status,
    403,
  );
  assert.equal((await a.raw("/admin/companion")).status, 200);
  assert.equal(
    (await a.raw("/api/admin/logout", {}, { Origin: "https://evil.example" }))
      .status,
    403,
  );
  await a.api("/api/admin/logout", {});
  assert.equal((await a.raw("/api/admin/rooms")).status, 401);
  const token = await a.player("human");
  assert.equal(
    (await a.raw("/api/admin/rooms", undefined, a.auth(token))).status,
    401,
  );
});
test("现有房间开启陪测，绑定房间与管理员，关闭/退出阻止继续使用", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  const other = await a.room();
  await assert.rejects(
    a.api("/api/admin/actors", { code }),
    (e) => e.status === 403,
  );
  await a.action(code, "test-on");
  assert.equal(
    (await a.api("/api/rooms/" + code, undefined, a.auth(token))).testRoom,
    true,
  );
  const request = (path, actorToken, data, id) =>
    a.api(path === "/api/dev-login" ? "/api/admin/actors" : path, data, {
      ...a.auth(actorToken),
      ...(id ? { "Idempotency-Key": id } : {}),
    });
  const c = new Companion({ request });
  await c.add(code);
  await c.fill();
  assert.equal(c.actors.length, 5);
  await c.batch("ready");
  assert.equal(
    (await a.api("/api/rooms/" + code, undefined, a.auth(token))).me.ready,
    false,
  );
  const bot = c.actors[0].token;
  await assert.rejects(
    a.api(
      "/api/rooms/" + other.code + "/join",
      { name: "跨房间" },
      a.auth(bot),
    ),
    (e) => e.status === 403,
  );
  await assert.rejects(
    a.api("/api/rooms", { name: "新房" }, a.auth(bot)),
    (e) => e.status === 403,
  );
  await assert.rejects(
    a.api("/api/rooms/" + code, undefined, { ...a.auth(bot), Cookie: "" }),
    (e) => e.status === 401,
  );
  await assert.rejects(a.action(code, "test-off"), (e) => e.status === 409);
  const hostCommand = (type, extra = {}) =>
    a.api(
      "/api/rooms/" + code + "/commands",
      { type, stage: a.app.store.get(code).stage, ...extra },
      a.auth(token),
    );
  await hostCommand("ready", { ready: true });
  await hostCommand("start");
  await c.refresh();
  assert.ok(c.actors.every((actor) => actor.secret));
  await c.batch("confirm");
  assert.equal(
    (await a.api("/api/rooms/" + code, undefined, a.auth(token))).me.submitted,
    false,
  );
  await assert.rejects(
    a.api("/api/admin/actors", { code }),
    (e) => e.status === 403,
  );
  await a.api("/api/admin/logout", {});
  await assert.rejects(
    a.api("/api/rooms/" + code, undefined, a.auth(bot)),
    (e) => e.status === 401,
  );
  await a.login();
  await assert.rejects(
    a.api("/api/rooms/" + code, undefined, a.auth(bot)),
    (e) => e.status === 403,
  );
  await assert.rejects(
    a.action(code, "clear-testers"),
    (e) => e.status === 409,
  );
  await a.action(code, "terminate");
  await a.action(code, "rematch");
  await a.action(code, "clear-testers");
  await a.action(code, "test-off");
  assert.equal(a.app.store.get(code).players.length, 1);
  assert.equal(a.app.store.get(code).players[0].uid.startsWith("wx:"), true);
});
test("同域网页登录 Cookie 不干扰陪测入座、恢复重试和操作，管理员与房间校验仍生效", async (t) => {
  const a = await setup(t, {
    webOrigin: origin,
    webWechatLogin: true,
    wechatCode: async () => ({ mime: "image/png", bytes: Buffer.from("test-qr") }),
  });
  const login = await a.raw("/api/admin/login", { key });
  const adminCookie = login.headers.get("set-cookie").split(";")[0];
  const { code, token } = await a.room();
  const other = await a.room();
  await a.action(code, "test-on");
  const webPlayer = await a.player("web-player");
  async function browserLogin(player) {
    const qr = await a.raw("/api/web-auth/requests", {}, { Cookie: adminCookie });
    const { id } = await qr.json();
    const binding = qr.headers.get("set-cookie").split(";")[0];
    for (const action of ["inspect", "confirm"])
      await a.api(`/api/web-auth/requests/${id}/${action}`, {}, {
        ...a.auth(player), Cookie: "",
      });
    const claimed = await a.raw(`/api/web-auth/requests/${id}/claim`, {}, { Cookie: binding });
    assert.equal(claimed.status, 200);
    return claimed.headers.get("set-cookie").split(";")[0];
  }
  let webCookie = await browserLogin(webPlayer);
  let saved;
  const request = (path, actorToken, data, id) =>
    a.api(path === "/api/dev-login" ? "/api/admin/actors" : path, data, {
      Cookie: `${adminCookie}; ${webCookie}`,
      ...a.auth(actorToken),
      ...(id ? { "Idempotency-Key": id } : {}),
    });
  const c = new Companion({ request, save: state => { saved = structuredClone(state); } });
  await c.add(code);
  await c.fill();
  assert.equal(c.actors.length, 5);
  assert.ok(c.actors.every(actor => actor.room?.me.seat && !actor.error));
  const bot = c.actors[0];
  c.request = async (...args) => {
    await request(...args);
    throw new Error("回执丢失");
  };
  await assert.rejects(c.command(bot, "ready", { ready: true }), /回执丢失/);
  const pendingId = saved.actors[0].pending.id;
  webCookie = await browserLogin(await a.player("another-web-player"));
  const restored = new Companion({ state: saved, request });
  await restored.refresh();
  assert.equal(restored.actors[0].pending.id, pendingId);
  await restored.retry(restored.actors[0]);
  await restored.batch("ready");
  await restored.refresh();
  assert.ok(restored.actors.every(actor => actor.room.me.ready && !actor.pending && !actor.error));
  assert.equal((await a.api("/api/rooms/" + code, undefined, {
    ...a.auth(token), Cookie: adminCookie,
  })).me.ready, false);
  await assert.rejects(request("/api/me/profile", token), e => e.status === 409);
  const hostCommand = async (type, extra = {}) => a.api(`/api/rooms/${code}/commands`, {
    type, stage: a.app.store.get(code).stage, ...extra,
  }, { ...a.auth(token), Cookie: adminCookie });
  await hostCommand("ready", { ready: true });
  await hostCommand("start");
  await restored.refresh();
  assert.ok(restored.actors.every(actor => actor.secret && !actor.error));
  await restored.batch("confirm");
  assert.equal((await a.api("/api/rooms/" + code, undefined, {
    ...a.auth(token), Cookie: adminCookie,
  })).me.submitted, false);

  // Expired and unrecognised player cookies must not invalidate administrator-owned actors.
  a.app.store.db.prepare("UPDATE web_sessions SET expires=?").run(Date.now() - 1);
  await restored.refresh();
  assert.ok(restored.actors.every(actor => actor.room && !actor.error));
  await assert.rejects(request("/api/me/profile", token), e => e.status === 401);
  webCookie = "__Host-shadowtable_web=" + "f".repeat(64);
  await restored.refresh();
  assert.ok(restored.actors.every(actor => actor.room && !actor.error));
  await assert.rejects(request(`/api/rooms/${other.code}`, bot.token), e => e.status === 403);
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
    ...a.auth(bot.token), Cookie: webCookie,
  }), e => e.status === 401);
  for (const extra of [{ Host: "evil.example" }, { "Sec-Fetch-Site": "cross-site" }])
    await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
      ...a.auth(bot.token), Cookie: `${adminCookie}; ${webCookie}`, ...extra,
    }), e => e.status === 403);
  await assert.rejects(a.api(`/api/rooms/${code}/commands`, {
    type: "submit", stage: a.app.store.get(code).stage, value: "confirm",
  }, { ...a.auth(bot.token), Cookie: `${adminCookie}; ${webCookie}`, Origin: "https://evil.example" }),
  e => e.status === 403);
  const secondAdmin = await a.raw("/api/admin/login", { key }, { Cookie: "" });
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
    ...a.auth(bot.token), Cookie: `${secondAdmin.headers.get("set-cookie").split(";")[0]}; ${webCookie}`,
  }), e => e.status === 403);
  webCookie = await browserLogin(await a.player("fresh-web-player"));
  a.app.store.db.prepare("UPDATE sessions SET expires=? WHERE uid LIKE ?")
    .run(Date.now() - 1, `test:${code}:%`);
  const staleHeaders = { ...a.auth(bot.token), Cookie: `${adminCookie}; ${webCookie}` };
  // Reproduce the misleading player-cookie error, then verify explicit actor requests.
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, staleHeaders), e => e.status === 409);
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
    ...staleHeaders, "X-Companion-Actor": "1",
  }), e => e.status === 401 && /陪测登录已失效/.test(e.message));
  await assert.rejects(a.api(`/api/rooms/${code}/commands`, {
    type: "submit", stage: a.app.store.get(code).stage, value: "confirm",
  }, { ...staleHeaders, "X-Companion-Actor": "1" }), e => e.status === 401);
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
    ...a.auth(token), Cookie: `${adminCookie}; ${webCookie}`, "X-Companion-Actor": "1",
  }), e => e.status === 401);
  assert.equal(a.app.store.get(code).submissions[a.app.store.get(code).host], undefined);
  await a.api("/api/admin/logout", {}, { Cookie: adminCookie });
  await assert.rejects(a.api(`/api/rooms/${code}`, undefined, {
    ...staleHeaders, "X-Companion-Actor": "1",
  }), e => e.status === 401);
});
test("在线陪测不归档个人对局数据，接口仍绑定管理会话与测试房间", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  await a.action(code, "test-on");
  const panel = new Companion({ request: (path, actorToken, data, id) =>
    a.api(path === "/api/dev-login" ? "/api/admin/actors" : path, data,
      { ...a.auth(actorToken), ...(id ? { "Idempotency-Key": id } : {}) }) });
  await panel.add(code);await panel.fill();
  const hostCommand = (type, extra = {}) => a.api("/api/rooms/" + code + "/commands",
    {type, stage:a.app.store.get(code).stage, ...extra}, a.auth(token));
  await a.api("/api/admin/room-password", { password: "test-password" });
  await hostCommand("updateSettings", {board:"classic",capacity:6,visible:false,scoreEnabled:true,settingsPassword:"test-password"});
  await panel.refresh();await panel.batch("ready");await hostCommand("ready",{ready:true});
  await hostCommand("start",{flexible:true});
  const room=a.app.store.get(code);
  room.roles=Object.fromEntries(room.players.map((p,i)=>[p.uid,["morgana","merlin","percival","servant","servant","assassin"][i]]));
  room.fun.initialRoles={...room.roles};a.app.store.save(room);
  const body={type:"finishTools",stage:room.stage,scoreReason:"assassination",scoreTarget:4},id=randomUUID();
  for(let i=0;i<2;i++) await a.api("/api/rooms/"+code+"/commands",body,{...a.auth(token),"Idempotency-Key":id});
  for(const [i,actor] of panel.actors.entries()) {
    const auth=a.auth(actor.token),uid=room.players[i+1].uid;
    const profile=await a.api("/api/me/profile",undefined,auth);
    assert.equal(profile.identityType,"test");assert.equal(profile.leaderboardVisible,true);
    await a.api("/api/me/profile",{nickname:actor.name,version:profile.version},auth);
    const stats=await a.api("/api/me/stats",undefined,auth);
    const matches=await a.api("/api/me/matches?scored=1",undefined,auth);
    assert.equal(stats.total,0);assert.equal(stats.score.games,0);
    assert.deepEqual(stats.byRole,[]);assert.deepEqual(stats.byFaction,[]);assert.deepEqual(stats.byBoard,[]);
    assert.equal(matches.total,0);assert.deepEqual(matches.records,[]);
    assert.deepEqual(stats.fun.metrics,[]);
    assert.deepEqual(stats,JSON.parse(JSON.stringify(a.app.store.statsFor(uid))));
    for(const metric of ["points","games","overall"]) {
      const board=await a.api("/api/leaderboard?metric="+metric+"&nearby=1",undefined,auth);
      assert.equal(board.me.status,"unsupported");assert.equal(board.me.rank,null);
      assert.equal(board.me.total,stats.total);assert.ok(board.rows.every(row=>!row.isSelf));
      assert.equal(board.eligibleCount,0);assert.deepEqual(board.nearby,[]);
    }
    const funBoard=await a.api("/api/leaderboard?metric=fun_merlin_evade&nearby=1",undefined,auth);
    assert.equal(funBoard.me.status,"unsupported");assert.equal(funBoard.me.count,0);
    const filtered=await a.api("/api/me/matches?fun=merlin_evade&mode=classic",undefined,auth);
    assert.equal(filtered.total,0);
    assert.equal((await a.api("/api/me/rooms",undefined,auth)).rooms.length,1);
    assert.equal((await a.api("/api/me/score-adjustments",undefined,auth)).total,0);
    assert.doesNotMatch(JSON.stringify({stats,matches}),/test:|wx:|"uid"/);
  }
  const bot=panel.actors[0],auth=a.auth(bot.token);
  await a.api("/api/me/leaderboard-visibility",{leaderboardVisible:false},auth);
  assert.equal((await a.api("/api/me/profile",undefined,auth)).leaderboardVisible,false);
  assert.equal((await a.api("/api/leaderboard",undefined,auth)).me.status,"unsupported");
  await a.api("/api/me/leaderboard-visibility",{leaderboardVisible:true},auth);
  assert.equal((await a.api("/api/me/profile",undefined,auth)).leaderboardVisible,true);
  assert.equal((await a.api("/api/leaderboard",undefined,auth)).me.status,"unsupported");
  await hostCommand("rematch");
  assert.equal((await a.api("/api/me/matches",undefined,auth)).total,0);
  const other=await a.room();
  await assert.rejects(a.api("/api/rooms/"+other.code,undefined,auth),e=>e.status===403);
  await assert.rejects(a.api("/api/rooms",{name:"越界创建"},auth),e=>e.status===403);
  await assert.rejects(a.api("/api/me/stats",undefined,{...auth,Cookie:""}),e=>e.status===401);
  await a.api("/api/admin/logout",{});await a.login();
  await assert.rejects(a.api("/api/me/stats",undefined,auth),e=>e.status===403);
  await a.action(code,"clear-testers");
  assert.equal(a.app.store.matchesFor(room.players[1].uid).total,0);
  assert.deepEqual(a.app.store.statsFor(room.players[1].uid).fun.metrics,[]);
  assert.equal(a.app.store.statsFor(room.host).total,1);
  await assert.rejects(a.api("/api/me/matches",undefined,auth),e=>e.status===401);
});
test("六人测试房间的管理陪测可投 MVP/SVP，真人获奖留在个人趣味记录", async (t) => {
  const a = await setup(t); await a.login();
  const { code, token } = await a.room(); await a.action(code, "test-on");
  const panel = new Companion({ request: (path, actorToken, data, id) =>
    a.api(path === "/api/dev-login" ? "/api/admin/actors" : path, data,
      { ...a.auth(actorToken), ...(id ? { "Idempotency-Key": id } : {}) }) });
  await panel.add(code); await panel.fill();
  const hostCommand = (type, extra = {}, id = randomUUID()) => a.api(`/api/rooms/${code}/commands`,
    { type, stage: a.app.store.get(code).stage, ...extra }, { ...a.auth(token), "Idempotency-Key": id });
  await a.api("/api/admin/room-password", { password: "test-password" });
  await hostCommand("updateSettings", { board: "classic", capacity: 6, visible: false, scoreEnabled: true, settingsPassword: "test-password" });
  await panel.refresh(); await panel.batch("ready"); await hostCommand("ready", { ready: true });
  await hostCommand("start", { flexible: true });
  const room = a.app.store.get(code);
  room.roles = Object.fromEntries(room.players.map((p, i) => [p.uid,
    ["morgana", "merlin", "percival", "servant", "servant", "assassin"][i]]));
  room.fun.initialRoles = { ...room.roles }; a.app.store.save(room);
  await hostCommand("finishTools", { scoreReason: "assassination", scoreTarget: 4 });
  const matchId = a.app.store.get(code).matchRecord.id;
  assert.equal((await a.api(`/api/rooms/${code}`, undefined, a.auth(token))).honors.canStart, true);
  await hostCommand("honorStart", { matchId }); await panel.refresh();
  const first = panel.actors[0];
  assert.equal(first.room.honors.canVote, true); assert.equal(first.room.honors.total, 6);
  assert.equal(first.room.honors.groups[0].players.find(p => p.seat === 2).disabled, true);
  await assert.rejects(a.api(`/api/rooms/${code}/commands`,
    { type: "honorVote", stage: room.stage, matchId, mvp: 3, svp: 1 },
    { ...a.auth(first.token), Cookie: "" }), e => e.status === 401);
  await assert.rejects(panel.command(first, "honorVote", { matchId, mvp: 2, svp: 1 }), /不能投自己/);
  const receipt = randomUUID();
  for (let n = 0; n < 2; n++) await hostCommand("honorVote", { matchId, mvp: 2, svp: 6 }, receipt);
  await panel.refresh();
  assert.equal(first.room.honors.completed, 1); assert.equal(first.room.honors.ballot, null);
  for (const [i, actor] of panel.actors.entries())
    await panel.command(actor, "honorVote", { matchId, mvp: i === 0 ? 3 : 2, svp: 1 });
  await panel.refresh();
  const result = (await a.api(`/api/rooms/${code}`, undefined, a.auth(token))).honors;
  assert.equal(result.status, "settled");
  assert.deepEqual(result.mvp.map(p => [p.seat, p.name, p.votes]), [[2, first.name, 5]]);
  assert.deepEqual(result.svp.map(p => [p.seat, p.votes]), [[1, 5]]);
  for (const actor of panel.actors) {
    assert.deepEqual(actor.room.honors, result);
    const stats = await a.api("/api/me/stats", undefined, a.auth(actor.token));
    assert.equal(stats.total, 0); assert.deepEqual(stats.fun.metrics, []);
    assert.equal((await a.api("/api/me/matches", undefined, a.auth(actor.token))).total, 0);
    const ranking = await a.api("/api/leaderboard?metric=fun_honor_mvp", undefined, a.auth(actor.token));
    assert.equal(ranking.me.status, "unsupported"); assert.deepEqual(ranking.rows, []);
  }
  const stats = await a.api("/api/me/stats", undefined, a.auth(token));
  assert.equal(stats.fun.metrics.find(p => p.id === "honor_svp").count, 1);
  const ranking = await a.api("/api/leaderboard?metric=fun_honor_svp", undefined, a.auth(token));
  assert.deepEqual(ranking.rows, []); assert.equal(ranking.me.count, 0);
  assert.equal(a.app.store.db.prepare("SELECT count(*) AS n FROM match_fun_stats WHERE uid LIKE 'test:%'").get().n, 0);
  assert.doesNotMatch(JSON.stringify(result), /test:|wx:|"uid"/);
});
test("房间概览先按全房最近活跃时间排序再分页，同一时间按房间号排序", async (t) => {
  let now = Date.now();
  const a = await setup(t, { clock: () => now });
  await a.login();
  const { newRoom } = require("../server/engine");
  const store = a.app.store;
  const codes = Array.from({ length: 51 }, (_, i) => String(100000 + i));
  for (const code of [...codes].reverse()) store.save(newRoom(code, "host", "房主"));

  now++;
  const changed = store.get(codes[1]);
  changed.players[0].ready = true;
  store.save(changed);
  now++;
  store.visitRoom("host", codes[50]);
  now++;
  await a.api("/api/admin/rooms/" + codes[2]);
  const first = await a.api("/api/admin/rooms");
  const next = await a.api("/api/admin/rooms?offset=50");
  const expected = [codes[1], codes[0], ...codes.slice(2)];
  assert.equal(first.total, codes.length);
  assert.deepEqual(first.rooms.map(room => room.code), expected.slice(0, 50));
  assert.deepEqual(next.rooms.map(room => room.code), expected.slice(50));
});

test("满7天的房间立即从后台隐藏，物理回收前也无法操作或新增陪测", async (t) => {
  let now = Date.now();
  const a = await setup(t, { clock: () => now });
  await a.login();
  const { code, token } = await a.room();
  await a.action(code, "test-on");
  const actor = await a.api("/api/admin/actors", { code });
  now += 7 * 86400000;
  const fresh = await a.room();
  const list = await a.api("/api/admin/rooms");
  assert.equal(list.total, 1);
  assert.deepEqual(list.rooms.map(room => room.code), [fresh.code]);
  assert.deepEqual((await a.api("/api/admin/audit")).rooms, [fresh.code]);
  assert.equal((await a.raw("/api/admin/rooms/" + code)).status, 410);
  await assert.rejects(a.action(code, "test-off"), { status: 410 });
  assert.equal((await a.raw("/api/admin/actors", { code })).status, 410);
  assert.equal((await a.raw("/api/rooms/" + code, undefined, a.auth(actor.token))).status, 410);
  assert.equal((await a.raw("/api/me/rooms/" + code, { action: "visit" }, a.auth(token))).status, 410);
  const store = a.app.store;
  assert.deepEqual(store.roomsFor(store.get(code).host), []);
  assert.equal(require("../server/retention").cleanup(store).rooms, 1);
  assert.equal((await a.raw("/api/rooms/" + code, undefined, a.auth(actor.token))).status, 401);
});

test("管理写操作原因选填，保留状态冲突检查与概览身份隔离", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code } = await a.room();
  await assert.rejects(
    a.action(code, "delete", { confirm: "wrong" }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    a.action(code, "delete", { reason: "x".repeat(201) }),
    (e) => e.status === 400,
  );
  await assert.rejects(
    a.action(code, "delete", { stage: "old" }),
    (e) => e.status === 409,
  );
  const room = a.app.store.get(code);
  room.phase = "identity";
  room.roles = { [room.host]: "SECRET_ROLE" };
  room.submissions = { [room.host]: "SECRET_VOTE" };
  a.app.store.save(room);
  await assert.rejects(a.action(code, "test-on"), (e) => e.status === 409);
  const list = await a.api("/api/admin/rooms");
  assert.doesNotMatch(JSON.stringify(list), /SECRET|wx:|token|openid/);
  assert.doesNotMatch(JSON.stringify(await a.api(`/api/admin/rooms/${code}`)), /SECRET|wx:|token|openid/);
  await a.action(code, "terminate", { reason: "" });
  assert.equal(a.app.store.get(code).phase, "terminated");
  await a.action(code, "rematch", { reason: undefined });
  assert.equal(a.app.store.get(code).phase, "lobby");
  await a.action(code, "delete");
  assert.equal(a.app.store.get(code), null);
  const audit = await a.api("/api/admin/audit");
  assert.ok(
    audit.entries.some((e) => e.action === "delete" && e.code === code),
  );
  assert.ok(audit.entries.some((e) => e.action === "terminate"));
});
for (const finalEnabled of [true, false]) {
  test(`管理后台中途${finalEnabled ? "开启" : "关闭"}计分，保留在途投票并按最终设置归档`, async t => {
    const a = await setup(t);
    const { enter, command } = require("../server/engine");
    const { code, token } = await a.room();
    const adminPath = "/api/admin/rooms/" + code;
    const scorePath = adminPath + "/scoring";
    const get = () => a.app.store.get(code);
    const makeChange = async enabled => {
      const { scoring } = await a.api(adminPath);
      return { enabled, target: scoring.target, revision: scoring.revision, confirm: true, requestId: randomUUID() };
    };
    const host = (type, fields = {}) => a.api(`/api/rooms/${code}/commands`,
      { type, stage: get().stage, ...fields }, a.auth(token));
    assert.equal((await a.raw(scorePath, {}, a.auth(token))).status, 401);
    await a.login();
    await host("ready", { ready: true });
    const lobbyRequest = await makeChange(true);
    await a.api(scorePath, lobbyRequest);
    assert.equal(get().players[0].ready, false);
    if (finalEnabled) await a.api(scorePath, await makeChange(false));
    const lobby = get();
    for (let seat = 2; seat <= lobby.capacity; seat++) enter(lobby, "wx:seat" + seat, "玩家" + seat);
    for (const player of lobby.players)
      command(lobby, player.uid, { type: "ready", ready: true, stage: lobby.stage });
    a.app.store.save(lobby);
    await host("start", { flexible: true });
    const request = await makeChange(finalEnabled);
    await host("beginActivity", { kind: "vote", team: [1, 2] });
    const votingStage = get().stage;
    await host("submit", { value: "approve" });
    const before = get();
    await assert.rejects(a.api(scorePath, { ...lobbyRequest, requestId: randomUUID() }), { status: 409 });
    const receipt = await a.api(scorePath, request);
    assert.deepEqual(await a.api(scorePath, request), receipt);
    const after = get();
    assert.deepEqual(after, { ...before, scoreEnabled: finalEnabled,
      adminScoreRevision: 1, updatedAt: after.updatedAt });
    const playerView = await a.api("/api/rooms/" + code, undefined, a.auth(token));
    assert.equal(playerView.scoreSettings.enabled, finalEnabled);
    assert.equal(playerView.scoreSettings.editable, false);
    assert.equal(playerView.scoreSettlement.length > 0, finalEnabled);
    const second = after.players[1];
    command(after, second.uid, { type: "submit", stage: votingStage, value: "reject" });
    assert.equal(after.submissions[before.host], "approve");
    assert.equal(after.submissions[second.uid], "reject");
    a.app.store.save(after);
    const settings = { visible: false, board: after.board, capacity: after.capacity, scoreEnabled: !finalEnabled };
    await assert.rejects(host("updateSettings", settings), { status: 409 });
    await assert.rejects(host("finishTools", { replace: true, [finalEnabled ? "funReason" : "scoreReason"]: "quest_fail" }), { status: 409 });
    assert.deepEqual(get().submissions, after.submissions);
    const nextChange = await makeChange(!finalEnabled);
    await assert.rejects(a.api(scorePath, { ...nextChange, revision: 0 }), { status: 409 });
    await host("finishTools", { replace: true, [finalEnabled ? "scoreReason" : "funReason"]: "quest_fail" });
    assert.equal(get().matchRecord.winner, "evil");
    assert.equal(a.app.store.statsFor(before.host).score.games, finalEnabled ? 1 : 0);
    await assert.rejects(a.api(scorePath, nextChange), { status: 409 });
    await a.action(code, "rematch");
    assert.equal((await a.api(adminPath)).scoring.enabled, finalEnabled);
    assert.equal((await a.api("/api/rooms/" + code, undefined, a.auth(token))).scoreSettings.enabled, finalEnabled);
    await assert.rejects(a.api(scorePath, nextChange), { status: 409 });
    const audit = await a.api("/api/admin/audit?code=" + code);
    const entries = audit.entries.filter(e => e.details.phaseAtChange === "teamVote");
    assert.equal(entries.length, 1);
    assert.equal(entries[0].details.game, 1);
    assert.equal(entries[0].details.before, !finalEnabled);
    assert.equal(entries[0].details.after, finalEnabled);
  });
}

for (const finalEnabled of [true, false]) {
  test(`后台中途${finalEnabled ? "开启" : "关闭"}徽章获取，按结算时的开关评定最强派西`, async t => {
    const a = await setup(t);
    const { enter, command } = require("../server/engine");
    const { code, token } = await a.room();
    const roomPath = "/api/admin/rooms/" + code, badgePath = roomPath + "/badges";
    const host = (type, fields = {}) => a.api(`/api/rooms/${code}/commands`,
      { type, stage: a.app.store.get(code).stage, ...fields }, a.auth(token));
    const change = ({ target, revision }, enabled) => ({ target, revision, enabled, confirm: true, requestId: randomUUID() });
    assert.equal((await a.raw(badgePath, {}, a.auth(token))).status, 401);
    await a.login();
    await host("configure", { board: "classic-court", capacity: 9 });
    await host("ready", { ready: true });
    const list = await a.api("/api/admin/rooms");
    const initial = change(list.rooms[0].badges, true);
    await assert.rejects(a.api(badgePath, { ...initial, confirm: false }), { status: 400 });
    await a.api(badgePath, initial);
    assert.equal(a.app.store.get(code).players[0].ready, false);
    if (finalEnabled) await a.api(badgePath, change((await a.api(roomPath)).badges, false));
    const lobby = a.app.store.get(code);
    for (let seat = 2; seat <= lobby.capacity; seat++) enter(lobby, "wx:seat" + seat, "玩家" + seat);
    for (const p of lobby.players) command(lobby, p.uid, { type: "ready", ready: true, stage: lobby.stage });
    a.app.store.save(lobby);
    await host("start", { flexible: true });
    const request = change((await a.api(roomPath)).badges, finalEnabled);
    await host("beginActivity", { kind: "vote", team: [1, 2, 3] });
    await host("submit", { value: "approve" });
    const before = a.app.store.get(code);
    await assert.rejects(a.api(badgePath, { ...initial, requestId: randomUUID() }), { status: 409 });
    const receipt = await a.api(badgePath, request);
    assert.deepEqual(await a.api(badgePath, request), receipt);
    const after = a.app.store.get(code);
    assert.deepEqual(after, { ...before, badgeEnabled: finalEnabled, adminBadgeRevision: 1, updatedAt: after.updatedAt });
    const view = await a.api("/api/rooms/" + code, undefined, a.auth(token));
    assert.deepEqual(view.badgeSettings, { enabled: finalEnabled, editable: false });
    const nextChange = change((await a.api(roomPath)).badges, !finalEnabled);
    await assert.rejects(a.api(badgePath, { ...nextChange, revision: 0 }), { status: 409 });
    const percival = after.players.find(p => after.roles[p.uid] === "percival");
    await host("finishTools", { replace: true, funReason: "assassination", funTarget: percival.seat });
    const board = await a.api("/api/leaderboard?metric=fun_percival_green&period=month", undefined, a.auth(token));
    assert.equal(board.rows[0].count, 1);
    const badge = await a.api("/api/leaderboard/badges/percival_green", undefined, a.auth(token));
    assert.deepEqual(badge.rows.map(r => [r.publicId, r.earned]), finalEnabled ? [[board.rows[0].publicId, true]] : []);
    await assert.rejects(a.api(badgePath, nextChange), { status: 409 });
    const audit = await a.api("/api/admin/audit?code=" + code);
    const entries = audit.entries.filter(e => e.details.phaseAtChange === "teamVote");
    assert.deepEqual(entries.map(e => [e.action, e.details.game, e.details.before, e.details.after]),
      [[finalEnabled ? "badge-on" : "badge-off", 1, !finalEnabled, finalEnabled]]);
    await a.action(code, "rematch");
    assert.equal((await a.api(roomPath)).badges.enabled, finalEnabled);
    assert.equal((await a.api("/api/rooms/" + code, undefined, a.auth(token))).badgeSettings.enabled, finalEnabled);
    await assert.rejects(a.api(badgePath, nextChange), { status: 409 });
  });
}

test("后台为进行中的旧局沿用开局规则，终止后锁定", async t => {
  const a = await setup(t);
  await a.login();
  const { code } = await a.room();
  const room = a.app.store.get(code);
  room.phase = "identity";
  delete room.scoreEnabled;
  a.app.store.save(room);
  const path = "/api/admin/rooms/" + code;
  const { scoring } = await a.api(path);
  const request = { target: scoring.target, revision: scoring.revision, enabled: true, confirm: true, requestId: randomUUID() };
  assert.equal(scoring.enabled, false);
  await assert.rejects(a.api(path + "/scoring", request), /积分功能启用前开局/);
  await a.action(code, "terminate");
  await assert.rejects(a.api(path + "/scoring", request), { status: 409 });
});

test("管理登录暴力尝试限流", async (t) => {
  const a = await setup(t);
  for (let i = 0; i < 10; i++)
    assert.equal((await a.raw("/api/admin/login", { key: "bad" })).status, 401);
  assert.equal((await a.raw("/api/admin/login", { key })).status, 429);
});

test("生产可用管理平台，开发入口仍关闭", async (t) => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  let a;
  try {
    assert.throws(
      () =>
        createApp({
          database: ":memory:",
          adminOrigin: "http://127.0.0.1",
          adminKey: key,
        }),
      /HTTPS/,
    );
    a = await setup(t, { devAuth: true, devPanel: true });
  } finally {
    if (original === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = original;
  }
  await a.login();
  assert.equal((await a.raw("/admin/companion")).status, 200);
  assert.equal((await a.raw("/dev")).status, 404);
  assert.equal((await a.raw("/api/dev-login", {})).status, 404);
});

test("操作记录按房间分页，保存玩家操作快照，重试不重复记账", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  const other = await a.room();
  await a.action(code, "test-on", { reason: " " });
  const actor = await a.api("/api/admin/actors", { code });
  await a.api(
    `/api/rooms/${code}/join`,
    { name: "陪测甲" },
    a.auth(actor.token),
  );
  const room = a.app.store.get(code);
  room.phase = "teamVote";
  room.stage = randomUUID();
  room.submissions = {};
  room.game = 2;
  room.round = 3;
  a.app.store.save(room);
  const request = {
    type: "submit",
    stage: room.stage,
    value: "reject",
    token: "DO_NOT_LOG",
  };
  const headers = { ...a.auth(token), "Idempotency-Key": randomUUID() };
  await a.api(`/api/rooms/${code}/commands`, request, headers);
  await a.api(`/api/rooms/${code}/commands`, request, headers);
  await a.api(
    `/api/rooms/${code}/commands`,
    { type: "submit", stage: room.stage, value: "approve" },
    a.auth(actor.token),
  );
  await assert.rejects(
    a.api(`/api/rooms/${code}/commands`, request, a.auth(token)),
  );
  const audit = await a.api(`/api/admin/audit?code=${code}`);
  assert.ok(audit.entries.every((entry) => entry.code === code));
  assert.ok(audit.rooms.includes(other.code));
  const grouped = await a.api(`/api/admin/audit?grouped=1&code=${code}`);
  assert.equal(grouped.displayFiltered, true);
  assert.equal(grouped.pageSize, 20);
  assert.equal(grouped.groups[0].entries.length, 2);
  assert.equal(grouped.groups[0].active, true);
  const votes = audit.entries.filter(
    (entry) => entry.details.command === "submit",
  );
  assert.equal(votes.length, 2);
  assert.equal(votes[0].action, "companion");
  assert.equal(votes[0].details.player.name, "陪测甲");
  assert.equal(votes[1].details.player.name, "真人");
  assert.equal(votes[1].details.player.seat, 1);
  assert.equal(votes[1].details.choice, "反对");
  assert.equal(votes[1].details.game, 2);
  assert.equal(votes[1].details.round, 3);
  assert.doesNotMatch(JSON.stringify(audit), /DO_NOT_LOG|wx:|test:/);
  const next = await a.api(`/api/admin/audit?code=${code}&offset=1`);
  assert.equal(next.entries[0].id, audit.entries[1].id);
  const platform = await a.api("/api/admin/audit?code=");
  assert.ok(platform.entries.every((entry) => entry.code === ""));
  await a.action(code, "delete", { reason: undefined });
  assert.ok(
    (await a.api(`/api/admin/audit?code=${code}`)).entries.some(
      (entry) => entry.details.choice === "反对",
    ),
  );
});

test("操作记录只列出现有房间，创建陪测账号不计入明细和分组分页", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code } = await a.room();
  const other = await a.room();
  await a.action(code, "test-on");
  const insert = a.app.store.db.prepare(
    "INSERT INTO admin_audit(action,code,reason,created) VALUES(?,?,'',1)",
  );
  for (let i = 0; i < 25; i++) insert.run("actor", code);
  // A room without audit history must still be selectable.
  a.app.store.db
    .prepare("DELETE FROM admin_audit WHERE code=?")
    .run(other.code);
  const flat = await a.api(`/api/admin/audit?code=${code}`);
  assert.ok(flat.entries.length > 0);
  assert.ok(flat.entries.every((entry) => entry.action !== "actor"));
  assert.equal(flat.total, flat.entries.length);
  assert.ok(flat.rooms.includes(other.code));
  const grouped = await a.api(`/api/admin/audit?grouped=1&code=${code}`);
  assert.ok(
    grouped.groups.every((group) =>
      group.entries.every((entry) => entry.action !== "actor"),
    ),
  );
  assert.equal(grouped.total, grouped.groups.length);
  const next = await a.api(`/api/admin/audit?grouped=1&code=${code}&offset=20`);
  assert.deepEqual(next.groups, []);
  await a.action(code, "delete");
  const remaining = await a.api("/api/admin/audit?grouped=1");
  assert.ok(!remaining.rooms.includes(code));
  assert.ok(remaining.rooms.includes(other.code));
  assert.ok(
    remaining.groups.every((group) =>
      group.entries.every((entry) => entry.action !== "actor"),
    ),
  );
});

test("陪测开启与清理无需确认；终止、重开、删除和关闭陪测必须明确确认", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code } = await a.room();
  await a.action(code, "test-on");
  assert.equal(a.app.store.get(code).testRoom, true);
  await a.action(code, "clear-testers");
  for (const action of ["terminate", "rematch", "delete", "test-off"]) {
    const before = a.app.store.get(code);
    for (const confirm of [undefined, false, "true"])
      await assert.rejects(a.action(code, action, { confirm }), e => e.status === 400);
    assert.deepEqual(a.app.store.get(code), before);
  }
  // Cached older admin clients remain compatible during a rolling update.
  await a.action(code, "test-off", { confirm: code });
  assert.equal(a.app.store.get(code).testRoom, false);
  await a.action(code, "delete", { confirm: true });
  assert.equal(a.app.store.get(code), null);
});

test('管理员更正计分结果鉴权、幂等和版本校验，并保留整局更正记录',async t=>{
  const a=await setup(t),{newRoom,enter,command}=require('../server/engine');
  const room=newRoom('123456','wx:score-1','房主','classic',6);
  for(let i=2;i<=6;i++)enter(room,'wx:score-'+i,'玩家'+i);
  command(room,room.host,{type:'updateSettings',stage:room.stage,board:room.board,capacity:room.capacity,visible:false,scoreEnabled:true});
  room.players.forEach(p=>p.ready=true);
  command(room,room.host,{type:'start',stage:room.stage,flexible:true});
  room.roles=Object.fromEntries(room.players.map((p,i)=>[p.uid,['merlin','percival','servant','servant','morgana','assassin'][i]]));
  command(room,room.host,{type:'finishTools',stage:room.stage,scoreReason:'assassination',scoreTarget:3});
  a.app.store.transaction(()=>a.app.store.save(room));
  assert.equal((await a.raw('/api/admin/matches?code=123456')).status,401);
  await a.login();
  const records=await a.api('/api/admin/matches?code=123456');assert.equal(records.matches.length,1);assert.doesNotMatch(JSON.stringify(records),/"uid"|roleId/);
  const path='/api/admin/matches/'+room.matchId+'/correct',body={requestId:randomUUID(),revision:0,scoreReason:'quest_fail'};
  const first=await a.api(path,body);assert.equal(first.winner,'evil');
  assert.deepEqual(await a.api(path,body),first);
  assert.equal(a.app.store.statsFor('wx:score-3').score.total,1);assert.equal(a.app.store.statsFor('wx:score-3').wins,0);
  assert.equal(a.app.store.db.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='correct-result'").get().n,1);
  assert.equal((await a.raw(path,{...body,requestId:randomUUID()})).status,409);
  assert.equal((await a.raw(path,{...body,requestId:randomUUID(),revision:1,reason:{}})).status,400);
  assert.equal(a.app.store.db.prepare("SELECT reason FROM admin_audit WHERE action='correct-result'").get().reason,'');
});

test("自动结算与行动审计同事务提交，重试只记录一次且秘密结果仅管理员可读", async (t) => {
  const a = await setup(t);
  await a.login();
  const { code, token } = await a.room();
  const { enter, command } = require("../server/engine");
  const room = a.app.store.get(code);
  const host = room.host;
  for (let seat = 2; seat <= room.capacity; seat++)
    enter(room, `review:${seat}`, `队员${seat}`);
  for (const player of room.players)
    command(room, player.uid, {
      type: "ready",
      ready: true,
      stage: room.stage,
    });
  command(room, host, { type: "start", flexible: true, stage: room.stage });
  room.roles[host] = "servant";
  a.app.store.save(room);
  await a.api(
    `/api/rooms/${code}/commands`,
    {
      type: "beginActivity",
      stage: room.stage,
      kind: "quest",
      team: [1],
      threshold: 1,
    },
    a.auth(token),
  );
  const stage = a.app.store.get(code).stage;
  const input = {
    type: "submit",
    stage,
    value: "success",
    secret: "DO_NOT_LOG",
  };
  const headers = { ...a.auth(token), "Idempotency-Key": randomUUID() };
  await a.api(`/api/rooms/${code}/commands`, input, headers);
  await a.api(`/api/rooms/${code}/commands`, input, headers);
  const result = await a.api(`/api/admin/audit?grouped=1&code=${code}`);
  const group = result.groups.find((group) =>
    group.entries.some((entry) => entry.details.phaseKey === "quest"),
  );
  assert.equal(group.entries.length, 2);
  assert.equal(group.active, false);
  const outcome = group.entries.flatMap(
    (entry) => entry.details.outcomes || [],
  );
  assert.equal(outcome.length, 1);
  assert.equal(outcome[0].text, "任务成功");
  assert.equal(outcome[0].counts.success, 1);
  assert.doesNotMatch(JSON.stringify(result), /DO_NOT_LOG|review:/);
  const publicData = await a.api(
    `/api/rooms/${code}`,
    undefined,
    a.auth(token),
  );
  assert.doesNotMatch(
    JSON.stringify(publicData),
    /outcomes|participants|auditVersion/,
  );
  assert.equal(
    (
      await a.raw(`/api/admin/audit?grouped=1&code=${code}`, undefined, {
        Cookie: "",
        ...a.auth(token),
      })
    ).status,
    401,
  );
});

test("玩家反馈含截图可重试、私有读取、由管理平台筛选并回复", async t => {
  const a = await setup(t);
  const player = a.auth(await a.player("feedback-player"));
  const stranger = a.auth(await a.player("other-player"));
  const path = "/api/me/feedback", admin = "/api/admin/feedback";
  const headers = { ...player, "Idempotency-Key": randomUUID() };
  const image = await require("sharp")({ create: { width: 8, height: 12, channels: 3, background: "#e5c68b" } }).png().toBuffer();
  const data = { category: "问题反馈", area: "牌桌", content: "投票后仍然在等待", images: [image.toString("base64")] };
  const [{ id }, replay] = await Promise.all([a.api(path, data, headers), a.api(path, data, headers)]);
  assert.equal(replay.id, id);
  await assert.rejects(a.api(path, { ...data, content: "其他问题" }, headers), { status: 409 });
  const mine = (await a.api(path, undefined, player)).items;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].photos, 1);
  assert.deepEqual((await a.api(path, undefined, stranger)).items, []);
  const suffix = "/" + id + "/images/0";
  assert.equal((await a.raw(path + suffix, undefined, stranger)).status, 404);
  assert.equal((await a.raw(path + suffix, undefined, player)).headers.get("content-type"), "image/jpeg");
  assert.equal((await a.raw(admin + suffix)).status, 401);
  assert.equal((await a.raw(admin)).status, 401);
  await a.login();
  assert.equal((await a.api(admin + "?status=pending")).items[0].content, data.content);
  assert.equal((await a.raw(admin + suffix)).status, 200);
  const reply = admin + "/" + id + "/reply";
  await a.api(reply, { reply: "已收到，正在检查。" });
  await a.api(reply, { reply: "已收到，正在检查。" });
  await assert.rejects(a.api(reply, { reply: "覆盖已有回复" }), { status: 409 });
  assert.equal((await a.api(admin + "?status=replied")).items[0].id, id);
  assert.equal((await a.api(admin + "?status=pending")).items.length, 0);
  assert.equal((await a.api(path, undefined, player)).items[0].reply, "已收到，正在检查。");
  for (const invalid of [{ images: Array(5).fill("") }, { images: ["bm90YW5pbWFnZQ=="] }, { content: " " }, { content: "长".repeat(1001) }]) {
    await assert.rejects(a.api(path, { ...data, ...invalid }, { ...player, "Idempotency-Key": randomUUID() }), { status: 400 });
  }
  assert.equal((await a.api(path, undefined, player)).items.length, 1);
});

test("回复和采纳互相独立，首次采纳发放永久羽笔，重复采纳不会再次通知", async t => {
  const a = await setup(t);
  const player = a.auth(await a.player("contributor"));
  const other = a.auth(await a.player("other-contributor"));
  const inbox = "/api/me/feedback", notices = "/api/me/badges/notice";
  const submit = content => a.api(inbox, { category: "功能建议", content }, player);
  const first = await submit("记住牌桌的显示方式");
  const second = await submit("改进截图预览");
  const action = (record, name) => "/api/admin/feedback/" + record.id + "/" + name;
  assert.equal((await a.raw(action(first, "accept"), {}, player)).status, 401);
  await a.login();
  await a.api(action(first, "reply"), { reply: "谢谢，正在评估。" });
  assert.equal((await a.api(inbox, undefined, player)).items.find(row => row.id === first.id).acceptedAt, null);
  assert.equal((await a.api(notices, undefined, player)).notice, null);
  const results = await Promise.all([a.api(action(first, "accept"), {}), a.api(action(first, "accept"), {})]);
  assert.equal(results.filter(r => r.awarded).length, 1);
  assert.equal(results[0].acceptedAt, results[1].acceptedAt);
  const loginAgain = a.auth(await a.player("contributor"));
  const { notice } = await a.api(notices, undefined, loginAgain);
  assert.deepEqual(notice.badges.map(b => [b.id, b.title, b.permanent]), [["feedback_contributor", "共建者", true]]);
  assert.equal((await a.raw(notice.badges[0].imageUrl)).headers.get("content-type"), "image/png");
  assert.equal((await a.raw(notice.badges[0].largeImageUrl)).status, 200);
  assert.equal((await a.api(notices, undefined, other)).notice, null);
  await a.api(notices, { through: notice.through }, loginAgain);
  assert.equal((await a.api(action(second, "accept"), {})).awarded, false);
  const filteredIds = async status => (await a.api("/api/admin/feedback?status=" + status)).items.map(row => row.id);
  assert.deepEqual(await filteredIds("accepted"), [second.id, first.id]);
  assert.deepEqual(await filteredIds("replied"), [first.id]);
  assert.deepEqual(await filteredIds("pending"), []);
  assert.equal((await a.api(inbox, undefined, loginAgain)).items[0].reply, "");
  await a.api(action(second, "reply"), { reply: "这个建议已采用。" });
  const { items } = await a.api(inbox, undefined, loginAgain);
  assert.ok(items.every(row => row.acceptedAt && row.reply));
  assert.equal((await a.api(notices, undefined, loginAgain)).notice, null);
  assert.equal((await a.api("/api/me/badges", undefined, loginAgain)).badges.filter(b => b.id === "feedback_contributor").length, 1);
});

test("建房验证限当前房主与阶段，凭证仅适用于指定开关，不进入房间、回执或审计", async t => {
  const a = await setup(t);
  const { code, token } = await a.room(), path = '/api/rooms/' + code;
  const auth = a.auth(token);
  const { stage } = await a.api(path, undefined, auth);
  await a.login();
  await a.api('/api/admin/room-password', { password: 'setup-secret' });
  const verify = (key, extra = {}, headers = auth) => a.api(path + '/verify-setting',
    { stage, key, settingsPassword: 'setup-secret', ...extra }, headers);
  await assert.rejects(verify('badgeEnabled', {}, a.auth(await a.player('other'))), {status:403});
  await assert.rejects(verify('badgeEnabled', {stage:'stale'}), {status:409});
  await assert.rejects(verify('fairyEnabled'), {status:400});
  await assert.rejects(verify('scoreEnabled', {settingsPassword:'wrong'}), /内部玩家密码错误/);
  const {proof:badgeEnabled} = await verify('badgeEnabled');
  const {proof:scoreEnabled} = await verify('scoreEnabled');
  assert.notEqual(badgeEnabled, scoreEnabled);
  const update = (settingsProofs, id = randomUUID()) => a.api(path + '/commands', {
    type: 'updateSettings', stage, board: 'classic', capacity: 6, visible: false,
    badgeEnabled: true, scoreEnabled: true, settingsProofs,
  }, {...auth, 'Idempotency-Key': id});
  await assert.rejects(update({badgeEnabled}), /验证已失效/);
  await assert.rejects(update({badgeEnabled,scoreEnabled:badgeEnabled}), /验证已失效/);
  const unchanged = await a.api(path, undefined, auth);
  assert.equal(unchanged.stage, stage);
  assert.equal(unchanged.badgeSettings.enabled, false);
  assert.equal(unchanged.scoreSettings.enabled, false);
  const id = randomUUID();
  await update({badgeEnabled, scoreEnabled}, id);
  await update({badgeEnabled, scoreEnabled}, id);
  const saved = await a.api(path, undefined, auth);
  assert.equal(saved.badgeSettings.enabled, true);
  assert.equal(saved.scoreSettings.enabled, true);
  for (const data of [saved, a.app.store.get(code),
    a.app.store.db.prepare('SELECT * FROM admin_audit').all(),
    a.app.store.db.prepare('SELECT * FROM receipts').all()]) {
    assert.doesNotMatch(JSON.stringify(data), new RegExp([badgeEnabled,scoreEnabled,'setup-secret','settingsProofs'].join('|')));
  }
});

test("两个开关各自验证当前后台密码，失败回滚设置，幂等重试不重复开启", async t => {
  const a = await setup(t);
  const { code, token } = await a.room(), path = '/api/rooms/' + code;
  const view = () => a.api(path, undefined, a.auth(token));
  const update = async (settings, id = randomUUID(), stage) => a.api(path + '/commands', {
    type: 'updateSettings', stage: stage || (await view()).stage, board: 'classic', capacity: 6, visible: false, ...settings,
  }, { ...a.auth(token), 'Idempotency-Key': id });
  const state = async () => {
    const room = await view();
    return [room.badgeSettings.enabled, room.scoreSettings.enabled];
  };
  const before = (await view()).stage;
  await assert.rejects(update({ badgeEnabled: true }), /请先联系管理员/);
  await assert.rejects(a.api('/api/admin/room-password', { password: 'before-login' }, a.auth(token)), { status: 401 });
  await a.login();
  await assert.rejects(a.api('/api/admin/room-password', { password: ' ' }), { status: 400 });
  await a.api('/api/admin/room-password', { password: 'initial-room-secret' });
  await assert.rejects(update({ scoreEnabled: true }), /密码错误/);
  await assert.rejects(update({ badgeEnabled: true, scoreEnabled: true, settingsPassword: 'wrong' }), /密码错误/);
  assert.deepEqual(await state(), [false, false]);
  assert.equal((await view()).stage, before);

  const id = randomUUID(), badgeOn = { badgeEnabled: true, settingsPassword: 'initial-room-secret' };
  await update(badgeOn, id, before);
  assert.deepEqual(await state(), [true, false]);
  await a.api('/api/admin/room-password', { password: 'rotated-room-secret' });
  await update(badgeOn, id, before);
  await assert.rejects(update({ scoreEnabled: true, settingsPassword: 'initial-room-secret' }), /密码错误/);
  await update({ scoreEnabled: true, settingsPassword: 'rotated-room-secret' });
  await update({ badgeEnabled: false, scoreEnabled: true });
  assert.deepEqual(await state(), [false, true]);
  await assert.rejects(update({ badgeEnabled: true }), /密码错误/);
  await update({ scoreEnabled: false });
  assert.deepEqual(await state(), [false, false]);
  for (const rows of [await view(), a.app.store.get(code),
    a.app.store.db.prepare('SELECT * FROM admin_audit').all(),
    a.app.store.db.prepare('SELECT * FROM receipts').all(),
    a.app.store.db.prepare('SELECT * FROM room_settings_password').all()])
    assert.doesNotMatch(JSON.stringify(rows), /initial-room-secret|rotated-room-secret|settingsPassword/);
});
