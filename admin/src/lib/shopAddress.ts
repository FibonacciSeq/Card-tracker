const MAX_LENGTH = 80;

// Letters that do not split into a plain letter and an accent.
const PLAIN: Record<string, string> = {
  đ: "dj",
  а: "a", б: "b", в: "v", г: "g", д: "d", ђ: "dj", е: "e", ж: "z", з: "z", и: "i",
  ј: "j", к: "k", л: "l", љ: "lj", м: "m", н: "n", њ: "nj", о: "o", п: "p", р: "r",
  с: "s", т: "t", ћ: "c", у: "u", ф: "f", х: "h", ц: "c", ч: "c", џ: "dz", ш: "s",
};

/** What the address box shows while someone types: a hyphen at the end may still get a next word. */
export function typedShopAddress(value: string): string {
  return value
    .toLowerCase()
    .replace(/[đа-џ]/g, (letter) => PLAIN[letter] ?? letter)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, MAX_LENGTH);
}

/** The short name in a shop's link, made from its name: "Čarobnjak Šabac" is "carobnjak-sabac". */
export function shopAddress(value: string): string {
  return typedShopAddress(value).replace(/-$/, "");
}
