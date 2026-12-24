/**
 * A name as it is compared, in every group: capitals, how many spaces stand somewhere and the four letters of a Turkish and an English i do not count,
 * so `inbox`, `INBOX` and `İnbox` are one name.
 */
export const plain = (text: string): string => text.trim().replace(/\s+/g, " ").normalize("NFC").replace(/[İIı]/g, "i").toLowerCase();

export const same = (one: string, other: string): boolean => plain(one) === plain(other);
