const { switchHomeTab } = require("../../tab-navigation");
const publicHistory = require("../../public-history");
const simulation = require("./simulation");

const voteChoices = [{ value: "approve", label: "赞成" }, { value: "reject", label: "反对" }];
const questChoices = [{ value: "success", label: "任务成功" }, { value: "fail", label: "任务失败" }];
// Start as soon as the mounted backs can turn. The second turn overlaps the first.
const flip = { lead: 70, stagger: 120, turn: 220 };

function tip(title, text, action = "") {
  return { title, text, action };
}

function guidance({ scene, practice, actionDialog, draftChoice, draftLabel, vote, card, revealed }) {
  if (revealed) return tip("看完记得隐藏", "点「隐藏身份」，再把手机放回桌面。");
  switch (scene) {
    case "ready": return tip("准备好就能开始", "你在 3 号。点「准备」开始发牌。");
    case "deal": return tip("", "遮好屏幕，点牌背看身份。");
    case "identity": return tip("", "2、5 号是坏人。藏好你的身份。");
    case "table": return tip("忘了身份可以再看", "点右上角查看身份和视野，稍后自动进入投票。");
    case "vote":
      if (!actionDialog) return tip("轮到你投票了", "点「投组队票」，重新打开表决面板。");
      return draftChoice ? tip("已选" + draftLabel, "还可以改选。确认提交后，全桌都能看到你的票。")
        : tip("你信任这支队伍吗？", "你是 3 号。选赞成或反对。");
    case "waiting": return tip("你已投票", "收齐后，全桌会看到每个人的选择。");
    case "tally":
      return vote === "approve"
        ? tip("轮到你出牌了", "6 人局至少要 4 票。你和 5 号出发。", "选择任务牌")
        : tip("平票，队伍未通过", "赞成票没过半，改由你和 1 号出发。", "换队继续");
    case "mission":
      if (!actionDialog) return tip("你在任务队里", "点「提交任务牌」，重新打开选牌面板。");
      if (draftChoice) return tip("已选" + draftLabel, "确认后不能更改。翻牌顺序和座位无关。");
      if (practice) return tip("这次你是莫甘娜", "可以隐藏身份，也可以破坏任务。");
      return vote === "reject" ? tip("新队伍表决通过", "这次你和 1 号出发。梅林只能出成功牌。")
        : tip("为什么只有一张牌？", "梅林只能出成功牌。点选后再确认。");
    case "result":
      if (practice) return card === "fail"
        ? tip("你破坏了任务", "队友出了成功牌，他可能已经认出了你。", "返回结局")
        : tip("你隐藏了身份", "两张成功牌，好人赢下了这一轮。", "返回结局");
      return vote === "approve"
        ? tip("谁出了失败牌？", "你出了成功牌，复盘时揭晓答案。", "快进到结局")
        : tip("你的一票改变了结果", "换队后，你和 1 号都出了成功牌。", "快进到结局");
    case "ending": return tip("回看你的第一票", "点「查看复盘」，看看你的选择怎样影响了第一轮。");
    default: return null;
  }
}

function start(game) {
  return {
    ...publicHistory.initialData(), ...simulation.table("ready", { game }),
    game, scene: "ready", practice: false, vote: "", card: "", draftChoice: "", draftLabel: "",
    seatsExpanded: true, actionDialog: false, choices: [], revealed: false, questReveal: null,
    coach: guidance({ scene: "ready" }), dismissed: false, identity: null,
  };
}

Page({
  data: start(1),
  onLoad() {
    wx.hideShareMenu?.();
    this.active = true;
  },
  onShow() {
    this.active = true;
    if (this.restartOnShow) {
      this.restartOnShow = false;
      return this.restart();
    }
    this.schedule();
  },
  onHide() {
    this.active = false;
    this.cancelTimer();
    if (this.data.scene === "identity") this.enter("deal");
    else if (this.data.scene === "flip") this.finishQuestReveal();
    else if (this.data.revealed || this.data.actionDialog)
      this.update({ revealed: false, identity: null, actionDialog: false });
  },
  onUnload() {
    this.active = false;
    this.cancelTimer();
  },
  cancelTimer() {
    clearTimeout(this.timer);
    this.timer = null;
  },
  schedule() {
    this.cancelTimer();
    const { scene, questReveal, historyOpen, revealed } = this.data;
    if (!this.active || historyOpen || revealed || this.leaving) return;
    const later = (ms, fn) => {
      this.timer = setTimeout(() => {
        if (this.active && this.data.scene === scene) fn();
      }, ms);
    };
    if (scene === "table") later(2800, () => this.enter("vote"));
    if (scene === "waiting") later(550, () => this.enter("tally"));
    if (scene === "flip") {
      const shown = questReveal.revealed;
      if (shown === this.data.questTickets.cards.length) later(flip.turn, () => this.finishQuestReveal());
      else later(shown ? flip.stagger : flip.lead, () => {
        this.setData({ questReveal: { ...questReveal, revealed: shown + 1 } }, () => this.schedule());
      });
    }
  },
  update(patch, scroll = false) {
    this.cancelTimer();
    const coach = guidance({ ...this.data, ...patch });
    this.setData({ ...patch, coach }, () => {
      if (scroll && this.active) wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
      this.schedule();
    });
  },
  enter(scene, extra = {}) {
    const practice = extra.practice ?? this.data.practice;
    const { game, vote, card } = { ...this.data, ...extra };
    const choices = scene === "vote" ? voteChoices : scene === "mission" ? questChoices.slice(0, practice ? 2 : 1) : [];
    const state = simulation.table(scene, { game, vote, card });
    this.update({
      ...state, ...extra, scene, choices, actionDialog: !!choices.length,
      draftChoice: "", draftLabel: "", revealed: false, dismissed: false,
      identity: scene === "identity" ? simulation.identity(false) : null,
      questReveal: scene === "flip" ? { revealed: 0, turnMs: flip.turn } : null,
    }, true);
  },
  ready() {
    if (this.data.scene === "ready") this.enter("deal");
  },
  revealDealtIdentity() {
    if (this.data.scene === "deal") this.enter("identity");
  },
  closeDealtIdentity() {
    if (this.data.scene === "identity") this.enter("table");
  },
  peek() {
    const { scene, actionDialog, practice, historyOpen, revealed } = this.data;
    if (actionDialog || historyOpen || ["ready", "deal", "identity", "flip", "waiting"].includes(scene)) return;
    this.update({ revealed: !revealed, identity: revealed ? null : simulation.identity(practice), dismissed: false }, true);
  },
  openAction() {
    if (!this.data.choices.length || this.data.historyOpen) return;
    this.update({ actionDialog: true, revealed: false, identity: null, dismissed: false });
  },
  closeAction() {
    if (this.data.actionDialog) this.update({ actionDialog: false, dismissed: false }, true);
  },
  submitChoice(e) {
    if (!this.data.actionDialog) return;
    const choice = this.data.choices.find(item => item.value === e.currentTarget.dataset.value);
    if (choice) this.update({ draftChoice: choice.value, draftLabel: choice.label });
  },
  confirmChoice() {
    const { scene, actionDialog, draftChoice, choices } = this.data;
    if (!actionDialog || !choices.some(item => item.value === draftChoice)) return;
    if (scene === "vote") this.enter("waiting", { vote: draftChoice });
    else if (scene === "mission") this.enter("flip", { card: draftChoice });
  },
  finishQuestReveal() {
    if (this.data.scene === "flip") this.enter("result");
  },
  dismissCoach() {
    this.setData({ dismissed: true });
  },
  advance(e) {
    const { scene, historyOpen, revealed, practice } = this.data;
    if (e.currentTarget.dataset.scene !== scene || historyOpen || revealed) return;
    if (scene === "tally") this.enter("mission");
    else if (scene === "result") {
      if (!practice) {
        this.completed = { vote: this.data.vote, card: this.data.card, game: this.data.game, endedAt: Date.now() };
      }
      this.enter("ending", { ...this.completed, practice: false });
    }
  },
  practiceEvil() {
    if (this.data.scene !== "ending" || this.data.historyOpen) return;
    this.enter("mission", { practice: true, vote: "", card: "", game: this.data.game + 1, ...publicHistory.initialData() });
  },
  toggleSeats() { this.setData({ seatsExpanded: !this.data.seatsExpanded }); },
  seatAvatarError(e) {
    const seat = Number(e.currentTarget.dataset.seat);
    this.setData({ seats: this.data.seats.map(p => p.seat === seat ? { ...p, avatarFailed: true } : p) });
  },
  blockScroll() {},
  openHistory() { this.showRecord(null); },
  showLatestRecord() { this.showRecord(this.data.historyLatest?.key ?? null); },
  showQuestRecord(e) { this.showRecord(e.currentTarget.dataset.key); },
  showRecord(key) {
    if (this.data.actionDialog || this.data.scene === "flip") return;
    this.update({ ...publicHistory.open(this.data, key), revealed: false, identity: null });
  },
  filterHistory(e) { this.setData(publicHistory.filter(this.data, e.currentTarget.dataset.filter)); },
  toggleHistoryRow(e) { this.setData(publicHistory.toggleRow(this.data, Number(e.currentTarget.dataset.key))); },
  closeHistory() { this.update({ historyOpen: false }); },
  review() {
    if (this.data.scene !== "ending" || this.reviewing || !this.completed) return;
    this.reviewing = true;
    const replay = simulation.replay(this.completed.vote, this.completed.endedAt);
    wx.navigateTo({
      url: "/pages/replay/replay?practice=1",
      events: { restartPractice: requested => { this.restartOnShow = requested; } },
      success: ({ eventChannel }) => {
        eventChannel.emit("practiceReplay", replay);
        this.setData({ dismissed: true });
      },
      fail: () => wx.showToast({ title: "未能打开复盘，请重试", icon: "none" }),
      complete: () => { this.reviewing = false; },
    });
  },
  restart() {
    if (this.data.scene !== "ending" || this.data.historyOpen) return;
    this.completed = null;
    this.update(start(this.data.game + 1), true);
  },
  exit() {
    if (this.leaving) return;
    this.leaving = true;
    this.cancelTimer();
    wx.navigateBack({ delta: 1, fail: () => this.goHome() });
  },
  createTable() {
    if (this.leaving || this.data.scene !== "ending" || this.data.historyOpen) return;
    this.leaving = true;
    this.goHome({ mode: "create", board: "classic", capacity: 6 });
  },
  goHome(entry) {
    switchHomeTab(0, {
      entry,
      fail: () => {
        this.leaving = false;
        this.schedule();
        wx.showToast({ title: "未能返回大厅，请重试", icon: "none" });
      },
    });
  },
});
