const mongoose = require("mongoose");

const SystemSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, default: "global", unique: true },
    emailConfig: {
      host: { type: String, default: "" },
      port: { type: Number, default: 587 },
      user: { type: String, default: "" },
      pass: { type: String, default: "" },
      secure: { type: Boolean, default: false },
      fromAddress: { type: String, default: "" },
      senderName: { type: String, default: "Task Manager" },
    },
    templates: {
      userRegistration: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Welcome to Task Manager — Your Login Credentials & Access Link" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nWelcome to Task Manager! Your workspace account has been created and is ready for you.\n\n--------------------------------------------------\nYour Login Credentials\n--------------------------------------------------\nEmail / Username: {email}\nPassword: {password}\nRole: {role}\n\nPlease keep your login details safe and update your password after your first sign-in.\n\n--------------------------------------------------\nAccess Task Manager\n--------------------------------------------------\nWebsite (login): {websiteUrl}\nGoogle Play Store: {googlePlayUrl}\nApple App Store: {appleStoreUrl}\n\nBest regards,\nTask Manager System",
        },
      },
      managerRegistration: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Welcome to Task Manager — Manager Account & Login Credentials" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nWelcome to Task Manager! Your Manager account has been created so you can oversee projects, tasks, and your team.\n\n--------------------------------------------------\nYour Login Credentials\n--------------------------------------------------\nEmail / Username: {email}\nPassword: {password}\nRole: {role}\n\nPlease keep your login details safe and update your password after your first sign-in.\n\n--------------------------------------------------\nAccess Task Manager\n--------------------------------------------------\nWebsite (login): {websiteUrl}\nGoogle Play Store: {googlePlayUrl}\nApple App Store: {appleStoreUrl}\n\nBest regards,\nTask Manager System",
        },
      },
      forgotPassword: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Reset Your Password" },
        body: { type: String, default: "Hello {name},\n\nYou requested a password reset. Please use the following code: {code}" },
      },
      taskAssignment: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Action Required: New Task Assigned - {taskTitle}" },
        body: { type: String, default: "Greetings {name},\n\nA new task has been assigned to you in the system. Please review the details below to ensure timely completion.\n\n--------------------------------------------------\n📌 Task Title: {taskTitle}\n📁 Project: {projectName}\n⚡ Priority: {priority}\n📅 Due Date: {dueDate}\n--------------------------------------------------\n\nTask Overview:\n{description}\n\nTo update the status or add comments, please log in to the Task Management Portal.\n\nBest regards,\nSystem Administration" },
      },
      fileAttachment: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Attachment Notification: {fileName} on {taskTitle}" },
        body: { type: String, default: "Hello {name},\n\nThis is an automated notification to inform you that a new file has been attached to a task you are associated with.\n\nTask: {taskTitle}\nFile Name: {fileName}\n\nYou can view and download the attachment by visiting the task details page.\n\nBest regards,\nTask Manager System" },
      },
      commentAdded: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "New Communication on {taskTitle}" },
        body: { type: String, default: "Hello {name},\n\nA new comment has been recorded on the task '{taskTitle}' by {authorName}.\n\nMessage Details:\n--------------------------------------------------\n{commentText}\n--------------------------------------------------\n\nPlease log in to respond or acknowledge this comment." },
      },
      replyAdded: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Response/Mention: {taskTitle}" },
        body: { type: String, default: "Hello {name},\n\n{authorName} has mentioned you or replied to your activity on task '{taskTitle}'.\n\nContext:\n--------------------------------------------------\n{replyText}\n--------------------------------------------------\n\nPlease review this update at your earliest convenience." },
      },
      newMessage: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "New message from {senderName}" },
        body: { type: String, default: "Hello {name},\n\nYou have received a new message from {senderName}:\n\n--------------------------------------------------\n{messagePreview}\n--------------------------------------------------\n\nPlease log in to view and reply." },
      },
      projectAssignment: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Involvement Confirmation: Project {projectName}" },
        body: { type: String, default: "Hello {name},\n\nThis notification confirms that you have been officially assigned to the following project:\n\n--------------------------------------------------\n🏢 Project Name: {projectName}\n--------------------------------------------------\n\nBrief Description:\n{description}\n\nYou can now access all tasks, files, and communications associated with this project via your dashboard.\n\nThank you for your contribution." },
      },
      projectReassignment: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Project Reassigned: {projectName}" },
        body: { type: String, default: "Hello {name},\n\nThe project '{projectName}' has been reassigned to you.\n\nPlease login to review your updated assignments." },
      },
      preAdverseAction: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Pre-Adverse Action Notice — Background Screening Update" },
        body: { type: String, default: "Hello {name},\n\nWe are writing to inform you that a background check report has been received in connection with your application. Based in whole or in part on information in this report, we are considering taking adverse action.\n\nYou have the right to dispute the accuracy or completeness of any information in the report.\n\nBest regards,\nHuman Resources" },
      },
      finalAdverseAction: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Final Adverse Action Notice — Application Status" },
        body: { type: String, default: "Hello {name},\n\nWe regret to inform you that we are unable to proceed with your application. This decision is based in whole or in part on information contained in your background check report.\n\nBest regards,\nHuman Resources" },
      },
      patentExpiration: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "ALERT: Patent Expiring - {patentName}" },
        body: { type: String, default: "Hello {name},\n\nThis is an automated notification to inform you that the patent '{patentName}' is expiring in {daysUntilExpiration} days (Expiration Date: {expirationDate}).\n\nApplication Number: {applicationNumber}\nCategory: {category}\n\nPlease take necessary actions.\n\nBest regards,\nTask Manager System" }
      },
      lunchBreakAlert: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Employee Status Alert: {employeeName} - {statusUpdate}" },
        body: { type: String, default: "Hello {name},\n\nThis is an automated notification to inform you that employee '{employeeName}' has updated their status.\n\n--------------------------------------------------\n📊 Status: {statusUpdate}\n🕒 Time: {time}\n--------------------------------------------------\n\nPlease log in to view status details." }
      },
      meetingInvite: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Meeting Invite: {meetingTitle}" },
        body: { type: String, default: "Hello {name},\n\nYou have been invited to a video meeting.\n\n--------------------------------------------------\n📌 Topic: {meetingTitle}\n🕐 When: {meetingTime}\n🌍 Timezone: {timezone}\n⏱ Duration: {duration} minutes\n👤 Host: {hostName}\n🔑 Room Code: {roomCode}\n--------------------------------------------------\n\nAgenda:\n{agenda}\n\nJoin link:\n{joinLink}\n\nBest regards,\nTask Manager System" },
      },
      pollAssignment: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "New Poll: {pollTitle}" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nA new poll has been published and your feedback is requested.\n\n--------------------------------------------------\n📊 Poll: {pollTitle}\n📝 Details: {pollDescription}\n⏰ Closes: {closesAt}\n--------------------------------------------------\n\nPlease log in to Task Manager to cast your vote.\n\nBest regards,\nTask Manager System",
        },
      },
      userBlocked: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Account Suspended / Deactivated - Task Manager" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nThis notification is to inform you that your Task Manager account has been deactivated or blocked by an administrator.\n\nReason / Details: {reason}\n\nWhile your account is suspended, you will not be able to log in or access your tasks and projects. If you believe this is an error or require further assistance, please contact your administrator or support team.\n\nBest regards,\nTask Manager System",
        },
      },
      userUnblocked: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Account Activated / Unblocked - Task Manager" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nGood news! Your Task Manager account has been reactivated and unblocked by an administrator.\n\nYou can now log in and resume using your account:\nWebsite: {websiteUrl}\n\nIf you have any questions or have trouble signing in, please contact your administrator.\n\nBest regards,\nTask Manager System",
        },
      },
      userStatusChanged: {
        enabled: { type: Boolean, default: true },
        subject: { type: String, default: "Account Update Notification - Task Manager" },
        body: {
          type: String,
          default:
            "Hello {name},\n\nThis is an automated notification to let you know that an update has been made to your Task Manager account by an administrator.\n\nDetails of update:\n- Operation: {operation}\n- Role: {role}\n- Status: {status}\n\nIf you did not expect this change, please contact your administrator immediately.\n\nAccess Task Manager: {websiteUrl}\n\nBest regards,\nTask Manager System",
        },
      },
    },
    taskRewardSystemEnabled: { type: Boolean, default: true },
    scheConfig: {
      enableReligiousHolidays: { type: Boolean, default: true },
      switchNeutralSeasonal: { type: Boolean, default: false },
      forceCompanyUnifiedTheme: { type: String, default: "" },
    },
    patentExpirationConfig: {
      notificationDays: {
        type: [Number],
        default: [3, 5, 7],
      },
    },
    mcpConfig: {
      apiKey: { type: String, default: "" },
      updatedAt: { type: Date, default: null },
      updatedBy: { type: String, default: "" },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("SystemSettings", SystemSettingsSchema);
