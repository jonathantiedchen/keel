// Dates in English, like the rest of the page, whatever language the browser uses. Amounts keep the browser's format.
export const LOCALE = 'en-GB';
export const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
export const dateTime = (iso: string) => new Date(iso).toLocaleString(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
