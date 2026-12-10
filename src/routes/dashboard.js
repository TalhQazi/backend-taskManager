const express = require("express");

const Task = require("../models/Task");
const Employee = require("../models/Employee");
const TimeEntry = require("../models/TimeEntry");
const Vehicle = require("../models/Vehicle");
const Patent = require("../models/Patent");
const Website = require("../models/Website");
const Project = require("../models/Project");
const { requireAuth } = require("../middleware/auth");
const { cacheWrap } = require("../lib/cache");

const router = express.Router();

function getDayRange(d = new Date()) {
  const start = new Date(d);
  start.setHours(0, 0, 0, 0);
  const end = new Date(d);
  end.setHours(23, 59, 59, 999);
  return { start, end };
}

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAssigneeFilter(_req) {
  // Task visibility is unrestricted across all panels for all roles
  return {};
}

function sortByPriorityTime(tasks) {
  return tasks.slice().sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority] ?? 1;
    const pb = PRIORITY_ORDER[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    const ta = a.dueTime || "99:99";
    const tb = b.dueTime || "99:99";
    return ta < tb ? -1 : ta > tb ? 1 : 0;
  });
}

router.get("/summary", requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const { start, end } = getDayRange(now);

    const role = String(req.user?.role || "").trim().toLowerCase();
    const username = String(req.user?.username || "").trim();
    const name = String(req.user?.name || "").trim();
    const fullName = String(req.user?.fullName || "").trim();
    const candidates = [username, name, fullName].filter(Boolean);

    // All task and project counts are global and unrestricted for all roles
    const taskFilter = {};
    const projectFilter = {};

    // Task counts are derived server-side in a single aggregation pass. The
    // previous implementation pulled every Task document into Node just to
    // count four things — cost grew linearly with the collection and dominated
    // this endpoint. The $cond expressions below reproduce the old JS
    // predicates exactly, including their case-insensitive status matching.
    const isCompletedExpr = { $eq: [{ $toLower: { $ifNull: ["$status", ""] } }, "completed"] };
    const isOverdueStatusExpr = { $eq: [{ $toLower: { $ifNull: ["$status", ""] } }, "overdue"] };
    const hasDueDateExpr = { $ne: [{ $ifNull: ["$dueDate", null] }, null] };

    const taskCountsPipeline = [
      { $match: taskFilter },
      {
        $group: {
          _id: null,
          activeTasks: { $sum: { $cond: [isCompletedExpr, 0, 1] } },
          dueToday: {
            $sum: {
              $cond: [
                {
                  $and: [
                    hasDueDateExpr,
                    { $gte: ["$dueDate", start] },
                    { $lte: ["$dueDate", end] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          overdueTasks: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $not: [isCompletedExpr] },
                    {
                      $or: [
                        isOverdueStatusExpr,
                        { $and: [hasDueDateExpr, { $lt: ["$dueDate", start] }] },
                      ],
                    },
                  ],
                },
                1,
                0,
              ],
            },
          },
          pendingBugTasks: {
            $sum: {
              $cond: [
                { $and: [{ $eq: ["$category", "bug"] }, { $not: [isCompletedExpr] }] },
                1,
                0,
              ],
            },
          },
        },
      },
    ];

    const summaryCacheKey = `dashboard:summary:${role || "all"}:${start.toISOString().slice(0, 10)}`;
    const payload = await cacheWrap(summaryCacheKey, async () => {
      const [
        taskCountsRows,
        employeeTotal,
        entriesToday,
        vehicleTotal,
        patentFiled,
        patentPending,
        websiteActive,
        websiteFuture,
        projectTotal,
        openBugReports,
        companyTotal
      ] = await Promise.all([
        Task.aggregate(taskCountsPipeline),
        Employee.countDocuments({ status: "active" }),
        // Projection only — the four fields the reducers below actually read.
        TimeEntry.find({ date: { $gte: start, $lte: end } })
          .select("status clockOut totalHours employee")
          .lean(),
        Vehicle.countDocuments(),
        Patent.countDocuments({ patentType: "filed" }),
        Patent.countDocuments({ patentType: "pending" }),
        Website.countDocuments({ websiteType: "active" }),
        Website.countDocuments({ websiteType: "future" }),
        Project.countDocuments(projectFilter),
        require("../models/BugReport").countDocuments({ status: { $nin: ["CLOSED_VERIFIED", "CLOSED_ADMIN_OVERRIDE", "closed", "CLOSED"] } }),
        require("../models/Company").countDocuments({ status: "active" })
      ]);

      const taskCounts = taskCountsRows[0] || {
        activeTasks: 0,
        dueToday: 0,
        overdueTasks: 0,
        pendingBugTasks: 0,
      };

      const { activeTasks, dueToday, overdueTasks } = taskCounts;
      const pendingBugs = taskCounts.pendingBugTasks + openBugReports;

      const employeesWorkingSet = new Set(
        entriesToday
          .filter((e) => {
            const status = String(e?.status || "").toLowerCase();
            const clockOut = String(e?.clockOut || "").trim();
            return status === "incomplete" || clockOut === "";
          })
          .map((e) => String(e?.employee || "Unknown"))
      );

      const employeesWorking = employeesWorkingSet.size;

      const hoursLoggedTodayRaw = entriesToday.reduce((acc, e) => acc + (Number(e?.totalHours) || 0), 0);
      const hoursLoggedToday = Number(hoursLoggedTodayRaw.toFixed(1));

      const avgHoursPerEmployee = employeesWorking > 0 ? Number((hoursLoggedToday / employeesWorking).toFixed(1)) : 0;

      return {
        activeTasks,
        dueToday,
        overdueTasks,
        employeesWorking,
        employeeTotal,
        hoursLoggedToday,
        avgHoursPerEmployee,
        vehicleTotal,
        patentFiled,
        patentPending,
        websiteActive,
        websiteFuture,
        projectTotal,
        pendingBugs,
        companyTotal,
      };
    }, 15);

    res.json(payload);
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/today — Day Ahead view
router.get("/today", requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const { start, end } = getDayRange(now);
    const assigneeFilter = buildAssigneeFilter(req);

    const [todayTasks, overdueTasks] = await Promise.all([
      Task.find({ ...assigneeFilter, dueDate: { $gte: start, $lte: end } })
        .select("title priority status dueDate dueTime assignees")
        .lean(),
      Task.find({
        ...assigneeFilter,
        status: { $ne: "completed" },
        $or: [{ status: "overdue" }, { dueDate: { $lt: start } }],
      })
        .select("title priority status dueDate dueTime assignees")
        .lean(),
    ]);

    // Deduplicate: a task overdue today stays in today list only
    const todayIds = new Set(todayTasks.map((t) => String(t._id)));
    const filteredOverdue = overdueTasks.filter((t) => !todayIds.has(String(t._id)));

    const completedToday = todayTasks.filter((t) => t.status === "completed").length;
    const totalToday = todayTasks.length;

    res.json({
      todayTasks: sortByPriorityTime(todayTasks),
      overdueTasks: sortByPriorityTime(filteredOverdue),
      stats: {
        totalToday,
        overdueCount: filteredOverdue.length,
        completedToday,
        completionPercent: totalToday > 0 ? Math.round((completedToday / totalToday) * 100) : 0,
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/dashboard/week — 7-Day Ahead view
router.get("/week", requireAuth, async (req, res, next) => {
  try {
    const now = new Date();
    const { start: todayStart } = getDayRange(now);

    const weekEnd = new Date(todayStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    weekEnd.setHours(23, 59, 59, 999);

    const assigneeFilter = buildAssigneeFilter(req);

    const tasks = await Task.find({
      ...assigneeFilter,
      dueDate: { $gte: todayStart, $lte: weekEnd },
    })
      .select("title priority status dueDate dueTime assignees")
      .lean();

    const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const DAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

    const days = Array.from({ length: 7 }, (_, i) => {
      const dayStart = new Date(todayStart);
      dayStart.setDate(dayStart.getDate() + i);
      const { end: dayEnd } = getDayRange(dayStart);

      const dayTasks = tasks.filter((t) => {
        if (!t.dueDate) return false;
        const due = new Date(t.dueDate);
        return due >= dayStart && due <= dayEnd;
      });

      const highPriorityCount = dayTasks.filter((t) => t.priority === "high").length;
      const total = dayTasks.length;
      const load = total === 0 ? "none" : total <= 2 ? "low" : total <= 5 ? "medium" : "high";

      return {
        date: dayStart.toISOString().split("T")[0],
        label: DAY_SHORT[dayStart.getDay()],
        dayName: DAY_FULL[dayStart.getDay()],
        isToday: i === 0,
        tasks: sortByPriorityTime(dayTasks),
        totalCount: total,
        highPriorityCount,
        load,
      };
    });

    res.json({ days });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
