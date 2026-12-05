import test from "node:test"; import assert from "node:assert/strict"; import { generateKeyPairSync } from "node:crypto"; import { createRequire } from "node:module";
const D = createRequire(import.meta.url)("../lib/seo/delivery.cjs");
test("free-trial tickets carry wm; others don't", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const read = (x) => JSON.parse(Buffer.from(x.ticket, "base64").toString());
  assert.equal(read(D.makeTicket(privateKey, { jid: "a", url: "https://twitch.tv/x", clips: 3, wm: true })).wm, 1);
  assert.equal(read(D.makeTicket(privateKey, { jid: "b", url: "https://twitch.tv/x", clips: 3 })).wm, undefined);
  assert.equal(read(D.makeTicket(privateKey, { jid: "c", url: "https://twitch.tv/x", clips: 3, wm: "yes" })).wm, undefined);
});
