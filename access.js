import { randomBytes, createHash } from "node:crypto";
export function accessControl({
  db,
  read,
  save,
  join,
  marker,
  pairing,
  uid,
  revokeNotifications,
}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS invitations(id TEXT PRIMARY KEY,code TEXT NOT NULL,expires INTEGER NOT NULL)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS recovery (digest TEXT PRIMARY KEY,code TEXT NOT NULL,member TEXT NOT NULL,expires INTEGER NOT NULL,UNIQUE(code,member))",
  );
  const hashRecovery = (key) => createHash("sha256").update(key).digest("hex");
  function clearKey(code, me) {
    db.prepare("DELETE FROM recovery WHERE code=? AND member=?").run(code, me);
  }
  function recover(raw) {
    const key = String(raw || "").trim();
    const digest = hashRecovery(key);
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          "SELECT code,member FROM recovery WHERE digest=? AND expires>?",
        )
        .get(digest, Date.now());
      const t = row && read(row.code),
        me = row?.member;
      if (!t || !t.members.some((x) => x.id === me))
        throw Error("恢复码不正确、已使用或过期");
      clearKey(t.code, me);
      for (const old of Object.keys(t.auth)) {
        if (t.auth[old] !== me) continue;
        delete t.auth[old];
        if (t.devices) delete t.devices[old];
        revokeNotifications?.(old);
      }
      for (const [id, v] of pairing)
        if (v.code === t.code && v.me === me) pairing.delete(id);
      const token = uid();
      t.auth[token] = me;
      (t.devices ??= {})[token] = { at: Date.now() };
      save(t);
      db.exec("COMMIT");
      return { code: t.code, token };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const get = (id) =>
    db.prepare("SELECT code,expires FROM invitations WHERE id=?").get(id);
  const remove = (id) =>
    db.prepare("DELETE FROM invitations WHERE id=?").run(id);
  const clean = () =>
    db.prepare("DELETE FROM invitations WHERE expires<=?").run(Date.now());
  const same = (token, me, t) => t.auth[token] === me;
  function create(t) {
    clean();
    const count = db
      .prepare("SELECT count(*) AS n FROM invitations WHERE code=?")
      .get(t.code).n;
    if (count >= 20) throw Error("请先撤销不用的邀请");
    if (t.members.length >= t.size) throw Error("小队已满");
    const id = uid(),
      expires = Date.now() + 86400000;
    db.prepare("INSERT INTO invitations VALUES(?,?,?)").run(
      id,
      t.code,
      expires,
    );
    return { id, expires };
  }
  function accept(raw, name) {
    clean();
    const id = String(raw || "")
      .trim()
      .split("#")
      .at(-1)
      .replace(/^join=/, "");
    if (!/^[a-f0-9]{32}$/.test(id)) throw Error("请输入完整邀请码");
    db.exec("BEGIN IMMEDIATE");
    try {
      const grant = get(id);
      const t = read(grant?.code || id);
      if (!t) throw Error("邀请不存在、已使用或已过期");
      if (!grant && t.invitesPaused)
        throw Error("普通邀请已关闭，请向队长索取一次性链接");
      if (t.members.length >= t.size) throw Error("队伍已满");
      const token = join(t, name);
      if (grant) remove(id);
      save(t);
      db.exec("COMMIT");
      return { token, code: t.code };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function manage(t, me, p) {
    const captain = me === t.members[0].id;
    const token = String(p.token || "").trim();
    if (!same(token, me, t)) throw Error("请重新加入");
    if (p.action === "issueRecovery") {
      const key = "trip-" + randomBytes(32).toString("hex"),
        expires = Date.now() + 180 * 86400000;
      db.prepare("INSERT OR REPLACE INTO recovery VALUES (?,?,?,?)").run(
        hashRecovery(key),
        t.code,
        me,
        expires,
      );
      return { key, expires };
    }
    if (p.action === "dropRecovery") {
      clearKey(t.code, me);
      return { ok: true };
    }
    if (p.action === "devices") {
      return Object.keys(t.auth)
        .filter((x) => same(x, me, t))
        .map((x) => ({
          id: marker([t.code, x]),
          current: x === token,
          at: t.devices?.[x]?.at,
          label: t.devices?.[x]?.label,
        }))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) || (b.at || 0) - (a.at || 0),
        );
    }
    if (p.action === "nameDevice") {
      const label = String(p.label || "")
        .trim()
        .slice(0, 30);
      if (!label) throw Error("请输入本机名称");
      (t.devices ??= {})[token] = { ...t.devices[token], label };
      save(t);
      return { ok: true };
    }
    if (p.action === "revokeDevice") {
      const key = Object.keys(t.auth).find(
        (x) => x !== token && same(x, me, t) && marker([t.code, x]) === p.id,
      );
      if (!key) throw Error("这台设备已经断开，或列表需要刷新");
      clearKey(t.code, me);
      delete t.auth[key];
      revokeNotifications?.(key);
      if (t.devices) delete t.devices[key];
      for (const [id, v] of pairing)
        if (v.code === t.code && v.me === me) pairing.delete(id);
      save(t);
      return { ok: true };
    }
    if (!captain) throw Error("请由队长管理邀请");
    if (p.action === "newInvite") return create(t);
    if (p.action === "inviteList") {
      clean();
      return db
        .prepare(
          "SELECT id,expires FROM invitations WHERE code=? ORDER BY expires DESC",
        )
        .all(t.code);
    }
    if (p.action === "revokeInvite") {
      db.prepare("DELETE FROM invitations WHERE id=? AND code=?").run(
        String(p.id),
        t.code,
      );
      return { ok: true };
    }
    if (p.action === "restrictInvite" && typeof p.value === "boolean") {
      t.invitesPaused = p.value;
      save(t);
      return { ok: true };
    }
    throw Error("请核对设备或邀请");
  }
  return { accept, manage, recover };
}
