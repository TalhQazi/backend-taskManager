const nodemailer = require("nodemailer");
const SystemSettings = require("../models/SystemSettings");
const { decrypt } = require("../lib/encryption");
const {
  getAppAccessVariables,
  formatCredentialsSection,
  formatAppAccessSection,
  getUserRegistrationBody,
  getManagerRegistrationBody,
  buildWelcomeEmailHtml,
} = require("./appAccessLinks");


/**
 * Sends an email using the global system settings.
 * @param {Object} options
 * @param {string} options.to - Recipient email
 * @param {string} options.templateKey - Key of the template to use (e.g., 'userRegistration')
 * @param {Object} options.variables - Variables to replace in the template (e.g., { name: 'John' })
 */
async function sendSystemEmail({ to, templateKey, variables = {} }) {
  try {
    // Use .lean() to get the raw MongoDB document — avoids Mongoose schema
    // defaults masking the actual stored values (e.g. a missing 'enabled' field
    // appearing as true from schema defaults while MongoDB has no value stored).
    const settings = await SystemSettings.findOne({ key: "global" }).lean();
    if (!settings) {
      console.warn("No system settings found. Cannot send email.");
      return { sent: false, reason: "No system settings found in database. Please save System Settings first." };
    }

    const { emailConfig, templates } = settings;
    let template = templates ? templates[templateKey] : null;

    // Log the raw template state for diagnostics
    console.log(`[sendSystemEmail] templateKey='${templateKey}', raw template:`, JSON.stringify(template));

    // Built-in fallback defaults for critical templates.
    // Applied when the template is missing from the DB entirely OR when it
    // exists but has no explicit 'enabled' field (i.e. was never saved properly).
    const builtInDefaults = {
      patentExpiration: {
        enabled: true,
        subject: "ALERT: Patent Expiring - {patentName}",
        body: "Hello {name},\n\nThis is an automated notification to inform you that the patent '{patentName}' is expiring in {daysUntilExpiration} days (Expiration Date: {expirationDate}).\n\nApplication Number: {applicationNumber}\nCategory: {category}\n\nPlease take necessary actions.\n\nBest regards,\nTask Manager System",
      },
      forgotPassword: {
        enabled: true,
        subject: "Password Reset Code - Task Manager",
        body: "Hello {name},\n\nYou have requested a password reset for your Task Manager account.\n\nYour 6-digit verification code is: {code}\n\nIMPORTANT: This code will expire in 60 minutes.\n\nIf you did not request a password reset, please ignore this email.\n\nBest regards,\nTask Manager System",
      },
      patentFiled: {
        enabled: true,
        subject: "NEW PATENT FILED: {patentName}",
        body: "Hello {name},\n\nA new patent has been filed in the system.\n\nPatent Name: {patentName}\nFiling Type: {filingType}\nFiling Date: {filingDate}\nExpiration Date: {expirationDate}\nApplication Number: {applicationNumber}\nCategory: {category}\nNotes: {notes}\nFiled By: {createdBy}\n\nBest regards,\nTask Manager System",
      },
      meetingInvite: {
        enabled: true,
        subject: "Meeting Invite: {meetingTitle}",
        body: "Hello {name},\n\nYou have been invited to a video meeting.\n\n--------------------------------------------------\n📌 Topic: {meetingTitle}\n🕐 When: {meetingTime}\n🌍 Timezone: {timezone}\n⏱ Duration: {duration} minutes\n👤 Host: {hostName}\n🔑 Room Code: {roomCode}\n--------------------------------------------------\n\nAgenda:\n{agenda}\n\nJoin link:\n{joinLink}\n\nBest regards,\nTask Manager System",
      },
      pollAssignment: {
        enabled: true,
        subject: "New Poll: {pollTitle}",
        body: "Hello {name},\n\nA new poll has been published and your feedback is requested.\n\n--------------------------------------------------\n📊 Poll: {pollTitle}\n📝 Details: {pollDescription}\n⏰ Closes: {closesAt}\n--------------------------------------------------\n\nPlease log in to Task Manager to cast your vote.\n\nBest regards,\nTask Manager System",
      },
      userRegistration: {
        enabled: true,
        subject: "Welcome to Task Manager — Your Login Credentials & Access Link",
        body: getUserRegistrationBody(),
      },
      managerRegistration: {
        enabled: true,
        subject: "Welcome to Task Manager — Manager Account & Login Credentials",
        body: getManagerRegistrationBody(),
      },
      userBlocked: {
        enabled: true,
        subject: "Account Suspended / Deactivated - Task Manager",
        body: "Hello {name},\n\nThis notification is to inform you that your Task Manager account has been deactivated or blocked by an administrator.\n\nReason / Details: {reason}\n\nWhile your account is suspended, you will not be able to log in or access your tasks and projects. If you believe this is an error or require further assistance, please contact your administrator or support team.\n\nBest regards,\nTask Manager System",
      },
      userUnblocked: {
        enabled: true,
        subject: "Account Activated / Unblocked - Task Manager",
        body: "Hello {name},\n\nGood news! Your Task Manager account has been reactivated and unblocked by an administrator.\n\nYou can now log in and resume using your account:\nWebsite: {websiteUrl}\n\nIf you have any questions or have trouble signing in, please contact your administrator.\n\nBest regards,\nTask Manager System",
      },
      userStatusChanged: {
        enabled: true,
        subject: "Account Update Notification - Task Manager",
        body: "Hello {name},\n\nThis is an automated notification to let you know that an update has been made to your Task Manager account by an administrator.\n\nDetails of update:\n- Operation: {operation}\n- Role: {role}\n- Status: {status}\n\nIf you did not expect this change, please contact your administrator immediately.\n\nAccess Task Manager: {websiteUrl}\n\nBest regards,\nTask Manager System",
      },
    };

    if (!template && builtInDefaults[templateKey]) {
      // Template doesn't exist in DB at all — use built-in default
      console.log(`[sendSystemEmail] No DB template for '${templateKey}', using built-in default (enabled=true).`);
      template = builtInDefaults[templateKey];
    } else if (template && typeof template.enabled === "undefined" && builtInDefaults[templateKey]) {
      // Template exists in DB but 'enabled' was never explicitly set —
      // this happens when the document was created before the template was
      // added to the schema. Treat it as enabled and merge with defaults.
      console.log(`[sendSystemEmail] Template '${templateKey}' exists but 'enabled' is undefined — defaulting to enabled=true.`);
      template = { ...builtInDefaults[templateKey], ...template, enabled: true };
    }

    // Force enable patentExpiration if it's stuck as disabled
    if (templateKey === "patentExpiration" && template && template.enabled === false) {
      console.warn("[sendSystemEmail] FORCING patentExpiration template to be enabled despite DB setting (User requested override).");
      template.enabled = true;
    }

    if (!template || template.enabled === false) {
      const msg = `Template '${templateKey}' is ${!template ? "not found" : "disabled (enabled=false)"}.`;
      console.log(msg, "Raw template object:", JSON.stringify(template));
      return { sent: false, reason: msg + " Enable it in System Email Settings." };
    }

    if (!emailConfig || !emailConfig.host || !emailConfig.user || !emailConfig.pass) {
      const missing = [];
      if (!emailConfig) { missing.push("entire emailConfig"); }
      else {
        if (!emailConfig.host) missing.push("SMTP Host");
        if (!emailConfig.user) missing.push("SMTP User");
        if (!emailConfig.pass) missing.push("SMTP Password");
      }
      const msg = `SMTP configuration incomplete — missing: ${missing.join(", ")}.`;
      console.warn(msg);
      return { sent: false, reason: msg + " Configure these in System Email Settings." };
    }

    let decryptedPass;
    try {
      decryptedPass = decrypt(emailConfig.pass);
    } catch (e) {
      decryptedPass = emailConfig.pass; // fallback if password was stored unencrypted
    }

    const transporter = nodemailer.createTransport({
      host: emailConfig.host,
      port: emailConfig.port,
      secure: emailConfig.secure,
      auth: {
        user: emailConfig.user,
        pass: decryptedPass,
      },
      tls: { rejectUnauthorized: false },
    });

    let subject = template.subject || (templateKey === "patentExpiration" ? "ALERT: Patent Expiring - {patentName}" : (templateKey === "patentFiled" ? "NEW PATENT FILED: {patentName}" : "Task Manager Notification"));
    let body = template.body || (templateKey === "patentExpiration" ? "Hello {name},\n\nThe patent '{patentName}' is expiring in {daysUntilExpiration} days (Expiration Date: {expirationDate}).\n\nApplication Number: {applicationNumber}\nCategory: {category}\n\nTask Manager System" : "Hello {name},\n\nYou have an update in the Task Manager System.");

    // Always supply app access link variables and sensible defaults
    const accessVars = getAppAccessVariables();
    const rawPassword = String(variables.password || "");
    const passwordDisplay = rawPassword.trim()
      ? rawPassword
      : "You will be prompted to create a password on first login";
    const mergedVariables = {
      name: "User",
      email: to,
      reason: "Administrative update",
      operation: "Account update",
      role: "User",
      status: "active",
      ...accessVars,
      ...variables,
      password: passwordDisplay,
      websiteUrl: variables.websiteUrl || accessVars.websiteUrl,
      googlePlayUrl: variables.googlePlayUrl || accessVars.googlePlayUrl,
      appleStoreUrl: variables.appleStoreUrl || accessVars.appleStoreUrl,
    };

    // Replace variables in subject and body
    Object.keys(mergedVariables).forEach((key) => {
      const placeholder = new RegExp(`{${key}}`, "g");
      subject = subject.replace(placeholder, mergedVariables[key] ?? "");
      body = body.replace(placeholder, mergedVariables[key] ?? "");
    });

    const isRegistrationTemplate = templateKey === "userRegistration" || templateKey === "managerRegistration";

    // Ensure registration emails always include login credentials and website/app links
    // even if the saved DB template is an older version without credential/link placeholders.
    if (isRegistrationTemplate) {
      const hasCredentials =
        /Email\s*\/?\s*Username:/i.test(body) ||
        (/Password:/i.test(body) && body.includes(mergedVariables.email));
      if (!hasCredentials) {
        body = `${body.trim()}\n${formatCredentialsSection({
          email: mergedVariables.email,
          username: mergedVariables.username,
          password: rawPassword,
          role: mergedVariables.role,
        })}`;
      }

      const hasPlay = /play\.google\.com/i.test(body);
      const hasWebsite = /task\.se7eninc\.com|Website \(login\):|Access Task Manager/i.test(body) || body.includes(mergedVariables.websiteUrl);
      if (!hasPlay || !hasWebsite) {
        body = `${body.trim()}\n${formatAppAccessSection(accessVars)}`;
      }
    }

    const fromEmail = emailConfig.fromAddress || emailConfig.user;
    const fromField = emailConfig.senderName
      ? `${emailConfig.senderName} <${fromEmail}>`
      : fromEmail;

    const mailOptions = {
      from: fromField,
      to,
      subject,
      text: body,
    };

    if (isRegistrationTemplate) {
      mailOptions.html = buildWelcomeEmailHtml({
        templateKey,
        name: mergedVariables.name,
        email: mergedVariables.email,
        username: mergedVariables.username,
        password: rawPassword,
        role: mergedVariables.role,
        websiteUrl: mergedVariables.websiteUrl,
        googlePlayUrl: mergedVariables.googlePlayUrl,
        appleStoreUrl: mergedVariables.appleStoreUrl,
        rawBody: body,
      });
    }

    const info = await transporter.sendMail(mailOptions);
    console.log(`Email sent: ${info.messageId}`);
    return { sent: true, reason: "OK" };
  } catch (err) {
    let friendlyMsg = err.message || "Unknown SMTP error";
    if (friendlyMsg.includes("ECONNREFUSED")) {
      friendlyMsg = "ECONNREFUSED — Cannot connect to SMTP server. Check host and port.";
    } else if (friendlyMsg.includes("ENOTFOUND")) {
      friendlyMsg = "SMTP host not found. Check the host address.";
    } else if (friendlyMsg.includes("self signed")) {
      friendlyMsg = "SSL certificate error (self-signed). Usually safe for internal servers.";
    } else if (friendlyMsg.includes("535") || friendlyMsg.includes("Invalid login")) {
      friendlyMsg = "Authentication failed — check SMTP username/password (use App Password for Gmail/Outlook).";
    } else if (friendlyMsg.includes("ETIMEDOUT")) {
      friendlyMsg = "Connection timed out. Check SMTP host, port, and firewall settings.";
    }
    console.error("Error sending system email:", err);
    return { sent: false, reason: friendlyMsg };
  }
}

/**
 * Sends a raw email using the global system settings without requiring a DB template.
 */
async function sendRawEmail({ to, subject, body }) {
  try {
    const settings = await SystemSettings.findOne({ key: "global" });
    if (!settings) return false;

    const { emailConfig } = settings;
    if (!emailConfig.host || !emailConfig.user || !emailConfig.pass) return false;

    let decryptedPass;
    try { decryptedPass = decrypt(emailConfig.pass); } 
    catch (e) { decryptedPass = emailConfig.pass; }

    const transporter = nodemailer.createTransport({
      host: emailConfig.host,
      port: emailConfig.port,
      secure: emailConfig.secure,
      auth: { user: emailConfig.user, pass: decryptedPass },
      tls: { rejectUnauthorized: false },
    });

    const fromEmail = emailConfig.fromAddress || emailConfig.user;
    const fromField = emailConfig.senderName ? `${emailConfig.senderName} <${fromEmail}>` : fromEmail;

    const info = await transporter.sendMail({ from: fromField, to, subject, text: body });
    return true;
  } catch (err) {
    console.error("Error sending raw email:", err);
    return false;
  }
}

module.exports = { sendSystemEmail, sendRawEmail };
