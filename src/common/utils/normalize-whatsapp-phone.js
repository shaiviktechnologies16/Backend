export function normalizeWhatsAppPhone(value) {
  const raw = String(value ?? "").trim();
  let digits = raw.replace(/\D/g, "");
  if (!raw || !digits) {
    return { e164: "", digits: "", isValid: false, isIndian: false };
  }

  const hasPlusPrefix = raw.startsWith("+");
  const hasInternationalDialPrefix = digits.startsWith("00");
  if (hasInternationalDialPrefix) digits = digits.slice(2);

  let isIndian = false;
  if (digits.startsWith("91") && (hasPlusPrefix || hasInternationalDialPrefix || digits.length > 10)) {
    isIndian = true;
    let nationalNumber = digits.slice(2);
    if (nationalNumber.length === 11 && nationalNumber.startsWith("0")) {
      nationalNumber = nationalNumber.slice(1);
    }
    if (nationalNumber.length !== 10) {
      return { e164: "", digits: "", isValid: false, isIndian: true };
    }
    digits = `91${nationalNumber}`;
  } else if (!hasPlusPrefix && !hasInternationalDialPrefix && digits.length === 10) {
    isIndian = true;
    digits = `91${digits}`;
  } else if (!hasPlusPrefix && !hasInternationalDialPrefix && digits.length === 11 && digits.startsWith("0")) {
    isIndian = true;
    digits = `91${digits.slice(1)}`;
  }

  // An unprefixed local number is an Indian mobile number and must contain
  // exactly ten digits. International numbers must include +, 00, or a
  // country code (which makes the digit count greater than ten).
  const isUnprefixedLocal = !hasPlusPrefix && !hasInternationalDialPrefix && digits.length <= 10;
  const isValid = isUnprefixedLocal
    ? isIndian && digits.length === 12
    : digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0");
  if (!isValid) {
    return { e164: "", digits: "", isValid: false, isIndian };
  }

  return { e164: `+${digits}`, digits, isValid: true, isIndian };
}
