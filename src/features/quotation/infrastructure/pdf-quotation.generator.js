import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getOptimizedPdfImage } from "../../../common/utils/pdf-image-assets.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const LEFT = 42;
const CONTENT_WIDTH = PAGE_WIDTH - LEFT * 2;
const CONTENT_BOTTOM = 782;
const COLORS = {
  ink: "#10243A",
  muted: "#526579",
  blue: "#1457A6",
  bluePale: "#EAF2FB",
  border: "#D9E2EC",
  paper: "#F5F8FC",
  white: "#FFFFFF",
  green: "#16845B",
};

function formatPercentage(value) {
  const text = String(value ?? "0").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const [whole, fraction = ""] = text.split(".");
  if (/[1-9]/.test(fraction.slice(2))) return text;
  const decimals = fraction.slice(0, 2).padEnd(2, "0");
  return decimals === "00" ? whole : `${whole}.${decimals}`;
}

function formatQuotationDate(value) {
  const text = String(value ?? "").trim();
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return text || "-";
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return text;
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatQuantity(value) {
  const text = String(value ?? "0").trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  const [whole, fraction = ""] = text.split(".");
  const normalizedFraction = fraction.replace(/0+$/, "");
  return normalizedFraction ? `${whole}.${normalizedFraction}` : whole;
}

export class PdfQuotationGenerator {
  constructor() {
    this.logoPath = path.join(
      __dirname,
      "../../../assets/shaivik-logo-light.png",
    );
    this.watermarkLogoPath = path.join(__dirname, "../../../assets/logo.png");
    this.signaturePath = path.join(__dirname, "../../../assets/signature.png");
    this.regularFontPath = path.join(
      __dirname,
      "../../../assets/fonts/NotoSans-Regular.ttf",
    );
    this.boldFontPath = path.join(
      __dirname,
      "../../../assets/fonts/NotoSans-Bold.ttf",
    );
  }

  formatAmount(value, currency = "INR") {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Number(value || 0));
  }

  resolveLogo(companyDetails) {
    if (fs.existsSync(this.logoPath)) return this.logoPath;

    const logo = String(companyDetails?.logo || "").trim();
    if (logo && !/^https?:\/\//i.test(logo)) {
      const relative = logo.replace(/^\/+/, "");
      if (relative.startsWith("uploads/")) {
        const candidate = path.resolve(process.cwd(), relative);
        if (
          candidate.startsWith(
            path.resolve(process.cwd(), "uploads") + path.sep,
          ) &&
          fs.existsSync(candidate)
        ) {
          return candidate;
        }
      }
    }
    return null;
  }

  async generateQuotationPdfBuffer(data) {
    const logoPath = this.resolveLogo(data.companyDetails);
    const [logoBuffer, watermarkBuffer] = await Promise.all([
      getOptimizedPdfImage(logoPath, 1000),
      getOptimizedPdfImage(this.watermarkLogoPath, 1254),
    ]);
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({
          size: "A4",
          margin: { top: 42, bottom: 20, left: LEFT, right: LEFT },
          compress: true,
        });
        doc.info.Subject = "shaivik-quotation-layout-v2";
        const logoImage = logoBuffer ? doc.openImage(logoBuffer) : null;
        const watermarkImage = watermarkBuffer
          ? doc.openImage(watermarkBuffer)
          : null;
        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("error", reject);
        doc.on("end", () => resolve(Buffer.concat(buffers)));

        const hasRegular = fs.existsSync(this.regularFontPath);
        const hasBold = fs.existsSync(this.boldFontPath);
        if (hasRegular) doc.registerFont("NotoSans", this.regularFontPath);
        if (hasBold) doc.registerFont("NotoSans-Bold", this.boldFontPath);
        const regular = hasRegular ? "NotoSans" : "Helvetica";
        const bold = hasBold ? "NotoSans-Bold" : "Helvetica-Bold";
        const company = data.companyDetails || {};
        const client = data.client || {};
        const scope = data.projectScope || {};
        const currency = data.currency || "INR";
        let y = 0;
        let pageNumber = 1;

        const drawHeader = () => {
          if (logoImage) {
            doc.image(logoImage, LEFT, 26, { fit: [132, 48] });
          } else {
            doc
              .fillColor(COLORS.blue)
              .font(bold)
              .fontSize(11)
              .text(company.companyName || "SHAIVIK TECHNOLOGIES", LEFT, 36, {
                width: 175,
              });
          }
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(10)
            .text("QUOTATION", PAGE_WIDTH - LEFT - 180, 28, {
              width: 180,
              align: "right",
            });
          doc
            .fillColor(COLORS.muted)
            .font(regular)
            .fontSize(8)
            .text(
              data.quotationNumber || "Assigned on save",
              PAGE_WIDTH - LEFT - 180,
              46,
              { width: 180, align: "right" },
            );
          doc
            .strokeColor(COLORS.border)
            .lineWidth(0.8)
            .moveTo(LEFT, 88)
            .lineTo(PAGE_WIDTH - LEFT, 88)
            .stroke();
          y = 108;
        };

        const drawFooter = () => {
          doc
            .strokeColor(COLORS.border)
            .lineWidth(0.6)
            .moveTo(LEFT, PAGE_HEIGHT - 40)
            .lineTo(PAGE_WIDTH - LEFT, PAGE_HEIGHT - 40)
            .stroke();
          doc
            .fillColor(COLORS.muted)
            .font(regular)
            .fontSize(7)
            .text(
              `SHAIVIK TECHNOLOGIES |  ${data.quotationNumber || "Quotation"}`,
              LEFT,
              PAGE_HEIGHT - 30,
              { width: CONTENT_WIDTH - 70 },
            );
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(7)
            .text(
              `Page ${pageNumber}`,
              PAGE_WIDTH - LEFT - 60,
              PAGE_HEIGHT - 30,
              { width: 60, align: "right" },
            );
        };

        const drawPageWatermark = () => {
          if (!watermarkImage) return;
          const watermarkWidth = CONTENT_WIDTH - 36;
          const watermarkHeight = watermarkWidth;
          doc.save().opacity(0.035);
          doc.image(
            watermarkImage,
            (PAGE_WIDTH - watermarkWidth) / 2,
            (PAGE_HEIGHT - watermarkHeight) / 2,
            { fit: [watermarkWidth, watermarkHeight] },
          );
          doc.restore();
        };

        const drawPageChrome = () => {
          drawPageWatermark();
          drawHeader();
          drawFooter();
          // Footer text uses an explicit bottom coordinate; start following flowing text under the header.
          doc.y = 108;
        };

        doc.on("pageAdded", () => {
          pageNumber += 1;
          drawPageChrome();
        });
        drawPageChrome();

        const addPage = () => {
          doc.addPage({
            size: "A4",
            margin: { top: 42, bottom: 20, left: LEFT, right: LEFT },
          });
          y = 108;
        };

        const ensureSpace = (height) => {
          if (y + height > CONTENT_BOTTOM) addPage();
        };

        const sectionTitle = (title) => {
          ensureSpace(34);
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(11)
            .text(title, LEFT, y, { width: CONTENT_WIDTH });
          y += 19;
          doc
            .strokeColor(COLORS.border)
            .lineWidth(0.7)
            .moveTo(LEFT, y)
            .lineTo(LEFT + CONTENT_WIDTH, y)
            .stroke();
          y += 11;
        };

        const paragraph = (
          value,
          {
            size = 8.7,
            color = COLORS.muted,
            gap = 8,
            width = CONTENT_WIDTH,
          } = {},
        ) => {
          const text = String(value || "").trim();
          if (!text) return;
          const height = doc.heightOfString(text, {
            width,
            font: regular,
            fontSize: size,
            lineGap: 2,
          });
          ensureSpace(height + gap);
          doc
            .fillColor(color)
            .font(regular)
            .fontSize(size)
            .text(text, LEFT, y, { width, lineGap: 2 });
          y += height + gap;
        };

        const bulletList = (values) => {
          const entries = Array.isArray(values) ? values.filter(Boolean) : [];
          if (!entries.length) return;
          const fontSize = 8.7;
          const rowHeight = 14;
          const rowGap = 5;
          const itemGap = 16;
          const itemTextWidth = CONTENT_WIDTH - 14;
          let x = LEFT;
          let hasRowContent = false;

          const nextRow = () => {
            y += rowHeight + rowGap;
            x = LEFT;
            hasRowContent = false;
            ensureSpace(rowHeight + rowGap);
          };

          for (const entry of entries) {
            const text = String(entry);
            const textWidth = doc.widthOfString(text, {
              font: regular,
              fontSize,
            });
            if (textWidth > itemTextWidth) {
              if (hasRowContent) nextRow();
              const height = doc.heightOfString(text, {
                width: itemTextWidth,
                font: regular,
                fontSize,
                lineGap: 2,
              });
              ensureSpace(height + rowGap);
              doc
                .fillColor(COLORS.blue)
                .circle(LEFT + 4, y + 5, 1.7)
                .fill();
              doc
                .fillColor(COLORS.muted)
                .font(regular)
                .fontSize(fontSize)
                .text(text, LEFT + 14, y, {
                  width: itemTextWidth,
                  lineGap: 2,
                });
              y += height + rowGap;
              continue;
            }

            if (hasRowContent && x + 14 + textWidth > LEFT + CONTENT_WIDTH) {
              nextRow();
            }
            if (!hasRowContent) ensureSpace(rowHeight + rowGap);
            doc
              .fillColor(COLORS.blue)
              .circle(x + 4, y + 5, 1.7)
              .fill();
            doc
              .fillColor(COLORS.muted)
              .font(regular)
              .fontSize(fontSize)
              .text(text, x + 14, y, { lineBreak: false });
            x += 14 + textWidth + itemGap;
            hasRowContent = true;
          }
          if (hasRowContent) y += rowHeight + rowGap;
        };

        const measureCard = (width, lines) => {
          const innerWidth = width - 24;
          const previousFont = {
            source: doc._fontSource,
            family: doc._fontFamily,
            size: doc._fontSize,
          };
          const lineHeights = lines.map((line, index) => {
            doc
              .font(index === 0 ? bold : regular)
              .fontSize(index === 0 ? 8.4 : 7.6);
            return doc.heightOfString(String(line || " "), {
              width: innerWidth,
              lineGap: 1.5,
            });
          });
          doc.font(previousFont.source, previousFont.family, previousFont.size);
          const height = Math.max(
            80,
            37 +
              lineHeights.reduce((sum, lineHeight) => sum + lineHeight + 4, 0),
          );
          return { innerWidth, lineHeights, height };
        };

        const drawCard = (x, top, width, heading, lines, layout) => {
          const { innerWidth, lineHeights, height } = layout;
          doc
            .roundedRect(x, top, width, height, 8)
            .fillAndStroke(COLORS.paper, COLORS.border);
          doc
            .fillColor(COLORS.blue)
            .font(bold)
            .fontSize(7)
            .text(heading.toUpperCase(), x + 12, top + 11, {
              width: innerWidth,
              characterSpacing: 0.5,
            });
          let lineY = top + 26;
          lines.forEach((line, index) => {
            doc
              .fillColor(index === 0 ? COLORS.ink : COLORS.muted)
              .font(index === 0 ? bold : regular)
              .fontSize(index === 0 ? 8.4 : 7.6)
              .text(String(line || ""), x + 12, lineY, {
                width: innerWidth,
                lineGap: 1.5,
              });
            lineY += lineHeights[index] + 4;
          });
        };

        const drawTableHeader = (labels, widths) => {
          ensureSpace(30);
          doc.roundedRect(LEFT, y, CONTENT_WIDTH, 24, 5).fill(COLORS.bluePale);
          let x = LEFT + 10;
          labels.forEach((label, index) => {
            const align =
              index === labels.length - 1 || index === 2 ? "right" : "left";
            doc
              .fillColor(COLORS.ink)
              .font(bold)
              .fontSize(7.2)
              .text(label, x, y + 8, {
                width: widths[index],
                align,
                lineBreak: false,
              });
            x += widths[index];
          });
          y += 32;
        };

        const drawTableRow = (
          cells,
          widths,
          { minHeight = 26, fill = false, boldLast = false } = {},
        ) => {
          const cellHeights = cells.map((cell, index) =>
            doc.heightOfString(String(cell ?? ""), {
              width: widths[index] - 8,
              font: index === cells.length - 1 && boldLast ? bold : regular,
              fontSize: 8,
              lineGap: 1.4,
            }),
          );
          const rowHeight = Math.max(minHeight, Math.max(...cellHeights) + 12);
          ensureSpace(rowHeight + 2);
          if (fill)
            doc.rect(LEFT, y - 4, CONTENT_WIDTH, rowHeight).fill(COLORS.paper);
          doc
            .strokeColor(COLORS.border)
            .lineWidth(0.45)
            .moveTo(LEFT, y + rowHeight - 4)
            .lineTo(LEFT + CONTENT_WIDTH, y + rowHeight - 4)
            .stroke();
          let x = LEFT + 10;
          cells.forEach((cell, index) => {
            const align =
              index === cells.length - 1 || index === 2 ? "right" : "left";
            doc
              .fillColor(COLORS.ink)
              .font(index === cells.length - 1 && boldLast ? bold : regular)
              .fontSize(8)
              .text(String(cell ?? ""), x, y + 2, {
                width: widths[index] - 8,
                align,
                lineGap: 1.4,
              });
            x += widths[index];
          });
          y += rowHeight;
        };

        const drawKeyValue = (label, value, { accent = false } = {}) => {
          ensureSpace(22);
          doc
            .fillColor(COLORS.muted)
            .font(regular)
            .fontSize(8.2)
            .text(label, LEFT, y, { width: 315 });
          doc
            .fillColor(accent ? COLORS.blue : COLORS.ink)
            .font(bold)
            .fontSize(accent ? 14 : 9)
            .text(value, PAGE_WIDTH - LEFT - 180, y - (accent ? 3 : 0), {
              width: 180,
              align: "right",
            });
          y += accent ? 25 : 17;
        };

        const startDocumentPage = () => {
          drawHeader();
          doc
            .fillColor(COLORS.blue)
            .font(bold)
            .fontSize(8)
            .text("PROJECT PROPOSAL", LEFT, y, { characterSpacing: 1.4 });
          y += 18;
          const title = data.projectTitle || "Professional Services Proposal";
          const titleHeight = Math.max(
            50,
            doc.heightOfString(title, {
              width: 330,
              font: bold,
              fontSize: 23,
              lineGap: 1,
            }),
          );
          ensureSpace(titleHeight + 38);
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(23)
            .text(title, LEFT, y, { width: 330, lineGap: 1 });
          doc
            .roundedRect(PAGE_WIDTH - LEFT - 145, y + 2, 145, 61, 8)
            .fill(COLORS.paper);
          doc
            .fillColor(COLORS.muted)
            .font(regular)
            .fontSize(7)
            .text("ISSUED ON", PAGE_WIDTH - LEFT - 133, y + 11, {
              width: 125,
            });
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(9)
            .text(
              formatQuotationDate(data.quotationDate),
              PAGE_WIDTH - LEFT - 133,
              y + 24,
              { width: 125 },
            );
          doc
            .fillColor(COLORS.muted)
            .font(regular)
            .fontSize(7)
            .text("VALID THROUGH", PAGE_WIDTH - LEFT - 133, y + 38, {
              width: 125,
            });
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(8)
            .text(
              formatQuotationDate(data.validUntil),
              PAGE_WIDTH - LEFT - 133,
              y + 49,
              { width: 125 },
            );
          y += titleHeight + 22;

          const cardTop = y;
          const cardGap = 12;
          const cardWidth = (CONTENT_WIDTH - cardGap) / 2;
          const companyLines = [
            `Company: ${company.companyName || "Shaivik Technologies"}`,
            company.address ? `Address: ${company.address}` : "",
            company.phone ? `Mobile: ${company.phone}` : "",
            company.email ? `Email: ${company.email}` : "",
            company.website ? `Website: ${company.website}` : "",
            company.gstin ? `GSTIN: ${company.gstin}` : "",
          ].filter(Boolean);
          const clientLines = [
            `Client / company: ${client.companyName || "Client"}`,
            client.contactPerson ? `Contact: ${client.contactPerson}` : "",
            client.phone ? `Mobile: ${client.phone}` : "",
            client.email ? `Email: ${client.email}` : "",
            client.billingAddress ? `Address: ${client.billingAddress}` : "",
            client.gstin ? `GSTIN: ${client.gstin}` : "",
          ].filter(Boolean);
          const companyCardLayout = measureCard(cardWidth, companyLines);
          const clientCardLayout = measureCard(cardWidth, clientLines);
          const cardHeight = Math.max(
            companyCardLayout.height,
            clientCardLayout.height,
          );
          drawCard(LEFT, cardTop, cardWidth, "Prepared by", companyLines, {
            ...companyCardLayout,
            height: cardHeight,
          });
          drawCard(
            LEFT + cardWidth + cardGap,
            cardTop,
            cardWidth,
            "Prepared for",
            clientLines,
            { ...clientCardLayout, height: cardHeight },
          );
          y = cardTop + cardHeight + 20;
        };

        startDocumentPage();

        sectionTitle("Project Overview");
        paragraph(
          data.projectDescription ||
            scope.overview ||
            "This proposal outlines the recommended scope, delivery approach, and commercial terms for the project.",
          { gap: 2 },
        );

        sectionTitle("Scope of Work");
        paragraph(
          scope.scopeOfWork ||
            "The work will be completed in collaboration with the client and within the agreed delivery timeline.",
          { gap: 2 },
        );
        if (scope.websitePages?.length) {
          ensureSpace(64);
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(8.5)
            .text("Website pages", LEFT, y);
          y += 13;
          bulletList(scope.websitePages);
        }
        if (scope.includedFeatures?.length) {
          ensureSpace(64);
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(8.5)
            .text("Included features", LEFT, y);
          y += 13;
          bulletList(scope.includedFeatures);
        }
        if (scope.technologyStack?.length) {
          ensureSpace(24);
          doc
            .fillColor(COLORS.ink)
            .font(bold)
            .fontSize(8.5)
            .text("Technology stack", LEFT, y);
          y += 14;
          paragraph(scope.technologyStack.join("  |  "), { size: 8.4 });
        }

        addPage();
        sectionTitle("Commercial Summary");
        const colWidths = [247, 55, 95, 94];
        drawTableHeader(
          ["Service / Description", "Qty", "Unit price", "Amount"],
          colWidths,
        );
        (data.items || []).forEach((item, index) => {
          if (y + 40 > CONTENT_BOTTOM) {
            addPage();
            sectionTitle("Commercial Summary (continued)");
            drawTableHeader(
              ["Service / Description", "Qty", "Unit price", "Amount"],
              colWidths,
            );
          }
          const description = [item.serviceName, item.description]
            .filter(Boolean)
            .join("\n");
          drawTableRow(
            [
              description,
              formatQuantity(item.quantity),
              this.formatAmount(item.unitPrice, currency),
              this.formatAmount(item.amount, currency),
            ],
            colWidths,
            { minHeight: 32, fill: index % 2 === 1 },
          );
        });
        y += 4;
        drawKeyValue("Subtotal", this.formatAmount(data.subtotal, currency));
        const discountLabel = [
          "Discount",
          data.discountLabel ? `- ${data.discountLabel}` : "",
          data.discountType === "PERCENTAGE"
            ? `(${formatPercentage(data.discountValue)}%)`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
        const discountAmount =
          Number(data.discountAmount || 0) > 0
            ? `- ${this.formatAmount(data.discountAmount, currency)}`
            : this.formatAmount(data.discountAmount, currency);
        drawKeyValue(discountLabel, discountAmount);
        drawKeyValue(
          `GST (${formatPercentage(data.taxRate)}%)`,
          this.formatAmount(data.taxAmount, currency),
        );
        ensureSpace(60);
        doc.roundedRect(LEFT, y, CONTENT_WIDTH, 48, 8).fill(COLORS.blue);
        doc
          .fillColor(COLORS.white)
          .font(regular)
          .fontSize(8)
          .text("TOTAL PAYABLE (INCLUDING GST)", LEFT + 14, y + 10, {
            width: 270,
            characterSpacing: 0.5,
          });
        doc
          .fillColor(COLORS.white)
          .font(bold)
          .fontSize(18)
          .text(
            this.formatAmount(data.totalAmount, currency),
            LEFT + 280,
            y + 12,
            { width: CONTENT_WIDTH - 294, align: "right" },
          );
        y += 64;

        sectionTitle("Payment Milestones");
        if (
          currency === "INR" &&
          data.milestones?.[0]?.paymentType === "PERCENTAGE"
        ) {
          paragraph(
            "Percentage payments are rounded up to the next ₹500. The final milestone is the remaining balance, so all payments equal the total payable.",
            { size: 7.6, gap: 5 },
          );
        }
        const milestoneWidths = [260, 125, 96];
        drawTableHeader(
          ["Milestone", "Share / balance", "Amount"],
          milestoneWidths,
        );
        (data.milestones || []).forEach((milestone, index) => {
          const isFinalPercentage =
            milestone.paymentType === "PERCENTAGE" &&
            index === data.milestones.length - 1;
          const share =
            milestone.paymentType === "PERCENTAGE"
              ? isFinalPercentage
                ? `Balance (${formatPercentage(milestone.percentage)}% target)`
                : currency === "INR"
                  ? `${formatPercentage(milestone.percentage)}% target`
                  : `${formatPercentage(milestone.percentage)}%`
              : "Fixed";
          drawTableRow(
            [
              milestone.label,
              share,
              this.formatAmount(milestone.amount, currency),
            ],
            milestoneWidths,
            { fill: index % 2 === 1 },
          );
        });

        // Commercial content may flow to more than one page; project terms begin on a fresh page.
        addPage();
        doc
          .fillColor(COLORS.blue)
          .font(bold)
          .fontSize(8)
          .text("DELIVERY & TERMS", LEFT, y, { characterSpacing: 1.4 });
        y += 18;
        doc
          .fillColor(COLORS.ink)
          .font(bold)
          .fontSize(21)
          .text("Project Terms", LEFT, y);
        y += 34;

        sectionTitle("Timeline and Deliverables");
        paragraph(
          scope.developmentTimeline ||
            data.deliveryTimeline ||
            "The detailed schedule will be agreed after project confirmation.",
        );
        paragraph(
          scope.deliverables ||
            "Final source files and agreed project deliverables will be handed over after approval and settlement of the final milestone.",
        );

        const terms = [
          ["Client responsibilities", scope.clientResponsibilities],
          ["Exclusions", scope.exclusions],
          ["Support and maintenance", scope.supportAndMaintenance],
          ["Terms and conditions", scope.termsAndConditions],
        ];
        for (const [heading, text] of terms) {
          if (!text) continue;
          sectionTitle(heading);
          paragraph(text);
        }

        sectionTitle("Quotation Validity");
        paragraph(
          `This quotation is valid through ${data.validUntil ? formatQuotationDate(data.validUntil) : "the date shown on page 1"}. Work begins after written project confirmation and the first payment milestone.`,
        );
        {
          const contentY = y;
          drawHeader();
          y = contentY;
        }

        ensureSpace(170);
        sectionTitle("Authorization and Acceptance");
        paragraph(
          "Please sign below to confirm acceptance of the project scope, pricing, milestones, and terms described in this proposal.",
        );
        ensureSpace(160);
        const signatureY = y + 9;
        doc
          .roundedRect(LEFT, signatureY, CONTENT_WIDTH, 128, 8)
          .fillAndStroke(COLORS.paper, COLORS.border);
        const signatureGroupWidth = CONTENT_WIDTH * 0.82;
        const signatureGap = 24;
        const signatureColumnWidth = (signatureGroupWidth - signatureGap) / 2;
        const signatureStartX =
          LEFT + (CONTENT_WIDTH - signatureGroupWidth) / 2;
        const companyX = signatureStartX + 14;
        const companyLineEnd = signatureStartX + signatureColumnWidth;
        const clientX = companyLineEnd + signatureGap;
        const clientLineEnd = signatureStartX + signatureGroupWidth - 14;
        if (fs.existsSync(this.signaturePath)) {
          doc.image(this.signaturePath, companyX, signatureY + 10, {
            fit: [signatureColumnWidth - 28, 38],
          });
        }
        doc
          .strokeColor(COLORS.border)
          .lineWidth(0.8)
          .moveTo(companyX, signatureY + 69)
          .lineTo(companyLineEnd, signatureY + 69)
          .stroke();
        doc
          .fillColor(COLORS.ink)
          .font(bold)
          .fontSize(8)
          .text(
            company.authorizedSignatory ||
              company.companyName ||
              "Shaivik Technologies",
            companyX,
            signatureY + 75,
            { width: signatureColumnWidth - 28 },
          );
        doc
          .fillColor(COLORS.muted)
          .font(regular)
          .fontSize(7)
          .text("Authorized signatory", companyX, signatureY + 91, {
            width: signatureColumnWidth - 28,
          });
        doc
          .strokeColor(COLORS.border)
          .lineWidth(0.8)
          .moveTo(clientX, signatureY + 69)
          .lineTo(clientLineEnd, signatureY + 69)
          .stroke();
        doc
          .fillColor(COLORS.muted)
          .font(regular)
          .fontSize(6.5)
          .text("Client / company", clientX, signatureY + 74, {
            width: signatureColumnWidth - 14,
          });
        const clientCompanyName = client.companyName || "Client representative";
        const clientNameWidth = signatureColumnWidth - 14;
        doc.font(bold).fontSize(8);
        const clientNameTextWidth = doc.widthOfString(clientCompanyName);
        const clientNameFontSize =
          clientNameTextWidth > clientNameWidth
            ? Math.max(5, (8 * clientNameWidth) / clientNameTextWidth)
            : 8;
        doc
          .fillColor(COLORS.ink)
          .font(bold)
          .fontSize(clientNameFontSize)
          .text(clientCompanyName, clientX, signatureY + 85, {
            width: clientNameWidth,
            lineBreak: false,
          });
        doc
          .fillColor(COLORS.muted)
          .font(regular)
          .fontSize(7)
          .text("Acceptance / date", clientX, signatureY + 103, {
            width: clientNameWidth,
          });
        y = signatureY + 141;
        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }
}
