/**
 * Max addition (Power Flow Multi Card Max): the texts of the card and its editor, in the language of the
 * logged-in Home Assistant user. A text a language lacks falls back to a related language or to English.
 */
import type { HassLike } from '../types';
import { CARD_WORDS } from './card-words';
import { ca } from './ca';
import { cs } from './cs';
import { da } from './da';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fi } from './fi';
import { fr } from './fr';
import { hr } from './hr';
import { hu } from './hu';
import { it } from './it';
import { nb } from './nb';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ro } from './ro';
import { ru } from './ru';
import { sk } from './sk';
import { sl } from './sl';
import { sv } from './sv';
import { tr } from './tr';
import { uk } from './uk';
import { zhHans } from './zh-Hans';

export type Key = keyof typeof en;
export type Texts = Partial<Record<Key, string>>;

/** The languages with every text translated. */
export const FULL: Record<string, Texts> = {
  ca, cs, da, de, en, es, fi, fr, hr, hu, it, nb, nl, pl, pt, ro, ru, sk, sl, sv, tr, uk, 'zh-Hans': zhHans,
};

/** Languages that borrow the settings of a related one, which their speakers read more easily than English. */
const RELATED: Record<string, string> = { nn: 'nb', no: 'nb', gsw: 'de', lb: 'de', fy: 'nl', gl: 'es' };

/** The user's language as Home Assistant reports it, e.g. 'cs' or 'pt-BR'. */
export function languageOf(hass: HassLike | undefined): string {
  return hass?.locale?.language ?? hass?.language ?? 'en';
}

/** The arrow that ends a link, pointing the way the language is read. */
export function linkArrow(language: string): string {
  return ['ar', 'fa', 'he', 'ur'].includes(language.split(/[-_]/)[0]) ? '←' : '→';
}

/** The text in that language: the exact variant (zh-Hant), else the plain language (pt for pt-BR), a related one, or English. */
export function translate(language: string, key: Key): string {
  const plain = language.split(/[-_]/)[0];
  for (const l of [language, plain, RELATED[plain]]) {
    const text = FULL[l]?.[key] ?? CARD_WORDS[l]?.[key];
    if (text) return text;
  }
  return en[key];
}
