const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const sharp = require("sharp");
const { portrait, assetNames } = require("../miniprogram/role-portraits");
const { presentStats } = require("../miniprogram/profile");

test("角色图鉴保留完整名称与最终阵营，同名跨阵营不合并，未知角色使用本地回退插画", () => {
  const good = portrait("蓝刀客·加赫雷斯", "good"), evil = portrait("蓝刀客·加赫雷斯", "evil");
  assert.equal(good.roleTitle, "蓝刀客");
  assert.equal(good.roleSubtitle, "加赫雷斯");
  assert.notEqual(good.roleKey, evil.roleKey);
  assert.equal(evil.factionLabel, "坏人阵营");
  assert.equal(portrait("未来扩展/../角色", "third").portrait, "/assets/roles/thief.png");
  assert.equal(portrait("未知角色", "unknown").portrait, "/assets/roles/guard.png");
  const stats = presentStats({total:3,wins:1,winRate:33.3,byFaction:[],byBoard:[],recent:[],byRole:[
    {role:"刺客",faction:"evil",total:1,wins:0,winRate:0},
    {role:"忠臣",faction:"good",total:2,wins:1,winRate:50},
  ]});
  assert.equal(stats.byRole[0].faction, "good");
  assert.equal(stats.byRole[1].rateLabel, "0%");
});

test("独立角色与红蓝服饰使用不同素材，转换阵营不改变身份画像", () => {
  for (const [blue, red] of [
    ["蓝兰斯洛特", "红兰斯洛特"], ["蓝骑士", "红骑士"],
    ["蓝猎人", "红猎人"], ["蓝守卫", "红守卫"],
    ["蓝术士", "红术士"], ["蓝盗贼", "红盗贼"],
    ["觉醒蓝刀客", "觉醒红刀客"], ["蓝内奸", "红内奸"],
    ["蓝刀客·加雷斯", "蓝刀客·加赫雷斯"],
    ["莫德雷德", "莫德雷德的爪牙"],
    ["石像鬼", "莫德雷德"], ["蓝内奸", "刺客"], ["蓝骑士", "蓝兰斯洛特"], ["逆仆", "亚瑟的忠臣"],
  ]) {
    const left = portrait(blue, "good"), right = portrait(red, "evil");
    assert.notEqual(left.portrait, right.portrait, blue + " / " + red);
    assert.notDeepEqual(
      fs.readFileSync(path.join(__dirname, "../miniprogram", left.portrait)),
      fs.readFileSync(path.join(__dirname, "../miniprogram", right.portrait)),
      blue + " / " + red + " must not be duplicate files",
    );
    assert.equal(portrait(blue, "evil").portrait, left.portrait);
    assert.equal(portrait(blue, "evil").factionLabel, "坏人阵营");
  }
  assert.equal(portrait("红刀客 · 兰斯洛特", "evil").portrait, portrait("红兰斯洛特", "evil").portrait);
  assert.equal(portrait("蓝刀客 · 加赫雷斯", "good").portrait, portrait("加赫雷斯", "good").portrait);
  assert.equal(portrait("红刀客 · 奥伯伦", "evil").portrait, portrait("奥伯伦", "evil").portrait);
  assert.equal(portrait("蓝刀客 · 加赫雷斯", "good").roleKey, "good:蓝刀客 · 加赫雷斯");
  assert.equal(portrait("toString", "unknown").portrait, "/assets/roles/guard.png");
});

test("角色资源均为有透明留白的紧凑PNG，缩略图不携带浅色底板", async () => {
  const root = path.resolve(__dirname, "../miniprogram/assets/roles");
  const files = fs.readdirSync(root);
  assert.deepEqual(files.sort(), assetNames.map(name => name + ".png").sort());
  let total = 0;
  for (const file of files) {
    const source = path.join(root, file);
    total += fs.statSync(source).size;
    const meta = await sharp(source).metadata();
    assert.equal(meta.width, 112, file);
    assert.equal(meta.height, 112, file);
    assert.equal(meta.hasAlpha, true, file);
    const {data, info} = await sharp(source).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    assert.equal(data[3], 0, file);
    assert.equal(data[(info.width * info.height - 1) * 4 + 3], 0, file);
    assert.ok(data.some((value,index) => index % 4 === 3 && value > 0), file);
  }
  const camlann = ["arthur", "informant", "wayfarer"].reduce((size, id) =>
    size + fs.statSync(path.join(root, id + ".png")).size, 0);
  assert.ok(camlann < 9 * 1024, "剑栏之战三张缩略图超过9KiB");
  assert.ok(total - camlann < 248 * 1024, "原有角色缩略图超过248KiB");
});

test('网页与小程序共享角色插画映射，浏览器加载不依赖 CommonJS', () => {
  const vm=require('node:vm'),context={window:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/role-portraits'),'utf8'),context);
  for(const [role,faction] of [['月下先知','good'],['石像鬼','evil'],['蓝盗贼','third'],['未来角色','unknown']])
    assert.equal(JSON.stringify(context.window.shadowtableRolePortraits.portrait(role,faction)),JSON.stringify(portrait(role,faction)));
});
