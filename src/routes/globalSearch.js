const express = require("express");
const { requireAuth } = require("../middleware/auth");

const Task = require("../models/Task");
const Project = require("../models/Project");
const Employee = require("../models/Employee");
const LegalCase = require("../models/LegalCase");
const CRMDeal = require("../models/CRMDeal");
const CRMContact = require("../models/CRMContact");
const Announcement = require("../models/Announcement");
const Vehicle = require("../models/Vehicle");
const Appliance = require("../models/Appliance");
const Website = require("../models/Website");
const PhoneDirectory = require("../models/PhoneDirectory");
const FinishRecord = require("../models/FinishRecord");
const Location = require("../models/Location");
const CostSheet = require("../models/CostSheet");
const Vendor = require("../models/Vendor");
const BugReport = require("../models/BugReport");

const router = express.Router();

function escapeRegExp(s) {
  return String(s || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const q = String(req.query.q || req.query.search || "").trim();
    if (!q || q.length < 1) {
      return res.json({ items: [] });
    }

    const userRole = String(req.user?.role || "").trim().toLowerCase();
    const isEmployeeRole = userRole === "employee";
    const requestedBase = String(req.query.basePath || "").trim().replace(/\/$/, "");
    const panelBase = isEmployeeRole
      ? "/employee"
      : requestedBase === "/manager" || requestedBase === "/admin"
      ? requestedBase
      : userRole === "manager"
      ? "/manager"
      : "/admin";

    const isStaffOnlyPanel = panelBase === "/employee";
    const regex = new RegExp(escapeRegExp(q), "i");

    // Allow searching Task by numeric taskNumber (e.g. "#42" or "42")
    const cleanNum = q.replace(/^#/, "").trim();
    const taskOrClauses = [
      { title: regex },
      { description: regex },
      { assignees: { $elemMatch: { $regex: regex } } },
      { assignee: regex },
      { location: regex },
      { status: regex },
      { priority: regex },
    ];
    if (/^\d+$/.test(cleanNum)) {
      taskOrClauses.push({ taskNumber: Number(cleanNum) });
    }

    const tasksPromise = Task.find({ $or: taskOrClauses })
      .select("_id title description status priority assignees projectId taskNumber")
      .sort({ updatedAt: -1 })
      .limit(12)
      .lean();

    const projectsPromise = Project.find({
      $or: [
        { name: regex },
        { description: regex },
        { category: regex },
        { teamLead: regex },
        { assignees: { $elemMatch: { $regex: regex } } },
      ],
    })
      .select("_id name description teamLead assignees category")
      .sort({ updatedAt: -1 })
      .limit(8)
      .lean();

    const announcementsPromise = Announcement.find({
      $or: [{ title: regex }, { content: regex }, { category: regex }],
    })
      .select("_id title category createdAt")
      .sort({ createdAt: -1 })
      .limit(6)
      .lean();

    const phoneDirPromise = PhoneDirectory.find({
      $or: [{ name: regex }, { category: regex }, { phoneNumber: regex }, { secondaryPhone: regex }],
    })
      .select("_id name category phoneNumber")
      .limit(6)
      .lean();

    const finishPromise = FinishRecord.find({
      recordStatus: { $ne: "ARCHIVED" },
      $or: [
        { propertyName: regex },
        { colorName: regex },
        { colorCode: regex },
        { manufacturer: regex },
        { surfaceTypeName: regex },
        { materialCategory: regex },
      ],
    })
      .select("_id propertyName colorName colorCode manufacturer materialCategory")
      .limit(6)
      .lean();

    const bugsPromise = BugReport.find({
      $or: [{ title: regex }, { description: regex }, { taskTitle: regex }, { status: regex }],
    })
      .select("_id title status severity")
      .sort({ createdAt: -1 })
      .limit(6)
      .lean();

    // Admin / Manager-only collections
    const employeesPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Employee.find({
          $or: [
            { name: regex },
            { email: regex },
            { role: regex },
            { userRole: regex },
            { location: regex },
            { category: regex },
          ],
        })
          .select("_id name email role userRole category location")
          .limit(8)
          .lean();

    const legalCasesPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : LegalCase.find({
          $or: [
            { title: regex },
            { caseNumber: regex },
            { clientName: regex },
            { court: regex },
            { judge: regex },
            { originatingCaseNumber: regex },
          ],
        })
          .select("_id title caseNumber clientName court judge")
          .limit(8)
          .lean();

    const crmDealsPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : CRMDeal.find({ $or: [{ title: regex }, { stage: regex }, { owner: regex }] })
          .select("_id title stage value owner")
          .limit(6)
          .lean();

    const crmContactsPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : CRMContact.find({
          $or: [{ name: regex }, { email: regex }, { company: regex }, { phone: regex }],
        })
          .select("_id name email company phone")
          .limit(6)
          .lean();

    const vehiclesPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Vehicle.find({
          $or: [{ name: regex }, { make: regex }, { model: regex }, { licensePlate: regex }],
        })
          .select("_id name make model licensePlate")
          .limit(5)
          .lean();

    const appliancesPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Appliance.find({
          $or: [
            { name: regex },
            { brand: regex },
            { modelNumber: regex },
            { serialNumber: regex },
            { location: regex },
          ],
        })
          .select("_id name brand modelNumber serialNumber location")
          .limit(5)
          .lean();

    const websitesPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Website.find({
          $or: [{ siteName: regex }, { domainName: regex }, { websiteType: regex }, { status: regex }],
        })
          .select("_id siteName domainName websiteType status")
          .limit(6)
          .lean();

    const locationsPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Location.find({
          $or: [{ name: regex }, { address: regex }, { city: regex }, { state: regex }, { manager: regex }],
        })
          .select("_id name address city state type")
          .limit(6)
          .lean();

    const costSheetsPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : CostSheet.find({
          $or: [{ name: regex }, { vendorName: regex }, { quoteNumber: regex }],
        })
          .select("_id name vendorName quoteNumber")
          .limit(6)
          .lean();

    const vendorsPromise = isStaffOnlyPanel
      ? Promise.resolve([])
      : Vendor.find({
          $or: [{ name: regex }, { serviceType: regex }, { phone: regex }, { email: regex }, { city: regex }],
        })
          .select("_id name serviceType phone location")
          .limit(6)
          .lean();

    const [
      tasksRes,
      projectsRes,
      employeesRes,
      legalCasesRes,
      crmDealsRes,
      crmContactsRes,
      announcementsRes,
      vehiclesRes,
      appliancesRes,
      websitesRes,
      phoneDirRes,
      finishRes,
      locationsRes,
      costSheetsRes,
      vendorsRes,
      bugsRes,
    ] = await Promise.allSettled([
      tasksPromise,
      projectsPromise,
      employeesPromise,
      legalCasesPromise,
      crmDealsPromise,
      crmContactsPromise,
      announcementsPromise,
      vehiclesPromise,
      appliancesPromise,
      websitesPromise,
      phoneDirPromise,
      finishPromise,
      locationsPromise,
      costSheetsPromise,
      vendorsPromise,
      bugsPromise,
    ]);

    const results = [];

    if (tasksRes.status === "fulfilled" && Array.isArray(tasksRes.value)) {
      tasksRes.value.forEach((t) => {
        results.push({
          id: `task-${t._id}`,
          type: "task",
          title: t.title || "Untitled Task",
          subtitle: `Task #${t.taskNumber || ""} · ${t.status || "pending"}${t.priority ? ` · ${t.priority}` : ""}`,
          url: `${panelBase}/tasks?view=${t._id}`,
          category: "Tasks",
        });
      });
    }

    if (projectsRes.status === "fulfilled" && Array.isArray(projectsRes.value)) {
      projectsRes.value.forEach((p) => {
        results.push({
          id: `project-${p._id}`,
          type: "project",
          title: p.name || "Untitled Project",
          subtitle: `Project${p.teamLead ? ` · Lead: ${p.teamLead}` : ""}${p.category ? ` · ${p.category}` : ""}`,
          url: `${panelBase}/tasks?project=${p._id}`,
          category: "Projects",
        });
      });
    }

    if (employeesRes.status === "fulfilled" && Array.isArray(employeesRes.value)) {
      employeesRes.value.forEach((e) => {
        results.push({
          id: `emp-${e._id}`,
          type: "employee",
          title: e.name || "Unnamed Staff",
          subtitle: `Staff · ${e.role || e.userRole || "Employee"}${e.email ? ` (${e.email})` : ""}`,
          url: `${panelBase}/employees?view=${e._id}`,
          category: "Staff Directory",
        });
      });
    }

    if (legalCasesRes.status === "fulfilled" && Array.isArray(legalCasesRes.value)) {
      legalCasesRes.value.forEach((c) => {
        results.push({
          id: `case-${c._id}`,
          type: "case",
          title: c.title || "Untitled Legal Case",
          subtitle: `Case #${c.caseNumber || ""} · Client: ${c.clientName || "N/A"}${c.court ? ` (${c.court})` : ""}`,
          url: `${panelBase}/legal/cases?view=${c._id}`,
          category: "Legal Cases",
        });
      });
    }

    if (crmDealsRes.status === "fulfilled" && Array.isArray(crmDealsRes.value)) {
      crmDealsRes.value.forEach((d) => {
        results.push({
          id: `crm-deal-${d._id}`,
          type: "crm",
          title: d.title || "Untitled Deal",
          subtitle: `CRM Deal · Stage: ${d.stage || "New"}${d.value ? ` · $${d.value}` : ""}`,
          url: `${panelBase}/crm/dashboard?deal=${d._id}`,
          category: "CRM Deals",
        });
      });
    }

    if (crmContactsRes.status === "fulfilled" && Array.isArray(crmContactsRes.value)) {
      crmContactsRes.value.forEach((c) => {
        results.push({
          id: `crm-contact-${c._id}`,
          type: "crm",
          title: c.name || "Untitled Contact",
          subtitle: `CRM Contact · ${c.company || "No Company"}${c.email ? ` · ${c.email}` : ""}`,
          url: `${panelBase}/crm/dashboard?contact=${c._id}`,
          category: "CRM Contacts",
        });
      });
    }

    if (announcementsRes.status === "fulfilled" && Array.isArray(announcementsRes.value)) {
      announcementsRes.value.forEach((a) => {
        results.push({
          id: `announcement-${a._id}`,
          type: "announcement",
          title: a.title || "Announcement",
          subtitle: `Announcement · Category: ${a.category || "General"}`,
          url: `${panelBase}/announcements`,
          category: "Announcements",
        });
      });
    }

    if (vehiclesRes.status === "fulfilled" && Array.isArray(vehiclesRes.value)) {
      vehiclesRes.value.forEach((v) => {
        results.push({
          id: `vehicle-${v._id}`,
          type: "equipment",
          title: v.name || `${v.make || ""} ${v.model || ""}`.trim() || "Vehicle",
          subtitle: `Vehicle · Plate: ${v.licensePlate || "N/A"}`,
          url: `${panelBase}/vehicles?view=${v._id}`,
          category: "Vehicles",
        });
      });
    }

    if (appliancesRes.status === "fulfilled" && Array.isArray(appliancesRes.value)) {
      appliancesRes.value.forEach((ap) => {
        results.push({
          id: `appliance-${ap._id}`,
          type: "equipment",
          title: ap.name || "Appliance",
          subtitle: `Appliance · Brand: ${ap.brand || "N/A"}${ap.serialNumber ? ` · S/N: ${ap.serialNumber}` : ""}`,
          url: `${panelBase}/appliances?view=${ap._id}`,
          category: "Appliances",
        });
      });
    }

    if (websitesRes.status === "fulfilled" && Array.isArray(websitesRes.value)) {
      websitesRes.value.forEach((w) => {
        results.push({
          id: `website-${w._id}`,
          type: "website",
          title: w.siteName || w.domainName || "Website",
          subtitle: `Website · ${w.domainName || ""} · ${w.websiteType || "active"} · ${w.status || "Active"}`,
          url: `/admin/digital-assets?tab=${w.websiteType === "future" ? "future" : "active"}`,
          category: "Websites",
        });
      });
    }

    if (locationsRes.status === "fulfilled" && Array.isArray(locationsRes.value)) {
      locationsRes.value.forEach((loc) => {
        results.push({
          id: `loc-${loc._id}`,
          type: "location",
          title: loc.name || "Location",
          subtitle: `Location · ${[loc.city, loc.state].filter(Boolean).join(", ") || loc.address || loc.type}`,
          url: `${panelBase}/locations`,
          category: "Locations",
        });
      });
    }

    if (phoneDirRes.status === "fulfilled" && Array.isArray(phoneDirRes.value)) {
      phoneDirRes.value.forEach((ph) => {
        results.push({
          id: `phone-${ph._id}`,
          type: "phone",
          title: ph.name || "Contact",
          subtitle: `Phone Directory · ${ph.category} · ${ph.phoneNumber}`,
          url: `${panelBase}/phone-directory`,
          category: "Phone Directory",
        });
      });
    }

    if (finishRes.status === "fulfilled" && Array.isArray(finishRes.value)) {
      finishRes.value.forEach((fr) => {
        results.push({
          id: `paint-${fr._id}`,
          type: "paint",
          title: fr.colorName || fr.manufacturer || fr.propertyName || "Finish Record",
          subtitle: `Finish Registry · ${[fr.propertyName, fr.colorCode, fr.manufacturer].filter(Boolean).join(" · ")}`,
          url: `${panelBase}/paint-registry`,
          category: "Paint & Finish Registry",
        });
      });
    }

    if (costSheetsRes.status === "fulfilled" && Array.isArray(costSheetsRes.value)) {
      costSheetsRes.value.forEach((cs) => {
        results.push({
          id: `expense-${cs._id}`,
          type: "expense",
          title: cs.name || "Expense Sheet",
          subtitle: `Expense Sheet${cs.vendorName ? ` · ${cs.vendorName}` : ""}${cs.quoteNumber ? ` · #${cs.quoteNumber}` : ""}`,
          url: `/admin/expense-sheets`,
          category: "Expense Sheets",
        });
      });
    }

    if (vendorsRes.status === "fulfilled" && Array.isArray(vendorsRes.value)) {
      vendorsRes.value.forEach((vd) => {
        results.push({
          id: `vendor-${vd._id}`,
          type: "vendor",
          title: vd.name || "Vendor",
          subtitle: `Vendor · ${vd.serviceType || ""}${vd.phone ? ` · ${vd.phone}` : ""}`,
          url: `/admin/expense-sheets`,
          category: "Vendors",
        });
      });
    }

    if (bugsRes.status === "fulfilled" && Array.isArray(bugsRes.value)) {
      bugsRes.value.forEach((b) => {
        results.push({
          id: `bug-${b._id}`,
          type: "bug",
          title: b.title || "Bug Report",
          subtitle: `Bug · ${b.status || "OPEN"}${b.severity ? ` · ${b.severity}` : ""}`,
          url: panelBase === "/manager" ? "/manager/bugs" : isStaffOnlyPanel ? "/employee/bugs" : "/admin/bug-reports",
          category: "Bug Reports",
        });
      });
    }

    return res.json({ items: results });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
