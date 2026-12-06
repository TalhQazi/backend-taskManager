/**
 * Canonical Task Manager access links and rich welcome email builders.
 * Update APPLE_STORE_URL when the iOS listing is live.
 */
function resolveWebsiteLoginUrl() {
  const raw = String(process.env.FRONTEND_URL || process.env.CLIENT_URL || "").trim();
  if (!raw) return "https://task.se7eninc.com/login";
  const candidates = raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  const picked =
    candidates.find((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(u)) || candidates[0];
  if (!picked) return "https://task.se7eninc.com/login";
  return /\/login$/i.test(picked) ? picked : `${picked}/login`;
}

const WEBSITE_LOGIN_URL = resolveWebsiteLoginUrl();

const GOOGLE_PLAY_URL =
  process.env.GOOGLE_PLAY_URL ||
  "https://play.google.com/store/apps/details?id=app.rork.employee_mobile_app_50y6sgn";

/** Placeholder until the Apple App Store listing is published. */
const APPLE_STORE_URL =
  process.env.APPLE_STORE_URL ||
  "https://apps.apple.com/app/task-manager-coming-soon";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getAppAccessVariables() {
  return {
    websiteUrl: WEBSITE_LOGIN_URL,
    googlePlayUrl: GOOGLE_PLAY_URL,
    appleStoreUrl: APPLE_STORE_URL,
  };
}

function formatCredentialsSection({ email, username, password, role } = {}) {
  const loginId = String(email || username || "").trim() || "Provided by your administrator";
  const passwordDisplay = String(password || "").trim()
    ? String(password)
    : "You will be prompted to create a password on first login";
  const roleDisplay = String(role || "employee").trim();
  return [
    "",
    "--------------------------------------------------",
    "Your Login Credentials",
    "--------------------------------------------------",
    `Email / Username: ${loginId}`,
    `Password: ${passwordDisplay}`,
    `Role: ${roleDisplay}`,
    "",
  ].join("\n");
}

function formatAppAccessSection({ websiteUrl, googlePlayUrl, appleStoreUrl } = getAppAccessVariables()) {
  const isIosPlaceholder = /coming-soon/i.test(String(appleStoreUrl || ""));
  return [
    "",
    "--------------------------------------------------",
    "Access Task Manager",
    "--------------------------------------------------",
    `Website (login): ${websiteUrl}`,
    `Google Play Store: ${googlePlayUrl}`,
    `Apple App Store: ${appleStoreUrl}${isIosPlaceholder ? " (iOS link coming soon)" : ""}`,
    "",
  ].join("\n");
}

/** Default body text for new-user welcome emails. */
function getUserRegistrationBody() {
  return [
    "Hello {name},",
    "",
    "Welcome to Task Manager! Your workspace account has been created and is ready for you.",
    "",
    "--------------------------------------------------",
    "Your Login Credentials",
    "--------------------------------------------------",
    "Email / Username: {email}",
    "Password: {password}",
    "Role: {role}",
    "",
    "Please keep your login details safe and update your password after your first sign-in.",
    "",
    "--------------------------------------------------",
    "Access Task Manager",
    "--------------------------------------------------",
    "Website (login): {websiteUrl}",
    "Google Play Store: {googlePlayUrl}",
    "Apple App Store: {appleStoreUrl}",
    "",
    "Best regards,",
    "Task Manager System",
  ].join("\n");
}

function getManagerRegistrationBody() {
  return [
    "Hello {name},",
    "",
    "Welcome to Task Manager! Your Manager account has been created so you can oversee projects, tasks, and your team.",
    "",
    "--------------------------------------------------",
    "Your Login Credentials",
    "--------------------------------------------------",
    "Email / Username: {email}",
    "Password: {password}",
    "Role: {role}",
    "",
    "Please keep your login details safe and update your password after your first sign-in.",
    "",
    "--------------------------------------------------",
    "Access Task Manager",
    "--------------------------------------------------",
    "Website (login): {websiteUrl}",
    "Google Play Store: {googlePlayUrl}",
    "Apple App Store: {appleStoreUrl}",
    "",
    "Best regards,",
    "Task Manager System",
  ].join("\n");
}

function formatRoleLabel(role) {
  const raw = String(role || "User").trim();
  return raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Extracts a clean welcome intro paragraph from an admin-edited plain-text body,
 * omitting redundant auto-appended separator blocks so the HTML layout stays crisp.
 */
function extractCustomIntro(rawBody, fallbackIntro) {
  const text = String(rawBody || "").trim();
  if (!text) return fallbackIntro;

  const lines = text.split(/\r?\n/);
  const kept = [];
  let inSeparatorBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^-{5,}$/.test(trimmed)) {
      inSeparatorBlock = true;
      continue;
    }
    if (inSeparatorBlock) {
      if (!trimmed) inSeparatorBlock = false;
      continue;
    }
    if (
      /^(Hello\s+|Best regards,|Task Manager System$|Website \(login\):|Google Play Store:|Apple App Store:|Email\s*\/?\s*Username:|Password:|Role:)/i.test(trimmed) ||
      /^(Access Task Manager|Your Login Credentials)$/i.test(trimmed) ||
      /^(Please keep your login details safe|You can log in on the website or download the mobile app|Use the website or mobile apps below:)/i.test(trimmed)
    ) {
      continue;
    }
    if (trimmed) kept.push(trimmed);
  }

  return kept.length > 0 ? kept.join(" ") : fallbackIntro;
}

/**
 * Builds a responsive, richly styled HTML welcome email featuring the login portal CTA,
 * login credentials card, quick-start steps, and mobile app links.
 */
function buildWelcomeEmailHtml({
  templateKey = "userRegistration",
  name = "Team Member",
  email = "",
  username = "",
  password = "",
  role = "employee",
  websiteUrl = WEBSITE_LOGIN_URL,
  googlePlayUrl = GOOGLE_PLAY_URL,
  appleStoreUrl = APPLE_STORE_URL,
  rawBody = "",
} = {}) {
  const isManager = templateKey === "managerRegistration" || String(role).toLowerCase() === "manager";
  const displayName = String(name || "Team Member").trim() || "Team Member";
  const firstName = displayName.split(/\s+/)[0] || displayName;
  const loginId = String(email || username || "").trim();
  const hasExplicitPassword = Boolean(String(password || "").trim());
  const roleLabel = formatRoleLabel(role);
  const safeWebsiteUrl = String(websiteUrl || WEBSITE_LOGIN_URL).trim();
  const safePlayUrl = String(googlePlayUrl || GOOGLE_PLAY_URL).trim();
  const safeAppleUrl = String(appleStoreUrl || APPLE_STORE_URL).trim();
  const isIosPlaceholder = /coming-soon/i.test(safeAppleUrl);

  const defaultIntro = isManager
    ? "Your Manager workspace account is officially live! You can now sign in to organize projects, assign tasks, track team progress, and collaborate seamlessly across Task Manager."
    : "Your Task Manager account is officially ready! Sign in below to view your workspace, collaborate with your team, track tasks, and hit the ground running.";

  const introCopy = extractCustomIntro(rawBody, defaultIntro);

  const passwordHtml = hasExplicitPassword
    ? `<span style="display:inline-block;background-color:#0f172a;color:#f8fafc;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:14px;font-weight:700;letter-spacing:0.4px;padding:6px 12px;border-radius:6px;border:1px solid #334155;">${escapeHtml(password)}</span>`
    : `<span style="display:inline-block;background-color:#eef2ff;color:#3730a3;font-size:13px;font-weight:600;padding:6px 12px;border-radius:6px;border:1px solid #c7d2fe;">Set your password on first login (you will be prompted automatically)</span>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Welcome to Task Manager</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.08);">
          <!-- Hero Header -->
          <tr>
            <td bgcolor="#1e1b4b" style="background:linear-gradient(135deg,#0f172a 0%,#312e81 55%,#4f46e5 100%);padding:36px 32px 32px 32px;text-align:left;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <span style="display:inline-block;background-color:rgba(255,255,255,0.14);color:#e0e7ff;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,0.22);">
                      ${isManager ? "Task Manager &bull; Manager Portal" : "Task Manager Workspace"}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:18px;">
                    <h1 style="margin:0;font-size:28px;line-height:1.25;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">
                      Welcome aboard, ${escapeHtml(firstName)}!
                    </h1>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:10px;">
                    <p style="margin:0;font-size:15px;line-height:1.55;color:#c7d2fe;">
                      ${isManager ? "Your manager account is active and ready to lead your team." : "Your new Task Manager account has been created and is ready to use."}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:32px 32px 24px 32px;">
              <p style="margin:0 0 12px 0;font-size:16px;line-height:1.6;font-weight:600;color:#0f172a;">
                Hello ${escapeHtml(displayName)},
              </p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.65;color:#475569;">
                ${escapeHtml(introCopy)}
              </p>

              <!-- Login Credentials Card -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
                <tr>
                  <td style="background-color:#eef2ff;padding:12px 20px;border-bottom:1px solid #e2e8f0;">
                    <span style="font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#4338ca;">
                      Your Login Credentials
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:18px 20px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="padding:7px 0;font-size:13px;font-weight:600;color:#64748b;width:140px;vertical-align:top;">
                          Login Portal
                        </td>
                        <td style="padding:7px 0;font-size:14px;font-weight:600;color:#4f46e5;word-break:break-all;">
                          <a href="${escapeHtml(safeWebsiteUrl)}" style="color:#4f46e5;text-decoration:underline;">${escapeHtml(safeWebsiteUrl)}</a>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:7px 0;font-size:13px;font-weight:600;color:#64748b;width:140px;vertical-align:middle;">
                          Username / Email
                        </td>
                        <td style="padding:7px 0;">
                          <span style="display:inline-block;background-color:#ffffff;color:#0f172a;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:13px;font-weight:700;padding:5px 10px;border-radius:6px;border:1px solid #cbd5e1;">
                            ${escapeHtml(loginId)}
                          </span>
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:7px 0;font-size:13px;font-weight:600;color:#64748b;width:140px;vertical-align:middle;">
                          Password
                        </td>
                        <td style="padding:7px 0;">
                          ${passwordHtml}
                        </td>
                      </tr>
                      <tr>
                        <td style="padding:7px 0;font-size:13px;font-weight:600;color:#64748b;width:140px;vertical-align:middle;">
                          Assigned Role
                        </td>
                        <td style="padding:7px 0;">
                          <span style="display:inline-block;background-color:#dcfce7;color:#166534;font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;border:1px solid #bbf7d0;">
                            ${escapeHtml(roleLabel)}
                          </span>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:14px 0 0 0;padding-top:12px;border-top:1px dashed #cbd5e1;font-size:12px;line-height:1.5;color:#64748b;">
                      For your security, please keep these credentials private and update your password after your first login.
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Primary CTA Button -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td align="center" style="padding:28px 0 12px 0;">
                    <a href="${escapeHtml(safeWebsiteUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#4f46e5;background:linear-gradient(135deg,#4f46e5 0%,#6366f1 100%);color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:14px 34px;border-radius:10px;box-shadow:0 6px 16px rgba(79,70,229,0.28);">
                      Sign In to Task Manager &rarr;
                    </a>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-bottom:24px;">
                    <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;word-break:break-all;">
                      Button not working? Open this link in your browser:<br />
                      <a href="${escapeHtml(safeWebsiteUrl)}" style="color:#6366f1;text-decoration:underline;">${escapeHtml(safeWebsiteUrl)}</a>
                    </p>
                  </td>
                </tr>
              </table>

              <!-- Quick Start Guide -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #e2e8f0;padding-top:20px;">
                <tr>
                  <td style="padding-bottom:12px;">
                    <span style="font-size:12px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#64748b;">
                      Quick Start Checklist
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding:4px 0;font-size:14px;line-height:1.55;color:#334155;">
                    <strong style="color:#4f46e5;">1.</strong> Click <strong>Sign In to Task Manager</strong> and log in with your email and password above.
                  </td>
                </tr>
                <tr>
                  <td style="padding:4px 0;font-size:14px;line-height:1.55;color:#334155;">
                    <strong style="color:#4f46e5;">2.</strong> Review your dashboard, active projects, and assigned tasks.
                  </td>
                </tr>
                <tr>
                  <td style="padding:4px 0;font-size:14px;line-height:1.55;color:#334155;">
                    <strong style="color:#4f46e5;">3.</strong> Install the mobile app to get real-time updates on the go.
                  </td>
                </tr>
              </table>

              <!-- Mobile App Links -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
                <tr>
                  <td style="padding:16px 20px;">
                    <p style="margin:0 0 10px 0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.7px;color:#475569;">
                      Access on Mobile
                    </p>
                    <p style="margin:0 0 6px 0;font-size:13px;line-height:1.5;color:#334155;">
                      <strong>Android (Google Play):</strong>
                      <a href="${escapeHtml(safePlayUrl)}" style="color:#4f46e5;text-decoration:underline;word-break:break-all;">Download for Android</a>
                    </p>
                    <p style="margin:0;font-size:13px;line-height:1.5;color:#334155;">
                      <strong>iOS (App Store):</strong>
                      ${
                        isIosPlaceholder
                          ? `<span style="color:#64748b;">Coming soon (<a href="${escapeHtml(safeAppleUrl)}" style="color:#6366f1;text-decoration:underline;">Preview Link</a>)</span>`
                          : `<a href="${escapeHtml(safeAppleUrl)}" style="color:#4f46e5;text-decoration:underline;">Download for iOS</a>`
                      }
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="margin:0 0 6px 0;font-size:12px;line-height:1.5;color:#64748b;">
                Part of the <a href="https://se7eninc.com" style="color:#4f46e5;font-weight:600;text-decoration:underline;">Se7en</a> family of companies.
              </p>
              <p style="margin:0;font-size:11px;line-height:1.5;color:#94a3b8;">
                Need help getting started? Reach out to your Task Manager administrator.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

module.exports = {
  WEBSITE_LOGIN_URL,
  GOOGLE_PLAY_URL,
  APPLE_STORE_URL,
  getAppAccessVariables,
  formatCredentialsSection,
  formatAppAccessSection,
  getUserRegistrationBody,
  getManagerRegistrationBody,
  buildWelcomeEmailHtml,
};
