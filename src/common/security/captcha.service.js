import crypto from "node:crypto";

export class CaptchaService {
  constructor() {
    this.store = new Map();
    // Periodic cleanup of expired tokens every 3 minutes
    this.cleanupTimer = setInterval(() => this.cleanupExpired(), 3 * 60 * 1000);
    if (this.cleanupTimer.unref) {
      this.cleanupTimer.unref();
    }
  }

  cleanupExpired() {
    const now = Date.now();
    for (const [token, data] of this.store.entries()) {
      if (now > data.expiresAt) {
        this.store.delete(token);
      }
    }
  }

  generateCode(length = 5) {
    // Exclude ambiguous characters: 0, O, 1, I, l
    const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let code = "";
    const randomBytes = crypto.randomBytes(length);
    for (let i = 0; i < length; i++) {
      code += chars[randomBytes[i] % chars.length];
    }
    return code;
  }

  createSvg(code) {
    const width = 150;
    const height = 50;
    const bgColors = ["#f8fafc", "#f1f5f9", "#e2e8f0"];
    const bgColor = bgColors[Math.floor(Math.random() * bgColors.length)];

    // Noise lines
    let noiseLines = "";
    for (let i = 0; i < 4; i++) {
      const x1 = Math.floor(Math.random() * width);
      const y1 = Math.floor(Math.random() * height);
      const x2 = Math.floor(Math.random() * width);
      const y2 = Math.floor(Math.random() * height);
      const color = `#${Math.floor(Math.random() * 16777215)
        .toString(16)
        .padStart(6, "0")}`;
      noiseLines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="1.5" opacity="0.6" />`;
    }

    // Noise dots
    let noiseDots = "";
    for (let i = 0; i < 25; i++) {
      const cx = Math.floor(Math.random() * width);
      const cy = Math.floor(Math.random() * height);
      const r = (Math.random() * 1.5 + 0.5).toFixed(1);
      noiseDots += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#64748b" opacity="0.5" />`;
    }

    // Render characters with random rotation & offset
    let textElements = "";
    const charWidth = width / (code.length + 1);
    const colors = [
      "#1e293b",
      "#0f172a",
      "#334155",
      "#475569",
      "#1e1b4b",
      "#0284c7",
    ];

    for (let i = 0; i < code.length; i++) {
      const char = code[i];
      const x = Math.floor((i + 0.8) * charWidth);
      const y = Math.floor(33 + (Math.random() * 6 - 3));
      const rotate = Math.floor(Math.random() * 26 - 13);
      const fill = colors[Math.floor(Math.random() * colors.length)];
      textElements += `<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="24" font-weight="bold" fill="${fill}" transform="rotate(${rotate}, ${x}, ${y})">${char}</text>`;
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background-color: ${bgColor}; border-radius: 8px; user-select: none;">${noiseLines}${noiseDots}${textElements}</svg>`;
  }

  createDragSvg(targetPosition) {
    const trackX = 18;
    const trackWidth = 264;
    const targetX = trackX + Math.round((targetPosition / 100) * (trackWidth - 24));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="84" viewBox="0 0 300 84"><defs><linearGradient id="bg" x2="1"><stop stop-color="#eef2ff"/><stop offset="1" stop-color="#e0f2fe"/></linearGradient></defs><rect width="300" height="84" rx="12" fill="url(#bg)"/><text x="18" y="25" font-family="Arial,sans-serif" font-size="12" fill="#334155">Drag the slider piece into the outlined target</text><rect x="${trackX}" y="42" width="${trackWidth}" height="24" rx="7" fill="#cbd5e1"/><rect x="${targetX}" y="42" width="24" height="24" rx="6" fill="#fff" stroke="#2563eb" stroke-width="2" stroke-dasharray="4 3"/></svg>`;
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
  }

  generateCaptcha(challengeType = "TEXT") {
    const normalizedType = ["TEXT", "CALCULATION", "IMAGE_DRAG"].includes(
      String(challengeType).toUpperCase(),
    )
      ? String(challengeType).toUpperCase()
      : "TEXT";
    let answer;
    let captchaImage = null;
    let captchaPrompt = null;
    let dragStartPosition = null;
    let svg = null;

    if (normalizedType === "CALCULATION") {
      const first = crypto.randomInt(1, 10);
      const second = crypto.randomInt(1, 10);
      const useAddition = crypto.randomInt(0, 2) === 0;
      const left = useAddition ? first : Math.max(first, second);
      const right = useAddition ? second : Math.min(first, second);
      const operator = useAddition ? "+" : "−";
      answer = String(useAddition ? left + right : left - right);
      captchaPrompt = `What is ${left} ${operator} ${right}?`;
    } else if (normalizedType === "IMAGE_DRAG") {
      const targetPosition = crypto.randomInt(20, 81);
      dragStartPosition = 0;
      answer = String(targetPosition);
      captchaImage = this.createDragSvg(targetPosition);
    } else {
      answer = this.generateCode(5);
      svg = this.createSvg(answer);
      captchaImage = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
    }

    const token = crypto.randomUUID();
    const hash = crypto
      .createHash("sha256")
      .update(answer.toLowerCase())
      .digest("hex");
    const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes expiration

    this.store.set(token, { hash, expiresAt, type: normalizedType });

    return {
      captchaToken: token,
      captchaImage,
      svg,
      captchaType: normalizedType,
      captchaPrompt,
      dragStartPosition,
    };
  }

  verifyCaptcha(token, inputCode) {
    if (!token || !inputCode || typeof inputCode !== "string") {
      return false;
    }

    const data = this.store.get(token);

    // SINGLE USE: Delete immediately upon lookup to prevent replay attacks
    this.store.delete(token);

    if (!data) {
      return false;
    }

    if (Date.now() > data.expiresAt) {
      return false;
    }

    const inputHash = crypto
      .createHash("sha256")
      .update(inputCode.trim().toLowerCase())
      .digest("hex");

    try {
      const bufA = Buffer.from(inputHash, "hex");
      const bufB = Buffer.from(data.hash, "hex");
      if (bufA.length !== bufB.length) {
        return false;
      }
      return crypto.timingSafeEqual(bufA, bufB);
    } catch {
      return false;
    }
  }

  destroy() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
  }
}

export const captchaService = new CaptchaService();
