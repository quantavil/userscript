import type { SiteRule } from './types';

/**
 * Optional site-specific override rules. Kept empty by default so the general
 * detector handles all sites; only add an entry if a site breaks generic detection.
 */
export const SITE_RULES: readonly SiteRule[] = [];

/** Returns the first matching override rule for `hostname`, or null. */
export function findSiteRule(hostname: string): SiteRule | null {
  const clean = hostname.trim().toLowerCase();
  if (!clean) return null;
  for (const rule of SITE_RULES) {
    if (rule.hostPattern.test(clean)) return rule;
  }
  return null;
}
