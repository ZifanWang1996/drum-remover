// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.
//
// The site's to write and extend: the starter ships it empty.

/** Every string the site's code uses, in the primary language. */
const primary = {
  backToTool:"Remove drums from a song",questions:"Frequently asked questions",
 replyEmail:"Reply email",message:"Message",send:"Send message",sending:"Sending…",saved:"Your message has been saved for support.",unsent:"Message not saved. Check your connection and try again.",
  skipMain: "Skip to content",
  cache: 'Checking the model cache',verify:'Verifying model integrity',store:'Caching verified model',retry:'Download interrupted. Retrying',
  scriptError:'The worker script could not load. Check your connection and try again.',
  wasmError:'The WebAssembly engine could not initialize. Check your connection and try again.',
  exportError:'WAV creation failed. Your song is still selected. Try again.',
  loadError: "The separation engine could not load. Check your connection and try again.",
  modelSize: "First use downloads a 166 MB audio model.",
  chooseSong: "Choose your song",
  dropSong: "or drop an audio file here",
  replaceSong: "Replace song",
  songFormats: "MP3, WAV, M4A or OGG. Audio stays in this browser.",
  needSong: "Add a song to remove drums",
  removeDrums: "Remove drums",
  moreOptions: "More options",
  downloadTracks: "Tracks to download",
  bothTracks: "Both tracks",
  backing: "Drumless backing",
  drums: "Drums only",
  original: "Original",
  play: "Play",
  pause: "Pause",
  compare: "Compare tracks",
  seek: "Playback position",
  playError: "Could not play this preview. You can still download the WAV.",
  downloadBacking: "Download drumless backing track WAV",
  downloadDrums: "Download drum stem WAV",
  decoding: "Reading your song",
  downloadingModel: "Loading the separation model",
  initializing: "Preparing the separation model",
  separating: "Separating drums",
  separatingSegment: "Separating drums: section {segment} of {total}",
  packaging: "Preparing the two WAV tracks",
  stop: "Cancel separation",
  separated: "Your tracks are ready",
  invalidAudio: "This file could not be read as audio. Try another file or export the song as WAV.",
  engineError: "Separation stopped before it finished. Your song is still selected. Try again.",
  durationError: "This song is too long to process in this tab. Try a shorter edit.",
} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
