Page({
  data: { entry: "", trip: null, error: "", loading: false, stale: false },
  onLoad() {
    this.seq = 0;
    this.origin = getApp().globalData.origin;
  },
  onShow() {
    if (this.token) this.reload();
    this.timer = setInterval(() => {
      if (this.token && !this.data.loading) this.reload();
    }, 60000);
  },
  onHide() {
    clearInterval(this.timer);
    this.stop();
  },
  onUnload() {
    this.onHide();
    clearTimeout(this.expiration);
    this.token = "";
  },
  onPullDownRefresh() {
    if (this.token) this.reload();
    else wx.stopPullDownRefresh();
  },
  change(e) {
    this.setData({ entry: e.detail.value, error: "" });
  },
  open() {
    if (!/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i.test(this.origin))
      return this.setData({ error: "请部署者先填写旅行服务器的 HTTPS 地址" });
    const value = this.data.entry.trim(),
      prefix = this.origin + "/#day=";
    if (
      !value.startsWith(prefix) ||
      !/^[a-f0-9]{32}$/.test(value.slice(prefix.length))
    )
      return this.setData({ error: "请粘贴这台服务器的单日只读链接" });
    this.token = value.slice(prefix.length);
    this.setData({ entry: "", error: "" });
    this.reload();
  },
  stop() {
    ++this.seq;
    if (this.task) this.task.abort();
    this.task = null;
    wx.stopPullDownRefresh();
  },
  exit() {
    this.stop();
    clearTimeout(this.expiration);
    this.token = "";
    this.setData({
      entry: "",
      error: "",
      trip: null,
      loading: false,
      stale: false,
    });
  },
  expired() {
    this.exit();
    this.setData({ error: "链接已失效，请向队长索取新链接" });
  },
  reload() {
    if (!this.token) return;
    if (this.data.trip && Date.now() >= this.data.trip.expires)
      return this.expired();
    this.stop();
    const seq = this.seq;
    this.setData({ loading: true, error: "" });
    const fail = () => {
      if (this.seq !== seq) return;
      if (!this.data.trip) this.token = "";
      this.setData({
        stale: true,
        error: this.data.trip
          ? "网络中断，以下是上次的行程，请向队友核对。"
          : "连接失败，请检查网络和服务器地址，再粘贴链接。",
      });
    };
    this.task = wx.request({
      url: this.origin + "/api",
      method: "POST",
      timeout: 10000,
      header: { "content-type": "application/json" },
      data: { action: "brief", share: this.token },
      success: ({ data, statusCode }) => {
        if (this.seq !== seq) return;
        if ([400, 401, 403, 410].includes(statusCode)) return this.expired();
        if (
          statusCode !== 200 ||
          !data ||
          !Array.isArray(data.items) ||
          !Number.isFinite(data.expires)
        )
          return fail();
        if (data.expires <= Date.now()) return this.expired();
        clearTimeout(this.expiration);
        this.expiration = setTimeout(
          () => this.expired(),
          Math.min(86400000, data.expires - Date.now()),
        );
        const idx = data.items.findIndex((s) => !s.done);
        const items = data.items.map((s, i) => ({
          key: String(i),
          title: s.title,
          done: !!s.done,
          time: s.time,
          ride: s.ride,
          current: i === idx,
          report:
            data.reports && s.report && s.report.until > Date.now()
              ? s.report.state +
                (s.report.wait ? " · " + s.report.wait + " 分钟" : "")
              : "",
        }));
        this.setData({
          trip: {
            date: data.date,
            title: data.title,
            meet: data.meet,
            rain: data.rain,
            bags: data.bags,
            expires: data.expires,
            items,
            next: items[idx] || null,
            meal: data.items.find((s) => s.meal && !s.done)?.title || "",
            done: items.filter((s) => s.done).length,
          },
          stale: false,
        });
      },
      fail,
      complete: () => {
        if (this.seq === seq) {
          this.task = null;
          this.setData({ loading: false });
          wx.stopPullDownRefresh();
        }
      },
    });
  },
});
