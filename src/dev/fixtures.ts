// Dev-only sample contacts for previewing the dashboard without signing in.
// Only reachable via /__preview when import.meta.env.DEV is true.
const EVENTS = ['Lagos College Fair', 'Kigali Open Day', 'Nairobi Expo', 'Accra Info Session', 'Virtual Webinar', 'Dubai Fair', 'Online form'];
const COUNTRIES = ['Nigeria', 'Rwanda', 'Kenya', 'Ghana', 'UAE', 'India', 'Brazil', 'Vietnam'];
const SCHOOLS = ['Green Hills Academy', 'Lycée de Kigali', 'Alliance High', 'Achimota', 'Kings College', 'Riara School', 'Lekki British'];

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: T[], skew = 1.6) => a[Math.floor(Math.pow(rnd(), skew) * a.length)];

export function makeFixtureContacts(n = 412) {
  const now = Date.now();
  const rows = Array.from({ length: n }).map((_, i) => {
    const daysAgo = Math.floor(Math.pow(rnd(), 1.4) * 75);
    const d = new Date(now - daysAgo * 86_400_000);
    d.setHours(8 + Math.floor(rnd() * 11), Math.floor(rnd() * 60));
    return {
      id: `fx-${i}`,
      card_type: rnd() > 0.3 ? 'prospect_card' : 'business_card',
      created_at: d.toISOString(),
      full_name: `Sample Student ${i + 1}`,
      email: `student${i + 1}@example.com`,
      company: null,
      event_name: rnd() > 0.08 ? pick(EVENTS) : null,
      school_name: pick(SCHOOLS),
      current_school: null,
      source_user: null,
      country: rnd() > 0.05 ? pick(COUNTRIES) : null,
      country_of_citizenship: null,
    };
  });
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at));
}
