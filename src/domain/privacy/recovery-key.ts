import { DomainError } from "../shared/errors";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const KEY_BYTE_LENGTH = 32;
const PAYLOAD_BYTE_LENGTH = KEY_BYTE_LENGTH + 2;
const ENCODED_CHAR_LENGTH = 55;
const QR_PREFIX = "our-points:v1:";

function computeCrc16Ccitt(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function encodeBase32(bytes: Uint8Array): string {
  let output = "";
  let buffer = 0;
  let bitsInBuffer = 0;

  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsInBuffer += 8;
    while (bitsInBuffer >= 5) {
      bitsInBuffer -= 5;
      const index = (buffer >>> bitsInBuffer) & 0x1f;
      const char = BASE32_ALPHABET[index];
      if (char === undefined) {
        throw new DomainError("INVALID_INPUT", "Failed to encode Base32 character.");
      }
      output += char;
    }
  }

  if (bitsInBuffer > 0) {
    const index = (buffer << (5 - bitsInBuffer)) & 0x1f;
    const char = BASE32_ALPHABET[index];
    if (char === undefined) {
      throw new DomainError("INVALID_INPUT", "Failed to encode trailing Base32 character.");
    }
    output += char;
  }

  return output;
}

function decodeBase32(cleaned: string): Uint8Array {
  if (cleaned.length !== ENCODED_CHAR_LENGTH) {
    throw new DomainError(
      "INVALID_INPUT",
      "Recovery key length is invalid. Check for missing or extra characters.",
    );
  }

  const out = new Uint8Array(PAYLOAD_BYTE_LENGTH);
  let outIndex = 0;
  let buffer = 0;
  let bitsInBuffer = 0;

  for (const char of cleaned) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value === -1) {
      throw new DomainError(
        "INVALID_INPUT",
        "Recovery key contains invalid characters (allowed: A-Z and 2-7).",
      );
    }
    buffer = (buffer << 5) | value;
    bitsInBuffer += 5;
    if (bitsInBuffer >= 8) {
      bitsInBuffer -= 8;
      if (outIndex >= PAYLOAD_BYTE_LENGTH) {
        throw new DomainError("INVALID_INPUT", "Recovery key overflowed expected length.");
      }
      out[outIndex] = (buffer >>> bitsInBuffer) & 0xff;
      outIndex += 1;
    }
  }

  const trailingMask = (1 << bitsInBuffer) - 1;
  if (outIndex !== PAYLOAD_BYTE_LENGTH || (buffer & trailingMask) !== 0) {
    throw new DomainError("INVALID_INPUT", "Recovery key padding bits are invalid.");
  }

  return out;
}

export function encodeRecoveryKey(rawKey: Uint8Array): string {
  if (rawKey.length !== KEY_BYTE_LENGTH) {
    throw new DomainError("INVALID_INPUT", "Household encryption key must be 32 bytes (256 bits).");
  }

  const payload = new Uint8Array(PAYLOAD_BYTE_LENGTH);
  payload.set(rawKey, 0);
  const crc = computeCrc16Ccitt(rawKey);
  payload[KEY_BYTE_LENGTH] = (crc >>> 8) & 0xff;
  payload[KEY_BYTE_LENGTH + 1] = crc & 0xff;

  const encoded = encodeBase32(payload);
  const groups: string[] = [];
  for (let i = 0; i < encoded.length; i += 5) {
    groups.push(encoded.slice(i, i + 5));
  }
  return groups.join("-");
}

export function decodeRecoveryKey(formatted: string): Uint8Array {
  const cleaned = formatted.replace(/[\s-]+/g, "").toUpperCase();
  const payload = decodeBase32(cleaned);

  const rawKey = payload.slice(0, KEY_BYTE_LENGTH);
  const highByte = payload[KEY_BYTE_LENGTH];
  const lowByte = payload[KEY_BYTE_LENGTH + 1];
  if (highByte === undefined || lowByte === undefined) {
    throw new DomainError("INVALID_INPUT", "Recovery key checksum is missing.");
  }

  const expectedCrc = (highByte << 8) | lowByte;
  const actualCrc = computeCrc16Ccitt(rawKey);
  if (expectedCrc !== actualCrc) {
    throw new DomainError(
      "INVALID_INPUT",
      "Recovery key checksum failed. Please check for typos and try again.",
    );
  }

  return rawKey;
}

export function formatQrPayload(rawKey: Uint8Array): string {
  return `${QR_PREFIX}${encodeRecoveryKey(rawKey)}`;
}

export function parseQrPayload(raw: string): Uint8Array {
  const trimmed = raw.trim();
  const body = trimmed.startsWith(QR_PREFIX) ? trimmed.slice(QR_PREFIX.length) : trimmed;
  return decodeRecoveryKey(body);
}
