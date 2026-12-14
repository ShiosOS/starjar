export function assertNever(value: never, context = "Unexpected value"): never {
  throw new Error(`${context}: ${String(value)}`);
}
