import jsQR from "jsqr";
import QRCode from "qrcode";
import type {
  QrCodeGeneratorPort,
  QrDecoderPort,
} from "../../application/household/household-client-port";

export function createQrCodeGenerator(): QrCodeGeneratorPort {
  return {
    async toDataUrl(payload: string): Promise<string> {
      return QRCode.toDataURL(payload, {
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
  return {
    decodeRgbaFrame(data: Uint8ClampedArray, width: number, height: number): string | null {
      const result = jsQR(data, width, height, { inversionAttempts: "dontInvert" });
      return result?.data ?? null;
    },
  };
}
