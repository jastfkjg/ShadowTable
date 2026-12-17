const { switchHomeTab } = require("../../tab-navigation");

// A short, local lesson. No real seats, commands, receipts or match history.
const players = ["小鹿", "阿哲", "你", "小满", "北辰", "阿梨"].map((name, index) => ({
  seat: index + 1,
  name,
  mine: index === 2,
  avatar: "/pages/quick-tour/assets/geometric-0" + [6, 2, 5, 9, 8, 7][index] + ".jpg",
}));
const team = (...seats) => seats.map(seat => players[seat - 1]);
const scenes = {
  deal: { part: 1, action: "翻开身份牌", hint: "和朋友玩时，记得遮住屏幕", next: "identity" },
  identity: { part: 1, action: "收起身份牌", hint: "记住 2 号和 5 号，收牌后也能再次查看", next: "vote" },
  vote: { part: 2, action: "确认投票", hint: "提交前可以改选，投完后全桌公开票型", next: "tally" },
  tally: { part: 2, action: "进入任务", hint: "其他 5 位玩家由系统模拟，无需等待", next: "mission" },
  mission: { part: 3, action: "提交成功牌", hint: "只公布汇总，其他人看不见你出的牌", next: "result" },
  result: { part: 3, action: "快进到结局", hint: "跳过中间几轮，看看刺客能不能找到你", next: "ending" },
  ending: { part: 4, hint: "体验结束，本局不计入个人战绩" },
};

function start() {
  return { scene: "deal", step: scenes.deal, choice: "", round: null, overlay: "" };
}

function playRound(choice) {
  const yes = choice === "yes";
  const supporters = yes ? team(1, 2, 3, 5) : team(1, 2, 5);
  const opponents = players.filter(player => !supporters.includes(player));
  const passed = supporters.length > players.length / 2;
  // A tie skips to an accepted replacement team. The assassin only sabotages
  // the original team. Keep the anonymous cards separate from seat order.
  const tickets = ["success", passed ? "fail" : "success"];
  if (Math.random() < 0.5) tickets.reverse();
  const results = [!passed, passed, true, false, true];
  return {
    passed,
    supporters,
    opponents,
    votes: [{ label: "赞成", people: supporters }, { label: "反对", people: opponents }],
    team: passed ? team(3, 5) : team(1, 3),
    tickets,
    results,
    review: results.map(ok => ok ? "成功" : "失败").join(" → "),
  };
}

Page({
  data: {
    ...start(),
    parts: ["身份", "投票", "任务", "结局"],
    players,
    enemies: team(2, 5),
    nominees: team(3, 5),
  },
  onLoad() {
    wx.hideShareMenu?.();
  },
  onHide() {
    // Model the real table's privacy behavior when the app is backgrounded.
    if (this.data.scene === "identity") this.setData(start());
    else if (this.data.overlay === "identity") this.closeOverlay();
  },
  choose(e) {
    const choice = e.currentTarget.dataset.choice;
    if (this.data.scene === "vote" && !this.data.overlay && ["yes", "no"].includes(choice)) {
      this.setData({ choice });
    }
  },
  advance(e) {
    const { scene, choice, overlay, step } = this.data;
    if (overlay || !step.next || e.currentTarget.dataset.scene !== scene) return;
    const next = { scene: step.next, step: scenes[step.next] };
    if (scene === "vote") {
      if (!choice) return;
      next.round = playRound(choice);
    }
    this.setData(next);
  },
  peek() {
    if (["vote", "mission"].includes(this.data.scene)) this.setData({ overlay: "identity" });
  },
  review() {
    if (this.data.scene === "ending") this.setData({ overlay: "review" });
  },
  closeOverlay() {
    this.setData({ overlay: "" });
  },
  restart() {
    if (this.data.scene === "ending" && !this.data.overlay) this.setData(start());
  },
  exit() {
    if (this.leaving) return;
    this.leaving = true;
    wx.navigateBack({ delta: 1, fail: () => this.goHome() });
  },
  createTable() {
    if (this.leaving || this.data.scene !== "ending" || this.data.overlay) return;
    this.leaving = true;
    this.goHome({ mode: "create", board: "classic", capacity: 6 });
  },
  goHome(entry) {
    switchHomeTab(0, {
      entry,
      fail: () => {
        this.leaving = false;
        wx.showToast({ title: "未能返回大厅，请重试", icon: "none" });
      },
    });
  },
});
