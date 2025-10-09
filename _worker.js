// _worker.js  (at repo root for Cloudflare Pages)
// Uses ASSETS binding automatically added by Pages.

const PRIMARY_HOST = "app.yourdomain.com"; // <-- change to your main domain

// Optional: map custom apex domains to brand slugs (white-label on client domain)
const DOMAIN_TO_BRAND = {
  // "clientdomain.com": "acme",
  // "www.clientdomain.com": "acme"
};

function brandFromRequest(url) {
  const host = url.hostname;

  // Always honor ?brand on any host
  const qs = url.searchParams.get("brand");
  if (qs) return qs.toLowerCase();

  // …then your domain mapping / subdomain logic…
  return "default";
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const brand = brandFromRequest(url);

    // Serve brand-specific manifest at the standard path
    if (url.pathname === "/manifest.webmanifest") {
      const path = `/brands/${brand}/manifest.webmanifest`;
      const resp = await env.ASSETS.fetch(new URL(path, url), request);
      // If brand file missing, fall back to default
      if (resp.status === 200) {
        return new Response(await resp.arrayBuffer(), {
          status: 200,
          headers: {
            "Content-Type": "application/manifest+json",
            "Cache-Control": "no-store" // ensure devices see updates fast
          }
        });
      }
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
