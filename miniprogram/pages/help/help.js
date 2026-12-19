const api = require("../../api");
const { switchHomeTab } = require("../../tab-navigation");
const discovery = require("../../rule-discovery");
const { isSinglePage } = require("../../records-share");
const { presentItem } = require("./presentation");
const guideSteps = {
  player: [
    { title: "加入牌桌", text: "打开朋友的邀请，或在首页输入 6 位房间码和桌上昵称。", flow: "打开邀请 / 输入房间码", icon: "home-join-gold" },
    { title: "入座并准备", text: "选择座位后点击准备，等待房主发牌。满座时可以先围观。", flow: "选择座位 → 点击准备", icon: "record-users" },
    { title: "私下查看身份", text: "记住身份和初始视野，确认后遮盖，不要把屏幕展示给其他玩家。", flow: "查看身份 → 记住并遮盖", icon: "process-eye" },
    { title: "线下讨论，按提示操作", text: "需要你投票、出任务牌或使用技能时，页面会提示；确认提交后等待结算。", flow: "选择 → 确认提交 → 等待结算", icon: "process-vote" },
  ],
  host: [
    { title: "建桌与邀请", text: "选择人数、板子和桌上昵称，创建房间后邀请朋友，或分享 6 位房间码。", flow: "选择人数与板子 → 邀请朋友", icon: "home-join-gold" },
    { title: "入座与发牌", text: "座位坐满、入座玩家全员准备后，房主才能发牌。每位玩家用自己的手机确认身份。", flow: "全员准备 → 发放身份", icon: "record-users" },
    { title: "按现场进度发起", text: "线下讨论后，由房主发起投票、任务或技能。任务需要选择队伍和失败票门槛；提交收齐后自动结算。", flow: "发起操作 → 全员提交 → 结算", icon: "process-vote" },
    { title: "登记结果与重开", text: "剑栏之战在线刺杀，自动判胜。其他板子在线下盘刀后由房主登记结果。结束后可在同一房间重新准备。", flow: "结束对局 → 登记胜方 → 再开一局", icon: "record-cup" },
  ],
};
const stepsFor = mode => guideSteps[mode].map((step, index) => ({ ...step, number: String(index + 1).padStart(2, "0"), expanded: index === 0 }));

Page({
  data: {
    singlePage: false,
    scoringOnly: false,
    boardScoreExpanded: {},
    scoringExpanded: false,
    boards: [],
    boardsExpanded: false,
    loadingBoards: true,
    boardError: "",
    guideMode: "player",
    guideSteps: stepsFor("player"),
    helpQuery: "",
    basicTopic: "basics-0",
    faqExpanded: {},
    faqDetailsExpanded: {},
    references: [],
    sections: [
      { id: "host", title: "我是房主", subtitle: "从建桌到再开一局", expanded: false, items: [
        { title: "1. 建桌与邀请", text: "选择人数和板子，填写桌上昵称。朋友可通过邀请或 6 位房间码加入；满座后加入的人会先围观。" },
        { title: "2. 入座与发牌", text: "准备阶段可以换座。座位坐满、入座玩家全员准备后，房主发放身份；每位玩家在自己的手机上查看并确认。" },
        { title: "3. 按现场进度发起操作", text: "线下组织讨论，再按需发起组队投票、任务或板子技能。任务需选择队员和失败票门槛；提交收齐后自动结算。",
          waiting: {
            title: "有人迟迟未提交怎么办？",
            instruction: "先提醒对方查看当前操作。如果仍需结束等待，房主请先核对确认提示。",
            outcomes: [
              { label: "组队投票", result: "未提交的票记为弃权" },
              { label: "可选技能", result: "未提交视为本次不使用" },
              { label: "任务或必选目标", result: "本次操作作废" },
            ],
          },
        },
        { title: "4. 结束与重开", text: "陪测完成并登记胜负的对局正常计入胜率；终止和不计战绩的局不纳入胜率。剑栏之战由系统判胜，三次任务成功后在手机上刺杀。其他板子由房主登记胜负。结束后可在同一牌桌重新准备。" },
      ] },
      { id: "basics", title: "阿瓦隆基础入门", subtitle: "先分清身份、投票与任务", expanded: false, items: [
        { title: "阵营与胜负", factions: [
          { tone: "good", role: "梅林", goal: "完成三次任务", condition: "还要保护梅林，让他躲过刺杀。" },
          { tone: "evil", role: "刺客", goal: "破坏三次任务", condition: "或由刺客在三次任务成功后刺中梅林。" },
        ] },
        { title: "身份与视野", text: "身份决定你的阵营和能力；视野是规则允许你知道的线索，不代表你能看到所有人的真实身份。请私下查看身份，再在线下讨论、推理。" },
        { title: "组队投票：同意谁去做任务", text: "由全体参与玩家表决是否接受队伍。组队票在结算后公开，可以回看各人的票型。它不是任务的成功或失败牌。" },
        { title: "任务出牌：这次任务是否成功", text: "只有被选中的队员提交任务牌。任务仅展示汇总，不公开每张牌是谁出的；失败票达到房主设置的门槛才算任务失败。可出的牌以身份和板子规则为准。" },
        { title: "什么是板子？", text: "板子是一套角色配置和玩法规则。同样的人数也可能有不同板子；新玩家可以先熟悉经典基础，再尝试逆仆、影中执刃、混沌契约或十二骑士。" },
      ] },
      { id: "faq", title: "常见问题", subtitle: "准备、隐私与连接恢复", expanded: false, items: [
        { title: "趣味记录和趣味榜在哪里？", text: "从“我的”进入趣味记录，可查看派西维尔三绿车／三炸车、梅林躲刀／中刀、好人挡刀、刺客刀法及十二骑士轮内刀、枪和决斗。点次数可回看对应对局；关闭积分也会记录。结束时请房主登记实际结束原因和目标；场上没有刺客时再选择实际带刀人，缺失过程显示未知。趣味排行跨板子汇总，展开选择指标，包含三炸车、被刺、歪刀、刀客刀中友方和骑士决斗友方；次数与比例均可排名，反向指标的比例显示发生率；比例榜有有效机会即可参与，沿用公开展示开关。挡刀率按终局面对最终非空刀的有效机会计算。" },
        { title: "在哪里修改头像、查看战绩？", text: "进入底部“我的”，可编辑头像与个人昵称。“我的战绩”按阵营和角色统计有效局数、胜场与胜率；“对局记录”逐场显示时间、板子、本人身份、成员和胜负。个人昵称作为新牌桌的默认昵称，不改变已加入牌桌和历史记录。" },
        { title: "为什么不能发牌？", text: "请确认座位已坐满，且所有入座玩家都点了准备。只有房主可以发牌，围观玩家不参与本局发牌。" },
        { title: "为什么我本次不用操作？", text: "不同操作只等待对应玩家，例如任务只需队员出牌，部分技能只由对应身份使用。以页面的当前操作提示为准。" },
        { title: "房主能看到我的身份和秘密票吗？", text: "房主也是玩家，不能查询全员身份或秘密提交内容，只能查看完成进度。组队票结算后公开，任务牌仅公开汇总。十二骑士可由房主设置是否公开已结算技能过程，新牌身份仍仅本人可见。" },
        { title: "为什么身份又被遮住了？", text: "这是隐私保护。切到后台后会清除私密展示，回来后需要主动重新查看。请确认周围无人查看再揭示身份。" },
        { title: "断线或退出小程序后怎么回来？", text: "检查网络并按页面提示重试，重新打开后从“对局”中的“我的牌桌”找回房间。提交结果尚未确认时，请按提示重试原请求，避免重复操作。" },
        { title: "回首页、切换牌桌会退出对局吗？", text: "不会，当前座位会保留，可从“我的牌桌”返回。准备阶段可离席，房主也可在房间设置中转交管理权。" },
        { title: "为什么任务结束后没有自动进入下一步？", text: "房主根据线下讨论发起下一项操作。剑栏之战自动判胜，三蓝车后由刺客在手机上选择目标。其他板子在线下完成刀梅林，由房主登记结果。" },
      ] },
    ],
  },
  onLoad(options = {}) {
    this.alive = true;
    const scoringOnly = options.section === "scoring";
    this.setData({ scoringOnly, scoringExpanded: scoringOnly, singlePage: isSinglePage() });
    wx.setNavigationBarTitle?.({ title: discovery.helpMetadata(scoringOnly).title });
    wx.showShareMenu?.({ menus: ["shareAppMessage", "shareTimeline"] });
    this.refreshReferences();
    if (!scoringOnly) this.loadBoards();
    this.loadScoreRules();
  },
  onUnload() { this.alive = false; },
  onShareAppMessage() {
    return discovery.share("/pages/help/help", discovery.helpMetadata(this.data.scoringOnly));
  },
  onShareTimeline() {
    return { title: discovery.helpMetadata(this.data.scoringOnly).title, query: discovery.helpMetadata(this.data.scoringOnly).query, imageUrl: "/assets/share-cover.jpg" };
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else switchHomeTab(0);
  },
  async loadBoards() {
    if (this.fetchingBoards) return;
    this.fetchingBoards = true;
    this.setData({ loadingBoards: true, boardError: "" });
    try {
      const { boards } = await api.publicRequest("/api/boards");
      if (!this.alive) return;
      const groups = new Map();
      for (const board of (boards || []).filter(b => b.available)) {
        const classic = ["classic", "classic-court", "classic-11"].includes(board.id);
        const knights = ["knights", "knights-10", "knights-11", "knights-13"].includes(board.id);
        const id = classic ? "classic" : knights ? "knights" : board.id;
        if (!groups.has(id)) groups.set(id, {
          id,
          name: classic ? "阿瓦隆 · 经典基础" : knights ? "阿瓦隆 · 十二骑士" : board.name,
          description: classic
            ? "按人数配置经典角色；9人可选经典基础或逆仆，11人含逆仆，12人含双奥伯伦。"
            : knights ? "同时秘密提交技能、同时生效，支持B牌复活；10、11、12人局的角色配置不同，技能规则相同。" : board.description,
          choices: [],
        });
        groups.get(id).choices.push(...board.counts.map(capacity => ({
          board: board.id,
          capacity,
          label: `${capacity}人${(board.id === "classic" && capacity === 9) || board.id === "classic-11" ? ' · 逆仆' : classic && capacity === 9 ? ' · 经典基础' : ''}`,
        })));
      }
      this.setData({ boards: [...groups.values()].map(group => ({
        ...group, choices: group.choices.sort((a, b) => a.capacity - b.capacity),
      })) });
    } catch (error) {
      if (this.alive) this.setData({ boardError: "板子介绍暂时未加载，请检查网络后重试。其他帮助内容仍可阅读。" });
    } finally {
      this.fetchingBoards = false;
      if (this.alive) this.setData({ loadingBoards: false });
      if (this.alive) this.refreshReferences();
    }
  },
  toggleBoardScore(e) {
    const { id } = e.currentTarget.dataset;
    this.setData({ boardScoreExpanded: { ...this.data.boardScoreExpanded, [id]: !this.data.boardScoreExpanded[id] } });
  },
  async loadScoreRules() {
    this.setData({ scoringLoading: true, scoringError: "" });
    try {
      const rules = await api.publicRequest("/api/scoring/rules");
      if (this.alive) this.setData({ scoringRules: rules });
    } catch (e) { if (this.alive) this.setData({ scoringError: "计分规则暂未加载，请重试。" }); }
    finally { if (this.alive) { this.setData({ scoringLoading: false }); this.refreshReferences(); } }
  },
  setGuideMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!guideSteps[mode] || mode === this.data.guideMode) return;
    this.setData({ guideMode: mode, guideSteps: stepsFor(mode) });
  },
  toggleStep(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!Number.isInteger(index) || !this.data.guideSteps[index]) return;
    this.setData({ guideSteps: this.data.guideSteps.map((step, i) => i === index ? { ...step, expanded: !step.expanded } : step) });
  },
  searchHelp(e) {
    const helpQuery = String(e.detail.value || "");
    if (helpQuery.trim() !== this.data.helpQuery.trim()) this.searchBasicTopic = undefined;
    this.setData({ helpQuery });
    this.refreshReferences();
  },
  clearSearch() { this.searchHelp({ detail: { value: "" } }); },
  refreshReferences() {
    const tokens = this.data.helpQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const statsLabels = "统计说明 统计口径";
    const matches = text => tokens.every(token => String(text).toLocaleLowerCase().includes(token));
    const matchesItem = item => {
      const { waiting } = item;
      const extra = waiting ? [waiting.title, waiting.instruction, ...waiting.outcomes.map(row => row.label + row.result)].join(" ") : "";
      return matches([item.title, item.text, extra, item.details?.length ? statsLabels : ""].join(" "));
    };
    const itemsFor = index => this.data.sections[index].items.map((item, itemIndex) =>
      presentItem(this.data.sections[index].id, item, itemIndex, this.data));
    const entries = [
      { ...this.data.sections[1], items: itemsFor(1), icon: "sheet-book", index: 1 },
      { id: "scoring", title: "计分规则", subtitle: "计分范围与加分项目", icon: "record-cup", expanded: this.data.scoringExpanded },
      { id: "boards", title: "板子与角色", subtitle: "按人数和玩法查阅", icon: "sheet-shield", expanded: this.data.boardsExpanded },
      { ...this.data.sections[0], items: itemsFor(0), title: "房主操作详解", icon: "sheet-user", index: 0 },
      { ...this.data.sections[2], items: itemsFor(2), icon: "record-info", index: 2 },
    ];
    const references = entries.flatMap(entry => {
      const headingMatches = matches(entry.title + " " + entry.subtitle);
      const items = entry.items?.filter(item => headingMatches || matchesItem(item)) || [];
      if (entry.id === "basics") {
        entry.activeTopic = tokens.length
          ? this.searchBasicTopic ?? items.find(matchesItem)?.id ?? this.data.basicTopic
          : this.data.basicTopic;
      }
      if (tokens.length && entry.id === "faq") {
        for (const item of items) {
          item.expanded = matchesItem(item);
          const details = item.details?.map(p => p.text).join(" ");
          item.detailsExpanded = item.expanded && !!details && tokens.some(token => (details + " " + statsLabels).includes(token));
        }
      }
      const boards = entry.id === "boards" ? this.data.boards.filter(board => headingMatches || matches(JSON.stringify(board))) : [];
      const scoringMatch = entry.id === "scoring" && matches(JSON.stringify(this.data.scoringRules || {}));
      if (!headingMatches && !items.length && !boards.length && !scoringMatch) return [];
      return [{ ...entry, expanded: tokens.length > 0 || entry.expanded, items, boards }];
    });
    this.setData({ references });
  },
  toggleReference(e) {
    const { id, index } = e.currentTarget.dataset;
    if (this.data.helpQuery.trim()) {
      this.setData({ references: this.data.references.map(reference => reference.id === id ? { ...reference, expanded: !reference.expanded } : reference) });
      return;
    }
    if (id === "scoring") this.toggleScoring();
    else if (id === "boards") this.toggleBoards();
    else this.toggleSection({ currentTarget: { dataset: { index } } });
  },
  toggleBasicTopic(e) {
    const { id } = e.currentTarget.dataset;
    const basics = this.data.references.find(reference => reference.id === "basics");
    if (!basics?.items.some(item => item.id === id)) return;
    const next = basics.activeTopic === id ? "" : id;
    const references = this.data.references.map(reference => reference === basics ? { ...reference, activeTopic: next } : reference);
    if (this.data.helpQuery.trim()) {
      this.searchBasicTopic = next;
      this.setData({ references });
    } else {
      this.setData({ basicTopic: next, references });
    }
  },
  toggleFaq(e) { this.toggleFaqContent(e, "expanded", "faqExpanded"); },
  toggleFaqDetails(e) { this.toggleFaqContent(e, "detailsExpanded", "faqDetailsExpanded"); },
  toggleFaqContent(e, property, stateKey) {
    const id = e.currentTarget.dataset.id;
    const faq = this.data.references.find(reference => reference.id === "faq");
    const answer = faq?.items.find(item => item.id === id);
    if (!answer || property === "detailsExpanded" && (!answer.expanded || !answer.details?.length)) return;
    if (this.data.helpQuery.trim()) {
      this.setData({ references: this.data.references.map(reference => reference.id === "faq"
        ? { ...reference, items: reference.items.map(item => item.id === id ? { ...item, [property]: !item[property] } : item) }
        : reference) });
    } else {
      this.setData({ [stateKey]: { ...this.data[stateKey], [id]: !answer[property] } });
      this.refreshReferences();
    }
  },
  toggleScoring() { this.setData({ scoringExpanded: !this.data.scoringExpanded }); this.refreshReferences(); },
  toggleBoards() {
    this.setData({ boardsExpanded: !this.data.boardsExpanded });
    this.refreshReferences();
  },
  toggleSection(e) {
    const index = Number(e.currentTarget.dataset.index);
    if (!Number.isInteger(index) || !this.data.sections[index]) return;
    this.setData({ [`sections[${index}].expanded`]: !this.data.sections[index].expanded });
    this.refreshReferences();
  },
  openBoard(e) {
    const { board, capacity } = e.currentTarget.dataset;
    const valid = this.data.boards.some(group => group.choices.some(c => c.board === board && c.capacity === Number(capacity)));
    if (!valid) return;
    wx.navigateTo({ url: `/pages/board-details/board-details?board=${encodeURIComponent(board)}&capacity=${Number(capacity)}&from=help` });
  },
});
