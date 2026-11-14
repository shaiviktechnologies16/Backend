import { AppError } from "../../../common/errors/AppError.js";

const MAX_AMOUNT_PAISE = 999_999_999_999_99n;

export function decimalToScaled(value, scale, label, { allowZero = true } = {}) {
  const input = String(value ?? "").trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input);
  if (!match) {
    throw new AppError(`${label} must be a non-negative decimal amount.`, 400, "INVALID_QUOTATION_AMOUNT");
  }

  const fraction = match[2] || "";
  if (fraction.length > scale) {
    throw new AppError(`${label} supports at most ${scale} decimal places.`, 400, "INVALID_QUOTATION_PRECISION");
  }

  const factor = 10n ** BigInt(scale);
  const whole = BigInt(match[1]);
  const fractional = BigInt((fraction + "0".repeat(scale)).slice(0, scale) || "0");
  const result = whole * factor + fractional;
  if (!allowZero && result === 0n) {
    throw new AppError(`${label} must be greater than zero.`, 400, "INVALID_QUOTATION_AMOUNT");
  }
  return result;
}

export function scaledToDecimal(value, scale) {
  const input = BigInt(value);
  const factor = 10n ** BigInt(scale);
  const whole = input / factor;
  const fraction = String(input % factor).padStart(scale, "0");
  return scale ? `${whole}.${fraction}` : String(whole);
}

function roundHalfUp(numerator, denominator) {
  return (numerator + denominator / 2n) / denominator;
}

function normalizeLineItem(item, index) {
  const serviceName = String(item?.serviceName || "").trim();
  if (!serviceName || serviceName.length > 255) {
    throw new AppError(`Item ${index + 1} needs a service name under 255 characters.`, 400, "INVALID_QUOTATION_ITEM");
  }

  const quantity = decimalToScaled(item.quantity, 3, `Item ${index + 1} quantity`, { allowZero: false });
  const unitPrice = decimalToScaled(item.unitPrice, 2, `Item ${index + 1} unit price`);
  const amount = roundHalfUp(quantity * unitPrice, 1000n);
  if (amount > MAX_AMOUNT_PAISE) {
    throw new AppError("Quotation item total is above the supported range.", 400, "QUOTATION_AMOUNT_TOO_LARGE");
  }

  return {
    serviceName,
    description: String(item.description || "").trim().slice(0, 4000),
    quantity: scaledToDecimal(quantity, 3),
    unitPrice: scaledToDecimal(unitPrice, 2),
    amountPaise: amount,
    amount: scaledToDecimal(amount, 2),
  };
}

export function calculateQuotation(input) {
  if (!Array.isArray(input?.items) || input.items.length < 1 || input.items.length > 100) {
    throw new AppError("Add between 1 and 100 quotation items.", 400, "INVALID_QUOTATION_ITEMS");
  }

  const items = input.items.map(normalizeLineItem);
  const subtotalPaise = items.reduce((sum, item) => sum + item.amountPaise, 0n);
  const discountType = String(input.discountType || "NONE").toUpperCase();
  if (!["NONE", "PERCENTAGE", "FIXED"].includes(discountType)) {
    throw new AppError("Choose a valid discount type.", 400, "INVALID_DISCOUNT_TYPE");
  }

  let discountValue = 0n;
  let discountAmountPaise = 0n;
  if (discountType !== "NONE") {
    discountValue = decimalToScaled(input.discountValue || "0", 2, "Discount");
    if (discountType === "PERCENTAGE") {
      if (discountValue > 10000n) {
        throw new AppError("Percentage discount cannot exceed 100%.", 400, "INVALID_DISCOUNT");
      }
      discountAmountPaise = roundHalfUp(subtotalPaise * discountValue, 10000n);
    } else {
      discountAmountPaise = decimalToScaled(input.discountValue || "0", 2, "Fixed discount");
    }
  }

  if (discountAmountPaise > subtotalPaise) {
    throw new AppError("Discount cannot exceed the subtotal.", 400, "INVALID_DISCOUNT");
  }

  const taxRate = decimalToScaled(input.taxRate || "0", 2, "Tax rate");
  if (taxRate > 10000n) {
    throw new AppError("Tax rate cannot exceed 100%.", 400, "INVALID_TAX_RATE");
  }
  const taxablePaise = subtotalPaise - discountAmountPaise;
  const taxAmountPaise = roundHalfUp(taxablePaise * taxRate, 10000n);
  const totalPaise = taxablePaise + taxAmountPaise;
  if (totalPaise > MAX_AMOUNT_PAISE) {
    throw new AppError("Quotation total is above the supported range.", 400, "QUOTATION_AMOUNT_TOO_LARGE");
  }

  const normalizedItems = items.map(({ amountPaise, ...item }) => item);
  const currency = String(input.currency || "INR").toUpperCase();
  const milestones = calculateMilestones(totalPaise, input.milestones, currency);

  return {
    items: normalizedItems,
    subtotal: scaledToDecimal(subtotalPaise, 2),
    discountType,
    discountValue: scaledToDecimal(discountValue, 2),
    discountAmount: scaledToDecimal(discountAmountPaise, 2),
    discountLabel: String(input.discountLabel || "").trim().slice(0, 160) || null,
    taxRate: scaledToDecimal(taxRate, 2),
    taxAmount: scaledToDecimal(taxAmountPaise, 2),
    totalAmount: scaledToDecimal(totalPaise, 2),
    milestones,
  };
}

export function calculateMilestones(totalPaise, inputMilestones = [], currency = "INR") {
  if (!Array.isArray(inputMilestones) || inputMilestones.length < 1 || inputMilestones.length > 30) {
    throw new AppError("Add between 1 and 30 payment milestones.", 400, "INVALID_QUOTATION_MILESTONES");
  }

  const type = String(inputMilestones[0]?.paymentType || "PERCENTAGE").toUpperCase();
  if (!["PERCENTAGE", "FIXED"].includes(type) || inputMilestones.some((item) => String(item.paymentType || type).toUpperCase() !== type)) {
    throw new AppError("Use either percentage-based or fixed-amount milestones for a quotation.", 400, "INVALID_MILESTONE_TYPE");
  }

  const normalized = inputMilestones.map((item, index) => {
    const label = String(item?.label || "").trim();
    if (!label || label.length > 255) {
      throw new AppError(`Milestone ${index + 1} needs a name under 255 characters.`, 400, "INVALID_MILESTONE");
    }
    if (type === "PERCENTAGE") {
      const percentageBasisPoints = decimalToScaled(item.percentage, 2, `Milestone ${index + 1} percentage`);
      if (percentageBasisPoints > 10000n) {
        throw new AppError("A milestone percentage cannot exceed 100%.", 400, "INVALID_MILESTONE_PERCENTAGE");
      }
      return { label, paymentType: type, percentageBasisPoints };
    }
    const amountPaise = decimalToScaled(item.amount, 2, `Milestone ${index + 1} amount`);
    return { label, paymentType: type, amountPaise };
  });

  if (type === "PERCENTAGE") {
    const totalPercent = normalized.reduce((sum, item) => sum + item.percentageBasisPoints, 0n);
    if (totalPercent !== 10000n) {
      throw new AppError("Percentage-based milestones must total exactly 100%.", 400, "MILESTONE_PERCENTAGES_MUST_TOTAL_100");
    }

    let assigned = 0n;
    const roundTo = String(currency).toUpperCase() === "INR" ? 50000n : 1n;
    return normalized.map((item, index) => {
      let amountPaise;
      if (index === normalized.length - 1) {
        amountPaise = totalPaise - assigned;
      } else {
        amountPaise = roundHalfUp(
          totalPaise * item.percentageBasisPoints,
          10000n,
        );
        if (roundTo > 1n && amountPaise > 0n) {
          amountPaise = ((amountPaise + roundTo - 1n) / roundTo) * roundTo;
        }
        const remaining = totalPaise - assigned;
        if (amountPaise > remaining) amountPaise = remaining;
      }
      assigned += amountPaise;
      return {
        label: item.label,
        paymentType: type,
        percentage: scaledToDecimal(item.percentageBasisPoints, 2),
        amount: scaledToDecimal(amountPaise, 2),
      };
    });
  }

  const fixedTotal = normalized.reduce((sum, item) => sum + item.amountPaise, 0n);
  if (fixedTotal !== totalPaise) {
    throw new AppError("Fixed milestone amounts must equal the final quotation total.", 400, "MILESTONE_AMOUNTS_MUST_MATCH_TOTAL");
  }
  return normalized.map((item) => ({
    label: item.label,
    paymentType: type,
    percentage: null,
    amount: scaledToDecimal(item.amountPaise, 2),
  }));
}

export function formatCurrencyAmount(amount, currency = "INR", locale = "en-IN") {
  const numeric = Number(amount || 0);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}
