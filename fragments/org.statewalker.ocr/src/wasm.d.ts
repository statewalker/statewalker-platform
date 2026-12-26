declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

// tesseract-wasm's `exports` name no types: what recognize.ts uses of them
declare module "tesseract-wasm" {
  export const layoutFlags: { StartOfLine: number; EndOfLine: number };
  export interface OCREngine {
    loadModel(model: Uint8Array): void;
    loadImage(image: ImageData): void;
    clearImage(): void;
    getTextBoxes(unit: "line" | "word"): {
      text: string;
      confidence: number;
      flags: number;
      rect: { left: number; top: number; right: number; bottom: number };
    }[];
    getOrientation(): { rotation: number; confidence: number };
  }
  export function createOCREngine(options: { wasmBinary: Uint8Array }): Promise<OCREngine>;
}
