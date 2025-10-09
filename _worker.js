// _worker.js — Cloudflare Pages Advanced Mode
const PRIMARY_HOST = "app.yourdomain.com"; // optional; not required for pages.dev
const DOMAIN_TO_BRAND = {
  // "clientdomain.com": "acme",
  // "www.clientdomain.com": "acme",
};

function brandFromRequest(url) {
  // 1) ALWAYS honor ?brand on any host (works on *.pages.dev too)
  const qs = url.searchParams.get("brand");
  if (qs) return qs.toLowerCase();

  // 2) Custom domain mapping (optional)
  const host = url.hostname;
  if (DOMAIN_TO_BRAND[host]) return DOMAIN_TO_BRAND[host];

  // 3) Subdomain of PRIMARY_HOST (optional)
  if (PRIMARY_HOST && host.endsWith("." + PRIMARY_HOST)) {
    const sub = host.replace("." + PRIMARY_HOST, "");
    if (sub && sub !== "www") return sub.toLowerCase();
  }

  // 4) Default
  return "default";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const brand = brandFromRequest(url);

    // Serve brand-specific manifest at the standard path
    if (url.pathname === "/manifest.webmanifest") {
      const brandPath = `/brands/${brand}/manifest.webmanifest`;
      let resp = await env.ASSETS.fetch(new URL(brandPath, url), request);
      if (resp.status === 200) {
        return new Response(await resp.arrayBuffer(), {
          status: 200,
          headers: {
            "Content-Type": "application/manifest+json",
            "Cache-Control": "no-store"
          }
        });
      }
      // Fallback to default brand manifest
      return env.ASSETS.fetch(new URL("/brands/default/manifest.webmanifest", url), request);
    }

    // Rewrite /icons/* → brand icons, with global and default fallbacks
    if (url.pathname.startsWith("/icons/")) {
      // 1) Try brand-scoped icon: /brands/<brand>/icons/*
      let resp = await env.ASSETS.fetch(new URL(`/brands/${brand}${url.pathname}`, url), request);
      if (resp.status === 200) return resp;

      // 2) Try global /public/icons/* (optional fallback)
      resp = await env.ASSETS.fetch(new URL(url.pathname, url), request);
      if (resp.status === 200) return resp;

      // 3) Fallback to default brand
      return env.ASSETS.fetch(new URL(`/brands/default${url.pathname}`, url), request);
    }

    // Everything else: serve static SPA
    return env.ASSETS.fetch(request);
  }
};

    // Everything else: serve static app (your SPA / assets)
    return env.ASSETS.fetch(request);
  }
};
