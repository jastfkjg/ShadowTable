const { present } = require("../../dialog");

Component({
  data: { dialog: null, bodyHeight: 0, awardDetail: null },
  lifetimes: {
    attached() { this.dialogQueue = []; this.dialogHidden = false; },
    detached() { this.dialogHidden = true; this.dismissAll(); },
  },
  pageLifetimes: {
    show() { this.dialogHidden = false; },
    hide() { this.dialogHidden = true; this.dismissAll(); },
    resize() { this.measureBody(); },
  },
  methods: {
    show(options) {
      return new Promise(resolve => {
        if (this.dialogHidden) { this.deliver({ options, resolve }, false); return; }
        this.dialogQueue.push({ options, resolve });
        this.showNext();
      });
    },
    showNext() {
      if (this.currentDialog || !this.dialogQueue.length) return;
      this.currentDialog = this.dialogQueue.shift();
      const pages = getCurrentPages();
      this.dialogTabBar = pages[pages.length - 1]?.getTabBar?.();
      this.dialogTabBar?.setData({ dialogVisible: true });
      const id = this.dialogSequence = (this.dialogSequence || 0) + 1;
      this.setData({ dialog: { ...present(this.currentDialog.options), id }, bodyHeight: 0, awardDetail: null, passwordHelpOpen: false }, () => this.measureBody());
    },
    measureBody() {
      if (this.data.dialog?.variant === 'badge-awards' && this.createSelectorQuery) {
        const id = this.data.dialog.id, detail = this.data.awardDetail?.id;
        const q = this.createSelectorQuery();
        for (const selector of ['.app-dialog-backdrop','.award-scroll-content','.award-actions']) q.select(selector).boundingClientRect();
        q.exec(rects => {
          if (this.data.dialog?.id !== id || this.data.awardDetail?.id !== detail || !rects?.[0] || !rects[1]) return;
          this.setData({ bodyHeight: Math.min(Math.ceil(rects[1].height), Math.max(44, rects[0].height - 50 - (rects[2]?.height || 110))) });
        });
        return;
      }
      if (this.data.dialog?.variant === 'fun-record' && this.createSelectorQuery) {
        const id=this.data.dialog.id,q=this.createSelectorQuery();
        for(const selector of ['.app-dialog-backdrop','.fun-info-hero','.fun-info-content']) q.select(selector).boundingClientRect();
        q.exec(r=>{if(this.data.dialog?.id===id&&r?.[0]&&r[1]&&r[2]) this.setData({bodyHeight:Math.min(r[2].height,Math.max(44,r[0].height-48-r[1].height))});});
        return;
      }
      if (!(this.data.dialog?.content || this.data.dialog?.lead) || !this.createSelectorQuery) return;
      const id = this.data.dialog.id;
      const grant = this.data.dialog.variant === "avoidance-grant";
      const deal = this.data.dialog.variant === "deal-confirm";
      const heading = deal ? '.deal-heading' : this.data.dialog.hasPasswordHelp ? '.room-password-heading' :
        this.data.dialog.variant === "about" ? '.app-about-header' : grant ? '.app-dialog-grant-header' : '.app-dialog-title';
      const query = this.createSelectorQuery();
      for (const selector of ['.app-dialog-backdrop', heading, '.app-dialog-context', '.app-dialog-actions', '.app-dialog-message']) query.select(selector).boundingClientRect();
      query.exec(rects => {
        if (this.data.dialog?.id !== id || !rects?.[0] || !rects[4]) return;
        const [backdrop, title, context, actions, message] = rects;
        const available = Math.max(44, backdrop.height - (deal ? 126 : 160) - (title?.height || 0) - (context ? context.height + (grant ? 22 : 16) : 0) - (actions?.height || 48));
        this.setData({ bodyHeight: Math.min(message.height, available) });
      });
    },
    finish(confirm, id) {
      if (!this.currentDialog || this.data.passwordHelpOpen || id !== this.data.dialog?.id) return;
      const job = this.currentDialog;
      this.currentDialog = null;
      this.setData({ dialog: null });
      if (this.dialogQueue.length) this.showNext();
      else this.releaseTabBar();
      this.deliver(job, confirm);
    },
    deliver(job, confirm) {
      const result = { confirm, cancel: !confirm, errMsg: "showDialog:ok", ...(job.action ? { action: job.action } : {}), ...(confirm && job.options.variant === "room-password" ? { password: job.password || "" } : {}) };
      try { job.options.success?.(result); }
      finally {
        try { job.options.complete?.(result); }
        finally { job.resolve(result); }
      }
    },
    releaseTabBar() {
      this.dialogTabBar?.setData({ dialogVisible: false });
      this.dialogTabBar = null;
    },
    dismissAll() {
      const jobs = [this.currentDialog, ...(this.dialogQueue || [])].filter(Boolean);
      this.currentDialog = null;
      this.dialogQueue = [];
      this.setData({ dialog: null });
      this.releaseTabBar();
      for (const job of jobs) this.deliver(job, false);
    },
    openPasswordHelp() {
      if (this.data.dialog?.hasPasswordHelp) this.setData({ passwordHelpOpen: true });
    },
    closePasswordHelp() {
      this.setData({ passwordHelpOpen: false }, () => this.measureBody());
    },
    passwordInput(e) {
      if (this.currentDialog?.options.variant === "room-password") this.currentDialog.password = e.detail.value;
    },
    confirm(e) { this.finish(true, e.currentTarget.dataset.id); },
    showAward(e) {
      const awardDetail = this.data.dialog?.awards?.badges.find(b => b.id === e.currentTarget.dataset.badge);
      if (awardDetail) this.setData({ awardDetail, bodyHeight: 0 }, () => this.measureBody());
    },
    closeAward() { this.setData({ awardDetail: null, bodyHeight: 0 }, () => this.measureBody()); },
    viewAwardCollection(e) {
      if (!this.currentDialog || e.currentTarget.dataset.id !== this.data.dialog?.id) return;
      this.currentDialog.action = 'badges';
      this.finish(true, e.currentTarget.dataset.id);
    },
    cancel(e) {
      const id = e.currentTarget.dataset.id;
      if (this.data.dialog?.id === id && this.currentDialog?.options.variant === "deal-confirm") this.currentDialog.action = "adjustDeal";
      this.finish(false, id);
    },
    blockScroll() {},
  },
});
