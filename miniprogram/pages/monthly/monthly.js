const api = require("../../api");
const monthly = require("../../monthly-report");
const monthlyCard = require("../../monthly-report-card");
const { renderImage } = require("../../share-image");
const { initialPlayerCardData, playerCardMethods } = require("../../player-card");
const { backToMe } = require("../../profile");
const { monthControls, presentMonthlyView } = require("./presentation");

Page({
  data: {
    ...initialPlayerCardData,
    month: "",
    maxMonth: monthly.monthAt(),
    minMonth: "2000-01",
    monthNav: monthControls(monthly.monthAt(), "2000-01", monthly.monthAt()),
    report: null,
    view: null,
    avatarErrors: {},
    loading: true,
    error: "",
    shareOpening: false,
    saving: false,
    actionError: "",
    albumDenied: false,
    rulesExpanded: false,
    pendingExpanded: false,
    appearancesExpanded: false,
    roster: null,
    navTop: 64,
  },
  ...playerCardMethods(api),
  onLoad(options = {}) {
    this.alive = true;
    this.foreground = true;
    this.sequence = 0;
    const info = wx.getWindowInfo?.() || wx.getSystemInfoSync?.() || {}, status = info.statusBarHeight || 20, menu = wx.getMenuButtonBoundingClientRect?.();
    const gap = menu && menu.top > status ? menu.top - status : 6;
    const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(options.month || "") ? options.month : monthly.monthAt();
    this.setData({
      month,
      monthNav: monthControls(month, this.data.minMonth, this.data.maxMonth),
      navTop: status + (menu?.height ? menu.height + gap * 2 : 44),
    });
  },
  onReady() { this.canvasReady = true; },
  onShow() { this.foreground = true; return this.collectionReturn ? this.restoreCollectionCard() : this.load(); },
  onHide() {
    this.foreground = false;
    this.closePlayerCard();
    this.closeRules();
    this.closePending();
    this.closeRoster();
  },
  onUnload() {
    this.alive = false;
    ++this.sequence;
    this.poster = this.sharePoster = this.posterReport = this.players = null;
    this.closePlayerCard();
  },
  async onPullDownRefresh() { try { await this.load(); } finally { wx.stopPullDownRefresh(); } },
  current(sequence) { return this.alive && this.foreground && sequence === this.sequence; },
  clearState() {
    this.poster = this.sharePoster = this.posterReport = this.players = null;
    this.setData({ report: null, view: null, avatarErrors: {}, roster: null, pendingExpanded: false });
  },
  async load(month = this.data.month) {
    const sequence = ++this.sequence;
    this.closePlayerCard();
    const switching = this.data.report?.month !== month;
    if (switching) this.clearState();
    this.setData({
      month,
      monthNav: monthControls(month, this.data.minMonth, this.data.maxMonth),
      loading: true,
      error: "",
      actionError: "",
      albumDenied: false,
      rulesExpanded: false,
      pendingExpanded: false,
      roster: null,
    });
    try {
      await api.login();
      const response = await api.request("/api/monthly-report?month=" + encodeURIComponent(month));
      if (!this.current(sequence)) return null;
      const report = monthly.presentReport(response, api.assetUrl);
      const view = presentMonthlyView(report, api.assetUrl);
      const minMonth = report.firstMonth < month ? report.firstMonth : month;
      const maxMonth = report.currentMonth;
      const { monthLabel, canShare, rules, pendingTitles, pendingAppearances } = report;
      this.posterReport = report;
      this.players = new Map(report.groups.flatMap(group => group.boards.flatMap(board => board.rows.map(row => [row.publicId, row]))));
      if (this.poster && (this.poster.month !== month || this.poster.version !== response.version || !canShare)) {
        this.poster = null;
      }
      this.setData({
        report: { month, monthLabel, canShare, rules, pendingTitles, pendingAppearances },
        view,
        minMonth,
        maxMonth,
        monthNav: monthControls(month, minMonth, maxMonth),
        loading: false,
      });
      return { report, version: response.version, sequence };
    } catch (error) {
      if (!this.current(sequence)) return null;
      if (error.status && error.status < 500 && error.status !== 429) this.clearState();
      this.setData({
        loading: false,
        error: error.status === 404 ? "当前服务尚未开放月度战报，请更新服务端后重试。" : error.message,
      });
      return null;
    }
  },
  async ensurePoster(month = this.data.month) {
    const loaded = await this.load(month);
    if (!loaded || !loaded.report.canShare || !this.current(loaded.sequence)) return null;
    if (this.poster && this.poster.month === month && this.poster.version === loaded.version) return this.poster;
    const card = monthlyCard.cardFromReport(loaded.report);
    const { version, sequence } = loaded;
    this.renderQueue = (this.renderQueue || Promise.resolve()).then(async () => {
      if (!this.current(sequence)) return null;
      try {
        const path = await renderImage(this, card);
        if (!path || !this.current(sequence)) return null;
        this.poster = { card, month, version, path };
        return this.poster;
      } catch (error) {
        if (this.current(sequence)) this.setData({ actionError: error.message || "图片生成失败，请重试。" });
        return null;
      }
    });
    return this.renderQueue;
  },
  stepToMonth(target) {
    if (!target || target === this.data.month || this.data.loading) return;
    wx.pageScrollTo?.({ scrollTop: 0, duration: 0 });
    return this.load(target);
  },
  prevMonth() { if (this.data.monthNav.canPrev) return this.stepToMonth(this.data.monthNav.prevMonth); },
  nextMonth() { if (this.data.monthNav.canNext) return this.stepToMonth(this.data.monthNav.nextMonth); },
  chooseMonth(e) { return this.stepToMonth(e.detail.value); },
  retry() { return this.load(); },
  openRules() { if (this.data.report) this.setData({ rulesExpanded: true, pendingExpanded: false }); },
  closeRules() { if (this.data.rulesExpanded) this.setData({ rulesExpanded: false }); },
  openPending() {
    if (this.data.view?.hasPending) {
      this.setData({
        pendingExpanded: true,
        rulesExpanded: false,
        appearancesExpanded: (this.data.view.pendingAppearanceList?.length || 0) <= 8,
      });
    }
  },
  closePending() { if (this.data.pendingExpanded) this.setData({ pendingExpanded: false, appearancesExpanded: false }); },
  togglePendingAppearances() { this.setData({ appearancesExpanded: !this.data.appearancesExpanded }); },
  avatarError(e) {
    const src = e.currentTarget.dataset.src;
    if (src && !this.data.avatarErrors[src]) this.setData({ avatarErrors: { ...this.data.avatarErrors, [src]: true } });
  },
  async share() {
    if (!this.data.view?.canShare || this.data.loading || this.data.error || this.data.shareOpening || this.data.saving) return;
    this.setData({ shareOpening: true, actionError: "", albumDenied: false });
    const poster = this.canvasReady ? await this.ensurePoster(this.data.month) : null;
    if (this.canvasReady && (!poster || !this.foreground || !this.alive || poster !== this.poster)) {
      if (this.alive) this.setData({ shareOpening: false });
      return;
    }
    const targetMonth = poster?.month || this.data.month;
    this.sharePoster = poster || null;
    wx.navigateTo({
      url: "/pages/share/share?kind=monthly&month=" + targetMonth,
      fail: () => {
        this.sharePoster = null;
        if (this.alive) wx.showToast({ title: "分享页暂时无法打开，请重试", icon: "none" });
      },
      complete: () => { if (this.alive) this.setData({ shareOpening: false }); },
    });
  },
  async savePoster() {
    if (!this.data.view?.canShare || this.data.loading || this.data.error || this.data.saving || this.data.shareOpening) return;
    if (!this.canvasReady) return this.share();
    this.setData({ saving: true, actionError: "", albumDenied: false });
    const poster = await this.ensurePoster(this.data.month);
    if (!poster || !this.foreground || !this.alive || poster !== this.poster) {
      if (this.alive) this.setData({ saving: false });
      return;
    }
    wx.saveImageToPhotosAlbum({
      filePath: poster.path,
      success: () => { if (this.alive) wx.showToast({ title: "已保存到相册", icon: "success" }); },
      fail: error => {
        if (!this.alive || /cancel/i.test(error?.errMsg || "")) return;
        const denied = /auth|denied|authorize/i.test(error?.errMsg || "");
        this.setData({
          albumDenied: denied,
          actionError: denied ? "保存需要相册权限，可前往设置开启。" : "保存失败，请重试。",
        });
      },
      complete: () => { if (this.alive) this.setData({ saving: false }); },
    });
  },
  openAlbumSettings() {
    wx.openSetting?.({
      success: result => {
        if (this.alive && result.authSetting?.["scope.writePhotosAlbum"]) {
          this.setData({ albumDenied: false, actionError: "权限已开启，请再次点击保存。" });
        }
      },
    });
  },
  takeSharePoster(month) {
    const poster = this.sharePoster;
    this.sharePoster = null;
    return poster?.month === month ? poster : null;
  },
  openMonthlyRoster(e) {
    const { board, rank } = e.currentTarget.dataset;
    if (!board || !this.posterReport || this.data.loading || this.data.error || !this.foreground) return;
    const roster = monthlyCard.rosterFor(this.posterReport, board, rank);
    if (roster) {
      this.setData({
        roster: {
          ...roster,
          members: roster.members.map(row => ({
            ...row,
            initial: Array.from(row.name || "友")[0] || "友",
            avatar: row.avatar ? api.assetUrl(row.avatar) : "",
          })),
        },
      });
    }
  },
  closeRoster() { if (this.data.roster) this.setData({ roster: null }); },
  rosterAvatarError(e) {
    const { index, src } = e.currentTarget.dataset;
    if (this.data.roster?.members[index]?.avatar === src) this.setData({ ["roster.members[" + index + "].avatar"]: "" });
  },
  openMonthlyPlayer(e) {
    const id = e.currentTarget.dataset.id, row = this.players?.get(id);
    if (!row || this.data.loading || !this.foreground) return;
    this.closeRoster();
    return this.loadPlayerCard(
      { scope: "leaderboard", id, name: row.nickname, avatarUrl: row.avatarUrl ? api.assetUrl(row.avatarUrl) : "", initial: row.initial },
      "/api/leaderboard/players/" + encodeURIComponent(id) + "/stats",
      () => this.data.report?.month === this.data.month,
    );
  },
  retryPlayerCard() { if (this.data.playerCard) return this.openMonthlyPlayer({ currentTarget: { dataset: { id: this.data.playerCard.id } } }); },
  blockScroll() {},
  back: backToMe,
});
