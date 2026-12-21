// Turns a brand's request (what they want + budget) into a personal plan built from the public rate card.
// Never invents audience numbers: those come from the owner's personal reply.
// Partnerships are monthly or annual only (annual = 12 months for the price of 10).
const RATE = { minVideo: 150, perK: 10, bundleOff: 0.15, spark: 0.5, usage: 0.5, sitePack: 50, siteViews: 5000 };
const SITE_AD_LINK = "https://buy.stripe.com/7sY14nd8Cea68VR10xdMI0D";
function plan({ type, budget, company, product }) {
  const who = company || "your brand", what = product ? ` for ${product}` : "";
  const b = String(budget || ""), t = String(type || "");
  const lines = [], extras = [];
  let headline, siteAd = false;
  if (/Website ad/i.test(t)) {
    headline = `A website ad for ${who}`; siteAd = true;
    lines.push(`A labeled sponsored spot on takekash.com${what}, on the page that fits best (gear deals, the stream page, or the creator guides).`, `$${RATE.sitePack} a month per ${RATE.siteViews.toLocaleString()} monthly views (or 12 months for the price of 10), and you build the ad yourself with a live preview.`, `A private live report with views, clicks and click-through rate.`);
  } else if (/Ongoing/i.test(t) || /2,000\+/.test(b)) {
    headline = `An ongoing partnership with ${who}`;
    lines.push(`A monthly mix: short-form videos${what}, a live mention on stream, and the website ad spots.`, `Videos priced at $${RATE.minVideo} minimum or $${RATE.perK} per 1,000 average views. Billed monthly, or yearly at the price of 10 months.`, `One monthly report covering every placement.`);
    extras.push(`Spark Ads (we post, you boost): +${RATE.spark * 100}% per 30 days.`);
  } else if (/3-video|bundle/i.test(t) || /\$750|\$250 – \$750/.test(b)) {
    headline = `A 3-video launch month for ${who}`;
    lines.push(`Three short-form videos${what} across TikTok, YouTube Shorts and Reels every month.`, `${RATE.bundleOff * 100}% off the per-video rate ($${RATE.minVideo} minimum or $${RATE.perK} per 1,000 average views, whichever is higher), billed monthly, or yearly at the price of 10 months.`, `A website ad on takekash.com added at cost so the push keeps running between posts.`);
    extras.push(`Usage rights for your own channels: +${RATE.usage * 100}% per 30 days.`);
  } else if (/Live/i.test(t)) {
    headline = `A live-stream spot for ${who}`;
    lines.push(`A live mention or product demo${what} during a TakeKash Gaming stream (Warzone, Apex, NBA 2K27 or MW4).`, `The moment gets clipped and posted as a short, so it keeps working after the stream.`, `Priced like a video: $${RATE.minVideo} minimum or $${RATE.perK} per 1,000 average views.`);
  } else if (/YouTube/i.test(t)) {
    headline = `A YouTube segment for ${who}`;
    lines.push(`An integrated segment${what} in a full YouTube video with your link in the description.`, `$${RATE.minVideo} minimum or $${RATE.perK} per 1,000 average views.`, `Clipped into a Short to extend the reach.`);
  } else {
    headline = /Under \$250/.test(b) ? `A starter test for ${who}` : `A first campaign for ${who}`;
    lines.push(`One short-form video${what} posted to TikTok, YouTube Shorts and Reels: $${RATE.minVideo} minimum or $${RATE.perK} per 1,000 average views.`, `Or start smaller: a monthly website ad from $${RATE.sitePack} a month for ${RATE.siteViews.toLocaleString()} views, live within hours.`);
    siteAd = true;
  }
  return { headline, lines, extras, siteAd, siteAdLink: SITE_AD_LINK };
}
module.exports = { plan, RATE, SITE_AD_LINK };
