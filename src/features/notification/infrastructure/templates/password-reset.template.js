export const passwordResetTemplate = ({
  resetUrl,
  userName = "there",
  platformName = "Shaivik AI",
  expiresMinutes = 60,
}) => {
  const subject = `${platformName}: reset your password`;
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#f4f7fb;padding:32px;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:16px;padding:32px"><h2>${platformName}</h2><h3>Reset your password</h3><p>Hello ${userName},</p><p>We received a request to reset your ${platformName} password. This link expires in ${expiresMinutes} minutes.</p><p><a href="${resetUrl}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none">Reset password</a></p><p style="color:#64748b;font-size:13px">If you did not request this, you can safely ignore this email.</p></div></body></html>`;
  return { subject, html };
};
