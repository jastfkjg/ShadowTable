const api = require("../../api");
const { switchHomeTab } = require("../../tab-navigation");
const { presentParty } = require("./presentation");
const poster = require("./poster");

Page({
  data: {
    loading: true,
    error: "",
    actionError: "",
    sharing: false,
    view: null,
    selected: 0,
    detail: null,
    avatarErrors: {},
  },
  onLoad({ code, instance, day } = {}) {
    this.alive = true;
    this.sequence = 0;
    if (/^\d{6}$/.test(code) && /^\d+$/.test(instance) && /^\d{4}-\d\d-\d\d$/.test(day)) {
      this.endpoint = `/api/rooms/${code}/party-report?instance=${instance}&day=${day}`;
    }
  },
  onShow() {
    this.foreground = true;
    this.pendingPoster = null;
    return this.load();
  },
  onHide() {
    this.foreground = false;
    ++this.sequence;
    this.closeDetail();
  },
  onUnload() {
    this.alive = false;
    ++this.sequence;
    this.pendingPoster = null;
  },
  async onPullDownRefresh() {
    try {
      await this.load();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
  current(sequence) {
    return this.alive && this.foreground && sequence === this.sequence;
  },
  async load(forShare = false) {
    const sharing = forShare === true;
    if (!this.endpoint) {
      this.setData({ loading: false, error: "牌桌信息不完整，请从「我的牌桌」重新打开。" });
      return null;
    }
    const sequence = ++this.sequence;
    this.setData({ loading: !sharing, sharing, detail: null, error: "", actionError: "" });
    try {
      await api.login();
      if (!this.current(sequence)) return null;
      const response = await api.request(this.endpoint);
      if (!this.current(sequence)) return null;
      const view = presentParty(response, api.assetUrl);
      const unchanged = this.data.view?.games.length === view.games.length;
      const selected = unchanged ? this.data.selected : view.focusNo - 1;
      this.setData({ loading: false, view, selected, avatarErrors: {} });
      return view;
    } catch (error) {
      if (!this.current(sequence)) return null;
      const message = error.message || "聚会战报读取失败，请稍后再试。";
      if (sharing && (!error.status || error.status >= 500 || error.status === 429)) {
        this.setData({ sharing: false, actionError: message });
      } else {
        this.setData({ loading: false, sharing: false, view: null, error: message });
      }
      return null;
    }
  },
  chooseGame(event) {
    const selected = Number(event.currentTarget.dataset.index);
    if (this.data.view?.games[selected]) this.setData({ selected });
  },
  openDetail(event) {
    this.showRound(Number(event.currentTarget.dataset.index));
  },
  showRound(index) {
    const detail = this.data.view?.games[index];
    if (detail && !this.data.sharing) this.setData({ detail, selected: index });
  },
  moveRound(event) {
    if (this.data.detail) this.showRound(this.data.selected + Number(event.currentTarget.dataset.step));
  },
  closeDetail() {
    if (this.data.detail) this.setData({ detail: null });
  },
  blockScroll() {},
  viewReplay() {
    const id = this.data.detail?.me?.replayId;
    if (!id || !this.foreground) return;
    wx.navigateTo({
      url: "/pages/replay/replay?id=" + encodeURIComponent(id),
      fail: () => wx.showToast({ title: "复盘暂时无法打开", icon: "none" }),
    });
  },
  avatarError(event) {
    const src = event.currentTarget.dataset.src;
    if (src && !this.data.avatarErrors[src]) this.setData({ avatarErrors: { ...this.data.avatarErrors, [src]: true } });
  },
  async share() {
    if (!this.foreground || !this.data.view || this.data.loading || this.data.sharing || this.data.detail) return;
    // Recheck participation, completed votes and scores before preparing a public image.
    const task = this.load(true);
    const sequence = this.sequence;
    const view = await task;
    if (!view || !this.current(sequence)) return;
    this.pendingPoster = { card: poster.cardFromView(view), renderer: poster };
    wx.navigateTo({
      url: "/pages/share/share?kind=party",
      fail: () => {
        this.pendingPoster = null;
        if (this.alive) this.setData({ actionError: "分享页暂时无法打开，请重试。" });
      },
      complete: () => {
        if (this.alive) this.setData({ sharing: false });
      },
    });
  },
  takePartyPoster() {
    const snapshot = this.pendingPoster;
    this.pendingPoster = null;
    return snapshot;
  },
  back() {
    if (getCurrentPages().length > 1) wx.navigateBack();
    else switchHomeTab(0);
  },
});
