const mongoose = require("mongoose");

const websiteCheckSchema = new mongoose.Schema(
  {
    websiteId: { type: mongoose.Schema.Types.ObjectId, ref: "Website", required: true },
    status: { type: String, enum: ["LIVE", "DEGRADED", "DOWN", "UNKNOWN"], required: true },
    responseTimeMs: { type: Number, required: true },
    statusCode: { type: Number },
    errorDetails: { type: String },
    checkedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

websiteCheckSchema.index({ websiteId: 1, checkedAt: -1 });
// Automatically expire check logs after 7 days to prevent unbounded DB bloat
websiteCheckSchema.index({ checkedAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

module.exports = mongoose.model("WebsiteCheck", websiteCheckSchema);
