import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { getOptimizedPdfImage } from "../../../common/utils/pdf-image-assets.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class PdfInvoiceGenerator {
  constructor() {
    this.logoPath = path.join(__dirname, "../../../assets/shaivik-logo-light.png");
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

  formatAmount(val) {
    const num = Number(val || 0);
    return num.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  drawCheckmark(doc, x, y, size = 8, color = "#10B981") {
    doc.save();
    doc
      .strokeColor(color)
      .lineWidth(size * 0.2)
      .lineCap("round")
      .lineJoin("round");

    doc
      .moveTo(x, y + size * 0.4)
      .lineTo(x + size * 0.35, y + size * 0.75)
      .lineTo(x + size * 0.85, y + size * 0.15)
      .stroke();

    doc.restore();
  }

  generateInvoicePdfBuffer(data) {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: "A4", margin: 36 });
        const buffers = [];

        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", (err) => reject(err));

        if (
          fs.existsSync(this.regularFontPath) &&
          fs.existsSync(this.boldFontPath)
        ) {
          doc.registerFont("NotoSans", this.regularFontPath);
          doc.registerFont("NotoSans-Bold", this.boldFontPath);
        }

        const fontRegular = fs.existsSync(this.regularFontPath)
          ? "NotoSans"
          : "Helvetica";
        const fontBold = fs.existsSync(this.boldFontPath)
          ? "NotoSans-Bold"
          : "Helvetica-Bold";

        const primaryColor = "#0F172A";
        const secondaryColor = "#475569";
        const brandBlue = "#2563EB";
        const lightBg = "#F8FAFC";
        const totalBoxBg = "#EFF6FF";
        const periodBoxBg = "#F0F9FF";
        const borderColor = "#E2E8F0";

        if (fs.existsSync(this.watermarkLogoPath)) {
          const watermarkSize = 523;
          doc.save().opacity(0.035);
          doc.image(
            this.watermarkLogoPath,
            (595.28 - watermarkSize) / 2,
            (841.89 - watermarkSize) / 2,
            { fit: [watermarkSize, watermarkSize] },
          );
          doc.restore();
        }

        // --- 1. HEADER (LOGO LEFT, INVOICE RIGHT) ---
        if (fs.existsSync(this.logoPath)) {
          // Authoritative Shaivik Technologies logo (1024x526 aspect ratio)
          doc.image(this.logoPath, 36, 36, { width: 160 });
        } else {
          doc
            .fillColor(brandBlue)
            .fontSize(18)
            .font(fontBold)
            .text("SHAIVIK TECHNOLOGIES", 36, 40);
        }

        // Invoice Title & Number on Top Right
        doc
          .fillColor(primaryColor)
          .fontSize(24)
          .font(fontBold)
          .text("INVOICE", 380, 36, { align: "right" });

        doc
          .fillColor(secondaryColor)
          .fontSize(10)
          .font(fontRegular)
          .text(`#${data.invoiceNumber || "INV-0001"}`, 380, 66, {
            align: "right",
          });

        if (String(data.invoiceStatus || "").trim().toUpperCase() === "PAID") {
          const stampX = 500;
          const stampY = 103;
          doc.save();
          doc
            .translate(stampX, stampY)
            .rotate(-8)
            .roundedRect(-43, -11, 86, 22, 4)
            .fillAndStroke("#ECFDF5", "#15803D");
          doc
            .fillColor("#15803D")
            .font(fontBold)
            .fontSize(10)
            .text("PAID", -39, -6, { width: 78, align: "center" });
          doc.restore();
        }

        // Header Divider Line (below logo & header)
        doc
          .strokeColor(borderColor)
          .lineWidth(1)
          .moveTo(36, 128)
          .lineTo(559, 128)
          .stroke();

        // --- 2. COMPANY DETAILS (LEFT) & INVOICE METADATA (RIGHT) ---
        let currentY = 142;

        // Company Details (Left Column - BELOW Header Divider)
        doc
          .fillColor(primaryColor)
          .fontSize(11)
          .font(fontBold)
          .text("Shaivik Technologies", 36, currentY);

        doc
          .fillColor(secondaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("Plot 192 BDL, Hyderabad,", 36, currentY + 16)
          .text("Telangana, India", 36, currentY + 28)
          .text("shaiviktechnologies@gmail.com", 36, currentY + 40)
          .text("+91 7981742294", 36, currentY + 52);

        // Invoice Metadata (Right Column)
        const metaRightX = 350;
        const metaValueX = 445;
        const metaRows = [
          ["Invoice Date", ": " + (data.invoiceDateStr || "N/A")],
          ["Payment Date", ": " + (data.paymentDateStr || "N/A")],
          ["Payment Method", ": " + (data.paymentMethod || "Razorpay")],
          ["Transaction ID", ": " + (data.transactionId || "N/A")],
          ["Invoice Status", ": " + (data.invoiceStatus || "Paid")],
        ];

        metaRows.forEach(([label, val], idx) => {
          const rowY = currentY + idx * 15;
          doc
            .fillColor(secondaryColor)
            .fontSize(9)
            .font(fontRegular)
            .text(label, metaRightX, rowY);

          if (label === "Invoice Status") {
            doc.fillColor("#16A34A").font(fontBold).text(val, metaValueX, rowY);
          } else {
            doc
              .fillColor(primaryColor)
              .font(fontBold)
              .text(val, metaValueX, rowY);
          }
        });

        // --- 3. BILL TO CARD (LEFT COLUMN BELOW COMPANY DETAILS) ---
        currentY = 230;
        doc
          .roundedRect(36, currentY, 240, 72, 8)
          .fill(lightBg)
          .strokeColor(borderColor)
          .stroke();

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontBold)
          .text("Bill To", 48, currentY + 10);

        doc
          .fillColor(primaryColor)
          .fontSize(11)
          .font(fontBold)
          .text(data.customerName || "Valued Customer", 48, currentY + 23);

        doc
          .fillColor(secondaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text(data.customerEmail || "", 48, currentY + 38)
          .text(data.billingAddress || "India", 48, currentY + 52);

        // --- 4. ITEM TABLE ---
        currentY = 320;

        // Table Header Bar
        doc.roundedRect(36, currentY, 523, 24, 6).fill("#F1F5F9");

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontBold)
          .text("#", 46, currentY + 8)
          .text("Description", 75, currentY + 8)
          .text("Billing Period", 220, currentY + 8)
          .text("Qty", 355, currentY + 8)
          .text("Unit Price", 400, currentY + 8, { width: 65, align: "right" })
          .text("Amount", 480, currentY + 8, { width: 75, align: "right" });

        // Table Data Row
        currentY += 32;
        doc
          .fillColor(primaryColor)
          .fontSize(10)
          .font(fontBold)
          .text("1", 46, currentY)
          .text(`${data.planName || "Starter Plan"}`, 75, currentY);

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontRegular)
          .text(
            data.planDescription || "Essential AI capabilities",
            75,
            currentY + 14,
            { width: 135 },
          );

        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text(data.billingPeriodStr || "", 220, currentY)
          .fillColor(secondaryColor)
          .fontSize(8)
          .text(
            `(${data.billingIntervalLabel || "1 Month"})`,
            220,
            currentY + 14,
          );

        // Qty
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("1", 360, currentY);

        // Unit Price
        const unitPriceNum = this.formatAmount(data.unitPriceStr);
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text(`₹${unitPriceNum}`, 400, currentY, {
            width: 65,
            align: "right",
          });

        // Total Amount
        const totalAmountNum = this.formatAmount(data.totalPaidStr);
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontBold)
          .text(`₹${totalAmountNum}`, 480, currentY, {
            width: 75,
            align: "right",
          });

        // Underline Row
        doc
          .strokeColor(borderColor)
          .lineWidth(0.5)
          .moveTo(36, currentY + 34)
          .lineTo(559, currentY + 34)
          .stroke();

        // --- 5. PLAN FEATURES (LEFT) & TOTALS SUMMARY (RIGHT) ---
        currentY += 48;

        // Plan Features Section (Left)
        doc
          .fillColor(primaryColor)
          .fontSize(10)
          .font(fontBold)
          .text("Plan Features Included", 36, currentY);

        const features = data.featuresList || [
          "2 Projects",
          "2 AI Agents",
          "4 Knowledge Bases",
          "3 Team Members",
          "1 WhatsApp Link",
          "5000 AI Credits / month",
        ];

        features.forEach((feat, i) => {
          const featY = currentY + 18 + i * 15;
          this.drawCheckmark(doc, 36, featY + 1, 8, "#10B981");

          doc
            .fillColor(primaryColor)
            .fontSize(9)
            .font(fontRegular)
            .text(feat, 52, featY);
        });

        // Totals Summary Box (Right Column)
        const totalsX = 330;
        const totalValX = 440;
        const totalValWidth = 115;
        const totalStartY = currentY;

        // Subtotal
        doc
          .fillColor(secondaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("Subtotal", totalsX, totalStartY);
        const subtotalNum = this.formatAmount(
          data.subtotalStr || data.totalPaidStr,
        );
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text(`₹${subtotalNum}`, totalValX, totalStartY, {
            width: totalValWidth,
            align: "right",
          });

        // Discount
        doc
          .fillColor(secondaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("Discount", totalsX, totalStartY + 18);
        const discountNum = this.formatAmount(data.discountStr);
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text(`₹${discountNum}`, totalValX, totalStartY + 18, {
            width: totalValWidth,
            align: "right",
          });

        // Tax (0%)
        doc
          .fillColor(secondaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("Tax (0%)", totalsX, totalStartY + 36);
        doc
          .fillColor(primaryColor)
          .fontSize(9)
          .font(fontRegular)
          .text("₹0.00", totalValX, totalStartY + 36, {
            width: totalValWidth,
            align: "right",
          });

        // Shaded Total Paid Box
        const totalPaidBoxY = totalStartY + 56;
        doc
          .roundedRect(totalsX - 10, totalPaidBoxY, 239, 44, 8)
          .fill(totalBoxBg)
          .strokeColor("#BFDBFE")
          .stroke();

        doc
          .fillColor(brandBlue)
          .fontSize(12)
          .font(fontBold)
          .text("Total Paid", totalsX + 4, totalPaidBoxY + 14);

        // Native Text Rupee + Total Paid Amount
        const finalPaidNum = this.formatAmount(data.totalPaidStr);
        doc
          .fillColor(brandBlue)
          .fontSize(16)
          .font(fontBold)
          .text(`₹${finalPaidNum}`, totalsX + 70, totalPaidBoxY + 12, {
            width: 155,
            align: "right",
          });

        // --- 6. SUBSCRIPTION PERIOD BANNER ---
        currentY = 560;
        doc
          .roundedRect(36, currentY, 523, 55, 8)
          .fill(periodBoxBg)
          .strokeColor("#BAE6FD")
          .stroke();

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontBold)
          .text("Subscription Period", 52, currentY + 10);

        doc
          .fillColor(primaryColor)
          .fontSize(11)
          .font(fontBold)
          .text(
            data.subscriptionPeriodStr || "08 Sep 2026 – 08 Oct 2026",
            52,
            currentY + 23,
          );

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontRegular)
          .text(
            `Your ${data.planName || "Starter Plan"} will be active during this period.`,
            52,
            currentY + 38,
          );

        // --- 6.5. AUTHORIZED SIGNATURE ---
        if (fs.existsSync(this.signaturePath)) {
          const signatureX = 36;
          const signatureY = 625;
          const signatureWidth = 180;

          doc.save();

          doc
            .translate(signatureX + signatureWidth / 2, signatureY + 35)
            .rotate(-30)
            .translate(-(signatureX + signatureWidth / 2), -(signatureY + 35))
            .image(this.signaturePath, signatureX, signatureY, {
              width: signatureWidth,
            });

          doc.restore();

          doc
            .fillColor(primaryColor)
            .fontSize(10)
            .font(fontBold)
            .text("Authorized Signature", signatureX + 25, 720);
        }
        // --- 7. FOOTER ---
        const footerY = 760;
        doc
          .strokeColor(borderColor)
          .lineWidth(0.5)
          .moveTo(36, footerY - 15)
          .lineTo(559, footerY - 15)
          .stroke();

        doc
          .fillColor(primaryColor)
          .fontSize(10)
          .font(fontBold)
          .text("Thank you for choosing Shaivik Technologies!", 36, footerY);

        doc
          .fillColor(secondaryColor)
          .fontSize(8)
          .font(fontRegular)
          .text(
            "We appreciate your support and look forward to serving you.",
            36,
            footerY + 14,
          );

        doc
          .fillColor(primaryColor)
          .fontSize(10)
          .font(fontBold)
          .text("Shaivik Technologies", 380, footerY, { align: "right" });

        doc
          .fillColor(brandBlue)
          .fontSize(8)
          .font(fontRegular)
          .text("www.shaiviktechnologies.in", 380, footerY + 14, {
            align: "right",
            link: "https://www.shaiviktechnologies.in",
          });

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  async generateQuotationAdvanceInvoicePdfBuffer(data) {
    const [logoBuffer, watermarkBuffer, signatureBuffer] = await Promise.all([
      getOptimizedPdfImage(this.logoPath, 1000),
      getOptimizedPdfImage(this.watermarkLogoPath, 1254),
      getOptimizedPdfImage(this.signaturePath, 600),
    ]);
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: "A4", margin: 36 });
        doc.info.Subject = "shaivik-advance-invoice-layout-v2";
        const logoImage = logoBuffer ? doc.openImage(logoBuffer) : null;
        const watermarkImage = watermarkBuffer ? doc.openImage(watermarkBuffer) : null;
        const signatureImage = signatureBuffer ? doc.openImage(signatureBuffer) : null;
        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);

        if (fs.existsSync(this.regularFontPath) && fs.existsSync(this.boldFontPath)) {
          doc.registerFont("NotoSans", this.regularFontPath);
          doc.registerFont("NotoSans-Bold", this.boldFontPath);
        }
        const regular = fs.existsSync(this.regularFontPath) ? "NotoSans" : "Helvetica";
        const bold = fs.existsSync(this.boldFontPath) ? "NotoSans-Bold" : "Helvetica-Bold";
        const ink = "#10243A";
        const muted = "#526579";
        const blue = "#1457A6";
        const pale = "#EAF2FB";
        const border = "#D9E2EC";
        const currency = data.currency || "INR";
        const isPaid = String(data.invoiceStatus || "").trim().toUpperCase() === "PAID";
        if (watermarkImage) {
          const watermarkSize = 523;
          doc.save().opacity(0.035);
          doc.image(
            watermarkImage,
            (595.28 - watermarkSize) / 2,
            (841.89 - watermarkSize) / 2,
            { fit: [watermarkSize, watermarkSize] },
          );
          doc.restore();
        }
        const money = (value) => new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(value || 0));
        const company = data.companyDetails || {};
        const client = data.client || {};

        if (logoImage) {
          doc.image(logoImage, 36, 32, { fit: [156, 62] });
        } else {
          doc.fillColor(blue).font(bold).fontSize(15).text("SHAIVIK TECHNOLOGIES", 36, 45);
        }
        doc.fillColor(ink).font(bold).fontSize(21).text("ADVANCE INVOICE", 330, 38, {
          width: 229,
          align: "right",
        });
        doc.fillColor(muted).font(regular).fontSize(9).text(data.invoiceNumber, 330, 66, {
          width: 229,
          align: "right",
        });
        doc.strokeColor(border).lineWidth(0.8).moveTo(36, 108).lineTo(559, 108).stroke();

        const drawInfoCard = (x, title, lines, width) => {
          const innerWidth = width - 24;
          const lineHeights = lines.map((line) => doc.heightOfString(line, {
            width: innerWidth,
            font: regular,
            fontSize: 8,
            lineGap: 1.5,
          }));
          const height = Math.max(74, 38 + lineHeights.reduce((sum, value) => sum + value + 3, 0));
          doc.roundedRect(x, 126, width, height, 8).fillAndStroke("#F5F8FC", border);
          doc.fillColor(blue).font(bold).fontSize(7).text(title, x + 12, 137, {
            width: innerWidth,
            characterSpacing: 0.5,
          });
          let lineY = 152;
          lines.forEach((line, index) => {
            doc.fillColor(index === 0 ? ink : muted)
              .font(index === 0 ? bold : regular)
              .fontSize(index === 0 ? 8.5 : 7.8)
              .text(line, x + 12, lineY, { width: innerWidth, lineGap: 1.5 });
            lineY += lineHeights[index] + 3;
          });
          return height;
        };

        const companyLines = [
          company.companyName || "Shaivik Technologies",
          company.address,
          company.phone ? `Mobile: ${company.phone}` : "",
          company.email ? `Email: ${company.email}` : "",
          company.website ? `Website: ${company.website}` : "",
          company.gstin ? `GSTIN: ${company.gstin}` : "",
        ].filter(Boolean);
        const clientLines = [
          client.companyName || "Client",
          client.contactPerson ? `Contact: ${client.contactPerson}` : "",
          client.phone ? `Mobile: ${client.phone}` : "",
          client.email ? `Email: ${client.email}` : "",
          client.billingAddress ? `Address: ${client.billingAddress}` : "",
          client.gstin ? `GSTIN: ${client.gstin}` : "",
        ].filter(Boolean);
        const cardGap = 12;
        const cardWidth = (523 - cardGap) / 2;
        const cardHeight = Math.max(
          drawInfoCard(36, "FROM", companyLines, cardWidth),
          drawInfoCard(36 + cardWidth + cardGap, "BILL TO", clientLines, cardWidth),
        );

        let y = 126 + cardHeight + 18;
        doc.fillColor(ink).font(bold).fontSize(10).text(data.projectTitle || "Project", 36, y);
        doc.fillColor(muted).font(regular).fontSize(8.5)
          .text(`Accepted quotation: ${data.quotationNumber}`, 36, y + 17)
          .text(`Invoice date: ${data.invoiceDateStr}`, 36, y + 31);
        y += 58;

        const description = [
          `${data.milestoneLabel || "Initial payment"}${data.milestonePercentage ? ` (${data.milestonePercentage}%)` : ""}`,
          `Advance payment for ${data.projectTitle || "the accepted project"}`,
        ].join("\n");
        doc.roundedRect(36, y, 523, 25, 5).fill(pale);
        doc.fillColor(ink).font(bold).fontSize(7.5)
          .text("DESCRIPTION", 48, y + 8, { width: 285 })
          .text("QTY", 345, y + 8, { width: 35, align: "right" })
          .text("AMOUNT", 425, y + 8, { width: 122, align: "right" });
        y += 36;
        const descriptionHeight = doc.heightOfString(description, {
          width: 285,
          font: regular,
          fontSize: 8.5,
          lineGap: 2,
        });
        const rowHeight = Math.max(42, descriptionHeight + 16);
        doc.fillColor(ink).font(regular).fontSize(8.5)
          .text(description, 48, y + 5, { width: 285, lineGap: 2 })
          .text("1", 345, y + 5, { width: 35, align: "right" })
          .text(money(data.amountDue), 425, y + 5, { width: 122, align: "right" });
        doc.strokeColor(border).lineWidth(0.5).moveTo(36, y + rowHeight).lineTo(559, y + rowHeight).stroke();
        y += rowHeight + 18;

        doc.fillColor(muted).font(regular).fontSize(8.5)
          .text("Accepted quotation total", 330, y, { width: 130 })
          .text(money(data.quotationTotal), 460, y, { width: 87, align: "right" });
        y += 20;
        doc.roundedRect(300, y, 259, 52, 8).fill(blue);
        doc.fillColor("#FFFFFF").font(regular).fontSize(8)
          .text(
            isPaid ? "AMOUNT PAID" : "AMOUNT DUE NOW",
            314,
            y + 11,
            { width: 120 },
          );
        doc.fillColor("#FFFFFF").font(bold).fontSize(16)
          .text(money(data.amountDue), 430, y + 12, { width: 115, align: "right" });
        y += 72;

        doc.fillColor(muted).font(regular).fontSize(8)
          .text(`This invoice ${isPaid ? "records" : "requests"} the first payment milestone for accepted quotation ${data.quotationNumber}.`, 36, y, {
            width: 523,
            lineGap: 2,
          });
        doc.strokeColor(border).lineWidth(0.6).moveTo(36, 755).lineTo(559, 755).stroke();
        doc.fillColor(muted).font(regular).fontSize(8)
          .text("Thank you for choosing Shaivik Technologies.", 36, 767);
        if (isPaid) {
          const sealX = 101;
          const sealY = 658;
          doc.save();
          doc.opacity(0.72);
          doc.lineWidth(1.2).circle(sealX, sealY, 22).fillAndStroke("#ECFDF5", "#15803D");
          doc.opacity(0.92);
          doc.lineWidth(0.75).circle(sealX, sealY, 17).stroke("#15803D");
          doc.opacity(1);
          doc.fillColor("#15803D").font(bold).fontSize(8.5)
            .text("PAID", sealX - 18, sealY - 4, {
              width: 36,
              align: "center",
              characterSpacing: 0.8,
            });
          doc.restore();
        }
        if (signatureImage) {
          const signatureX = 24;
          const signatureY = 628;
          const signatureWidth = 120;
          const signatureHeight = 42;
          doc.save();
          doc
            .translate(signatureX + signatureWidth / 2, signatureY + signatureHeight / 2)
            .rotate(-30)
            .translate(
              -(signatureX + signatureWidth / 2),
              -(signatureY + signatureHeight / 2),
            )
            .image(signatureImage, signatureX, signatureY, {
              fit: [signatureWidth, signatureHeight],
            });
          doc.restore();
          doc.fillColor(muted).font(regular).fontSize(7)
            .text("Authorized Signatory", 36, 691, { width: 180 });
        }
        doc.fillColor(ink).font(bold).fontSize(8)
          .text(company.companyName || "Shaivik Technologies", 330, 767, {
            width: 130,
            align: "right",
          });
        if (company.website) {
          doc.fillColor(blue).font(regular).fontSize(7.5)
            .text(company.website, 330, 780, { width: 130, align: "right" });
        }
        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }

  async generateQuotationPaymentReceiptPdfBuffer(data) {
    const [logoBuffer, watermarkBuffer, signatureBuffer] = await Promise.all([
      getOptimizedPdfImage(this.logoPath, 1000),
      getOptimizedPdfImage(this.watermarkLogoPath, 1254),
      getOptimizedPdfImage(this.signaturePath, 600),
    ]);
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: "A4", margin: 36 });
        doc.info.Subject = "shaivik-payment-receipt-layout-v2";
        const logoImage = logoBuffer ? doc.openImage(logoBuffer) : null;
        const watermarkImage = watermarkBuffer ? doc.openImage(watermarkBuffer) : null;
        const signatureImage = signatureBuffer ? doc.openImage(signatureBuffer) : null;
        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);

        if (fs.existsSync(this.regularFontPath) && fs.existsSync(this.boldFontPath)) {
          doc.registerFont("NotoSans", this.regularFontPath);
          doc.registerFont("NotoSans-Bold", this.boldFontPath);
        }
        const regular = fs.existsSync(this.regularFontPath) ? "NotoSans" : "Helvetica";
        const bold = fs.existsSync(this.boldFontPath) ? "NotoSans-Bold" : "Helvetica-Bold";
        const ink = "#10243A";
        const muted = "#526579";
        const blue = "#1457A6";
        const pale = "#EAF2FB";
        const border = "#D9E2EC";
        const currency = data.currency || "INR";
        const company = data.companyDetails || {};
        const client = data.client || {};
        const money = (value) => new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency,
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(Number(value || 0));

        if (watermarkImage) {
          const watermarkSize = 523;
          doc.save().opacity(0.035);
          doc.image(
            watermarkImage,
            (595.28 - watermarkSize) / 2,
            (841.89 - watermarkSize) / 2,
            { fit: [watermarkSize, watermarkSize] },
          );
          doc.restore();
        }

        if (logoImage) {
          doc.image(logoImage, 36, 32, { fit: [156, 62] });
        } else {
          doc.fillColor(blue).font(bold).fontSize(15).text("SHAIVIK TECHNOLOGIES", 36, 45);
        }
        doc.fillColor(ink).font(bold).fontSize(20).text("PAYMENT RECEIPT", 330, 38, {
          width: 229,
          align: "right",
        });
        doc.fillColor(muted).font(regular).fontSize(9).text(data.receiptNumber, 330, 66, {
          width: 229,
          align: "right",
        });
        doc.strokeColor(border).lineWidth(0.8).moveTo(36, 108).lineTo(559, 108).stroke();

        const drawInfoCard = (x, title, lines, width) => {
          const innerWidth = width - 24;
          const lineHeights = lines.map((line, index) => doc.heightOfString(line, {
            width: innerWidth,
            font: index === 0 ? bold : regular,
            fontSize: index === 0 ? 8.5 : 7.8,
            lineGap: 1.5,
          }));
          const height = Math.max(74, 38 + lineHeights.reduce((sum, value) => sum + value + 3, 0));
          doc.roundedRect(x, 126, width, height, 8).fillAndStroke("#F5F8FC", border);
          doc.fillColor(blue).font(bold).fontSize(7).text(title, x + 12, 137, {
            width: innerWidth,
            characterSpacing: 0.5,
          });
          let lineY = 152;
          lines.forEach((line, index) => {
            doc.fillColor(index === 0 ? ink : muted)
              .font(index === 0 ? bold : regular)
              .fontSize(index === 0 ? 8.5 : 7.8)
              .text(line, x + 12, lineY, { width: innerWidth, lineGap: 1.5 });
            lineY += lineHeights[index] + 3;
          });
          return height;
        };

        const companyLines = [
          company.companyName || "Shaivik Technologies",
          company.address,
          company.phone ? `Mobile: ${company.phone}` : "",
          company.email ? `Email: ${company.email}` : "",
          company.website ? `Website: ${company.website}` : "",
        ].filter(Boolean);
        const clientLines = [
          client.companyName || "Client",
          client.contactPerson ? `Contact: ${client.contactPerson}` : "",
          client.phone ? `Mobile: ${client.phone}` : "",
          client.email ? `Email: ${client.email}` : "",
          client.billingAddress ? `Address: ${client.billingAddress}` : "",
        ].filter(Boolean);
        const gap = 12;
        const cardWidth = (523 - gap) / 2;
        const cardsHeight = Math.max(
          drawInfoCard(36, "RECEIVED BY", companyLines, cardWidth),
          drawInfoCard(36 + cardWidth + gap, "RECEIVED FROM", clientLines, cardWidth),
        );

        let y = 126 + cardsHeight + 20;
        doc.fillColor(ink).font(bold).fontSize(11).text(data.projectTitle || "Project payment", 36, y);
        doc.fillColor(muted).font(regular).fontSize(8.5)
          .text(`Quotation: ${data.quotationNumber}`, 36, y + 18)
          .text(`Milestone: ${data.milestoneLabel}`, 36, y + 32);
        y += 61;

        doc.roundedRect(36, y, 523, 25, 5).fill(pale);
        doc.fillColor(ink).font(bold).fontSize(7.5)
          .text("PAYMENT DATE", 48, y + 8, { width: 105 })
          .text("METHOD", 185, y + 8, { width: 105 })
          .text("REFERENCE", 330, y + 8, { width: 205 });
        y += 33;
        doc.fillColor(ink).font(regular).fontSize(8.5)
          .text(data.paymentDateStr || "-", 48, y, { width: 120 })
          .text(data.paymentMethod || "-", 185, y, { width: 130 })
          .text(data.referenceNumber || "-", 330, y, { width: 205 });
        y += 30;
        doc.strokeColor(border).lineWidth(0.5).moveTo(36, y).lineTo(559, y).stroke();
        y += 16;

        const summaryRows = [
          ["Quotation total", money(data.quotationTotal)],
          ["Total received to date", money(data.cumulativePaid)],
          ["Balance remaining", money(data.balanceDue)],
        ];
        summaryRows.forEach(([label, amount]) => {
          doc.fillColor(muted).font(regular).fontSize(9).text(label, 330, y, { width: 140 });
          doc.fillColor(ink).font(bold).fontSize(9).text(amount, 460, y, { width: 87, align: "right" });
          y += 21;
        });
        y += 4;
        doc.roundedRect(300, y, 259, 56, 8).fill(blue);
        doc.fillColor("#FFFFFF").font(regular).fontSize(8)
          .text("PAYMENT RECEIVED", 314, y + 12, { width: 120 });
        doc.fillColor("#FFFFFF").font(bold).fontSize(17)
          .text(money(data.amountPaid), 430, y + 13, { width: 115, align: "right" });

        doc.strokeColor(border).lineWidth(0.6).moveTo(36, 755).lineTo(559, 755).stroke();
        doc.fillColor(muted).font(regular).fontSize(8)
          .text(`Payment received for quotation ${data.quotationNumber}. Thank you for choosing Shaivik Technologies.`, 36, 767, {
            width: 360,
          });
        const sealX = 101;
        const sealY = 658;
        doc.save();
        doc.opacity(0.72);
        doc.lineWidth(1.2).circle(sealX, sealY, 22).fillAndStroke("#ECFDF5", "#15803D");
        doc.opacity(0.92);
        doc.lineWidth(0.75).circle(sealX, sealY, 17).stroke("#15803D");
        doc.opacity(1);
        doc.fillColor("#15803D").font(bold).fontSize(8.5)
          .text("PAID", sealX - 18, sealY - 4, {
            width: 36,
            align: "center",
            characterSpacing: 0.8,
          });
        doc.restore();
        if (signatureImage) {
          const signatureX = 24;
          const signatureY = 628;
          const signatureWidth = 120;
          const signatureHeight = 42;
          doc.save();
          doc
            .translate(signatureX + signatureWidth / 2, signatureY + signatureHeight / 2)
            .rotate(-30)
            .translate(
              -(signatureX + signatureWidth / 2),
              -(signatureY + signatureHeight / 2),
            )
            .image(signatureImage, signatureX, signatureY, {
              fit: [signatureWidth, signatureHeight],
            });
          doc.restore();
        }
        doc.fillColor(muted).font(regular).fontSize(7)
          .text("Authorized Signatory", 36, 691, { width: 180 });

        doc.end();
      } catch (error) {
        reject(error);
      }
    });
  }
}
