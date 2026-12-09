// ⭐ ONE set of name rules for the app (2026-12-10, the user: "make it a universal
// code for the name if you want" → "1. Yes"). Used by sign-in (app/(auth)/name-entry.tsx)
// and Your Details (components/YourDetailsPage.tsx). The website has the same
// rules in onealbum-trial src/lib/name-rules.ts; the server checks them again
// (src/app/api/native/users/name/route.ts). Memory: project_change_name.md.

// Letters per box (first name, last name).
export const NAME_MAX = 15;

// Only letters and spaces may be typed.
export const lettersOnly = (v: string) => v.replace(/[^a-zA-Z ]/g, '');

// "  MARY   jane " -> "Mary Jane" — how a name is saved (capital first letters).
export const titleCase = (v: string) =>
  v.replace(/\s+/g, ' ').trim().toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

// The same name, ignoring extra spaces and capital letters.
export function sameName(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  return n(a) === n(b);
}

// "Mary Jane Smith" -> first "Mary", last "Jane Smith" (how sign-in fills the boxes).
export function splitName(full: string): { first: string; last: string } {
  const parts = full.replace(/\s+/g, ' ').trim().split(' ');
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}
