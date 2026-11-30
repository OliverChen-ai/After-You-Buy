import "dotenv/config";
import express from "express";
import mongoose from "mongoose";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.urlencoded({ extended: false, limit: "2kb" }));


const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = String(process.env.MONGODB_URI || "").trim();
const storageMode = MONGO_URI ? "mongodb" : "local-demo";

// Only a local preview may run without a password. Any online service or
// database connection requires both a password and a session signing secret.
// This protects one classroom demo, not separate users or private accounts.
const requiresLogin = Boolean(MONGO_URI || process.env.RENDER || process.env.NODE_ENV === "production");
const DEMO_PASSWORD = String(process.env.DEMO_PASSWORD || "");
const SESSION_SECRET = String(process.env.SESSION_SECRET || "");
const COOKIE_NAME = "aby_session";
const SESSION_AGE_SECONDS = 8 * 60 * 60;
const loginAttempts = new Map();

function constantTimeEquals(a, b) {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function signedSession() {
  const expires = Math.floor(Date.now() / 1000) + SESSION_AGE_SECONDS;
  const nonce = crypto.randomBytes(16).toString("hex");
  const data = `${expires}.${nonce}`;
  const mac = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${mac}`;
}

function hasValidSession(req) {
  if (!requiresLogin) return true;
  const cookies = String(req.headers.cookie || "").split(";");
  const item = cookies.find(cookie => cookie.trim().startsWith(`${COOKIE_NAME}=`));
  if (!item) return false;
  const value = item.trim().slice(COOKIE_NAME.length + 1);
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [expiry, nonce, givenMac] = parts;
  if (!/^\d{10}$/.test(expiry) || !/^[0-9a-f]{32}$/.test(nonce)) return false;
  const now = Math.floor(Date.now() / 1000);
  if (+expiry < now || +expiry > now + SESSION_AGE_SECONDS) return false;
  const data = `${expiry}.${nonce}`;
  const mac = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return constantTimeEquals(givenMac, mac);
}

function authPage(error = "") {
  const errorMessage = error === "locked" ? "Too many attempts. Please try again later." : "That password did not work. Please try again.";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Open my journal | After You Buy</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(130deg,#f7f5ed,#e5eee3);font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#173c30;padding:20px}
.card{width:min(100%,440px);background:#fffdfa;border:1px solid #d8e4d3;border-radius:24px;padding:36px;box-shadow:0 18px 55px #1a48301a}
.brand{font-weight:850;letter-spacing:-1px;font-size:23px;color:#19392e}.brand span{color:#64936e}h1{font-size:32px;line-height:1.17;letter-spacing:-1.3px;margin:26px 0 10px}p{color:#5c7262;line-height:1.6;font-size:14px}label{font-size:13px;font-weight:700;display:block;margin:24px 0 8px}input{width:100%;border:1px solid #b9d2bb;border-radius:12px;padding:15px;font:inherit;font-size:16px}input:focus{outline:3px solid #b3d2b9}button{border:0;background:#173d31;color:#fff;padding:15px;border-radius:12px;font:inherit;font-weight:800;width:100%;margin-top:18px;cursor:pointer}.back{display:inline-block;margin-top:20px;color:#365c47;font-size:13px} .error{color:#9e382d;background:#fff2ee;padding:10px;border-radius:9px}
</style></head>
<body><main class="card"><div class="brand">after<span>you</span>buy.</div>
<h1>Open my purchase journal</h1>
<p>This is a small classroom demo. A password keeps the purchase records from being changed by anyone who visits the website.</p>
${error ? `<p class="error" role="alert">${errorMessage}</p>` : ''}
<form action="/login" method="post"><label for="password">Demo password</label><input id="password" type="password" name="password" required autocomplete="current-password" minlength="1"><button type="submit">Open journal →</button></form>
<a class="back" href="/">← Back to Before You Buy</a></main></body></html>`;
}

function verifyOrigin(req, res, next) {
  const origin = req.get("Origin");
  if (origin) {
    const expected = `${req.protocol}://${req.get("host")}`;
    if (origin !== expected) return res.status(403).json({ error: "Request origin not allowed" });
  }
  next();
}

app.get("/login", (req, res) => {
  if (!requiresLogin || hasValidSession(req)) return res.redirect(303, "/after-you-buy/");
  res.set("Cache-Control", "no-store").type("html").send(authPage());
});
app.post("/login", verifyOrigin, (req, res) => {
  if (!requiresLogin) return res.redirect(303, "/after-you-buy/");
  const ip = String(req.ip || "unknown");
  const now = Date.now();
  const previous = loginAttempts.get(ip);
  const attempt = previous && previous.until > now ? previous : { count: 0, until: now + 15 * 60 * 1000 };
  if (attempt.count >= 8) return res.status(429).type("html").send(authPage("locked"));
  if (!constantTimeEquals(String(req.body?.password || ""), DEMO_PASSWORD)) {
    attempt.count += 1;
    loginAttempts.set(ip, attempt);
    return res.status(401).set("Cache-Control", "no-store").type("html").send(authPage("incorrect"));
  }
  loginAttempts.delete(ip);
  const cookie = [
    `${COOKIE_NAME}=${signedSession()}`,
    "Path=/", "HttpOnly", "SameSite=Lax",
    `Max-Age=${SESSION_AGE_SECONDS}`
  ];
  if (req.secure || process.env.RENDER) cookie.push("Secure");
  res.set("Cache-Control", "no-store");
  res.setHeader("Set-Cookie", cookie.join("; "));
  return res.redirect(303, "/after-you-buy/");
});

function requirePageLogin(req, res, next) {
  res.set("Cache-Control", "no-store");
  if (hasValidSession(req)) return next();
  return res.redirect(303, "/login");
}
function requireApiLogin(req, res, next) {
  res.set("Cache-Control", "no-store");
  if (!hasValidSession(req)) return res.status(401).json({ error: "Please sign in to view this journal" });
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) return verifyOrigin(req, res, next);
  return next();
}

// The Before You Buy landing page stays public. Only the journal and its
// database API need the shared classroom demo password.
app.use("/after-you-buy", requirePageLogin);
app.use("/api/purchases", requireApiLogin);
app.use(express.static("public"));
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
  res.json({ app: "After You Buy", status: "running", storage: storageMode, localOnly: storageMode === "local-demo", access: requiresLogin ? "protected" : "local-preview" });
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
    if (requiresLogin && (DEMO_PASSWORD.length < 16 || SESSION_SECRET.length < 32)) {
      throw new Error("Set DEMO_PASSWORD (at least 16 characters) and SESSION_SECRET (at least 32 characters) before connecting MongoDB or deploying online.");
    }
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
    app.listen(PORT, "0.0.0.0", () => {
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
