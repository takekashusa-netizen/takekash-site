// Opens a backup file you downloaded, for example from the Google Drive folder "TakeKash site backups". Needs only the passphrase:
//   BACKUP_PASSPHRASE='...' node scripts/backup-open.mjs ~/Downloads/takekash-site-....tkb ~/Downloads/takekash-restore
import fs from "fs"; import { execFileSync } from "child_process";
import { decrypt, readEnv } from "./mac-host/backup.mjs";
export function open(file, dir, pass = process.env.BACKUP_PASSPHRASE || readEnv().BACKUP_PASSPHRASE) {
  if (!pass) throw new Error("set BACKUP_PASSPHRASE first");
  if (!dir || (fs.existsSync(dir) && fs.readdirSync(dir).length)) throw new Error("give a new, empty folder to restore into");
  const tar = decrypt(fs.readFileSync(file), pass); fs.mkdirSync(dir, { recursive: true });
  execFileSync("tar", ["-xzf", "-", "-C", dir], { input: tar }); return dir;
}
if (import.meta.url === `file://${process.argv[1]}`) { try { console.log("restored to", open(process.argv[2], process.argv[3])); } catch (e) { console.error("could not open the backup:", e.message); process.exit(1); } }
