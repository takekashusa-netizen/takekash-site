// One brand everywhere: TakeKash. Text queued or stored under the old name is renamed on the way out.
// The YouTube handle is left as is until the channel itself is renamed.
const rebrand = (s) => String(s == null ? "" : s)
  .replace(/#gtax[_-]?zombies\b/gi, "#TakeKashGaming")
  .replace(/(twitch\.tv|instagram\.com)\/gtaxzombies\b/gi, "$1/takekashgaming")
  .replace(/(^|[^@\/.\w-])gtax[ _-]?zombies\b/gi, "$1TakeKash Gaming");
const account = (a) => (!a || String(a).toLowerCase() === "gtaxzombies" ? "takekashgaming" : String(a));
module.exports = { rebrand, account };
