const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const isSafeHttpUrl = (value) => {
  if (!value) return false;
  try {
    const parsed = new URL(String(value));
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const isSafeHexColor = (value) =>
  typeof value === "string" && /^#[0-9a-fA-F]{3,6}$/.test(value.trim());

const toTitleCase = (value) =>
  String(value || "Member")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

export const organizationInvitationTemplate = ({
  organizationName,
  inviterName,
  invitedEmail = "",
  invitationUrl,
  declineUrl = null,
  role = "MEMBER",
  platformName = "Shaivik Technologies",
  platformDescription = "Workspace invitation",
  platformLogo = null,
  platformPrimaryColor = "#3ea6ea",
}) => {
  const safeOrgName = String(organizationName || "Workspace").trim();
  const safePlatformName = String(platformName || "Shaivik Technologies").trim();
  const safePlatformSubtitle = String(
    platformDescription && platformDescription !== "Admin platform"
      ? platformDescription
      : "Workspace invitation",
  ).trim();
  const safeInviterName = String(inviterName || safePlatformName).trim();
  const safeInvitedEmail = String(invitedEmail || "").trim();
  const accentColor = isSafeHexColor(platformPrimaryColor)
    ? platformPrimaryColor.trim()
    : "#3ea6ea";
  const hasLogo = isSafeHttpUrl(platformLogo);
  const safeHref = isSafeHttpUrl(invitationUrl) ? escapeHtml(invitationUrl) : "#";
  const safeDeclineHref = isSafeHttpUrl(declineUrl) ? escapeHtml(declineUrl) : null;

  const subject = `You're invited to join ${safeOrgName}`;
  const initials =
    safePlatformName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join("") || "ST";
  const orgInitial = safeOrgName.charAt(0).toUpperCase() || "O";
  const rawRoleUpper = String(role || "MEMBER").replace(/_/g, " ").toUpperCase();
  const roleUpper = rawRoleUpper === "OWNER" ? "ADMIN" : rawRoleUpper;
  const roleTitle = toTitleCase(roleUpper);
  const article = /^[AEIOU]/i.test(roleTitle) ? "an" : "a";

  const fontStack =
    "'Montserrat',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  const escapedPlatformName = escapeHtml(safePlatformName);
  const escapedPlatformSubtitle = escapeHtml(safePlatformSubtitle);
  const escapedOrgName = escapeHtml(safeOrgName);
  const escapedInviterName = escapeHtml(safeInviterName);
  const escapedInvitedEmail = escapeHtml(safeInvitedEmail);
  const escapedRoleUpper = escapeHtml(roleUpper);
  const escapedRoleTitle = escapeHtml(roleTitle);

  const logoBlock = hasLogo
    ? `<img src="${escapeHtml(platformLogo)}" alt="${escapedPlatformName}" height="40" style="display:block;height:40px;max-height:40px;max-width:160px;width:auto;object-fit:contain;border-radius:8px;" />`
    : `<div style="width:42px;height:42px;line-height:42px;text-align:center;border-radius:10px;background:#e0f2fe;color:#0369a1;font-family:${fontStack};font-size:17px;font-weight:700;">${escapeHtml(initials)}</div>`;

  const emailDetailRow = safeInvitedEmail
    ? `
                  <tr>
                    <td
                      width="40%"
                      style="
                        padding:13px 0;
                        border-bottom:1px solid #e5eaf1;
                        font-family:${fontStack};
                        font-size:14px;
                        color:#64748b;
                      "
                    >
                      Invited email
                    </td>
                    <td
                      style="
                        padding:13px 0;
                        border-bottom:1px solid #e5eaf1;
                        font-family:${fontStack};
                        font-size:14px;
                        font-weight:500;
                        color:#0f172a;
                        word-break:break-word;
                      "
                    >
                      ${escapedInvitedEmail}
                    </td>
                  </tr>`
    : "";

  const declineBlock = safeDeclineHref
    ? `
              <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="margin-top:16px;"
              >
                <tr>
                  <td align="center">
                    <a
                      href="${safeDeclineHref}"
                      style="
                        font-family:${fontStack};
                        font-size:14px;
                        font-weight:600;
                        color:#2563eb;
                        text-decoration:underline;
                      "
                    >
                      Decline invitation
                    </a>
                  </td>
                </tr>
              </table>`
    : "";

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta
    name="viewport"
    content="width=device-width, initial-scale=1.0"
  />
  <title>${escapeHtml(subject)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700&display=swap');
    body, table, td, div, p, a, h1 {
      font-family: ${fontStack};
    }
  </style>
</head>

<body
  style="
    margin:0;
    padding:0;
    background:#f4f8fc;
    font-family:${fontStack};
    color:#0f172a;
  "
>
  <table
    width="100%"
    cellpadding="0"
    cellspacing="0"
    border="0"
    style="background:#f4f8fc;padding:36px 16px;font-family:${fontStack};"
  >
    <tr>
      <td align="center">

        <table
          width="100%"
          cellpadding="0"
          cellspacing="0"
          border="0"
          style="
            max-width:600px;
            background:#ffffff;
            border:1px solid #e2e8f0;
            border-radius:16px;
            overflow:hidden;
            box-shadow:0 4px 20px rgba(15,23,42,0.04);
            font-family:${fontStack};
          "
        >

          <!-- Header -->

          <tr>
            <td style="padding:26px 32px 22px;font-family:${fontStack};">
              <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
              >
                <tr>
                  <td valign="middle">
                    <div
                      style="
                        font-family:${fontStack};
                        font-size:19px;
                        font-weight:700;
                        color:#0f172a;
                        letter-spacing:-0.3px;
                        line-height:1.25;
                      "
                    >
                      ${escapedPlatformName}
                    </div>
                    <div
                      style="
                        margin-top:3px;
                        font-family:${fontStack};
                        font-size:13px;
                        color:#64748b;
                      "
                    >
                      ${escapedPlatformSubtitle}
                    </div>
                  </td>

                  <td align="right" valign="middle" width="160">
                    ${logoBlock}
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Header divider -->

          <tr>
            <td style="padding:0 32px;">
              <div style="height:1px;background:#e5eaf1;"></div>
            </td>
          </tr>

          <!-- Main content -->

          <tr>
            <td style="padding:26px 32px 28px;font-family:${fontStack};">

              <!-- Badge -->

              <div
                style="
                  display:inline-block;
                  padding:6px 14px;
                  border-radius:999px;
                  background:#e0f2fe;
                  color:#0369a1;
                  font-family:${fontStack};
                  font-size:11px;
                  font-weight:700;
                  letter-spacing:0.4px;
                  text-transform:uppercase;
                "
              >
                Organization Invitation
              </div>

              <h1
                style="
                  margin:18px 0 8px;
                  font-family:${fontStack};
                  font-size:26px;
                  line-height:1.25;
                  font-weight:700;
                  letter-spacing:-0.5px;
                  color:#0f172a;
                "
              >
                You&rsquo;ve been invited to join ${escapedOrgName}
              </h1>

              <p
                style="
                  margin:0;
                  font-family:${fontStack};
                  font-size:15px;
                  line-height:1.55;
                  color:#475569;
                "
              >
                ${escapedInviterName} invited you to collaborate as ${article} ${escapedRoleTitle}.
              </p>

              <!-- Organization card -->

              <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="
                  margin-top:22px;
                  background:#f0f9ff;
                  border-radius:12px;
                "
              >
                <tr>
                  <td style="padding:16px 20px;">
                    <table
                      width="100%"
                      cellpadding="0"
                      cellspacing="0"
                      border="0"
                    >
                      <tr>
                        <td width="46" valign="middle">
                          <div
                            style="
                              width:44px;
                              height:44px;
                              line-height:44px;
                              text-align:center;
                              border-radius:10px;
                              background:${accentColor};
                              color:#ffffff;
                              font-family:${fontStack};
                              font-size:18px;
                              font-weight:700;
                            "
                          >
                            ${escapeHtml(orgInitial)}
                          </div>
                        </td>

                        <td valign="middle" style="padding-left:14px;">
                          <div
                            style="
                              font-family:${fontStack};
                              font-size:16px;
                              font-weight:700;
                              color:#0f172a;
                              line-height:1.25;
                            "
                          >
                            ${escapedOrgName}
                          </div>
                          <div
                            style="
                              margin-top:2px;
                              font-family:${fontStack};
                              font-size:13px;
                              color:#64748b;
                            "
                          >
                            Organization workspace
                          </div>
                        </td>

                        <td align="right" valign="middle">
                          <div
                            style="
                              display:inline-block;
                              padding:6px 12px;
                              border-radius:999px;
                              background:#dbeafe;
                              color:#0369a1;
                              font-family:${fontStack};
                              font-size:11px;
                              font-weight:700;
                              letter-spacing:0.3px;
                              text-transform:uppercase;
                            "
                          >
                            ${escapedRoleUpper}
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- Invitation details -->

              <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="margin-top:10px;"
              >
                ${emailDetailRow}
                <tr>
                  <td
                    width="40%"
                    style="
                      padding:13px 0;
                      border-bottom:1px solid #e5eaf1;
                      font-family:${fontStack};
                      font-size:14px;
                      color:#64748b;
                    "
                  >
                    Access level
                  </td>
                  <td
                    style="
                      padding:13px 0;
                      border-bottom:1px solid #e5eaf1;
                      font-family:${fontStack};
                      font-size:14px;
                      font-weight:500;
                      color:#0f172a;
                    "
                  >
                    ${escapedRoleTitle}
                  </td>
                </tr>
              </table>

              <!-- Full-width CTA -->

              <table
                width="100%"
                cellpadding="0"
                cellspacing="0"
                border="0"
                style="margin-top:24px;"
              >
                <tr>
                  <td align="center">
                    <a
                      href="${safeHref}"
                      style="
                        display:block;
                        width:100%;
                        box-sizing:border-box;
                        padding:14px 24px;
                        background:${accentColor};
                        color:#ffffff;
                        font-family:${fontStack};
                        text-align:center;
                        text-decoration:none;
                        border-radius:10px;
                        font-size:15px;
                        font-weight:600;
                      "
                    >
                      Accept invitation
                    </a>
                  </td>
                </tr>
              </table>

              ${declineBlock}

              <!-- Expiration -->

              <p
                style="
                  margin:16px 0 0;
                  text-align:center;
                  font-family:${fontStack};
                  font-size:13px;
                  line-height:1.5;
                  color:#475569;
                "
              >
                This invitation expires in 7 days.
              </p>

            </td>
          </tr>

          <!-- Footer divider -->

          <tr>
            <td style="padding:0 32px;">
              <div style="height:1px;background:#e5eaf1;"></div>
            </td>
          </tr>

          <!-- Footer -->

          <tr>
            <td
              style="
                padding:22px 32px 28px;
                text-align:center;
                font-family:${fontStack};
              "
            >
              <p
                style="
                  margin:0;
                  font-family:${fontStack};
                  font-size:13px;
                  line-height:1.6;
                  color:#64748b;
                "
              >
                If you weren&rsquo;t expecting this invitation, you can safely ignore this email.
              </p>

              <p
                style="
                  margin:14px 0 0;
                  font-family:${fontStack};
                  font-size:13px;
                  color:#64748b;
                "
              >
                © ${new Date().getFullYear()} ${escapedPlatformName}
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>
`;

  return {
    subject,
    html,
  };
};
