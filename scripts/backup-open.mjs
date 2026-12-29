// Opens a backup file you downloaded, for example from the Google Drive folder "TakeKash site backups". Needs only the passphrase:
//   BACKUP_PASSPHRASE='...' node scripts/backup-open.mjs ~/Downloads/takekash-site-....tkb ~/Downloads/takekash-restore
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { execFileSync } from "child_process";
import { decrypt, readEnv } from "./mac-host/backup.mjs";
export function open(file, dir, pass = process.env.BACKUP_PASSPHRASE || readEnv().BACKUP_PASSPHRASE) {
  if (!pass) throw new Error("set BACKUP_PASSPHRASE first");
  if (!dir || (fs.existsSync(dir) && fs.readdirSync(dir).length)) throw new Error("give a new, empty folder to restore into");
  const tar = decrypt(fs.readFileSync(file), pass); fs.mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["-xzf", "-", "-C", dir], { input: tar }); return dir;
}
export const count = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(path.join(dir, e.name)) : 1), 0);
// Compare real paths: on a Mac the temp folder is a shortcut (/var -> /private/var), and a plain compare made this script do nothing.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try { const [file, dir] = process.argv.slice(2), n = count(open(file, dir)); if (!n) throw new Error("it holds no files"); console.log(`PASS: ${n} files opened from ${path.basename(file)} into ${dir}`); }
  catch (e) { console.error("FAIL: could not open the backup:", e.message); process.exit(1); }
}
