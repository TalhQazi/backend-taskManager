const express = require("express");
const mongoose = require("mongoose");
const ExpenseSheet = require("../models/ExpenseSheet");
const ExpenseItem = require("../models/ExpenseItem");
const { requireAuth } = require("../middleware/auth");
const { invalidateExpenseStatusCache } = require("../lib/expenseStatusHelper");
const { cacheDel } = require("../lib/cache");

const router = express.Router();

router.use((req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.on("finish", () => {
      if (res.statusCode < 400) {
        invalidateExpenseStatusCache();
        void cacheDel("projects:*");
      }
    });
  }
  next();
});

// Get expense sheets by Project ID
router.get("/:projectId", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.projectId)) {
      return res.json([]);
    }
    const sheets = await ExpenseSheet.find({ projectId: req.params.projectId }).lean();
    res.json(sheets);
  } catch (err) {
    next(err);
  }
});

// Get expense items for a sheet
router.get("/items/:sheetId", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.sheetId)) {
      return res.json([]);
    }
    const items = await ExpenseItem.find({ expenseSheetId: req.params.sheetId }).lean();
    res.json(items);
  } catch (err) {
    next(err);
  }
});

// Create new expense sheet for Project
router.post("/:projectId", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.projectId)) {
      return res.status(400).json({ error: { message: "Invalid project id" } });
    }
    const { title, description } = req.body;
    let sheet = await ExpenseSheet.findOne({ projectId: req.params.projectId });
    
    if (!sheet) {
      sheet = new ExpenseSheet({
        projectId: req.params.projectId,
        title: title || "Project Expense Sheet",
        description: description || "",
        createdBy: req.user?.username || "System"
      });
      await sheet.save();
    }
    
    res.status(201).json({ item: sheet });
  } catch (err) {
    next(err);
  }
});

// Add item to expense sheet
router.post("/:projectId/items", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.projectId)) {
      return res.status(400).json({ error: { message: "Invalid project id" } });
    }
    const { phase, itemName, partNumber, vendorName, estimatedTotalCents, purchaseStatus } = req.body;
    
    let sheet = await ExpenseSheet.findOne({ projectId: req.params.projectId });
    if (!sheet) {
      sheet = new ExpenseSheet({
        projectId: req.params.projectId,
        title: "Project Expense Sheet",
        createdBy: req.user?.username || "System"
      });
      await sheet.save();
    }

    const newItem = new ExpenseItem({
      expenseSheetId: sheet._id,
      projectId: req.params.projectId,
      phase,
      itemName,
      partNumber,
      vendorName,
      estimatedTotalCents,
      purchaseStatus
    });

    await newItem.save();
    res.status(201).json({ item: newItem });
  } catch (err) {
    next(err);
  }
});

// Update expense item
router.put("/:projectId/items/:itemId", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.projectId) || !mongoose.isValidObjectId(req.params.itemId)) {
      return res.status(400).json({ error: { message: "Invalid project or item id" } });
    }
    const { phase, itemName, partNumber, vendorName, estimatedTotalCents, purchaseStatus, paidCents, quotes } = req.body;
    
    const updateData = {};
    if (phase !== undefined) updateData.phase = phase;
    if (itemName !== undefined) updateData.itemName = itemName;
    if (partNumber !== undefined) updateData.partNumber = partNumber;
    if (vendorName !== undefined) updateData.vendorName = vendorName;
    if (estimatedTotalCents !== undefined) updateData.estimatedTotalCents = estimatedTotalCents;
    if (purchaseStatus !== undefined) updateData.purchaseStatus = purchaseStatus;
    if (paidCents !== undefined) updateData.paidCents = paidCents;
    if (quotes !== undefined) updateData.quotes = quotes;

    const item = await ExpenseItem.findOneAndUpdate(
      { _id: req.params.itemId, projectId: req.params.projectId },
      { $set: updateData },
      { new: true, runValidators: true }
    );

    if (!item) return res.status(404).json({ error: { message: "Item not found" } });

    res.json({ item });
  } catch (err) {
    next(err);
  }
});

// Delete expense item
router.delete("/:projectId/items/:itemId", requireAuth, async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.projectId) || !mongoose.isValidObjectId(req.params.itemId)) {
      return res.status(400).json({ error: { message: "Invalid project or item id" } });
    }
    const item = await ExpenseItem.findOneAndDelete({ _id: req.params.itemId, projectId: req.params.projectId });
    if (!item) return res.status(404).json({ error: { message: "Item not found" } });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Status actions
router.post("/:id/submit", requireAuth, async (req, res, next) => {
  try {
    const sheet = await ExpenseSheet.findByIdAndUpdate(req.params.id, { status: "submitted" }, { new: true });
    res.json({ item: sheet });
  } catch (err) { next(err); }
});

router.post("/:id/approve", requireAuth, async (req, res, next) => {
  try {
    const sheet = await ExpenseSheet.findByIdAndUpdate(req.params.id, { status: "approved" }, { new: true });
    res.json({ item: sheet });
  } catch (err) { next(err); }
});

router.post("/:id/reject", requireAuth, async (req, res, next) => {
  try {
    const sheet = await ExpenseSheet.findByIdAndUpdate(req.params.id, { status: "rejected" }, { new: true });
    res.json({ item: sheet });
  } catch (err) { next(err); }
});

module.exports = router;
