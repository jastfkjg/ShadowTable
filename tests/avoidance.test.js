"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, createHash } = require("node:crypto");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { Store } = require("../server/store");
const { createApp } = require("../server/app");
const engine = require("../server/engine");
const avoidance = require("../server/avoidance");

async function setup(t) {
  const origin = "https://admin.example.com", key = "avoidance-admin-test-" + "a".repeat(32);
  const app = createApp({ database: ":memory:", exchangeCode: async code => code, adminOrigin: origin, adminKey: key });
  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); app.store.close(); });
  const base = "http://127.0.0.1:" + app.server.address().port;
  let cookie = "";
  async function request(path, token, data, id = randomUUID(), admin = false) {
    return new Promise((resolve, reject) => {
      const req = require("node:http").request(base + path, { method: data ? "POST" : "GET", headers: {
        Authorization: "Bearer " + (token || ""), "Content-Type": "application/json", "Idempotency-Key": id,
        ...(admin ? { Host: "admin.example.com", Origin: origin, Cookie: cookie } : {}),
      } }, response => {
        let text = ""; response.on("data", chunk => text += chunk);
        response.on("end", () => {
          if (response.headers["set-cookie"]) cookie = response.headers["set-cookie"][0].split(";")[0];
          resolve({ status: response.statusCode, data: JSON.parse(text) });
        });
      });
      req.on("error", reject); req.end(data ? JSON.stringify(data) : undefined);
    });
  }
  const login = async name => (await request("/api/login", null, { code: name })).data.token;
  const admin = (data, id) => request("/api/admin/avoidance", null, data, id, true);
  async function room(tokens) {
    const { data } = await request("/api/rooms", tokens[0], { name: "玩家0", board: "classic", capacity: 6 });
    const path = "/api/rooms/" + data.code;
    for (let i = 1; i < 6; i++) assert.equal((await request(path + "/join", tokens[i], { name: "玩家" + i })).status, 200);
    return path;
  }
  async function cmd(path, token, type, extra = {}, id) {
    const view = await request(path, token);
    return request(path + "/commands", token, { type, stage: view.data.stage, ...extra }, id);
  }
  const ready = async (path, tokens) => { for (const token of tokens) assert.equal((await cmd(path, token, "ready", { ready: true })).status, 200); };
  return { ...app, request, login, admin, room, cmd, ready, adminLogin: () => request("/api/admin/login", null, { key }, undefined, true) };
}
const tokensFor = async (a, prefix = "player", funded = true) => {
  const tokens = await Promise.all(Array.from({ length: 6 }, (_, i) => a.login(prefix + i)));
  if (funded) a.store.transaction(() => avoidance.grant(a.store, { scope: "all", expectedCount: 6, amount: 1, reason: "测试预置回避卡" }));
  return tokens;
};

test("账号初始0张且无赠送流水，重登及重启不赠卡也不改管理员发放余额", () => {
  const directory = mkdtempSync(join(tmpdir(), "shadowtable-avoidance-")), file = join(directory, "test.sqlite");
  let store;
  try {
    store = new Store(file); store.addSession("token1", "wx:one");
    assert.equal(avoidance.balance(store, "wx:one"), 0);
    assert.deepEqual(avoidance.wallet(store, "wx:one").history, []);
    store.transaction(() => avoidance.grant(store, { scope: "player", uid: "wx:one", amount: 2, reason: "管理员赠送" }));
    store.addSession("token2", "wx:one"); store.close(); store = new Store(file);
    assert.equal(avoidance.balance(store, "wx:one"), 2);
    assert.equal(avoidance.wallet(store, "wx:one").history.filter(h => h.source === "admin").length, 1);
    assert.equal(avoidance.wallet(store, "wx:one").history.filter(h => h.source === "welcome").length, 0);
    for (const uid of ["guest:new", "dev:new", "test:new"]) {
      assert.equal(avoidance.balance(store, uid), 0);
      assert.deepEqual(avoidance.wallet(store, uid).history, []);
    }
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});
test("最优随机发牌保留重复牌，能满足时全部满足，无法满足时最少失败", () => {
  const players = Array.from({ length: 5 }, (_, i) => ({ uid: "p" + i })), cards = ["m", "p", "s", "s", "a"];
  const preferences = [Object.fromEntries(players.map(p => [p.uid, "m"])), Object.fromEntries(players.map(p => [p.uid, "s"])), { p0: "m", p1: "m", p2: "s" }];
  const expected = [1, 2, 0];
  for (let pattern = 0; pattern < preferences.length; pattern++) for (let iteration = 0; iteration < 30; iteration++) {
    const result = avoidance.deal(players, cards, preferences[pattern], () => { throw Error("不应忽略约束"); });
    assert.deepEqual(result.slice().sort(), cards.slice().sort());
    assert.equal(result.filter((role, i) => preferences[pattern][players[i].uid] === role).length, expected[pattern]);
  }
  let originalShuffle = false;
  avoidance.deal(players, cards, {}, value => { originalShuffle = true; return value; });
  assert.equal(originalShuffle, true);
});
test("选择和结果仅本人可读；已准备可修改和取消，旁观及非法角色被拒绝", async t => {
  const a = await setup(t), tokens = await tokensFor(a), outsider = await a.login("outsider"), path = await a.room(tokens);
  const before = (await a.request(path, tokens[0])).data;
  assert.equal((await a.cmd(path, tokens[1], "avoidance", { role: "merlin" })).status, 200);
  assert.deepEqual((await a.request(path, tokens[0])).data, before);
  assert.equal((await a.request(path + "/avoidance", tokens[1])).data.selected, "merlin");
  assert.equal((await a.request(path + "/avoidance", tokens[0])).data.selected, null);
  assert.equal((await a.request(path + "/avoidance", outsider)).status, 403);
  assert.equal((await a.request(path + "/join", outsider, { name: "围观" })).status, 200);
  assert.equal((await a.cmd(path, outsider, "avoidance", { role: "merlin" })).status, 400);
  assert.equal((await a.cmd(path, tokens[1], "avoidance", { role: "witch" })).status, 400);
  await a.cmd(path, tokens[1], "ready", { ready: true });
  assert.equal((await a.request(path + "/avoidance", tokens[1])).data.editable, true);
  assert.equal((await a.cmd(path, tokens[1], "avoidance", { role: "assassin" })).status, 200);
  assert.equal((await a.request(path + "/avoidance", tokens[1])).data.selected, "assassin");
  assert.equal((await a.cmd(path, tokens[1], "avoidance", { role: null })).status, 200);
  assert.equal((await a.request(path, tokens[1])).data.me.ready, true);
  assert.equal((await a.request(path + "/avoidance", tokens[1])).data.selected, null);
  assert.equal((await a.request("/api/me/avoidance", tokens[1])).data.balance, 1);
  const audits = a.store.db.prepare("SELECT details FROM admin_audit").all().map(r => JSON.parse(r.details));
  assert.ok(audits.every(row => row.command !== "avoidance"));
});
test("全员准备后回避不影响准备、发牌或他人视图；发牌采用最后保存选择并拒绝迟到提交", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens);
  await a.ready(path, tokens);
  const before = (await a.request(path, tokens[1])).data;
  const stage = before.stage;
  for (const role of ["assassin", null, "merlin"]) {
    assert.equal((await a.cmd(path, tokens[0], "avoidance", { role })).status, 200);
    assert.deepEqual((await a.request(path, tokens[1])).data, before);
    const host = (await a.request(path, tokens[0])).data;
    assert.equal(host.stage, stage); assert.equal(host.phase, "lobby");
    assert.equal(host.players.length, host.capacity); assert.equal(host.me.ready, true);
    assert.ok(host.players.every(p => p.ready));
    assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.balance, 1);
  }
  assert.equal((await a.cmd(path, tokens[0], "start", { flexible: true })).status, 200);
  const identity = (await a.request(path + "/private", tokens[0])).data;
  assert.notEqual(identity.role, "梅林");
  assert.equal(identity.avoidance.role, "merlin");
  const late = await a.request(path + "/commands", tokens[0], { type: "avoidance", stage, role: "assassin" });
  assert.equal(late.status, 409); assert.match(late.data.error, /身份已发放/);
  const lateCancel = await a.request(path + "/commands", tokens[0], { type: "avoidance", stage, role: null });
  assert.equal(lateCancel.status, 409);
  assert.deepEqual((await a.request(path + "/private", tokens[0])).data, identity);
  const choices = (await a.request(path + "/avoidance", tokens[0])).data;
  assert.equal(choices.editable, false); assert.equal(choices.selected, null); assert.deepEqual(choices.options, []);
  assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.history.filter(h => h.source === "spend").length, 1);
});
test("全员回避梅林只失败1人，成功才扣，重复发牌不多扣，终止后重开返还", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens);
  for (const token of tokens) await a.cmd(path, token, "avoidance", { role: "merlin" });
  assert.equal((await a.cmd(path, tokens[0], "start")).status, 400);
  for (const token of tokens) assert.equal((await a.request("/api/me/avoidance", token)).data.balance, 1);
  await a.ready(path, tokens); const id = randomUUID(), stage = (await a.request(path, tokens[0])).data.stage;
  const body = { type: "start", stage, flexible: true };
  assert.equal((await a.request(path + "/commands", tokens[0], body, id)).status, 200);
  assert.equal((await a.request(path + "/commands", tokens[0], body, id)).status, 200);
  let successes = 0;
  for (const token of tokens) {
    const secret = (await a.request(path + "/private", token)).data;
    const effective = secret.role !== "梅林"; successes += effective;
    assert.equal(secret.avoidance.status, effective ? "effective" : "ineffective");
    assert.equal(secret.avoidance.balance, effective ? 0 : 1);
    const publicView = (await a.request(path, token)).data;
    assert.ok(publicView.players.every(p => !("avoidance" in p)));
    assert.equal(JSON.stringify(publicView).includes('"avoidanceResults"'), false);
  }
  assert.equal(successes, 5);
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM avoidance_ledger WHERE source='spend'").get().n, 5);
  assert.equal((await a.cmd(path, tokens[0], "start")).status, 400);
  await a.cmd(path, tokens[0], "terminate");
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM avoidance_ledger WHERE source='spend'").get().n, 5);
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM avoidance_ledger WHERE source='refund'").get().n, 0);
  await a.cmd(path, tokens[0], "rematch");
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM avoidance_ledger WHERE source='refund'").get().n, 5);
  for (const token of tokens) {
    const detail = (await a.request(path + "/avoidance", token)).data;
    assert.equal(detail.selected, null);
    assert.equal(detail.balance, 1);
  }
});
test("房主不计战绩结算只退本局实际扣卡，并与归档和结束回执一起提交", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens), code = path.split("/").pop();
  const db = a.store.db, host = tokens[0];
  const balances = () => db.prepare("SELECT uid,balance,faction_balance FROM avoidance_accounts ORDER BY uid").all();
  const refunds = () => db.prepare("SELECT source,match_id,delta FROM avoidance_ledger WHERE source IN ('refund','faction_refund') ORDER BY source").all();
  const act = async (token, type, fields) => assert.equal((await a.cmd(path, token, type, fields)).status, 200);
  a.store.transaction(() => avoidance.grant(a.store, { cardType: "faction", scope: "all", expectedCount: 6, amount: 1 }));

  // A recorded game on the same table has its own debit, even when scoring is off.
  await act(tokens[4], "avoidance", { role: "merlin" });
  await a.ready(path, tokens); await act(host, "start", { flexible: true });
  await act(host, "finishTools", { winner: "good" });
  assert.equal((await a.request(path + "/avoidance", tokens[4])).data.balance, 0);
  assert.equal(refunds().length, 0);
  await act(host, "rematch");
  for (const token of tokens.slice(0, 3)) await act(token, "avoidance", { faction: "evil" });
  await act(tokens[3], "avoidance", { role: "merlin" });
  const original = balances();
  await a.ready(path, tokens); await act(host, "start", { flexible: true });
  const running = a.store.get(code), rolePlayer = running.players.find(p => p.seat === 4).uid;
  assert.equal(Object.values(running.avoidanceResults).filter(r => r.status === "effective").length, 3);
  // A concurrent gift stays in this player's wallet after the debit is reversed.
  a.store.transaction(() => avoidance.grant(a.store, { scope: "player", uid: rolePlayer, amount: 2 }));
  original.find(p => p.uid === rolePlayer).balance += 2;
  const beforeEnd = balances(), body = { type: "finishTools", winner: null, replace: true, stage: running.stage }, id = randomUUID();
  assert.equal((await a.request(path + "/commands", tokens[1], body)).status, 403);
  const save = a.store.save;
  try {
    a.store.save = () => { throw Error("模拟归档失败"); };
    assert.equal((await a.request(path + "/commands", host, body, id)).status, 500);
  } finally { a.store.save = save; }
  assert.equal(a.store.get(code).stage, running.stage);
  assert.deepEqual(balances(), beforeEnd); assert.equal(refunds().length, 0);

  const finish = () => a.request(path + "/commands", host, body, id);
  for (const res of await Promise.all([finish(), finish()])) assert.equal(res.status, 200);
  const ended = a.store.get(code);
  assert.equal(ended.phase, "ended"); assert.equal(ended.matchRecord.winner, null);
  a.store.transaction(() => avoidance.refundUnrecordedMatch(a.store, ended));
  assert.deepEqual(balances(), original);
  assert.deepEqual(refunds().map(r => r.source), ["faction_refund", "faction_refund", "refund"]);
  assert.ok(refunds().every(r => r.match_id === running.matchId && r.delta === 1));
  for (const token of tokens) {
    const secret = (await a.request(path + "/private", token)).data;
    const card = secret.factionCard || secret.avoidance;
    if (card) assert.equal(!!card.refunded, card.status === "effective");
    const wallet = (await a.request("/api/me/avoidance", token)).data;
    assert.ok(wallet.history.every(row => row.source !== "faction_refund"));
  }
  await act(host, "rematch");
  assert.deepEqual(balances(), original);
});
test("旧版线下结算同样按最终结果退卡，仅完成线下操作并继续游戏时仍保留扣卡", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens), host = tokens[0];
  assert.equal((await a.cmd(path, host, "configure", { board: "shadow-assist", capacity: 12 })).status, 200);
  for (let i = 6; i < 12; i++) {
    tokens.push(await a.login("offline" + i));
    assert.equal((await a.request(path + "/join", tokens[i], { name: "玩家" + i })).status, 200);
  }
  for (const keepPlaying of [false, true]) {
    assert.equal((await a.cmd(path, host, "avoidance", { role: "merlin" })).status, 200);
    await a.ready(path, tokens);
    assert.equal((await a.cmd(path, host, "start")).status, 200);
    assert.equal((await a.cmd(path, host, "offline")).status, 200);
    assert.equal((await a.cmd(path, host, "closeOffline", { winner: null, keepPlaying })).status, 200);
    const view = (await a.request(path, host)).data;
    assert.equal(view.phase, keepPlaying ? "tools" : "ended");
    assert.equal(view.me.avoidance.balance, keepPlaying ? 0 : 1);
    if (!keepPlaying) assert.equal((await a.cmd(path, host, "rematch")).status, 200);
  }
});
test("另一房间先耗尽余额时不重复扣卡，本房间发牌成功并私密说明未生效", async t => {
  const a = await setup(t), tokens = await tokensFor(a), first = await a.room(tokens), second = await a.room(tokens);
  for (const path of [first, second]) {
    assert.equal((await a.cmd(path, tokens[0], "avoidance", { role: "merlin" })).status, 200);
    await a.ready(path, tokens);
  }
  assert.equal((await a.cmd(second, tokens[0], "start", { flexible: true })).status, 200);
  assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.balance, 0);
  assert.equal((await a.cmd(first, tokens[0], "start", { flexible: true })).status, 200);
  assert.equal((await a.request(first + "/private", tokens[0])).data.avoidance.status, "unavailable");
  assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.history.filter(h => h.source === "spend").length, 1);
});
test("发牌保存失败时余额、发牌及回执一起回滚，原编号可安全重试", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens);
  await a.cmd(path, tokens[0], "avoidance", { role: "merlin" }); await a.ready(path, tokens);
  const stage = (await a.request(path, tokens[0])).data.stage, id = randomUUID(), body = { type: "start", stage, flexible: true };
  const save = a.store.save; a.store.save = () => { throw Error("测试存储失败"); };
  assert.equal((await a.request(path + "/commands", tokens[0], body, id)).status, 500);
  a.store.save = save;
  assert.equal((await a.request(path, tokens[0])).data.phase, "lobby");
  assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.balance, 1);
  assert.equal((await a.request(path + "/commands", tokens[0], body, id)).status, 200);
  assert.equal((await a.request("/api/me/avoidance", tokens[0])).data.balance, 0);
});
test("管理员定向及全员发放有权限校验、人数确认、审计与幂等，玩家不能伪造发放", async t => {
  const a = await setup(t), tokens = await tokensFor(a, "player", false);
  assert.equal((await a.admin()).status, 401);
  assert.equal((await a.request("/api/admin/avoidance", tokens[0], null, undefined, true)).status, 401);
  await a.adminLogin();
  const page = (await a.admin()).data; assert.equal(page.total, 6);
  const uid = page.players[0].uid, id = randomUUID(), input = { scope: "player", uid, amount: 3, reason: "活动赠送", requestId: id };
  const first = await a.admin(input); assert.equal(first.status, 200);
  assert.deepEqual((await a.admin(input)).data, first.data);
  assert.equal(avoidance.balance(a.store, uid), 3);
  assert.equal((await a.admin({ ...input, amount: 4 })).status, 409);
  assert.equal((await a.admin({ ...input, amount: 0, requestId: randomUUID() })).status, 400);
  assert.equal((await a.admin({ scope: "all", amount: 2, reason: "全员福利", expectedCount: 5, requestId: randomUUID() })).status, 409);
  a.store.addSession("test-session", "test:room:actor");
  const all = { scope: "all", amount: 2, reason: "全员福利", expectedCount: 6, requestId: randomUUID() };
  assert.equal((await a.admin(all)).data.recipients, 6);
  assert.equal((await a.admin(all)).data.recipients, 6);
  for (const p of page.players) assert.equal(avoidance.balance(a.store, p.uid), p.uid === uid ? 5 : 2);
  assert.equal(avoidance.balance(a.store, "test:room:actor"), 0);
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='grant-avoidance'").get().n, 2);
  const raw = (await a.request("/api/me/avoidance", tokens[0])).data;
  assert.ok(raw.history.some(h => h.note === "全员福利"));
});
test("卡片管理支持两卡分别定向或全员发放，按卡种记录余额、通知和审计", async t => {
  const a = await setup(t);
  const one = await a.login("card-one"), two = await a.login("card-two");
  const uid = "wx:" + createHash("sha256").update("card-one").digest("hex");
  a.store.addSession("test-session", "test:room:actor");
  const admin = data => a.request("/api/admin/cards", null, data, undefined, true);
  const input = { scope: "player", uid, amount: 2, reason: "指定赠卡", requestId: randomUUID() };
  assert.equal((await admin({ ...input, cardType: "faction" })).status, 401);
  await a.adminLogin();
  for (const cardType of [undefined, null, "other"]) assert.equal((await admin({ ...input, cardType })).status, 400);
  const all = { scope: "all", amount: 1, reason: "全员赠卡", expectedCount: 2 };
  assert.equal((await admin({ ...all, cardType: "faction", expectedCount: 3, requestId: randomUUID() })).status, 409);
  for (const cardType of ["faction", "avoidance"]) {
    for (const fields of [input, all]) {
      const data = { ...fields, cardType, requestId: randomUUID() };
      const first = await admin(data);
      assert.equal(first.status, 200);
      assert.equal(first.data.cardType, cardType);
      assert.equal(first.data.recipients, fields.scope === "all" ? 2 : 1);
      assert.deepEqual((await admin(data)).data, first.data);
      assert.equal((await admin({ ...data, cardType: cardType === "faction" ? "avoidance" : "faction" })).status, 409);
    }
    const players = (await admin()).data.players;
    assert.equal(players.length, 2);
    for (const p of players) {
      const expected = p.uid === uid ? 3 : 1;
      assert.equal(p.factionBalance, expected);
      assert.equal(p.balance, cardType === "avoidance" ? expected : 0);
    }
  }
  assert.deepEqual(avoidance.entryBalances(a.store, "test:room:actor"), { balance: 0, totalBalance: 0 });
  const audits = a.store.db.prepare("SELECT action,details FROM admin_audit WHERE action LIKE 'grant-%' ORDER BY id").all();
  assert.deepEqual(audits.map(row => [row.action, JSON.parse(row.details).scope]), [
    ["grant-faction", "player"], ["grant-faction", "all"], ["grant-avoidance", "player"], ["grant-avoidance", "all"],
  ]);
  const notice = "/api/me/cards/notice", legacy = "/api/me/avoidance/notice";
  assert.equal((await a.request(notice, two)).data.notice.factionAmount, 1);
  const received = (await a.request(notice, one)).data;
  assert.equal(received.totalBalance, 6); assert.equal(received.notice.amount, 6); assert.equal(received.notice.factionAmount, 3);
  const wallet = (await a.request("/api/me/avoidance", one)).data;
  assert.equal(wallet.balance, 3); assert.equal(wallet.history.length, 2); assert.equal(wallet.notice.amount, 3);
  assert.equal((await a.request(legacy, one, { through: wallet.notice.through })).status, 200);
  const remaining = (await a.request(notice, one)).data.notice;
  assert.equal(remaining.amount, 3); assert.equal(remaining.factionAmount, 3);
  assert.deepEqual(remaining.reasons, ["指定赠卡", "全员赠卡"]);
  assert.equal((await a.request(notice, one, { through: remaining.through })).status, 200);
  assert.equal((await a.request(notice, one)).data.notice, null);
});
test("发放原因可省略、留空或仅空格，仍保留流水、审计和幂等保护", async t => {
  const a = await setup(t), token = await a.login("optional-reason"); await a.adminLogin();
  const uid = (await a.admin()).data.players[0].uid;
  for (const fields of [{}, { reason: "" }, { reason: "   " }]) {
    const input = { scope: "player", uid, amount: 2, requestId: randomUUID(), ...fields };
    const first = await a.admin(input);
    assert.equal(first.status, 200);
    assert.deepEqual((await a.admin(input)).data, first.data);
  }
  const wallet = (await a.request("/api/me/avoidance", token)).data;
  assert.equal(wallet.balance, 6); assert.equal(wallet.history.length, 3);
  assert.ok(wallet.history.every(row => row.note === ""));
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM admin_audit WHERE action='grant-avoidance' AND reason=''").get().n, 3);
  for (const reason of [null, 1, {}, "x".repeat(201)]) assert.equal((await a.admin({ scope: "player", uid, amount: 1, reason, requestId: randomUUID() })).status, 400);
  assert.equal(avoidance.balance(a.store, uid), 6);
});
test("收卡通知仅本人可读和确认，离线多笔合并、超过流水页仍可提醒，确认不吞掉并发发放", async t => {
  const a = await setup(t), one = await a.login("notice-one"), two = await a.login("notice-two");
  const oneUid = "wx:" + createHash("sha256").update("notice-one").digest("hex");
  const path = "/api/me/avoidance/notice";
  assert.equal((await a.request(path)).status, 401);
  assert.equal((await a.request(path, one)).data.notice, null);
  const grant = (uid, amount) => a.store.transaction(() => avoidance.grant(a.store, { scope: "player", uid, amount }));
  for (let i = 0; i < 32; i++) grant(oneUid, 2);
  const first = (await a.request(path, one)).data;
  assert.equal(first.balance, 64); assert.equal(first.notice.amount, 64); assert.equal(first.notice.grants, 32);
  assert.equal((await a.request("/api/me/avoidance", one)).data.history.length, 30);
  assert.equal((await a.request(path, two)).data.notice, null);
  assert.equal((await a.request(path, two, { through: first.notice.through })).status, 404);
  assert.equal((await a.request(path, one)).data.notice.through, first.notice.through);
  grant(oneUid, 3);
  assert.equal((await a.request(path, one, { through: first.notice.through })).status, 200);
  assert.equal((await a.request(path, one, { through: first.notice.through })).status, 200);
  const latest = (await a.request(path, one)).data;
  assert.equal(latest.balance, 67); assert.equal(latest.notice.amount, 3); assert.equal(latest.notice.grants, 1);
  assert.equal((await a.request(path, one, { through: "bad" })).status, 400);
  await a.request(path, one, { through: latest.notice.through });
  assert.equal((await a.request(path, one)).data.notice, null);
  assert.equal((await a.request("/api/me/avoidance", one)).data.balance, 67);
});
test("通知确认持久化，重启后不重复提醒，新发放仍保持未读", () => {
  const directory = mkdtempSync(join(tmpdir(), "shadowtable-notice-")), file = join(directory, "test.sqlite");
  let store;
  try {
    store = new Store(file); store.addSession("token", "wx:notice");
    store.transaction(() => avoidance.grant(store, { scope: "player", uid: "wx:notice", amount: 1 }));
    avoidance.acknowledgeGrant(store, "wx:notice", avoidance.grantNotice(store, "wx:notice").notice);
    store.close(); store = new Store(file);
    assert.equal(avoidance.grantNotice(store, "wx:notice").notice, null);
    store.transaction(() => avoidance.grant(store, { scope: "player", uid: "wx:notice", amount: 2 }));
    assert.equal(avoidance.grantNotice(store, "wx:notice").notice.amount, 2);
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});
test("收卡通知仅携带本人的非空发放原因，合并时去重并保留并发新原因", async t => {
  const a = await setup(t), one = await a.login("reason-one"), two = await a.login("reason-two");
  const uid = name => "wx:" + createHash("sha256").update(name).digest("hex");
  const grant = (account, reason) => a.store.transaction(() => avoidance.grant(a.store, { scope: "player", uid: account, amount: 1, reason }));
  grant(uid("reason-one")); grant(uid("reason-one"), "   ");
  assert.equal((await a.request("/api/me/avoidance/notice", one)).data.notice.reasons, undefined);
  grant(uid("reason-one"), "  感谢参加聚会！  "); grant(uid("reason-one"), "感谢参加聚会！");
  grant(uid("reason-one"), "<b>保持原文</b>\n第二行"); grant(uid("reason-two"), "另一位玩家的原因");
  const first = (await a.request("/api/me/avoidance/notice", one)).data.notice;
  assert.deepEqual(first.reasons, ["感谢参加聚会！", "<b>保持原文</b>\n第二行"]);
  assert.equal(first.amount, 5);
  assert.deepEqual((await a.request("/api/me/avoidance/notice", two)).data.notice.reasons, ["另一位玩家的原因"]);
  grant(uid("reason-one"), "新赠卡原因");
  assert.equal((await a.request("/api/me/avoidance/notice", one, { through: first.through })).status, 200);
  assert.deepEqual((await a.request("/api/me/avoidance/notice", one)).data.notice.reasons, ["新赠卡原因"]);
});
test("0张账号不能回避但可正常准备发牌，登录和建房不会自动获得卡", async t => {
  const a = await setup(t), tokens = await tokensFor(a, "empty", false), path = await a.room(tokens);
  await a.cmd(path, tokens[0], "ready", { ready: true });
  const empty = await a.cmd(path, tokens[0], "avoidance", { role: "merlin" });
  assert.equal(empty.status, 400); assert.equal(empty.data.error, "暂无回避卡");
  assert.equal((await a.request(path, tokens[0])).data.me.ready, true);
  await a.ready(path, tokens);
  assert.equal((await a.cmd(path, tokens[0], "start", { flexible: true })).status, 200);
  for (const token of tokens) {
    const value = (await a.request("/api/me/avoidance", token)).data;
    assert.equal(value.balance, 0); assert.deepEqual(value.history, []);
    assert.equal((await a.request(path + "/private", token)).data.avoidance, null);
  }
});
test("站起、移出和修改板子清除回避；所有板子仅提供初始牌", () => {
  for (const b of engine.BOARDS.filter(b => b.available)) for (const capacity of b.counts) {
    const room = engine.newRoom("123456", "wx:host", "房主", b.id, capacity);
    const options = engine.avoidanceOptions(room);
    assert.equal(options.reduce((n, o) => n + o.count, 0), capacity);
    assert.ok(!options.some(o => ["witch", "prophet", "blueHunter"].includes(o.id)));
  }
  const room = engine.newRoom("123456", "wx:host", "房主", "classic", 6);
  const cmd = (type, extra) => engine.command(room, "wx:host", { stage: room.stage, type, ...extra });
  cmd("avoidance", { role: "merlin" }); cmd("stand"); assert.equal(room.avoidanceChoices["wx:host"], undefined);
  cmd("seat", { seat: 1 }); cmd("avoidance", { role: "merlin" }); cmd("configure", { board: "classic", capacity: 5 }); assert.equal(room.avoidanceChoices, undefined);
});

test("阵营请求与回避共用一个选择：验证余额和板子、并发用卡、隐私及仅成功扣卡", async t => {
  const a = await setup(t), tokens = await tokensFor(a), path = await a.room(tokens);
  const options = async token => (await a.request(path + "/avoidance", token)).data;
  const initial = await options(tokens[0]);
  assert.equal(initial.factionBalance, 0);
  assert.equal((await a.cmd(path, tokens[0], "avoidance", { faction: "evil" })).status, 400);
  a.store.db.exec("UPDATE avoidance_accounts SET faction_balance=1");
  const outsiderView = (await a.request(path, tokens[5])).data;
  assert.deepEqual(outsiderView.me.avoidance, { balance: 1, totalBalance: 2, selected: false });
  assert.equal((await a.request("/api/me/cards/notice", tokens[5])).data.totalBalance, 2);
  for (const token of tokens.slice(0, 3)) {
    await a.cmd(path, token, "avoidance", { role: "merlin" });
    assert.equal((await a.cmd(path, token, "avoidance", { faction: "third" })).status, 400);
    assert.equal((await options(token)).selected, "merlin");
    assert.equal((await a.cmd(path, token, "avoidance", { role: "assassin", faction: "evil" })).status, 400);
    assert.equal((await a.cmd(path, token, "avoidance", { faction: "evil" })).status, 200);
    const saved = await options(token);
    assert.equal(saved.selected, null); assert.equal(saved.selectedFaction, "evil");
    assert.deepEqual((await a.request(path, token)).data.me.avoidance, { balance: 1, totalBalance: 2, selected: true });
  }
  await a.cmd(path, tokens[3], "avoidance", { faction: "good" });
  await a.cmd(path, tokens[3], "avoidance", { role: "merlin" });
  assert.equal((await options(tokens[3])).selectedFaction, null);
  await a.cmd(path, tokens[4], "avoidance", { faction: "good" });
  await a.cmd(path, tokens[4], "avoidance", { role: null });
  assert.equal((await options(tokens[4])).selectedFaction, null);
  assert.deepEqual((await a.request(path, tokens[5])).data, outsiderView);
  await a.ready(path, tokens);
  const stage = (await options(tokens[0])).stage, id = randomUUID();
  const body = { type: "start", stage, flexible: true };
  for (let i = 0; i < 2; i++) assert.equal((await a.request(path + "/commands", tokens[0], body, id)).status, 200);
  let fulfilled = 0;
  for (const token of tokens.slice(0, 3)) {
    const identity = (await a.request(path + "/private", token)).data;
    const effective = identity.faction.includes("坏人");
    assert.equal(identity.factionCard.faction, "evil");
    assert.equal(identity.factionCard.status, effective ? "effective" : "ineffective");
    assert.equal(identity.factionCard.balance, effective ? 0 : 1);
    assert.equal((await a.request("/api/me/cards/notice", token)).data.totalBalance, effective ? 1 : 2);
    assert.equal(identity.avoidance, null); assert.equal((await options(token)).balance, 1);
    if (effective) fulfilled++;
  }
  assert.equal(fulfilled, 2);
  assert.equal((await options(tokens[3])).factionBalance, 1);
  assert.equal((await options(tokens[3])).balance, 0);
  assert.equal((await a.request(path + "/private", tokens[5])).data.factionCard, undefined);
  assert.equal((await a.cmd(path, tokens[0], "avoidance", { faction: "good" })).status, 409);
  assert.equal(a.store.db.prepare("SELECT count(*) AS n FROM avoidance_ledger WHERE source='faction_spend'").get().n, 2);
});
test("混沌契约的第三方由初始牌决定，换板清空选择", () => {
  const room = engine.newRoom("444444", "host", "房主", "chaos", 12);
  for (let i = 2; i <= 12; i++) engine.enter(room, "p" + i, "玩家" + i);
  const act = (uid, type, fields) => engine.command(room, uid, { type, stage: room.stage, ...fields });
  act("host", "avoidance", { faction: "third" });
  act("host", "updateSettings", { board: "knights", capacity: 12, visible: false });
  assert.equal(room.avoidanceChoices?.host, undefined);
  assert.throws(() => act("host", "avoidance", { faction: "third" }), /阵营/);
  act("host", "configure", { board: "chaos", capacity: 12 });
  for (const p of room.players) {
    act(p.uid, "avoidance", { faction: "third" });
    act(p.uid, "ready", { ready: true });
  }
  act("host", "start", {});
  const fulfilled = room.players.filter(p => engine.privateView(room, p.uid).factionCard.status === "effective");
  assert.deepEqual(fulfilled.map(p => room.roles[p.uid]).sort(), ["blueThief", "redThief"]);
});

test("按抽到的实体牌结算回避，未覆盖的同名牌仍然扣卡", () => {
  const { roleLimit, choiceResult } = avoidance;
  assert.deepEqual(roleLimit("servant", 4), { perCard: 2, maxCards: 2 });
  assert.deepEqual(roleLimit("servant", 5), { perCard: 2, maxCards: 3 });
  assert.deepEqual(roleLimit("oberon", 2), { perCard: 2, maxCards: 1 });
  const plan = { allocations: { servant: 2, oberon: 1 } };
  const partial = choiceResult(plan, "servant", "ineffective");
  assert.equal(partial.status, "partial");
  assert.equal(partial.spent, 1);
  assert.equal(choiceResult(plan, "oberon", "ineffective").spent, 2);
  assert.equal(choiceResult(plan, "merlin", "effective").spent, 3);
  assert.equal(choiceResult(plan, "servant", "effective").spent, 3);
  assert.equal(choiceResult(plan, null, "unavailable").spent, 0);

  // Everyone else excludes Merlin. The first player must take a permissible
  // loyal servant, or someone incurs a penalty. Seat two alone can take Merlin.
  const players = Array.from({ length: 5 }, (_, i) => ({ uid: "p" + i }));
  const cards = ["servant", "servant", "servant", "servant", "merlin"];
  const choices = { p0: { allocations: { servant: 1, merlin: 1 } }, p1: { allocations: { servant: 2 } },
    p2: "merlin", p3: "merlin", p4: "merlin" };
  const shuffled = [], results = {};
  const result = avoidance.deal(players, cards, choices, copies => { shuffled.push([...copies]); return copies; }, {}, results);
  assert.deepEqual(shuffled, [[0,1,2,3]]);
  assert.deepEqual(result, ["servant","merlin","servant","servant","servant"]);
  assert.equal(results.p0.spent, 2);
  assert.equal(results.p0.items[0].drawnUncovered, true);

  // Make every player's selection cover the same two slots. Exactly two
  // hands must hit a covered card and two must draw an uncovered namesake.
  for (const choice of ["servant", { allocations: { servant: 1 } }]) {
    const requests = Object.fromEntries(players.map(p => [p.uid, choice]));
    const outcomes = {};
    const dealt = avoidance.deal(players, cards, requests, copies => copies, {}, outcomes);
    const loyal = players.filter((_, i) => dealt[i] === "servant").map(p => outcomes[p.uid]);
    assert.equal(loyal.filter(r => r.status === "ineffective").length, 2);
    assert.equal(loyal.filter(r => r.status === "effective" && (r.items?.[0] || r).drawnUncovered).length, 2);
  }
});

test("十人局用一张回避卡抽到剩余忠臣，实扣一张，无效局再退一张", async t => {
  const a = await setup(t), tokens = await tokensFor(a, "physical", false), host = tokens[0], path = await a.room(tokens);
  assert.equal((await a.cmd(path, host, "configure", { board: "classic-court", capacity: 10 })).status, 200);
  for (let i = 6; i < 10; i++) {
    tokens.push(await a.login("physical" + i));
    assert.equal((await a.request(path + "/join", tokens[i], { name: "玩家" + i })).status, 200);
  }
  a.store.transaction(() => avoidance.grant(a.store, { scope: "all", expectedCount: 10, amount: 2 }));
  // Six other players cover all four servants, leaving the host and three
  // ordinary seats to receive servants. The host can always draw an uncovered one.
  for (const token of tokens.slice(0, 7)) {
    const allocations = { servant: token === host ? 1 : 2 };
    assert.equal((await a.cmd(path, token, "avoidance", { allocations })).status, 200);
  }
  await a.ready(path, tokens);
  assert.equal((await a.cmd(path, host, "start", { flexible: true })).status, 200);
  const own = (await a.request(path + "/private", host)).data;
  assert.equal(own.role, "亚瑟的忠臣");
  assert.equal(own.avoidance.spent, 1);
  assert.equal(own.avoidance.balance, 1);
  const receipt = require("../miniprogram/avoidance").result(own.avoidance);
  assert.deepEqual(receipt.lines, ["忠臣 · 抽到未覆盖的身份牌，扣 1 张"]);
  assert.equal((await a.cmd(path, host, "finishTools", { winner: null })).status, 200);
  const wallet = (await a.request("/api/me/avoidance", host)).data;
  assert.equal(wallet.balance, 2);
  assert.deepEqual(wallet.history.filter(h => ["spend","refund"].includes(h.source)).map(h => h.delta), [1,-1]);
});

test("双奥伯伦局保存组合、校验余额和上限、按局扣四张与幂等全额返还", async t => {
  const a = await setup(t), tokens = await tokensFor(a), host = tokens[0], path = await a.room(tokens);
  await a.cmd(path, host, "configure", { board: "classic-court", capacity: 12 });
  for (let i = 6; i < 12; i++) {
    tokens.push(await a.login("stack" + i));
    assert.equal((await a.request(path + "/join", tokens[i], { name: "玩家" + i })).status, 200);
  }
  const set = fields => a.cmd(path, host, "avoidance", fields);
  const plan = { servant: 3, oberon: 1 };
  assert.equal((await set({ allocations: plan })).status, 400);
  a.store.transaction(() => avoidance.grant(a.store, { scope: "player", uid: a.store.get(path.slice(-6)).host, amount: 4 }));
  assert.equal((await set({ allocations: plan })).status, 200);
  for (const bad of [{ servant: 4 }, { oberon: 2 }, { merlin: 2 }, { witch: 1 }, { merlin: 0 }, { merlin: 0.5 }, {}, [], null])
    assert.equal((await set({ allocations: bad })).status, 400);
  assert.equal((await set({ allocations: plan, role: null })).status, 400);
  assert.equal((await set({ allocations: plan, faction: "good" })).status, 400);
  assert.deepEqual((await a.request(path + "/avoidance", host)).data.selectedAllocations, plan);
  assert.deepEqual((await a.request(path + "/avoidance", tokens[1])).data.selectedAllocations, {});
  assert.equal((await a.request(path, host)).data.me.avoidance.selectedCount, 4);
  await a.ready(path, tokens);
  assert.equal((await a.cmd(path, host, "start", { flexible: true })).status, 200);
  const own = (await a.request(path + "/private", host)).data.avoidance;
  assert.equal(own.spent, 4);
  assert.equal(own.balance, 1);
  assert.deepEqual(own.items.map(r => r.roleName), ["亚瑟的忠臣","奥伯伦"]);
  assert.equal((await a.request(path + "/private", tokens[1])).data.avoidance, null);
  assert.equal((await a.cmd(path, host, "finishTools", { winner: null })).status, 200);
  const ended = (await a.request(path, host)).data;
  assert.deepEqual(ended.me.avoidance.refund, { amount: 4, cardType: "回避卡" });
  assert.equal((await a.request(path, tokens[1])).data.me.avoidance.refund, undefined);
  assert.equal((await a.cmd(path, host, "rematch")).status, 200);
  const next = (await a.request(path + "/avoidance", host)).data;
  assert.deepEqual(next.selectedAllocations, {});
  assert.equal(next.balance, 5);
  const history = (await a.request("/api/me/avoidance", host)).data.history;
  assert.deepEqual(history.filter(h => ["spend","refund"].includes(h.source)).map(h => h.delta), [4, -4]);
});

test("多人选择冲突逐角色扣卡，跨房间余额不足时整组免扣", async t => {
  const a = await setup(t), tokens = await tokensFor(a);
  a.store.transaction(() => avoidance.grant(a.store, { scope: "all", expectedCount: tokens.length, amount: 1 }));
  const first = await a.room(tokens), second = await a.room(tokens);
  const plan = { allocations: { merlin: 1, assassin: 1 } };
  for (const path of [first, second]) {
    for (const token of tokens) assert.equal((await a.cmd(path, token, "avoidance", plan)).status, 200);
    await a.ready(path, tokens);
  }
  await a.cmd(first, tokens[0], "start", { flexible: true });
  await a.cmd(second, tokens[0], "start", { flexible: true });
  let partial = 0;
  for (const token of tokens) {
    const identity = (await a.request(first + "/private", token)).data;
    const hit = ["梅林", "刺客"].includes(identity.role);
    if (hit) partial++;
    assert.equal(identity.avoidance.spent, hit ? 1 : 2);
    assert.equal(identity.avoidance.balance, hit ? 1 : 0);
    const unavailable = (await a.request(second + "/private", token)).data.avoidance;
    assert.equal(unavailable.spent, 0);
    assert.equal(unavailable.status, "unavailable");
    assert.ok(unavailable.items.every(item => item.status === "unavailable"));
  }
  assert.equal(partial, 2);
  await a.cmd(first, tokens[0], "finishTools", { winner: null });
  for (const token of tokens) assert.equal((await a.request("/api/me/avoidance", token)).data.balance, 2);
});
