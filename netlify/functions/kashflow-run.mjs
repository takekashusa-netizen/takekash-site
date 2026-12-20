// Every 5 minutes: run every KashFlow whose schedule is due, and report in as the Workflow Runner Kash Bot.
import K from "../../lib/kashflow.cjs";
import kashbots from "../../lib/kashbots.cjs";
import { stores, ctx } from "./kashflow.mjs";
export default async () => {
  const st = stores(), ran = await K.tick(st, ctx());
  if (ran.length) console.log("[kashflow]", ran.map((r) => `${r.id}:${r.ok ? "ok" : r.error}`).join(" | "));
  const flows = await K.listFlows(st.kashflow), failed = ran.filter((r) => !r.ok).length;
  await kashbots.report(st.handoff, { who: "Workflow Runner", everyMin: 5, job: "Runs the site's own automations (KashFlow) on their schedules: mail, posts, file pushes to the git server and local-model jobs, with no outside automation service.", status: failed ? "blocked" : "idle", doing: `${flows.length} flow${flows.length === 1 ? "" : "s"}, ran ${ran.length} this time${failed ? `, ${failed} failed` : ""}`, step: ran.length ? `ran ${ran.length}` : "" }).catch((e) => console.log("[kashbots]", e.message));
};
export const config = { schedule: "*/5 * * * *" };
