/**
 * Where a visit came from (metrics "Origen"), from what the browser gives the page on arrival:
 * 1. our own `?src=` (ig, tiktok, yt, sticker…), always first;
 * 2. `utm_source`, the way Instagram, TikTok or YouTube tag a link they open (utm_source=ig…), named like ours;
 * 3. the page that sent them (document.referrer: l.instagram.com, t.co…);
 * 4. the app's own browser (Instagram, Facebook and TikTok say so in the user agent);
 * 5. a bare `fbclid` (Meta tags links from Instagram and Facebook alike): "meta".
 * So a plain seshplay.com in the Instagram bio counts as ig, the same as ?src=ig.
 */
export const SRC = /^[a-z0-9_]{1,20}$/;

/** Same network, same name: whatever they call themselves, it's counted like our ?src=. */
const ALIASES: Record<string, string> = {
  ig: "ig",
  instagram: "ig",
  insta: "ig",
  fb: "fb",
  facebook: "fb",
  tiktok: "tiktok",
  tt: "tiktok",
  youtube: "yt",
  yt: "yt",
  twitter: "x",
  x: "x",
  whatsapp: "wa",
  wa: "wa",
  reddit: "reddit",
};

/** Hosts (and what's under them) that mean a network. */
const HOSTS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, "ig"],
  [/(^|\.)facebook\.com$|^fb\.me$/, "fb"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "yt"],
  [/^t\.co$|(^|\.)twitter\.com$|(^|\.)x\.com$/, "x"],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, "wa"],
  [/(^|\.)reddit\.com$/, "reddit"],
];

/** In-app browsers, by their user agent. */
const AGENTS: [RegExp, string][] = [
  [/Instagram/, "ig"],
  [/FBAN|FBAV|FB_IAB/, "fb"],
  [/musical_ly|BytedanceWebview|TikTok/i, "tiktok"],
];

const named = (raw: string | null | undefined): string | null => {
  const v = (raw ?? "").trim().toLowerCase();
  if (!v) return null;
  const alias = ALIASES[v];
  if (alias) return alias;
  return SRC.test(v) ? v : null;
};

export function sourceOf(url: string, referrer = "", userAgent = ""): string | null {
  let params: URLSearchParams;
  let self = "";
  try {
    const u = new URL(url);
    params = u.searchParams;
    self = u.hostname;
  } catch {
    params = new URLSearchParams();
  }
  const own = (params.get("src") ?? "").trim().toLowerCase();
  if (SRC.test(own)) return own;
  const utm = named(params.get("utm_source"));
  if (utm) return utm;
  try {
    const host = referrer ? new URL(referrer).hostname.toLowerCase() : "";
    // (a page of our own isn't where they came from)
    if (host && host !== self) for (const [re, src] of HOSTS) if (re.test(host)) return src;
  } catch {
    // No usable referrer.
  }
  for (const [re, src] of AGENTS) if (re.test(userAgent)) return src;
  if (params.has("fbclid")) return "meta";
  return null;
}
