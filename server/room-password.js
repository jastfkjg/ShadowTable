"use strict";
const { createHmac, randomBytes, scryptSync, timingSafeEqual } = require("node:crypto");
const { RuleError } = require("./engine");

function valid(password) {
  return typeof password === "string" && password.trim().length > 0 && password.length <= 128;
}
function set(store, password) {
  if (!valid(password)) throw new RuleError("请输入 1 至 128 个字符的内部玩家密码");
  const salt = randomBytes(16);
  store.db.prepare("INSERT INTO room_settings_password VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET salt=excluded.salt,digest=excluded.digest")
    .run(salt, scryptSync(password, salt, 32));
}
function current(store) {
  const row = store.db.prepare("SELECT salt,digest FROM room_settings_password WHERE id=1").get();
  if (!row) throw new RuleError("请先联系管理员配置内部玩家密码");
  return row;
}
function verify(store, password, room, key) {
  const row = current(store);
  if (!valid(password) || !timingSafeEqual(scryptSync(password, row.salt, 32), row.digest))
    throw new RuleError("内部玩家密码错误，请重新输入");
  if (room) return proof(row, room, key);
}

// A draft can hold a proof instead of the password. Enabling a setting changes
// the lobby stage, and resetting the password changes the key even on reuse.
function proof(row, room, key) {
  return createHmac("sha256", row.digest)
    .update(JSON.stringify(["room-setup", room.code, room.host, room.stage, key]))
    .digest("hex");
}
function verifyProof(store, room, key, value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value) ||
      !timingSafeEqual(Buffer.from(value), Buffer.from(proof(current(store), room, key))))
    throw new RuleError("验证已失效，请重新开启并输入内部玩家密码");
}
module.exports = { set, verify, verifyProof };
