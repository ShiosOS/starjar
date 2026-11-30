export interface QrCodeGeneratorPort {
  toDataUrl(payload: string): Promise<string>;
}

export interface QrDecoderPort {
  decodeRgbaFrame(data: Uint8ClampedArray, width: number, height: number): string | null;
}

export interface PlatformInfoPort {
  isIosNonStandalone(): boolean;
  detectTimezone(): string;
}
