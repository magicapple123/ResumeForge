declare module "fontkit" {
  export interface FontkitSubset {
    encode(): Uint8Array;
    encodeStream?: () => unknown;
    includeGlyph(glyph: unknown): number;
    cff?: boolean;
  }
  export interface FontkitFont {
    /** Unicode code points the face can draw (used to pick a fallback face). */
    characterSet: number[];
    createSubset(): FontkitSubset;
  }
  export function create(bytes: Uint8Array): FontkitFont;
}
