#!/usr/bin/env node
/**
 * Whole-DB Base64 Cleanup & Local Disk Migration (NO S3 REQUIRED)
 *
 * Extracts oversized inline Base64 data URLs from ALL remaining bloated panels
 * into verified local files under /uploads/{collection}/ and replaces them with
 * /api/s3-proxy/{collection}/{file} (served directly from local disk with
 * 7-day HTTP caching and HTTP Range streaming — works in every <img>/<video>).
 *
 * For `activitylogs` (which duplicated req.body), replaces oversized Base64
 * strings inside `metadata` with `[data-url-omitted:<len>]`, keeping every
 * audit log record, actor, action, description, and timestamp 100% intact.
 *
 * Usage (dry-run by default — safe, writes nothing):
 *   node scripts/migrate-all-base64-to-uploads.js
 *
 * Apply live (zero downtime, zero deleted documents):
 *   node scripts/migrate-all-base64-to-uploads.js --apply
 *
 * Optional: also prune servermetrics older than 7 days in safe 10k batches:
 *   node scripts/migrate-all-base64-to-uploads.js --apply --prune-servermetrics
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mongoose = require("mongoose");

const envPath = path.resolve(__dirname, "../.env");
if (fs.existsSync(envPath)) {
  require("dotenv").config({ path: envPath });
}

const APPLY = process.argv.includes("--apply");
const PRUNE_METRICS = process.argv.includes("--prune-servermetrics");
const UPLOADS_ROOT = path.resolve(__dirname, "../uploads");

const COLLECTIONS_TO_EXTRACT = [
  "bugreports",
  "vehicles",
  "locations",
  "companies",
  "headersettings",
  "assetlibraryheadersettings",
  "onboardings",
  "archives",
];

const MIME_EXT = {
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/bmp": ".bmp",
  "image/x-icon": ".ico",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/webm": ".webm",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
  "application/zip": ".zip",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
};

function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:") || dataUrl.length < 200) return null;
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (!meta.includes(";base64")) return null;
  const mimeType = (meta.split(";")[0] || "application/octet-stream").trim().toLowerCase();
  const buffer = Buffer.from(body, "base64");
  if (!buffer.length) return null;
  return { mimeType, buffer };
}

function getExt(mimeType) {
  return MIME_EXT[mimeType] || ".bin";
}

function safeId(v) {
  return String(v || "doc").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 28) || "doc";
}

async function saveLocally(collection, docId, fieldPath, dataUrl) {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;

  const hash = crypto.createHash("sha1").update(fieldPath).digest("hex").slice(0, 10);
  const fileName = `migrated-${safeId(docId)}-${hash}${getExt(parsed.mimeType)}`;
  const destPath = path.join(UPLOADS_ROOT, collection, fileName);
  const publicUrl = `/api/s3-proxy/${collection}/${fileName}`;

  if (APPLY) {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
    await fs.promises.writeFile(destPath, parsed.buffer);
    const stat = await fs.promises.stat(destPath);
    if (stat.size !== parsed.buffer.length) {
      throw new Error(`Size mismatch verifying ${destPath}`);
    }
  }

  return { publicUrl, bytesFreed: dataUrl.length };
}

async function walkAndExtract(collection, docId, value, fieldPath, state) {
  if (value == null) return value;

  if (typeof value === "string") {
    if (value.startsWith("data:") && value.length >= 200) {
      const saved = await saveLocally(collection, docId, fieldPath, value);
      if (saved) {
        state.files += 1;
        state.bytesFreed += saved.bytesFreed;
        state.changed = true;
        return saved.publicUrl;
      }
    }
    return value;
  }

  if (Array.isArray(value)) {
    const out = [];
    for (let i = 0; i < value.length; i += 1) {
      out.push(await walkAndExtract(collection, docId, value[i], `${fieldPath}.${i}`, state));
    }
    return out;
  }

  if (typeof value === "object") {
    // Skip BSON special objects (ObjectId, Date, Binary, Decimal128, RegExp)
    if (
      value instanceof Date ||
      value instanceof RegExp ||
      value._bsontype ||
      Buffer.isBuffer(value)
    ) {
      return value;
    }
    const out = {};
    for (const k of Object.keys(value)) {
      if (k === "_id") {
        out[k] = value[k];
        continue;
      }
      out[k] = await walkAndExtract(collection, docId, value[k], fieldPath ? `${fieldPath}.${k}` : k, state);
    }
    return out;
  }

  return value;
}

function stripDataUrlsFromMetadata(value, state, depth = 0) {
  if (depth > 10 || value == null) return value;
  if (typeof value === "string") {
    if (value.startsWith("data:") && value.length >= 200) {
      state.removed += 1;
      state.bytesFreed += value.length;
      state.changed = true;
      return `[data-url-omitted:${value.length}]`;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripDataUrlsFromMetadata(item, state, depth + 1));
  }
  if (typeof value === "object") {
    if (value instanceof Date || value instanceof RegExp || value._bsontype || Buffer.isBuffer(value)) {
      return value;
    }
    const out = {};
    for (const k of Object.keys(value)) {
      out[k] = stripDataUrlsFromMetadata(value[k], state, depth + 1);
    }
    return out;
  }
  return value;
}

async function processCollection(db, name) {
  const col = db.collection(name);
  const exists = await db.listCollections({ name }).toArray();
  if (!exists.length) {
    console.log(`[${name}] skipped (not found)`);
    return;
  }

  const cursor = col.find({});
  let scanned = 0;
  let updated = 0;
  let totalFiles = 0;
  let totalFreed = 0;

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    scanned += 1;

    const exactSet = {};
    const docState = { files: 0, bytesFreed: 0, changed: false };

    for (const key of Object.keys(doc)) {
      if (key === "_id") continue;
      const fieldState = { files: 0, bytesFreed: 0, changed: false };
      const nextVal = await walkAndExtract(name, doc._id, doc[key], key, fieldState);
      if (fieldState.changed) {
        exactSet[key] = nextVal;
        docState.files += fieldState.files;
        docState.bytesFreed += fieldState.bytesFreed;
        docState.changed = true;
      }
    }

    if (docState.changed) {
      if (APPLY && Object.keys(exactSet).length > 0) {
        await col.updateOne({ _id: doc._id }, { $set: exactSet });
      }
      updated += 1;
      totalFiles += docState.files;
      totalFreed += docState.bytesFreed;
    }
  }

  console.log(
    `[${name}] scanned=${scanned} updated=${updated} files=${totalFiles} dbBytesFreed=${(totalFreed / 1048576).toFixed(2)} MB`
  );
}

async function cleanActivityLogs(db) {
  const col = db.collection("activitylogs");
  const cursor = col.find({ metadata: { $exists: true, $ne: null } });
  let scanned = 0;
  let updated = 0;
  let totalRemoved = 0;
  let totalFreed = 0;

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    scanned += 1;
    const state = { removed: 0, bytesFreed: 0, changed: false };
    const cleaned = stripDataUrlsFromMetadata(doc.metadata, state);
    if (state.changed) {
      updated += 1;
      totalRemoved += state.removed;
      totalFreed += state.bytesFreed;
      if (APPLY) {
        await col.updateOne({ _id: doc._id }, { $set: { metadata: cleaned } });
      }
    }
  }

  console.log(
    `[activitylogs] scanned=${scanned} updated=${updated} dataUrlsStripped=${totalRemoved} dbBytesFreed=${(totalFreed / 1048576).toFixed(2)} MB`
  );
}

async function pruneServerMetrics(db) {
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const col = db.collection("servermetrics");
  if (!APPLY) {
    const cnt = await col.countDocuments({ recordedAt: { $lt: cutoff } });
    console.log(`[servermetrics] would delete=${cnt} records older than ${cutoff.toISOString()} (batched 10k/step)`);
    return;
  }
  const BATCH_SIZE = 10000;
  let totalDeleted = 0;
  while (true) {
    const docs = await col.find({ recordedAt: { $lt: cutoff } }).project({ _id: 1 }).limit(BATCH_SIZE).toArray();
    if (!docs.length) break;
    const del = await col.deleteMany({ _id: { $in: docs.map((d) => d._id) } });
    totalDeleted += del.deletedCount || 0;
    if (docs.length < BATCH_SIZE) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log(`[servermetrics] deleted=${totalDeleted} records older than ${cutoff.toISOString()}`);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set.");
    process.exit(1);
  }

  console.log(
    APPLY
      ? "=== APPLY MODE: extracting Base64 to /uploads and sanitizing activitylogs.metadata ==="
      : "=== DRY RUN: read-only, zero files written, zero DB changes (pass --apply to execute) ==="
  );
  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  for (const name of COLLECTIONS_TO_EXTRACT) {
    await processCollection(db, name);
  }

  await cleanActivityLogs(db);

  if (PRUNE_METRICS) {
    await pruneServerMetrics(db);
  }

  console.log(APPLY ? "=== WHOLE-DB MIGRATION COMPLETE ===" : "=== DRY RUN COMPLETE ===");
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error("[Migration Error]:", err);
  process.exit(1);
});
