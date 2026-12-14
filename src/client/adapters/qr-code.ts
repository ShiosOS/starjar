import type * as JsQrModule from "jsqr";
import type * as QRCodeModule from "qrcode";
import type { QrCodeGeneratorPort, QrDecoderPort } from "../application/ports";

export function createQrCodeGenerator(): QrCodeGeneratorPort {
  let qrCodeModulePromise: Promise<typeof QRCodeModule> | null = null;

  function loadQrCode(): Promise<typeof QRCodeModule> {
    qrCodeModulePromise ??= import("qrcode").catch((error: unknown) => {
      qrCodeModulePromise = null;
      throw error;
    });
    return qrCodeModulePromise;
  }

  return {
    async toDataUrl(payload: string): Promise<string> {
      const { toDataURL } = await loadQrCode();
      return toDataURL(payload, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 240,
        color: {
          dark: "#11111b",
          light: "#ffffff",
        },
      });
    },
  };
}

export function createJsQrDecoder(): QrDecoderPort {
  let jsQrModulePromise: Promise<typeof JsQrModule> | null = null;

  function loadJsQr(): Promise<typeof JsQrModule> {
    jsQrModulePromise ??= import("jsqr").catch((error: unknown) => {
      jsQrModulePromise = null;
      throw error;
    });
    return jsQrModulePromise;
  }

  return {
    async decodeRgbaFrame(
      data: Uint8ClampedArray,
      width: number,
      height: number,
    ): Promise<string | null> {
      const { default: jsQR } = await loadJsQr();
      const result = jsQR(data, width, height, { inversionAttempts: "dontInvert" });
      return result?.data ?? null;
    },
  };
}
