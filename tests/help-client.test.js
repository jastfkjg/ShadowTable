const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm");
const tap = dataset => ({ currentTarget: { dataset } });
const tick = () => new Promise(resolve => setImmediate(resolve));
function help(request) {
  let definition;
  const links = [];
  vm.runInNewContext(fs.readFileSync(require.resolve("../miniprogram/pages/help/help.js"), "utf8"), {
    Page: page => { definition = page; },
    require: name => name === "../../api" ? { publicRequest: request }
      : name === "../../rule-discovery" ? require("../miniprogram/rule-discovery")
      : name === "../../records-share" ? { isSinglePage: () => false }
      : name === "./presentation" ? require("../miniprogram/pages/help/presentation") : { switchHomeTab() {} },
    wx: { navigateTo: ({ url }) => links.push(url) },
  });
  const page = { ...definition, data: structuredClone(definition.data), setData(patch) {
    for (const [key, value] of Object.entries(patch)) {
      const keys = key.replace(/\[(\d+)\]/g, ".$1").split(".");
      let target = this.data;
      for (const part of keys.slice(0, -1)) target = target[part];
      target[keys.at(-1)] = value;
    }
  } };
  return { page, links };
}
const scoring = { scopeLabel: "当前计分范围", items: [{ id: "test", label: "积分奖励", text: "保留服务端规则" }], notes: ["补充说明"] };
const boards = [{ id: "classic", name: "经典基础", available: true, counts: [6, 9], description: "经典玩法" }];
test("基础入门一次只读一个主题，搜索时可切换或收起，清空后回到原主题", async () => {
  const { page } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad();
  const basics = () => page.data.references.find(reference => reference.id === "basics");
  page.toggleReference(tap({ id: "basics", index: 1 }));
  const [factions, vision, team, quest] = basics().items;
  assert.equal(basics().activeTopic, factions.id);
  page.toggleBasicTopic(tap({ id: vision.id }));
  assert.equal(basics().activeTopic, vision.id);
  page.searchHelp({ detail: { value: "梅林" } });
  assert.equal(basics().activeTopic, factions.id);
  assert.equal(basics().items.length, 1);
  page.searchHelp({ detail: { value: "任务" } });
  page.toggleBasicTopic(tap({ id: team.id }));
  await tick();
  assert.equal(basics().activeTopic, team.id);
  page.toggleBasicTopic(tap({ id: team.id }));
  page.refreshReferences();
  assert.equal(basics().activeTopic, "");
  page.searchHelp({ detail: { value: "失败票" } });
  assert.equal(basics().activeTopic, quest.id);
  page.clearSearch();
  assert.equal(basics().activeTopic, vision.id);
  page.toggleBasicTopic(tap({ id: vision.id }));
  page.toggleReference(tap({ id: "basics", index: 1 }));
  page.toggleReference(tap({ id: "basics", index: 1 }));
  assert.equal(basics().activeTopic, "");
  page.onUnload();
});
test("新人引导区分玩家与房主，搜索后可读完整答案、折叠并恢复原来的参考展开状态", async () => {
  const { page } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick();
  const original = JSON.stringify(page.data.sections);
  assert.equal(page.data.references.length, 5);
  assert.equal(page.data.guideSteps.length, 4);
  page.toggleStep(tap({ index: 2 })); assert.equal(page.data.guideSteps[2].expanded, true);
  page.setGuideMode(tap({ mode: "host" }));
  assert.equal(page.data.guideSteps[0].title, "建桌与邀请");
  assert.equal(page.data.guideSteps.filter(step => step.expanded).length, 1);
  page.toggleReference(tap({ id: "basics", index: 1 }));
  assert.equal(page.data.references.find(r => r.id === "basics").expanded, true);
  page.searchHelp({ detail: { value: "为什么不能发牌" } });
  assert.equal(page.data.references.length, 1);
  assert.equal(page.data.references[0].id, "faq");
  assert.match(page.data.references[0].items[0].text, /只有房主可以发牌/);
  assert.equal(page.data.references[0].items[0].expanded, true);
  page.toggleReference(tap({ id: "faq", index: 2 })); assert.equal(page.data.references[0].expanded, false);
  page.searchHelp({ detail: { value: "积分奖励" } }); assert.equal(page.data.references[0].id, "scoring");
  page.searchHelp({ detail: { value: "不存在的词" } }); assert.equal(page.data.references.length, 0);
  page.clearSearch();
  assert.equal(page.data.references.length, 5);
  assert.equal(page.data.references.find(r => r.id === "basics").expanded, true);
  page.toggleReference(tap({ id: "basics", index: 1 }));
  assert.equal(JSON.stringify(page.data.sections), original);
});
test("板子搜索保留合法人数入口；板子加载失败不影响静态引导和计分专页", async () => {
  const { page, links } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick(); page.searchHelp({ detail: { value: "9人" } });
  assert.equal(page.data.references[0].id, "boards");
  page.openBoard(tap({ board: "classic", capacity: 9 }));
  page.openBoard(tap({ board: "classic", capacity: 12 }));
  assert.equal(links.length, 1); assert.match(links[0], /capacity=9/);
  const failed = help(async url => { if (url === "/api/boards") throw Error("offline"); return scoring; }).page;
  failed.onLoad(); await tick(); assert.match(failed.data.boardError, /其他帮助内容仍可阅读/);
  assert.equal(failed.data.guideSteps.length, 4); assert.equal(failed.data.scoringRules, scoring);
  const calls = [], scorePage = help(async url => { calls.push(url); return scoring; }).page;
  scorePage.onLoad({ section: "scoring" }); await tick();
  assert.deepEqual(calls, ["/api/scoring/rules"]); assert.equal(scorePage.data.scoringExpanded, true);
});
test("帮助页区分9人经典基础和逆仆入口，跳转到各自配置", async () => {
  const boards = require("../server/engine").BOARDS;
  const { page, links } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick();
  const choices = page.data.boards.find(board => board.id === "classic").choices.filter(choice => choice.capacity === 9);
  assert.deepEqual(Array.from(choices, choice => choice.label), ["9人 · 逆仆", "9人 · 经典基础"]);
  for (const choice of choices) page.openBoard(tap(choice));
  assert.match(links[0], /board=classic&capacity=9/);
  assert.match(links[1], /board=classic-court&capacity=9/);
  page.onUnload();
});

test("帮助页为红蓝兰斯保留11人和12人两个独立人数入口", async () => {
  const boards = require("../server/engine").BOARDS;
  const { page, links } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick();
  const group = page.data.boards.find(board => board.id === "lancelot");
  assert.equal(group.name, "阿瓦隆 · 红蓝兰斯");
  assert.deepEqual(Array.from(group.choices, choice => choice.capacity), [11, 12]);
  for (const choice of group.choices) page.openBoard(tap(choice));
  assert.match(links[0], /board=lancelot&capacity=11/);
  assert.match(links[1], /board=lancelot&capacity=12/);
  page.onUnload();
});

test("异步帮助内容在页面卸载后不再写入，也不会覆盖现有静态内容", async () => {
  const pending = [], { page } = help(() => new Promise(resolve => pending.push(resolve)));
  page.onLoad(); const snapshot = JSON.stringify(page.data); page.onUnload();
  pending[0]({ boards }); pending[1](scoring); await tick();
  assert.equal(JSON.stringify(page.data), snapshot);
});

test("常见问题逐题展开，统计说明独立折叠，收起整组后保留展开状态", async () => {
  const { page } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick();
  const faq = () => page.data.references.find(reference => reference.id === "faq");
  page.toggleReference(tap({ id: "faq", index: 2 }));
  const original = JSON.stringify(page.data.sections);
  assert.ok(faq().items.every(item => !item.expanded));
  assert.equal(faq().items[0].detailsExpanded, false);
  page.toggleFaq(tap({ id: faq().items[2].id }));
  assert.equal(faq().items[2].expanded, true);
  assert.equal(faq().items[1].expanded, false);
  page.toggleFaq(tap({ id: faq().items[0].id }));
  page.toggleFaqDetails(tap({ id: faq().items[0].id }));
  assert.equal(faq().items[0].detailsExpanded, true);
  assert.match(faq().items[0].details.map(p => p.text).join(""), /比例榜有有效机会即可参与/);
  page.toggleReference(tap({ id: "faq", index: 2 }));
  page.toggleReference(tap({ id: "faq", index: 2 }));
  assert.equal(faq().items[2].expanded, true);
  assert.equal(faq().items[0].detailsExpanded, true);
  page.toggleFaq(tap({ id: "not-a-question" }));
  assert.equal(JSON.stringify(page.data.sections), original);
  page.onUnload();
});

test("搜索能直接读到折叠的答案及统计口径，清空后恢复逐题阅读状态", async () => {
  const { page } = help(async url => url === "/api/boards" ? { boards } : scoring);
  page.onLoad(); await tick();
  const faq = () => page.data.references.find(reference => reference.id === "faq");
  const firstId = faq().items[0].id;
  page.searchHelp({ detail: { value: "常见问题" } });
  assert.ok(faq().items.every(item => !item.expanded));
  page.searchHelp({ detail: { value: "趣味记录" } });
  assert.equal(faq().items[0].expanded, true);
  assert.equal(faq().items[0].detailsExpanded, false);
  page.searchHelp({ detail: { value: "统计说明" } });
  assert.equal(faq().items[0].detailsExpanded, true);
  page.clearSearch();
  page.toggleFaq(tap({ id: firstId }));
  const original = JSON.stringify(page.data.faqExpanded);
  page.searchHelp({ detail: { value: "最终非空刀" } });
  assert.equal(faq().expanded, true);
  assert.equal(faq().items.length, 1);
  assert.equal(faq().items[0].expanded, true);
  assert.equal(faq().items[0].detailsExpanded, true);
  assert.match(faq().items[0].details.map(p => p.text).join(""), /最终非空刀/);
  page.toggleFaqDetails(tap({ id: firstId }));
  assert.equal(faq().items[0].detailsExpanded, false);
  page.toggleFaq(tap({ id: firstId }));
  assert.equal(faq().items[0].expanded, false);
  page.clearSearch();
  assert.equal(faq().items[0].expanded, true);
  assert.equal(JSON.stringify(page.data.faqExpanded), original);
  assert.equal(faq().items[0].detailsExpanded, false);
  page.searchHelp({ detail: { value: "按现场进度发起操作" } });
  const host = page.data.references.find(reference => reference.id === "host");
  assert.equal(host.items[0].number, "3");
  page.searchHelp({ detail: { value: "未提交 弃权" } });
  const matchedSteps = page.data.references.find(reference => reference.id === "host").items;
  assert.deepEqual(Array.from(matchedSteps, step => step.number), ["3"]);
  page.onUnload();
});
