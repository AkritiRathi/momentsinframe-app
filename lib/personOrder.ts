// ⭐ THE ONE ORDER FOR EVERY PEOPLE LIST (2026-12-16, the user: "how the name are
// arranged on the list (universal) - it should be A to Z from the login name first
// and if that is not available then A to Z from the contact name").
// Used by Allowed Guests (and its blocked rows), the Admins panel, the Add Admin
// picker and Manage Guests (inside its Organiser / Admins / guests groups).
//   1. people with a signed-in name, A to Z by that name;
//   2. then people without one, A to Z by the name in this phone's contacts;
//   3. then anyone with neither, by number.
// A pinned row (the Organiser) stays where each screen puts it.

type Keys<T> = {
  signedIn: (t: T) => string | null | undefined;
  contact: (t: T) => string | null | undefined;
  phone: (t: T) => string;
};

export function sortPeople<T>(list: T[], keys: Keys<T>): T[] {
  const rank = (t: T): [number, string] => {
    const s = (keys.signedIn(t) ?? '').trim();
    if (s) return [0, s];
    const c = (keys.contact(t) ?? '').trim();
    if (c) return [1, c];
    return [2, keys.phone(t)];
  };
  return [...list].sort((a, b) => {
    const [ga, ka] = rank(a);
    const [gb, kb] = rank(b);
    return ga !== gb ? ga - gb : ka.localeCompare(kb, undefined, { sensitivity: 'base' });
  });
}

// ⭐ THE ONE SHOWN NAME of a person picked in a list (2026-12-17, the user: "why
// are you showing the contact name instead of the login name" → "Yes to all"):
// the signed-in name, else the name in this phone's contacts, else the number.
// Used by the people-list page (components/PeopleListPage.tsx) for the
// "Selected:" line and the confirmation card, on Manage Guests and Allowed Guests.
export function shownPersonName(signedIn: string | null | undefined, contact: string | null | undefined, phone: string): string {
  const s = (signedIn ?? '').trim();
  if (s) return s;
  const c = (contact ?? '').trim();
  return c || phone;
}
