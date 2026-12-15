// System fonts are available on the first frame. Only the PDF exporter loads its embedded serif font.
export function useAppFonts(): readonly [boolean, Error | null] {
  return [true, null];
}
