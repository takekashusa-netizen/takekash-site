/* One place for every money switch on takekash.com. Change a value here and every page picks it up. */
window.TK_CONFIG = {
  // Amazon Associates tracking ID (e.g. "gtaxzombies-20"). Empty = plain links, no commission, no Associate disclosure.
  amazonTag: "takekash-20",
  // Google AdSense publisher ID (e.g. "ca-pub-1234567890123456"). Empty = AdSense off everywhere.
  adsenseClient: "ca-pub-5406625131252406",   // your existing AdSense publisher ID (ads stay off until adsenseSlot is set)
  adsenseSlot: "",          // the ad unit ID from AdSense (Ads → By ad unit → Display)
  // AdSense only ever shows on content pages, never where people buy.
  adsensePages: ["/watch", "/deals", "/guides", "/blog"]
};
