// Local reference files must never be inputs to builds, tests or the public feed.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  linkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseOfficialCatalog } from "../src/official-templates.ts";

const repo = fileURLToPath(new URL("../", import.meta.url));
const folder = "assets/origin/水印复刻";
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
if (git("ls-files", "--", folder)) throw Error("参考目录已有文件进入 Git 索引，请先检查");
const root = join(repo, folder),
  pending = join(root, "待复刻"),
  done = join(root, "已复刻"),
  proofs = join(root, "效果对比");
for (const dir of ["待复刻", "已复刻", "效果对比"]) {
  git("check-ignore", "-q", "--", folder + "/" + dir + "/probe.png");
}
git("check-ignore", "-q", "--", folder + "/复刻记录.json");
for (const place of [join(repo, "assets"), join(repo, "assets/origin"), root, pending, done, proofs]) {
  if (!existsSync(place)) mkdirSync(place);
  if (!lstatSync(place).isDirectory()) throw Error("参考目录必须是本地文件夹");
}
const index = join(root, "复刻记录.json");
const records = existsSync(index) ? JSON.parse(readFileSync(index, "utf8")) : [];
const digest = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const templates = parseOfficialCatalog(readFileSync(join(repo, "templates/official.json"), "utf8")).templates;
const known = new Map(records.map((row) => [row.sha256, row.archived]));
const [command = "scan", file, id, proof, notes] = process.argv.slice(2);
const files = readdirSync(pending, { withFileTypes: true })
  .filter((e) => e.isFile() && /\.(jpe?g|png)$/i.test(e.name))
  .map((e) => e.name);
if (command === "scan") {
  for (const name of files) {
    const sha = digest(join(pending, name));
    console.log(name, known.has(sha) ? "重复 · " + known.get(sha) : "待复刻");
    if (!known.has(sha)) known.set(sha, name);
  }
  console.log("待复刻", files.length, "已归档", records.length);
} else if (command === "archive") {
  const template = templates.find((t) => t.id === id);
  if (
    !template ||
    !files.includes(file) ||
    !/^wm-\d{3,}$/.test(id) ||
    !proof ||
    basename(proof) !== proof ||
    !proof.match(/\.(jpe?g|png)$/i) ||
    !notes
  )
    throw Error("用法：archive 待复刻文件名 模板ID 效果对比文件名 差异说明");
  const preview = join(proofs, proof);
  if (!lstatSync(preview).isFile() || !lstatSync(preview).size) throw Error("需要有效的本机导出样张");
  const path = join(pending, file),
    sha256 = digest(path);
  if (known.has(sha256)) throw Error("已归档同一文件：" + known.get(sha256));
  const title = template.name.replace(/[\\/:*?"<>|\s]/g, "");
  const count = records.filter((row) => row.templateId === id).length + 1;
  const archived =
    id.toUpperCase() + "_" + title + "_" + String(count).padStart(2, "0") + extname(file).toLowerCase();
  const target = join(done, archived);
  const fonts = [
    ...new Set(
      Object.values(template.layouts).flatMap((layout) =>
        layout.layers.map((layer) => layer.fontFamily.split(",")[0]),
      ),
    ),
  ];
  const record = {
    original: file,
    archived,
    sha256,
    templateId: id,
    name: template.name,
    fonts,
    proof,
    proofSha256: digest(preview),
    notes,
    completedAt: new Date().toISOString(),
  };
  const tmp = index + "." + process.pid + ".tmp";
  // Exclusive hard link fails on a name collision. Only remove the pending
  // copy after both the archive and its updated index have been written.
  linkSync(path, target);
  try {
    writeFileSync(tmp, JSON.stringify([...records, record], null, 2) + "\n", { flag: "wx" });
    renameSync(tmp, index);
  } catch (error) {
    unlinkSync(target);
    throw error;
  }
  unlinkSync(path);
  console.log(archived);
} else throw Error("支持 scan 或 archive");
