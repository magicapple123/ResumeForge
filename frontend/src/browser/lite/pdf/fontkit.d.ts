declare module "fontkit" {
  export interface FontkitSubset {
    encode(): Uint8Array;
    encodeStream?: () => unknown;
    includeGlyph(glyph: unknown): number;
    cff?: boolean;
  }
  export interface FontkitFont {
    createSubset(): FontkitSubset;
  }
  export function create(bytes: Uint8Array): FontkitFont;
}
