// Contact details in the chat: the conversation stays inside Qareeb (where it
// is kept, and the warranty and complaints can rely on it), so a message with
// a phone number, a link, an e-mail or a social account is not sent. Checked
// in the app before the message is encrypted (the server never reads it).

/** Arabic-Indic and Persian digits as 0-9, so "٠٥٩٩…" is caught too. */
const toLatinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

// A phone number: 9 or more digits, maybe split by spaces, dashes, dots or
// brackets, maybe after a "+" ("059 912 3456", "+970-59-…"). Prices, times and
// dates have fewer digits.
const DIGIT_RUN = /\+?\d[\d\s\-.()]{7,}\d/g;
const LINK = /(https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(com|net|org|ps|me|io|ly|app|info|co|link|site)\b/i;
const EMAIL = /[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z.]{2,}/i;
const HANDLE = /(^|\s)@[a-z0-9_.]{3,}/i;
// Asking to move to another app.
const APPS = /(واتس|واتساب|وتساب|وتس اب|whats\s?app|تلغرام|تلجرام|تيليجرام|تيليغرام|telegram|انستا|انستغرام|انستجرام|instagram|فيسبوك|فيس بوك|facebook|messenger|ماسنجر|سناب|snapchat|signal|سيجنال)/i;

/** Whether a chat message carries contact details or a link (and so isn't sent). */
export function hasContactDetails(text: string): boolean {
  const s = toLatinDigits(text);
  const phone = (s.match(DIGIT_RUN) ?? []).some((m) => m.replace(/\D/g, '').length >= 9);
  return phone || LINK.test(s) || EMAIL.test(s) || HANDLE.test(s) || APPS.test(s);
}

/** Blocked attempts in one chat before the team is told (as a complaint). */
export const CONTACT_ATTEMPTS_REPORTED = 3;
