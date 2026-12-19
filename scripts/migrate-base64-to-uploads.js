#!/usr/bin/env node
/**
 * One-time migration: extract inline Base64 data URLs from MongoDB
 * (projects, tasks, taskcomments) into local disk files under /uploads
 * so NO S3 is required and MongoDB/API payloads shrink by 95%+.
 *
 * Usage (dry-run by default — safe, writes nothing):
 *   node scripts/migrate-base64-to-uploads.js
 *
 * Apply changes (extracts files, verifies on disk, updates MongoDB URLs):
 *   node scripts/migrate-base64-to-uploads.js --apply
 *
 * Optional: also prune old websitechecks older than 7 days:
 *   node scripts/migrate-base64-to-uploads.js --apply --cleanup-checks
 */

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const envPath = path.resolve(__dirname, "../.env");
if (fs.existsSync(envPath)) {
  require("dotenv").config({ path: envPath });
}

const APPLY = process.argv.includes("--apply");
const CLEANUP_CHECKS = process.argv.includes("--cleanup-checks");
const UPLOADS_ROOT = path.resolve(__dirname, "../uploads");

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
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return null;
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

function getExtension(fileName, mimeType) {
  const fromName = path.extname(String(fileName || "")).toLowerCase();
  if (fromName && fromName.length <= 6 && /^\.[a-z0-9]+$/.test(fromName)) {
    return fromName;
  }
  return MIME_EXT[mimeType] || ".bin";
}

function sanitizePart(value) {
  return String(value || "file")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 32) || "file";
}

async function saveDataUrlLocally(dataUrl, folder, fileName, docId, tag) {
  const parsed = parseDataUrl(dataUrl);
  if (!parsed) return null;

  const ext = getExtension(fileName, parsed.mimeType);
  const relDir = folder;
  const name = `migrated-${sanitizePart(docId)}-${sanitizePart(tag)}${ext}`;
  const destPath = path.join(UPLOADS_ROOT, relDir, name);
  const relativeUrl = `/uploads/${relDir}/${name}`;

  if (APPLY) {
    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
    await fs.promises.writeFile(destPath, parsed.buffer);
    const stat = await fs.promises.stat(destPath);
    if (stat.size !== parsed.buffer.length) {
      throw new Error(`Write verification failed for ${destPath}`);
    }
  }

  return {
    url: relativeUrl,
    bytesSavedInDb: dataUrl.length,
    diskBytes: parsed.buffer.length,
    mimeType: parsed.mimeType,
  };
}

async function migrateCollection(db, { name, query, folder, processDoc }) {
  const col = db.collection(name);
  const cursor = col.find(query);
  let docsScanned = 0;
  let docsUpdated = 0;
  let filesExtracted = 0;
  let bytesSaved = 0;

  while (await cursor.hasNext()) {
    const doc = await cursor.next();
    docsScanned += 1;
    const { setOps, count, saved } = await processDoc(doc, folder);
    if (count > 0) {
      docsUpdated += 1;
      filesExtracted += count;
      bytesSaved += saved;
      if (APPLY) {
        await col.updateOne({ _id: doc._id }, { $set: setOps });
      }
    }
  }

  console.log(
    `[${name}] scanned=${docsScanned} updated=${docsUpdated} files=${filesExtracted} dbBytesFreed=${(bytesSaved / 1048576).toFixed(2)} MB`
  );
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set.");
    process.exit(1);
  }

  console.log(APPLY ? "=== APPLY MODE: writing files to /uploads and updating MongoDB ===" : "=== DRY RUN: no files written, no DB changes (pass --apply to execute) ===");
  await mongoose.connect(uri);
  const db = mongoose.connection.db;

  // 1. Projects (logo.url, attachments[].url)
  await migrateCollection(db, {
    name: "projects",
    folder: "projects",
    query: {
      $or: [
        { "logo.url": /^data:/ },
        { "attachments.url": /^data:/ },
        { introVideoUrl: /^data:/ },
      ],
    },
    processDoc: async (doc, folder) => {
      const setOps = {};
      let count = 0;
      let saved = 0;

      if (doc.logo?.url?.startsWith("data:")) {
        const res = await saveDataUrlLocally(doc.logo.url, folder, doc.logo.fileName, doc._id, "logo");
        if (res) {
          setOps["logo.url"] = res.url;
          if (!doc.logo.size) setOps["logo.size"] = res.diskBytes;
          if (!doc.logo.mimeType) setOps["logo.mimeType"] = res.mimeType;
          count += 1;
          saved += res.bytesSavedInDb;
        }
      }

      if (typeof doc.introVideoUrl === "string" && doc.introVideoUrl.startsWith("data:")) {
        const res = await saveDataUrlLocally(doc.introVideoUrl, folder, "intro.mp4", doc._id, "intro");
        if (res) {
          setOps.introVideoUrl = res.url;
          count += 1;
          saved += res.bytesSavedInDb;
        }
      }

      if (Array.isArray(doc.attachments)) {
        let changed = false;
        const nextAtts = [];
        for (let i = 0; i < doc.attachments.length; i += 1) {
          const att = doc.attachments[i];
          if (att?.url?.startsWith("data:")) {
            const res = await saveDataUrlLocally(att.url, folder, att.fileName, doc._id, `att-${i}`);
            if (res) {
              nextAtts.push({
                ...att,
                url: res.url,
                size: att.size || res.diskBytes,
                mimeType: att.mimeType || res.mimeType,
              });
              changed = true;
              count += 1;
              saved += res.bytesSavedInDb;
              continue;
            }
          }
          nextAtts.push(att);
        }
        if (changed) setOps.attachments = nextAtts;
      }

      return { setOps, count, saved };
    },
  });

  // 2. Tasks (attachment.url, attachments[].url, introVideoUrl)
  await migrateCollection(db, {
    name: "tasks",
    folder: "tasks",
    query: {
      $or: [
        { "attachment.url": /^data:/ },
        { "attachments.url": /^data:/ },
        { introVideoUrl: /^data:/ },
      ],
    },
    processDoc: async (doc, folder) => {
      const setOps = {};
      let count = 0;
      let saved = 0;

      if (doc.attachment?.url?.startsWith("data:")) {
        const res = await saveDataUrlLocally(doc.attachment.url, folder, doc.attachment.fileName, doc._id, "primary");
        if (res) {
          setOps["attachment.url"] = res.url;
          if (!doc.attachment.size) setOps["attachment.size"] = res.diskBytes;
          if (!doc.attachment.mimeType) setOps["attachment.mimeType"] = res.mimeType;
          count += 1;
          saved += res.bytesSavedInDb;
        }
      }

      if (typeof doc.introVideoUrl === "string" && doc.introVideoUrl.startsWith("data:")) {
        const res = await saveDataUrlLocally(doc.introVideoUrl, folder, "intro.mp4", doc._id, "intro");
        if (res) {
          setOps.introVideoUrl = res.url;
          count += 1;
          saved += res.bytesSavedInDb;
        }
      }

      if (Array.isArray(doc.attachments)) {
        let changed = false;
        const nextAtts = [];
        for (let i = 0; i < doc.attachments.length; i += 1) {
          const att = doc.attachments[i];
          if (att?.url?.startsWith("data:")) {
            const res = await saveDataUrlLocally(att.url, folder, att.fileName, doc._id, `att-${i}`);
            if (res) {
              nextAtts.push({
                ...att,
                url: res.url,
                size: att.size || res.diskBytes,
                mimeType: att.mimeType || res.mimeType,
              });
              changed = true;
              count += 1;
              saved += res.bytesSavedInDb;
              continue;
            }
          }
          nextAtts.push(att);
        }
        if (changed) setOps.attachments = nextAtts;
      }

      return { setOps, count, saved };
    },
  });

  // 3. TaskComments (attachments[].url)
  await migrateCollection(db, {
    name: "taskcomments",
    folder: "task-comments",
    query: { "attachments.url": /^data:/ },
    processDoc: async (doc, folder) => {
      const setOps = {};
      let count = 0;
      let saved = 0;

      if (Array.isArray(doc.attachments)) {
        let changed = false;
        const nextAtts = [];
        for (let i = 0; i < doc.attachments.length; i += 1) {
          const att = doc.attachments[i];
          if (att?.url?.startsWith("data:")) {
            const res = await saveDataUrlLocally(att.url, folder, att.fileName, doc._id, `att-${i}`);
            if (res) {
              nextAtts.push({
                ...att,
                url: res.url,
                size: att.size || res.diskBytes,
                mimeType: att.mimeType || res.mimeType,
              });
              changed = true;
              count += 1;
              saved += res.bytesSavedInDb;
              continue;
            }
          }
          nextAtts.push(att);
        }
        if (changed) setOps.attachments = nextAtts;
      }

      return { setOps, count, saved };
    },
  });

  // 4. Optional: prune websitechecks older than 7 days in safe throttled batches
  if (CLEANUP_CHECKS) {
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const col = db.collection("websitechecks");
    if (APPLY) {
      const BATCH_SIZE = 10000;
      let totalDeleted = 0;
      let batchNum = 0;
      while (true) {
        const docs = await col
          .find({ checkedAt: { $lt: cutoff } })
          .project({ _id: 1 })
          .limit(BATCH_SIZE)
          .toArray();
        if (docs.length === 0) break;
        const ids = docs.map((d) => d._id);
        const del = await col.deleteMany({ _id: { $in: ids } });
        totalDeleted += del.deletedCount || 0;
        batchNum += 1;
        if (batchNum % 10 === 0 || docs.length < BATCH_SIZE) {
          console.log(`[websitechecks] deleted=${totalDeleted} so far (batch ${batchNum})...`);
        }
        // Brief pause so live MongoDB queries stay responsive with zero downtime
        await new Promise((r) => setTimeout(r, 100));
      }
      console.log(`[websitechecks] done: deleted=${totalDeleted} records older than ${cutoff.toISOString()}`);
    } else {
      const cnt = await col.countDocuments({ checkedAt: { $lt: cutoff } });
      console.log(`[websitechecks] would delete=${cnt} records older than ${cutoff.toISOString()} (batched 10k/step)`);
    }
  }

  console.log(APPLY ? "=== MIGRATION COMPLETE ===" : "=== DRY RUN COMPLETE (re-run with --apply to execute) ===");
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error("[Migration Error]:", err);
  process.exit(1);
});
