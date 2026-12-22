import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { getOptimizedPdfImage } from "../../../../common/utils/pdf-image-assets.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ASSETS_DIR = path.resolve(__dirname, "../../../../assets");
const LOGO_PATH = path.join(ASSETS_DIR, "shaivik-logo-light.png");
const WATERMARK_LOGO_PATH = path.join(ASSETS_DIR, "logo.png");
const SIGNATURE_PATH = path.join(ASSETS_DIR, "signature.png");
const REGULAR_FONT_PATH = path.join(ASSETS_DIR, "fonts/NotoSans-Regular.ttf");
const BOLD_FONT_PATH = path.join(ASSETS_DIR, "fonts/NotoSans-Bold.ttf");

function statusTheme(status) {
  const s = String(status || "").toUpperCase();
  if (s === "SUCCESS") {
    return { bg: "#ECFDF5", border: "#15803D", text: "#15803D", stamp: "PAID", title: "RECEIPT" };
  }
  if (s === "PARTIALLY_REFUNDED" || s === "REFUNDED") {
    return { bg: "#F5F3FF", border: "#6D28D9", text: "#6D28D9", stamp: s === "REFUNDED" ? "REFUNDED" : "PARTIAL", title: "RECEIPT" };
  }
  if (s === "FAILED" || s === "EXPIRED") {
    return { bg: "#FEF2F2", border: "#B91C1C", text: "#B91C1C", stamp: s, title: "PAYMENT" };
  }
  if (s === "CANCELLED") {
    return { bg: "#F1F5F9", border: "#475569", text: "#475569", stamp: "CANCELLED", title: "PAYMENT" };
  }
  return { bg: "#FFFBEB", border: "#B45309", text: "#B45309", stamp: s || "PENDING", title: "PAYMENT" };
}

function fmtMoney(amount, currency = "INR", hasUnicodeFont = false) {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (String(currency).toUpperCase() === "INR") {
    return hasUnicodeFont ? `₹${formatted}` : `INR ${formatted}`;
  }
  return `${String(currency || "INR").toUpperCase()} ${formatted}`;
}

function maskEmail(email) {
  const value = String(email || "").trim();
  const at = value.indexOf("@");
  if (at <= 0) return "";
  return `${value[0]}***${value.slice(at)}`;
}

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return `••••••${digits.slice(-4)}`;
}

function fmtDate(value) {
  if (!value) return "N/A";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export async function generatePaymentReceiptPdf({
  payment,
  merchant = null,
  application = null,
  refunds = [],
  includeProviderIds = true,
}) {
  return new Promise(async (resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 36 });
      const chunks = [];
      doc.on("data", (chunk) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      const hasRegular = fs.existsSync(REGULAR_FONT_PATH);
      const hasBold = fs.existsSync(BOLD_FONT_PATH);
      if (hasRegular) doc.registerFont("NotoSans", REGULAR_FONT_PATH);
      if (hasBold) doc.registerFont("NotoSans-Bold", BOLD_FONT_PATH);

      const fontRegular = hasRegular ? "NotoSans" : "Helvetica";
      const fontBold = hasBold ? "NotoSans-Bold" : "Helvetica-Bold";

      const primaryColor = "#0F172A";
      const secondaryColor = "#475569";
      const brandBlue = "#2563EB";
      const lightBg = "#F8FAFC";
      const totalBoxBg = "#EFF6FF";
      const borderColor = "#E2E8F0";

      const theme = statusTheme(payment.status);

      const [logoBuf, watermarkBuf, signatureBuf] = await Promise.all([
        getOptimizedPdfImage(LOGO_PATH, 480).catch(() => null),
        getOptimizedPdfImage(WATERMARK_LOGO_PATH, 800).catch(() => null),
        getOptimizedPdfImage(SIGNATURE_PATH, 320).catch(() => null),
      ]);

      // Background watermark (same as PdfInvoiceGenerator)
      if (watermarkBuf) {
        const watermarkSize = 523;
        doc.save().opacity(0.035);
        doc.image(
          watermarkBuf,
          (595.28 - watermarkSize) / 2,
          (841.89 - watermarkSize) / 2,
          { fit: [watermarkSize, watermarkSize] },
        );
        doc.restore();
      }

      // --- 1. HEADER (LOGO LEFT, RECEIPT TITLE & STAMP RIGHT) ---
      if (logoBuf) {
        doc.image(logoBuf, 36, 36, { width: 160 });
      } else {
        doc.fillColor(brandBlue).fontSize(18).font(fontBold).text("SHAIVIK TECHNOLOGIES", 36, 40);
      }

      doc.fillColor(primaryColor).fontSize(24).font(fontBold).text(theme.title, 360, 36, { width: 199, align: "right" });
      doc
        .fillColor(secondaryColor)
        .fontSize(10)
        .font(fontRegular)
        .text(`#${payment.paymentId}`, 330, 66, { width: 229, align: "right" });

      // Rotated status stamp matching existing invoice stamp
      doc.save();
      doc
        .translate(500, 103)
        .rotate(-8)
        .roundedRect(-46, -11, 92, 22, 4)
        .fillAndStroke(theme.bg, theme.border);
      doc
        .fillColor(theme.text)
        .font(fontBold)
        .fontSize(9.5)
        .text(theme.stamp, -42, -6, { width: 84, align: "center" });
      doc.restore();

      // Header Divider Line
      doc.strokeColor(borderColor).lineWidth(1).moveTo(36, 128).lineTo(559, 128).stroke();

      // --- 2. COMPANY DETAILS (LEFT) & PAYMENT METADATA (RIGHT) ---
      let currentY = 142;

      doc.fillColor(primaryColor).fontSize(11).font(fontBold).text("Shaivik Technologies", 36, currentY);
      doc
        .fillColor(secondaryColor)
        .fontSize(9)
        .font(fontRegular)
        .text("Plot 192 BDL, Hyderabad,", 36, currentY + 16)
        .text("Telangana, India", 36, currentY + 28)
        .text("shaiviktechnologies@gmail.com", 36, currentY + 40)
        .text("+91 7981742294", 36, currentY + 52);

      if (merchant?.name && merchant.name !== "Shaivik Technologies") {
        doc
          .fillColor(primaryColor)
          .fontSize(8.5)
          .font(fontBold)
          .text(`Merchant: ${merchant.name}`, 36, currentY + 68);
      }

      const metaRightX = 330;
      const metaValueX = 425;
      const methodLabel =
        [payment.provider || "Razorpay", payment.paymentMethod, payment.upiApp]
          .filter(Boolean)
          .join(" / ") || "Razorpay";
      const metaRows = [
        ["Created Date", `: ${fmtDate(payment.createdAt)}`],
        ["Payment Date", `: ${fmtDate(payment.paidAt || payment.updatedAt)}`],
        ["Payment Method", `: ${methodLabel}`],
        ["Transaction ID", `: ${includeProviderIds ? payment.providerPaymentId || payment.providerOrderId || payment.paymentId : payment.paymentId}`],
        ["Status", `: ${payment.status}`],
      ];

      metaRows.forEach(([label, val], idx) => {
        const rowY = currentY + idx * 15;
        doc.fillColor(secondaryColor).fontSize(8.5).font(fontRegular).text(label, metaRightX, rowY, { width: 92 });
        doc
          .fillColor(label === "Status" ? theme.text : primaryColor)
          .font(fontBold)
          .fontSize(8.5)
          .text(val, metaValueX, rowY, { width: 134, lineBreak: false, ellipsis: true });
      });

      // --- 3. BILL TO CARD ---
      currentY = 232;
      doc.roundedRect(36, currentY, 260, 74, 8).fill(lightBg).strokeColor(borderColor).stroke();
      doc.fillColor(secondaryColor).fontSize(8).font(fontBold).text("Customer / Bill To", 48, currentY + 10);
      doc
        .fillColor(primaryColor)
        .fontSize(11)
        .font(fontBold)
        .text(payment.customerName || "Valued Customer", 48, currentY + 23, { width: 236, lineBreak: false, ellipsis: true });
      const displayEmail = includeProviderIds
        ? payment.customerEmail || merchant?.email || ""
        : maskEmail(payment.customerEmail || merchant?.email || "");
      const displayPhone = includeProviderIds
        ? payment.customerPhone || "India"
        : maskPhone(payment.customerPhone) || "India";
      doc
        .fillColor(secondaryColor)
        .fontSize(9)
        .font(fontRegular)
        .text(displayEmail, 48, currentY + 39, { width: 236 })
        .text(displayPhone, 48, currentY + 53, { width: 236 });

      // Application summary card on right
      doc.roundedRect(310, currentY, 249, 74, 8).fill(lightBg).strokeColor(borderColor).stroke();
      doc.fillColor(secondaryColor).fontSize(8).font(fontBold).text("Payment Info", 322, currentY + 10);
      doc
        .fillColor(primaryColor)
        .fontSize(9)
        .font(fontBold)
        .text(`Ref: ${payment.referenceId || payment.paymentId}`, 322, currentY + 25, { width: 225, ellipsis: true });
      doc
        .fillColor(secondaryColor)
        .fontSize(8.5)
        .font(fontRegular)
        .text(
          includeProviderIds
            ? `App: ${application?.name || "Shaivik AI Platform"}`
            : "Channel: Shaivik Pay",
          322,
          currentY + 41,
          { width: 225 },
        )
        .text(
          includeProviderIds
            ? `Environment: ${payment.environment || "TEST"}`
            : "Verified Payment Receipt",
          322,
          currentY + 54,
          { width: 225 },
        );

      // --- 4. FAILURE / STATUS CALLOUT (for FAILED / CANCELLED / EXPIRED) ---
      currentY = 324;
      if (["FAILED", "CANCELLED", "EXPIRED"].includes(payment.status)) {
        doc.roundedRect(36, currentY, 523, 52, 8).fillAndStroke(theme.bg, theme.border);
        doc
          .fillColor(theme.text)
          .font(fontBold)
          .fontSize(9.5)
          .text(
            payment.status === "CANCELLED" ? "Payment Cancelled" : "Payment Failure Reason",
            48,
            currentY + 11,
          );
        doc
          .fillColor(primaryColor)
          .font(fontRegular)
          .fontSize(9)
          .text(
            payment.failureReason ||
              (payment.status === "CANCELLED"
                ? "Payment was cancelled before completion. No amount was deducted."
                : "The payment could not be completed by the payment provider."),
            48,
            currentY + 27,
            { width: 499 },
          );
        currentY += 68;
      }

      // --- 5. ITEM TABLE ---
      doc.roundedRect(36, currentY, 523, 24, 6).fill("#F1F5F9");
      doc
        .fillColor(secondaryColor)
        .fontSize(8)
        .font(fontBold)
        .text("#", 46, currentY + 8)
        .text("Description", 75, currentY + 8)
        .text("Provider Order ID", 285, currentY + 8)
        .text("Amount", 460, currentY + 8, { width: 88, align: "right" });

      currentY += 32;
      doc
        .fillColor(primaryColor)
        .fontSize(9)
        .font(fontRegular)
        .text("1", 46, currentY)
        .font(fontBold)
        .text(payment.description || "Payment via Shaivik Pay", 75, currentY, { width: 200 })
        .font(fontRegular)
        .fillColor(secondaryColor)
        .text(includeProviderIds ? payment.providerOrderId || "—" : "—", 285, currentY, { width: 170 })
        .font(fontBold)
        .fillColor(primaryColor)
        .text(fmtMoney(payment.amount, payment.currency, hasRegular), 460, currentY, { width: 88, align: "right" });

      currentY += 28;
      doc.strokeColor(borderColor).lineWidth(0.75).moveTo(36, currentY).lineTo(559, currentY).stroke();

      // --- 6. TOTAL BOX ---
      currentY += 18;
      doc.roundedRect(340, currentY, 219, 64, 8).fillAndStroke(totalBoxBg, "#BFDBFE");
      doc.fillColor(secondaryColor).fontSize(9).font(fontRegular).text("Total Amount", 356, currentY + 14);
      doc
        .fillColor(primaryColor)
        .fontSize(14)
        .font(fontBold)
        .text(fmtMoney(payment.amount, payment.currency, hasRegular), 430, currentY + 11, { width: 115, align: "right" });

      const refunded = Number(payment.refundedAmount || 0);
      doc.fillColor(secondaryColor).fontSize(8.5).font(fontRegular).text("Refunded", 356, currentY + 38);
      doc
        .fillColor(refunded > 0 ? "#6D28D9" : secondaryColor)
        .fontSize(9)
        .font(fontBold)
        .text(fmtMoney(refunded, payment.currency, hasRegular), 430, currentY + 38, { width: 115, align: "right" });

      // --- 7. REFUND HISTORY (IF ANY) ---
      if (Array.isArray(refunds) && refunds.length > 0) {
        let refY = currentY + 86;
        doc.fillColor(primaryColor).fontSize(10).font(fontBold).text("Refund History", 36, refY);
        refY += 18;
        for (const r of refunds.slice(0, 6)) {
          doc
            .fillColor(secondaryColor)
            .fontSize(8.5)
            .font(fontRegular)
            .text(
              `${r.refundId}  ·  ${fmtMoney(r.amount, r.currency, hasRegular)}  ·  ${r.status}  ·  ${r.reason || "—"}`,
              36,
              refY,
              { width: 523 },
            );
          refY += 16;
        }
      }

      // --- 8. AUTHORIZED SIGNATORY ---
      const sigY = 665;
      if (signatureBuf) {
        doc.image(signatureBuf, 430, sigY, { width: 105 });
      }
      doc.strokeColor(borderColor).lineWidth(0.75).moveTo(410, sigY + 52).lineTo(555, sigY + 52).stroke();
      doc
        .fillColor(primaryColor)
        .fontSize(8.5)
        .font(fontBold)
        .text("Authorized Signatory", 410, sigY + 58, { width: 145, align: "center" });
      doc
        .fillColor(secondaryColor)
        .fontSize(8)
        .font(fontRegular)
        .text("Shaivik Technologies", 410, sigY + 70, { width: 145, align: "center" });

      // --- 9. FOOTER ---
      doc.strokeColor(borderColor).lineWidth(0.75).moveTo(36, 768).lineTo(559, 768).stroke();
      doc
        .fillColor(secondaryColor)
        .fontSize(8)
        .font(fontRegular)
        .text(
          "Thank you for your business with Shaivik Technologies. This is a computer-generated payment document and requires no physical signature.",
          36,
          778,
          { width: 523, align: "center" },
        );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
