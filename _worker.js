// _worker.js  (at repo root for Cloudflare Pages)
// Uses ASSETS binding automatically added by Pages.

const PRIMARY_HOST = "app.yourdomain.com"; // <-- change to your main domain

// Optional: map custom apex domains to brand slugs (white-label on client domain)
const DOMAIN_TO_BRAND = {
  // "clientdomain.com": "acme",
  // "www.clientdomain.com": "acme"
};

function brandFromRequest(url) {
  const qs = url.searchParams.get("brand");
  if (qs) return qs.toLowerCase();
  // ...your domain/subdomain mapping here...
  return "default";
}


export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const brand = brandFromRequest(url);
    
    // In _worker.js, inside fetch():
if (url.pathname.startsWith("/icons/")) {
  const brand = brandFromRequest(url);
  // 1) Try brand-scoped icon
  let resp = await env.ASSETS.fetch(new URL(`/brands/${brand}${url.pathname}`, url), request);
  if (resp.status === 200) return resp;
  // 2) Fallback to global /public/icons/*
  resp = await env.ASSETS.fetch(new URL(url.pathname, url), request);
  if (resp.status === 200) return resp;
  // 3) Fallback to default brand
  return env.ASSETS.fetch(new URL(`/brands/default${url.pathname}`, url), request);
}


    // Serve brand-specific manifest at the standard path
      return env.ASSETS.fetch(new URL("/brands/default/manifest.webmanifest", url), request);
    }

    // Route /icons/* to the brand's icon folder
    if (url.pathname.startsWith("/icons/")) {
      const path = `/brands/${brand}${url.pathname}`; // e.g., /brands/acme/icons/icon-192.png
      const resp = await env.ASSETS.fetch(new URL(path, url), request);
      if (resp.status === 200) return resp;
      // fallback to default brand icons
      return env.ASSETS.fetch(new URL(`/brands/default${url.pathname}`, url), request);
    }

    // Everything else: serve static app (your SPA / assets)
    return env.ASSETS.fetch(request);
  }
};
