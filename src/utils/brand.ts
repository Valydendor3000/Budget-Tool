// FILE: src/utils/brand.ts  (TypeScript)
export type Brand = {
  appName?: string;
  primary?: string;
  secondary?: string;
  logoUrl?: string;
  hint?: string;
};

export function currentBrandSlug(): string {
  const qs = new URLSearchParams(location.search).get('brand');
  return (qs || 'default').toLowerCase();
}

export async function loadBrand(slug: string): Promise<Brand> {
  try {
    const res = await fetch(`/brands/${slug}/brand.json`, { cache: 'no-store' });
    if (!res.ok) throw new Error('brand missing');
    return await res.json();
  } catch {
    return { appName: 'Budget Tool', primary: '#0f172a', secondary: '#2563eb' };
  }
}

export function applyBrandVars(brand: Brand) {
  const root = document.documentElement;
  root.style.setProperty('--brand-primary', brand.primary || '#0f172a');
  root.style.setProperty('--brand-secondary', brand.secondary || '#2563eb');
  root.style.setProperty('--brand-ink', '#0f172a');
}
