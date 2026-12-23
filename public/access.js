const stamp = (n) => new Date(n).toLocaleString("zh-CN", { hour12: false });
export function sharing({
  get,
  request,
  refresh,
  modal,
  field,
  btn,
  row,
  join,
  esc,
  dialog,
}) {
  async function openInvite() {
    const t = get();
    const links = t.captain ? await request("inviteList") : [];
    if (t !== get()) return;
    const available = t.members.length < t.size;
    modal(
      "邀请朋友",
      `<p>已加入 ${t.members.length} / ${t.size} 人。请只分享给同行的朋友。</p>` +
        (!available
          ? "<p>小队已满，换设备请使用「连接已有身份」。</p>"
          : t.invitesPaused
            ? "<p>普通邀请已关闭。新队员请用队长发的一次性链接。</p>"
            : field(
                "link",
                "普通邀请链接",
                location.origin + "/#" + t.code,
                "text",
                "readonly",
              ) +
              row(btn("copy", "复制链接", "copy", "soft")) +
              field("code", "普通邀请码", t.code, "text", "readonly")) +
        (t.captain
          ? `<h3>邀请权限</h3>${row(btn("invitePolicy", t.invitesPaused ? "恢复普通邀请" : "关闭普通邀请", "lock", "link") + (available ? btn("issueInvite", "生成一次性链接", "user-plus", "primary") : ""))}
     <small>关闭普通邀请后，旧的普通链接和邀请码也不能加入。恢复时旧链接会重新生效。已加入的人不受影响。</small>
     ${links.length ? `<h3>一次性链接 · ${links.length}</h3>${join(links, (x) => `<div class="entry"><b>尾号 ${esc(x.id.slice(-6))}</b><p>${stamp(x.expires)} 前有效</p>${row(btn("showInvite", "查看", "link", "soft", x.id) + btn("revokeInvite", "撤销", "", "link", x.id))}</div>`)}` : ""}`
          : "") +
        "<p>跨设备请先从朋友能访问的 HTTPS 地址打开网站。localhost 和 127.0.0.1 只能在本机使用。</p>",
    );
  }
  function showGrant(v) {
    if (!v) throw Error("链接已经失效，请重新打开邀请");
    modal(
      "一次性邀请",
      field(
        "link",
        "仅供一位朋友加入",
        location.origin + "/#join=" + v.id,
        "text",
        "readonly",
      ) +
        `<p>${stamp(v.expires)} 前有效。成功加入一次后失效，不预留名额。请单独发给朋友。</p>` +
        row(
          btn("copy", "复制链接", "copy", "primary") +
            btn("invite", "管理邀请", "settings", "link"),
        ),
    );
  }
  async function devices() {
    const t = get(),
      list = await request("devices");
    if (get() !== t) return;
    const current = list.find((x) => x.current);
    modal(
      "我的设备",
      `<p>仅管理你在这趟旅行使用的浏览器。可为当前浏览器起名，方便以后辨认。</p>` +
        field(
          "label",
          "当前浏览器",
          current?.label || "",
          "text",
          'maxlength=30 required placeholder="例如，随身手机"',
        ) +
        row(
          btn("saveDevice", "保存名称", "check", "soft") +
            btn("pair", "连接新设备", "smartphone", "link"),
        ) +
        "<details><summary>丢失设备时如何找回</summary><p>先生成一次性恢复码，另存到密码管理器。断开设备时旧恢复码也会失效。</p>" +
        row(
          btn("issueRecovery", "生成恢复码", "key-round", "soft") +
            btn("dropRecovery", "作废恢复码", "trash-2", "link"),
        ) +
        "</details>" +
        `<h3>其他设备</h3>${
          join(
            list.filter((x) => !x.current),
            (x) =>
              `<div class="entry"><b>${esc(x.label || "未命名的浏览器")}</b><p>${x.at ? stamp(x.at) + " 连接" : "早期连接，未记录时间"}</p>${btn("revokeDevice", "断开这台设备", "log-out", "link", x.id)}</div>`,
          ) || "<p>目前只连接了这台设备。</p>"
        }
      <small>断开将阻止后续服务器访问，同时作废你未使用的设备码。无法远程擦除已有离线内容、下载文件或独立的只读分享链接。</small>`,
    );
  }
  return async (a, id) => {
    switch (a) {
      case "issueRecovery": {
        if (
          !confirm("生成新码后，之前的恢复码会失效。请勿把恢复码当成邀请码。")
        )
          break;
        const t = get(),
          f = dialog.querySelector("form");
        const saved = await request(a);
        if (t !== get() || !f?.isConnected || !dialog.open) break;
        modal(
          "仅显示这一次",
          field(
            "recoverySecret",
            "个人恢复码",
            saved.key,
            "text",
            'readonly autocomplete="off"',
          ) +
            "<p>保存至密码管理器。" +
            stamp(saved.expires) +
            " 前有效。任何持码者都能替换你的全部设备，切勿转发。</p>" +
            btn("devices", "保存好了", "check", "primary"),
        );
        const input = dialog.querySelector("[name=recoverySecret]");
        input.select();
        dialog.addEventListener(
          "close",
          () => {
            input.value = "";
            input.removeAttribute("value");
          },
          { once: true },
        );
        break;
      }
      case "dropRecovery":
        if (confirm("作废这趟旅行中你的一次性恢复码？")) {
          await request(a);
          modal(
            "恢复码已作废",
            btn("devices", "返回我的设备", "arrow-left", "soft"),
          );
        }
        break;
      case "invite":
        await openInvite();
        break;
      case "invitePolicy": {
        const value = !get().invitesPaused;
        if (
          !confirm(
            value
              ? "关闭本次旅行的普通邀请，之后只用一次性链接加入？"
              : "恢复后原普通链接也能再次加入，确认恢复？",
          )
        )
          break;
        await request("restrictInvite", { value });
        await refresh(true);
        await openInvite();
        break;
      }
      case "issueInvite":
        showGrant(await request("newInvite"));
        break;
      case "showInvite":
        showGrant((await request("inviteList")).find((x) => x.id === id));
        break;
      case "revokeInvite":
        if (confirm("撤销这条一次性邀请？")) {
          await request(a, { id });
          await openInvite();
        }
        break;
      case "devices":
        await devices();
        break;
      case "saveDevice": {
        const label = dialog.querySelector("[name=label]").value.trim();
        if (!label) throw Error("请填写设备名称");
        await request("nameDevice", { label });
        await refresh(true);
        await devices();
        break;
      }
      case "revokeDevice":
        if (
          confirm("断开这台浏览器并作废未使用的设备码？该浏览器需要重新配对。")
        ) {
          await request(a, { id });
          await refresh(true);
          await devices();
        }
        break;
      default:
        return false;
    }
    return true;
  };
}
