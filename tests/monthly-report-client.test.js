const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");
const { monthlyFixture } = require("./helpers/monthly-fixtures");
const tick = () => new Promise(resolve => setImmediate(resolve));
function page(file, api, wx = {}, renderer, pages = []) {
  const filename = path.resolve(__dirname, "../miniprogram/" + file), realRequire = createRequire(filename);
  let definition;
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), { Date, wx, getCurrentPages: () => pages, Page: value => definition = value,
    require: name => name === "../../api" ? api : name === "../../share-image" && renderer ? { renderImage: renderer } : realRequire(name) });
  return { ...definition, data: structuredClone(definition.data), setData(patch) { Object.assign(this.data, patch); } };
}
test("首页原生卡片按需加载，分享时生成长图并由分享页复用，版本变化时重新生成", async () => {
  const response = monthlyFixture(), links = [], rendered = [], saved = [];
  response.mainBoards[0].rows.push({ ...response.mainBoards[0].rows[2], publicId: "tie-3", tied: true });
  const api = { login: async () => {}, request: async () => response, assetUrl: src => src };
  const wx = {
    navigateTo(options) { links.push(options.url); options.complete(); },
    saveImageToPhotosAlbum(options) { saved.push(options.filePath); options.success?.(); options.complete?.(); },
    showToast() {},
  };
  const home = page("pages/monthly/monthly.js", api, wx, async (_, card) => { rendered.push(card); return "wxfile://report-" + rendered.length; });
  home.onLoad({ month: response.month });
  await home.onShow(); home.onReady();
  assert.equal(rendered.length, 0);
  assert.equal(home.data.view.canShare, true);
  assert.equal(home.data.view.pointsBoard.usePodium, true);
  assert.equal(home.data.view.pointsBoard.slots[2].lane.members.length, 2);
  assert.equal(home.data.monthNav.canPrev, true);
  assert.equal(home.data.monthNav.canNext, true);
  const forbidden = () => { throw Error("首页生成的文件应直接沿用"); };
  const share = page("pages/share/share.js", { login: forbidden }, {}, forbidden, [home, {}]);
  await home.share(); assert.equal(links[0], "/pages/share/share?kind=monthly&month=" + response.month);
  assert.equal(rendered.length, 1);
  assert.equal(rendered[0].sections[0].rows.length, 4);
  await share.onLoad({ kind: "monthly", month: response.month }); await share.onReady();
  assert.equal(share.data.imagePath, "wxfile://report-1"); assert.equal(rendered.length, 1);
  await home.savePoster();
  assert.deepEqual(saved, ["wxfile://report-1"]); assert.equal(rendered.length, 1);
  response.version++; response.mainBoards[0].rows.pop();
  await home.share();
  assert.equal(home.takeSharePoster(response.month).path, "wxfile://report-2");
  assert.equal(home.data.view.pointsBoard.slots[2].lane.members.length, 1);
  home.openRules(); assert.equal(home.data.rulesExpanded, true);
  home.onHide(); assert.equal(home.data.rulesExpanded, false);
  home.onUnload(); share.onUnload();
});
test("并列摘要打开该月完整名单，三人直接展示，四人收起，切月清除名单", async () => {
  const response = monthlyFixture(), board = response.funBoards.find(b => b.id === "merlin_evade:count");
  const third = board.rows[2], avatar = "/api/avatars/" + "a".repeat(64);
  board.rows = [...board.rows.slice(0, 2), ...Array.from({length: 4}, (_, i) => ({
    ...third, tied: true, publicId: "group-" + i, nickname: "并列玩家" + i, avatarUrl: i === 3 ? avatar : "",
  }))];
  const api = { login: async () => {}, request: async () => response, assetUrl: src => "https://test.invalid" + src };
  const home = page("pages/monthly/monthly.js", api, {}, async () => "wxfile://ties");
  home.onLoad({ month: response.month }); home.onReady(); await home.onShow();
  const honor = home.data.view.honorChapters.flatMap(c => c.boards).find(b => b.id === "merlin_evade");
  assert.equal(honor.lanes[2].folded, true);
  assert.equal(honor.lanes[2].foldedLabel, "4 人并列第三");
  assert.equal(honor.lanes[2].previewMembers.length, 3);
  const tap = { currentTarget: { dataset: { board: "merlin_evade", rank: 3 } } };
  home.openMonthlyRoster(tap);
  assert.equal(home.data.roster.title, board.title);
  assert.equal(home.data.roster.place, "并列第三");
  assert.equal(home.data.roster.members.length, 4);
  assert.equal(home.data.roster.members[3].avatar, api.assetUrl(avatar));
  assert.equal(home.data.roster.members[0].initial, "并");
  response.month = "2026-08"; response.version++; board.rows.pop();
  await home.load(response.month);
  assert.equal(home.data.roster, null);
  const nextHonor = home.data.view.honorChapters.flatMap(c => c.boards).find(b => b.id === "merlin_evade");
  assert.equal(nextHonor.lanes[2].folded, false);
  assert.equal(nextHonor.lanes[2].members.length, 3);
  home.openMonthlyRoster(tap); assert.equal(home.data.roster, null);
  home.onUnload();
});
test("月份切换、后台旧响应和网络失败均无法显示过期数据或导出过期图片", async () => {
  const pending = [], response = monthlyFixture();
  const api = { login: async () => {}, request: () => new Promise((resolve, reject) => pending.push({ resolve, reject })), assetUrl: src => src };
  const p = page("pages/monthly/monthly.js", api, {}, async (_, card) => "wxfile://" + card.month);
  p.onLoad({month:response.month}); p.onReady();
  const a=p.onShow(); await tick(); const b=p.load("2026-08"); await tick();
  pending[1].resolve({...response,month:"2026-08"}); await b;
  pending[0].resolve(response); await a;
  assert.equal(p.data.view.month,"2026-08");
  const check=p.share(); await tick(); pending[2].reject(new Error("网络超时")); await check;
  assert.equal(p.data.view.month,"2026-08"); assert.equal(p.takeSharePoster("2026-08"),null);
  const hidden=p.load(response.month); await tick(); assert.equal(p.data.view,null); p.onHide(); pending[3].resolve(response); await hidden;
  assert.equal(p.data.report,null);
  const retry=p.onShow(); await tick(); pending[4].resolve(response); await retry; assert.equal(p.data.view.month,"2026-09");
  p.onUnload();
});
test("同时生成海报并切月时串行使用原生画布并丢弃先前月份的文件", async () => {
  const response=monthlyFixture(), jobs=[];
  const p=page("pages/monthly/monthly.js",{ login:async()=>{}, request:async url=>({...response,month:url.split("=").pop()}), assetUrl:src=>src },{},
    (_,card)=>new Promise(resolve=>jobs.push({month:card.month,resolve})));
  p.onLoad({month:response.month}); p.onReady();
  await p.onShow();
  const first=p.ensurePoster(response.month); await tick();
  const second=p.ensurePoster("2026-08"); await tick();
  assert.equal(jobs.length,1); jobs[0].resolve("wxfile://old"); assert.equal(await first, null); await tick();
  assert.equal(jobs[1].month,"2026.08");
  jobs[1].resolve("wxfile://new"); assert.equal((await second).path,"wxfile://new");
  p.onUnload();
});
test("月报分享页只读取月报，所有榜单生成一张长图，预览保存发送使用同一张图", async () => {
  const response = monthlyFixture();
  response.mainBoards[0].rows = Array.from({ length: 26 }, (_, index) => ({ ...response.mainBoards[0].rows[0], publicId: "p" + index, nickname: "玩家" + index, rank: 1, tied: true }));
  const urls = [], sent = [], saved = [], previews = [], render = [];
  const api = { login: async () => {}, request: async url => { urls.push(url); return response; } };
  const p = page("pages/share/share.js", api, { showShareImageMenu: options => sent.push(options), saveImageToPhotosAlbum: options => saved.push(options), previewImage: options => previews.push(options) }, async (p, card) => { render.push(card); return "wxfile://monthly-long"; });
  await p.onLoad({ kind: "monthly", month: "2026-09", edition: "fun" }); await p.onReady();
  assert.deepEqual(urls, ["/api/monthly-report?month=2026-09"]); assert.equal(p.data.pageTitle, "分享月报");
  assert.equal(render.length, 1); assert.equal(render[0].sections[0].rows.length,26);
  assert.ok(render[0].sections.some(section=>section.type==="honor"));
  assert.ok(render[0].sections.some(section=>section.id==="assassin_miss"));
  assert.ok(render[0].sections.some(section=>section.id==="merlin_evade"));
  assert.equal(render[0].title,"月度战报"); assert.equal(render[0].edition,undefined);
  assert.equal(p.data.imagePath, "wxfile://monthly-long"); p.send(); sent[0].complete(); p.save(); saved[0].complete(); p.preview();
  assert.equal(sent[0].path, "wxfile://monthly-long"); assert.equal(saved[0].filePath, "wxfile://monthly-long");
  assert.deepEqual(Array.from(previews[0].urls),["wxfile://monthly-long"]);
  assert.equal(p.choosePage,undefined); assert.equal(p.data.pageCount,undefined);
  assert.doesNotMatch(fs.readFileSync(path.resolve(__dirname,"../miniprogram/pages/share/share.wxml"),"utf8"),/上一张|下一张|自动分图|pageCount/);
  p.onUnload();
});
test("月报原生Canvas绘制图片范围安全，超长昵称和负数不会向外溢出", () => {
  const renderer = require("../miniprogram/monthly-report-card"), response = monthlyFixture();
  response.mainBoards[0].rows[0].nickname = "一个很长很长的玩家昵称🙂用于检查不会覆盖积分";
  response.mainBoards[0].rows[0].points = -123456789;
  const [card] = renderer.cards(response), size = renderer.dimensions(card), positions = [];
  const context = new Proxy({ measureText: value => ({ width: Array.from(value).length * Number(/(\d+)px/.exec(context.font)?.[1] || 30) * .8 }), fillText: (value, x, y) => positions.push({ value, x, y }) }, { get(target, key) { return key in target ? target[key] : () => {}; } });
  renderer.drawCard(context, card);
  assert.ok(positions.every(({ x, y }) => x >= 0 && x <= size.width && y > 0 && y < size.height));
  assert.ok(positions.map(row => row.value).join("").includes(response.mainBoards[0].rows[0].nickname));
  assert.ok(positions.some(({ value }, i) => value === "-123456789" && positions[i + 1]?.value === "分"));
  assert.ok(positions.some(({ value }) => value === "炉边来信"));
  assert.ok(size.height > 1920);
});
test("空榜单从月报摘要、完整榜单和分享图同时隐藏，零分记录仍保留", () => {
  const presentation = require("../miniprogram/monthly-report"), renderer = require("../miniprogram/monthly-report-card");
  const response = monthlyFixture();
  response.mainBoards[0].rows[0].points = 0;
  response.mainBoards[1].rows = [];
  response.funBoards.filter(board => board.metric === "assassin_hit").forEach(board => { board.rows = []; });
  const report = presentation.presentReport(response);
  assert.deepEqual(report.coreBoards.map(board => board.id), ["points"]);
  assert.deepEqual(report.extraBoards.map(board => board.id), ["games"]);
  assert.equal(report.coreBoards[0].rows[0].value, "0");
  assert.equal(report.featured.length, 2);
  assert.ok(presentation.detailBoards(report).every(board => board.rows.length));
  const labels = [];
  const context = new Proxy({ measureText: value => ({ width: String(value).length * 25 }), fillText: value => labels.push(value) }, { get: (target, key) => key in target ? target[key] : () => {} });
  for (const card of renderer.cards(response)) renderer.drawCard(context, card);
  assert.doesNotMatch(labels.join(" "), /战绩榜|好人胜率榜|坏人胜率榜|职业刺客|暂无|榜单仅展示|趣味榜仅统计|统计范围/);
  assert.ok(labels.includes("桌边常驻王"));
  assert.ok(labels.includes("闪身步大神"));
  for (const board of [...response.mainBoards, ...response.funBoards]) board.rows = [];
  const empty = presentation.presentReport(response);
  assert.equal(empty.hasDetails, false); assert.equal(empty.featured.length, 0);
  const [card] = renderer.cards(response);
  assert.equal(card.sections.length, 0); assert.deepEqual(card.overview, { games: 96, players: 34, activeDays: 18 });
  response.overview.games = 0;
  assert.throws(() => renderer.cards(response), /没有有效对局/);
});
test("月报及分享长图统一识别榜单数据里的旧称号", () => {
  const presentation = require("../miniprogram/monthly-report");
  const renderer = require("../miniprogram/monthly-report-card");
  const response = monthlyFixture();
  const old = { ...response.funBoards[0], id: "merlin_all_rides:count", metric: "merlin_all_rides",
    title: "灯下黑梅林", label: "灯下黑梅林", subtitle: "按局数 · 灯下黑梅林", unit: "局" };
  response.funBoards.push(old);
  response.featuredIds.unshift(old.id);
  const board = presentation.presentReport(response).featured[0];
  assert.equal(board.title, "隐身乘客");
  assert.equal(board.subtitle, "梅林 · 按局数 · 隐身乘客");
  const section = renderer.cards(response)[0].sections.find(section => section.id === old.metric);
  assert.equal(section.title, "隐身乘客");
  assert.equal(section.subtitle, "梅林");
  assert.equal(old.title, "灯下黑梅林");
});
test("大量并列保留完整数据，分享长图按同排空间展示名单摘要", () => {
  const renderer = require("../miniprogram/monthly-report-card"), response = monthlyFixture();
  response.funBoards.find(board => board.id === response.featuredIds[0]).rows = Array.from({ length: 105 }, (_, index) => ({ ...response.funBoards[0].rows[0], nickname: "并列玩家" + index, publicId: "tie-" + index, rank: 1, tied: true }));
  const pages = renderer.cards(response);
  assert.equal(pages.length, 1);
  const folded = renderer.layout(pages[0]).sections.find(s => s.section.id === "merlin_evade").box.lanes;
  assert.equal(folded.length, 1); assert.ok(folded[0].folded);
  assert.ok(renderer.dimensions(pages[0]).height <= renderer.dimensions(renderer.cards(monthlyFixture())[0]).height);
  const rows = pages.flatMap(card => card.sections).filter(section => section.id === "merlin_evade").flatMap(section => section.rows);
  assert.equal(rows.length, 105); assert.equal(new Set(rows.map(row => row.name)).size, 105);
  assert.deepEqual(renderer.layout(pages[0]).sections.map(x=>x.chapter).filter(Boolean),["胜率与场次","趣味荣誉","娱乐榜"]);
  assert.equal(pages[0].sections.filter(section=>section.id==="merlin_evade").length,1);
  const otherHonors = pages.flatMap(card => card.sections).filter(section => ["assassin_hit", "defense_ally"].includes(section.id));
  assert.equal(otherHonors.flatMap(section => section.rows).length, 6);
});
test("原生月报等待本地背景与远程头像，头像失败仍绘制背景并导出", async () => {
  const renderer = require("../miniprogram/monthly-report-card"), response = monthlyFixture();
  const avatarPath = "/api/avatars/" + "a".repeat(64);
  response.mainBoards[0].rows[0].avatarUrl = avatarPath;
  const [card] = renderer.cards(response), loaded = [], drawn = [], labels = [];
  const context = new Proxy({ measureText: value => ({ width: String(value).length * 20 }), fillText: value => labels.push(value), drawImage: source => drawn.push(source) }, { get: (target, key) => key in target ? target[key] : () => {} });
  const canvas = { getContext: () => context, createImage() { const image = { width: 941, height: 1672, set src(path) { this.path = path; loaded.push(this); } }; return image; } };
  let exported;
  const wx = { createSelectorQuery() { const query = { in: () => query, select: () => query, fields: () => query, exec: callback => callback([{ node: canvas }]) }; return query; }, canvasToTempFilePath(options) { exported = options; options.success({ tempFilePath: "wxfile://monthly-artwork" }); } };
  const filename = path.resolve(__dirname, "../miniprogram/share-image.js"), realRequire = createRequire(filename), module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(filename, "utf8"), { module, wx, setTimeout, clearTimeout, require: name => name === "./api" ? { assetUrl: path => "https://example.test" + path } : realRequire(name) });
  const rendering = module.exports.renderImage({ alive: true }, card); await tick();
  assert.equal(loaded.length, renderer.imagePaths(card).length); assert.equal(exported, undefined);
  assert.ok(loaded.some(image => image.path === "https://example.test/assets/badges/rate_overall.png"));
  assert.ok(loaded.some(image => image.path === "/assets/badges/merlin_evade.png"));
  const background = loaded.find(image => image.path === renderer.BACKGROUND_PATH);
  assert.ok(background); loaded.find(image => image.path.endsWith(avatarPath)).onerror();
  assert.equal(exported, undefined);
  loaded.filter(image=>image!==background&&!image.path.endsWith(avatarPath)).forEach(image=>image.onload());
  background.onload();
  assert.equal(await rendering, "wxfile://monthly-artwork");
  assert.equal(drawn.filter(image => image === background).length, 1);
  assert.ok(labels.includes("北辰")); assert.equal(exported.destHeight, renderer.dimensions(card).height);
});
test("超长月报按比例控制原生画布尺寸，仍只导出一张包含末尾荣誉的 PNG", async () => {
  const renderer = require("../miniprogram/monthly-report-card"), response = monthlyFixture();
  response.mainBoards[0].rows=Array.from({length:450},(_,i)=>({...response.mainBoards[0].rows[0],nickname:"并列玩家"+i,rank:1,tied:true}));
  // Keep exercising the canvas size cap with many distinct boards, independently of tie folding.
  const extra = response.funBoards.find(board => board.id === "merlin_evade:count");
  for (let i = 0; i < 30; i++) response.funBoards.push({ ...extra, id: "extra" + i + ":count", metric: "extra" + i });
  const [card]=renderer.cards(response),images=[],labels=[],scales=[],exports=[];
  const context=new Proxy({fillText:value=>labels.push(value),scale:(...args)=>scales.push(args)},{get:(target,key)=>key in target?target[key]:()=>{}});
  const canvas={getContext:()=>context,createImage(){const image={set src(value){images.push(this);}};return image;}};
  const wx={createSelectorQuery(){const query={in:()=>query,select:()=>query,fields:()=>query,exec:fn=>fn([{node:canvas}])};return query;},canvasToTempFilePath(options){exports.push(options);options.success({tempFilePath:"wxfile://one-long-poster"});}};
  const filename=path.resolve(__dirname,"../miniprogram/share-image.js"),realRequire=createRequire(filename),module={exports:{}};
  vm.runInNewContext(fs.readFileSync(filename,"utf8"),{module,wx,setTimeout,clearTimeout,require:name=>name==="./api"?{assetUrl:path=>path}:realRequire(name)});
  const rendering=module.exports.renderImage({alive:true},card);await tick();images.forEach(image=>image.onerror());
  assert.equal(await rendering,"wxfile://one-long-poster");
  assert.equal(exports.length,1);assert.equal(canvas.height,8192);assert.ok(canvas.width<1080);
  assert.equal(exports[0].destHeight,canvas.height);assert.equal(exports[0].destWidth,canvas.width);
  // WeChat source crops are in the displayed 1080px canvas coordinate space,
  // while the poster bitmap is narrower. Its right and bottom edges must survive.
  const exported=exports[0],displayWidth=1080,displayHeight=1080;
  const capturedWidth=exported.width===undefined?canvas.width:exported.width/displayWidth*canvas.width;
  const capturedHeight=exported.height===undefined?canvas.height:exported.height/displayHeight*canvas.height;
  assert.ok(capturedWidth>=canvas.width,"导出必须包含右侧成绩，不能用位图宽度裁切显示画布");
  assert.ok(capturedHeight>=canvas.height,"导出必须包含末尾娱乐榜和页脚");
  assert.ok(scales[0][0]>0&&scales[0][0]<1);assert.equal(scales[0][0],scales[0][1]);
  assert.ok(!labels.includes("并列玩家449"));assert.ok(labels.includes("450 位玩家"));assert.equal(renderer.layout(card).sections[0].box.lanes[0].tiles.length,0);assert.ok(labels.includes("绝对防御"));
});
