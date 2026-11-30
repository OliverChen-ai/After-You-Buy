import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import fs from "node:fs/promises";
import path from "node:path";

const app = express();
app.use(express.json({ limit: "32kb" }));

// Serve both Project 1 and Project 2 from the same origin.
app.use(express.static("public"));

const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = String(process.env.MONGODB_URI || "").trim();
const storageMode = MONGO_URI ? "mongodb" : "local-demo";
const LOCAL_FILE = path.join(process.cwd(), "data", "local-demo-purchases.json");
let demoRecords = [];
let fileWriteQueue = Promise.resolve();

// Local mode is a transparent alternative for first-run preview without credentials.
// Atlas remains the actual classroom storage when MONGODB_URI is configured.
async function initializeLocalDemo() {
  await fs.mkdir(path.dirname(LOCAL_FILE), { recursive: true });
  try {
    const data = JSON.parse(await fs.readFile(LOCAL_FILE, "utf8"));
    if (!Array.isArray(data)) throw new Error("Local data file must contain an array");
    demoRecords = data;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    demoRecords = [{
      _id: "507f1f77bcf86cd799439011",
      gameTitle: "DEMO - Sample Game",
      amountMinor: 1299,
      currency: "CAD",
      purchaseReason: "I wanted a relaxing game.",
      expectation: "I thought I would enjoy it after school.",
      playStatus: "not_started",
      ratingStars: null,
      worthIt: null,
      reflection: "",
      isRetrospective: true,
      cheapSharkGameId: null,
      createdAt: "2026-11-30T08:00:00.000Z",
      updatedAt: "2026-11-30T08:00:00.000Z",
      __v: 0
    }];
    await fs.writeFile(LOCAL_FILE, JSON.stringify(demoRecords, null, 2), { mode: 0o600 });
  }
}
async function writeLocalDemo() {
  // Serialize writes to prevent simultaneous requests from racing.
  const body = JSON.stringify(demoRecords, null, 2);
  fileWriteQueue = fileWriteQueue.then(() => fs.writeFile(LOCAL_FILE, body, { mode: 0o600 }));
  await fileWriteQueue;
}
const allowedFields = [
  "gameTitle", "amountMinor", "currency", "purchaseReason", "expectation",
  "playStatus", "ratingStars", "worthIt", "reflection", "isRetrospective"
];
function cleanPayload(payload) {
  return Object.fromEntries(allowedFields.filter(k =>
    Object.prototype.hasOwnProperty.call(payload || {}, k))
    .map(k => [k, payload[k]]));
}
async function validateDemoDocument(source) {
  const doc = new Purchase(source);
  await doc.validate();
  const normalized = doc.toObject();
  return { ...normalized, _id: String(doc._id), createdAt: source.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(), __v: source.__v ?? 0 };
}


// Project 2 purchase data model. Demo API only: no user authentication/ownership yet.
const purchaseSchema = new mongoose.Schema(
  {
    gameTitle: { type: String, required: true, trim: true, maxlength: 120 },
    amountMinor: {
      type: Number, default: null, min: 0,
      validate: { validator: value => value == null || Number.isSafeInteger(value), message: "amountMinor must be a non-negative whole number" }
    },
    currency: { type: String, default: null, uppercase: true, match: /^[A-Z]{3}$/ },
    purchaseReason: { type: String, default: "", maxlength: 1200 },
    expectation: { type: String, default: "", maxlength: 1200 },
    playStatus: {
      type: String,
      enum: ["not_started", "playing", "completed", "stopped"],
      default: "not_started",
    },
    ratingStars: { type: Number, enum: [1, 2, 3, 4, 5], default: null },
    worthIt: {
      type: String,
      enum: ["worth_it", "somewhat", "not_worth_it", "not_sure"],
      default: null,
    },
    reflection: { type: String, default: "", maxlength: 2400 },
    isRetrospective: { type: Boolean, default: false },
    cheapSharkGameId: { type: String, default: null },
  },
  {
    collection: "purchases",
    timestamps: true,
  }
);

const Purchase = mongoose.model("Purchase", purchaseSchema);

app.get("/api/health", (req, res) => {
  res.json({ app: "After You Buy", status: "running", storage: storageMode, localOnly: true });
});

app.get("/api/purchases", async (req, res) => {
  try {
    const purchases = storageMode === "mongodb"
      ? await Purchase.find({}).limit(50).lean()
      : demoRecords.slice(0, 50);
    res.json(purchases);
  } catch (error) {
    console.error("Failed to read purchases:", error.message);
    res.status(500).json({ error: "Could not load purchases" });
  }
});

app.post("/api/purchases", async (req, res) => {
  try {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      return res.status(400).json({ error: "A JSON request body is required" });
    }

    if (storageMode === "local-demo") {
      const safe = cleanPayload(req.body);
      const next = await validateDemoDocument({ ...safe, _id: new mongoose.Types.ObjectId().toString() });
      demoRecords.unshift(next);
      await writeLocalDemo();
      return res.status(201).json(next);
    }

    const newPurchase = new Purchase({
      gameTitle: req.body.gameTitle,
      amountMinor: req.body.amountMinor,
      currency: req.body.currency,
      purchaseReason: req.body.purchaseReason,
      expectation: req.body.expectation,
      playStatus: req.body.playStatus,
      ratingStars: req.body.ratingStars,
      worthIt: req.body.worthIt,
      reflection: req.body.reflection,
      isRetrospective: req.body.isRetrospective
    });

    const savedPurchase = await newPurchase.save();

    res.status(201).json(savedPurchase);
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({
        error: "Invalid purchase data",
        details: error.message
      });
    }

    console.error("Failed to create purchase:", error.message);
    res.status(500).json({
      error: "Could not create purchase"
    });
  }
});

app.put("/api/purchases/:id", async (req, res) => {
  try {
    const allowedFields = [
      "gameTitle",
      "amountMinor",
      "currency",
      "purchaseReason",
      "expectation",
      "playStatus",
      "ratingStars",
      "worthIt",
      "reflection",
      "isRetrospective"
    ];

    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: "Invalid purchase ID" });
    }

    const updates = {};

    for (const field of allowedFields) {
      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, field)) {
        updates[field] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        error: "No valid fields provided"
      });
    }

    if (storageMode === "local-demo") {
      const i = demoRecords.findIndex(row => row._id === req.params.id);
      if (i < 0) return res.status(404).json({ error: "Purchase not found" });
      const next = await validateDemoDocument({ ...demoRecords[i], ...updates, _id: req.params.id });
      demoRecords[i] = next;
      await writeLocalDemo();
      return res.status(200).json(next);
    }

    const updatedPurchase = await Purchase.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { returnDocument: "after", runValidators: true }
    );

    if (!updatedPurchase) {
      return res.status(404).json({
        error: "Purchase not found"
      });
    }

    res.status(200).json(updatedPurchase);
  } catch (error) {
    if (error.name === "ValidationError" || error.name === "CastError") {
      return res.status(400).json({
        error: "Invalid purchase data",
        details: error.message
      });
    }

    console.error("Failed to update purchase:", error.message);
    res.status(500).json({
      error: "Could not update purchase"
    });
  }
});

app.delete("/api/purchases/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        error: "Invalid purchase ID"
      });
    }

    if (storageMode === "local-demo") {
      const i = demoRecords.findIndex(row => row._id === req.params.id);
      if (i < 0) return res.status(404).json({ error: "Purchase not found" });
      const deletedPurchase = demoRecords.splice(i, 1)[0];
      await writeLocalDemo();
      return res.status(200).json({ message: "Purchase deleted successfully",
        deletedId: deletedPurchase._id, gameTitle: deletedPurchase.gameTitle });
    }

    const deletedPurchase = await Purchase.findByIdAndDelete(
      req.params.id
    );

    if (!deletedPurchase) {
      return res.status(404).json({
        error: "Purchase not found"
      });
    }

    res.status(200).json({
      message: "Purchase deleted successfully",
      deletedId: deletedPurchase._id,
      gameTitle: deletedPurchase.gameTitle
    });
  } catch (error) {
    console.error("Failed to delete purchase:", error.message);
    res.status(500).json({
      error: "Could not delete purchase"
    });
  }
});

async function start() {
  try {
    if (storageMode === "mongodb") {
      await mongoose.connect(MONGO_URI, {
        dbName: "after_you_buy",
        serverSelectionTimeoutMS: 10000,
      });
      console.log("Using MongoDB Atlas: after_you_buy");
    } else {
      await initializeLocalDemo();
      console.log("Using LOCAL DEMO DATA (not MongoDB). See README.md to connect Atlas.");
    }
    // Bind to the user's own computer; this is not a public multi-user app.
    app.listen(PORT, "127.0.0.1", () => {
      console.log(`Before You Buy: http://localhost:${PORT}/`);
      console.log(`After You Buy:  http://localhost:${PORT}/after-you-buy/`);
      console.log(`API:            http://localhost:${PORT}/api/purchases`);
    });
  } catch (error) {
    console.error("Could not start:", error.message);
    if (storageMode === "mongodb") console.error("Check your private .env file and Atlas Database Access settings.");
    process.exit(1);
  }
}

start();
