import { DatabaseSync, backup } from "node:sqlite";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  chmod,
  constants,
  copyFile,
  lstat,
  mkdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dbName = "trips.sqlite",
  manifest = "inventory.json";
async function ordinary(file) {
  const s = await lstat(file);
  if (!s.isFile() || !s.size) throw Error("数据文件缺失、为空或类型不符");
}
async function checksum(file) {
  await ordinary(file);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
function inspect(db) {
  if (db.prepare("PRAGMA quick_check").get().quick_check !== "ok")
    throw Error("数据库完整性检查失败");
  const files = new Set();
  let trips = 0;
  for (const { code, json } of db
    .prepare("SELECT code,json FROM trips")
    .iterate()) {
    const t = JSON.parse(json);
    if (
      !code ||
      t.code !== code ||
      !Array.isArray(t.items) ||
      !Array.isArray(t.members) ||
      !t.members.length
    )
      throw Error("旅行数据格式不完整");
    trips++;
    for (const x of [...(t.photos || []), ...Object.values(t.art || {})]) {
      if (!/^[0-9a-f]{32}$/.test(x?.id)) throw Error("媒体索引异常");
      files.add(x.id + ".jpg");
    }
  }
  return { trips, files: [dbName, ...[...files].sort()] };
}
async function inventory(folder) {
  const file = join(folder, dbName);
  await ordinary(file);
  const db = new DatabaseSync(file, { readOnly: true });
  let info;
  try {
    info = inspect(db);
  } finally {
    db.close();
  }
  const sums = {};
  for (const name of info.files)
    sums[name] = await checksum(join(folder, name));
  return { format: 1, trips: info.trips, media: info.files.length - 1, sums };
}
async function compare(folder, saved) {
  const current = await inventory(folder);
  if (
    saved.format !== 1 ||
    current.trips !== saved.trips ||
    current.media !== saved.media ||
    !saved.sums ||
    Object.keys(saved.sums).length !== Object.keys(current.sums).length ||
    Object.keys(current.sums).some(
      (name) => saved.sums[name] !== current.sums[name],
    )
  )
    throw Error("备份内容与清单不一致");
  return current;
}
export async function verify(folder) {
  const file = join(folder, manifest);
  await ordinary(file);
  return compare(folder, JSON.parse(await readFile(file, "utf8")));
}
async function reserve(dest) {
  await mkdir(dirname(dest), { recursive: true, mode: 0o700 });
  // Never replace an existing data directory or reuse an interrupted snapshot.
  await mkdir(dest, { mode: 0o700 });
}
async function copy(src, dest, name) {
  if (!name || basename(name) !== name) throw Error("文件名不正确");
  await ordinary(join(src, name));
  await copyFile(join(src, name), join(dest, name), constants.COPYFILE_EXCL);
  await chmod(join(dest, name), 0o600);
}
export async function snapshot(source, destination) {
  const src = resolve(source),
    dest = resolve(destination);
  await ordinary(join(src, dbName));
  await reserve(dest);
  const db = new DatabaseSync(join(src, dbName), { readOnly: true });
  try {
    await backup(db, join(dest, dbName));
  } finally {
    db.close();
  }
  await chmod(join(dest, dbName), 0o600);
  const clone = new DatabaseSync(join(dest, dbName), { readOnly: true });
  let data;
  try {
    data = inspect(clone);
  } finally {
    clone.close();
  }
  // Photos are immutable and the app writes them before saving their IDs.
  for (const name of data.files.slice(1)) await copy(src, dest, name);
  const result = await inventory(dest);
  await writeFile(join(dest, manifest), JSON.stringify(result, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
  return verify(dest);
}
export async function restore(source, destination) {
  const saved = await verify(source);
  const dest = resolve(destination);
  await reserve(dest);
  for (const name of Object.keys(saved.sums)) await copy(source, dest, name);
  return compare(dest, saved);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [op, from, to] = process.argv.slice(2);
  try {
    let info;
    if (op === "snapshot" && from)
      info = await snapshot(to || process.env.DATA_DIR || "data", from);
    else if (op === "verify" && from && !to) info = await verify(from);
    else if (op === "restore" && from && to) info = await restore(from, to);
    else throw Error("参数有误");
    console.log(
      "校验通过 · " + info.trips + " 趟旅行 · " + info.media + " 份媒体",
    );
  } catch (e) {
    console.error(
      e.code === "EEXIST"
        ? "目录已存在，请选择新的目标目录。"
        : "操作失败，请核对路径、权限、剩余空间及备份完整性。未完成的目录不可用于恢复。",
    );
    process.exitCode = 1;
  }
}
