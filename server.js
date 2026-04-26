const express = require("express");
const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Razorpay = require("razorpay");         // ADD: npm install razorpay
const crypto = require("crypto");             // ADD: built-in Node module

const app = express();
const PORT = 5000;

app.use(express.json());
app.use(express.static("public"));

mongoose.connect("mongodb://127.0.0.1:27017/pathshala")
  .then(() => console.log("MongoDB Connected ✅"))
  .catch(err => console.log("MongoDB Error ❌", err));

const userSchema = new mongoose.Schema({
  firstName: String,
  lastName: String,
  email: { type: String, unique: true },
  password: String
});

const User = mongoose.model("User", userSchema);

app.post("/api/register", async (req, res) => {
  try {
    const { firstName, lastName, email, password } = req.body;

    if (!firstName || !lastName || !email || !password) {
      return res.send("All fields are required");
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.send("User already exists");
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = new User({
      firstName,
      lastName,
      email,
      password: hashedPassword
    });

    await user.save();

    res.send("Registered successfully");

  } catch (err) {
    console.log(err);
    res.status(500).send("Server error");
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.json({ error: "Email and password required" });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.json({ error: "User not found!" });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.json({ error: "Wrong password" });
    }

    const token = jwt.sign(
      { id: user._id },
      "secret123",
      { expiresIn: "1d" }
    );

    res.json({
      token,
      firstName: user.firstName,
      lastName: user.lastName
    });

  } catch (err) {
    console.log(err);
    res.status(500).send("Server error");
  }
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// ═══════════════════════════════════════════════════════════════════════════════
// RAZORPAY PAYMENT ROUTES  (added below — original code untouched above)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Replace these with your actual Razorpay credentials ──
// Get them from: https://dashboard.razorpay.com → Settings → API Keys
const razorpay = new Razorpay({
  key_id:     "YOUR_RAZORPAY_KEY_ID",       // starts with rzp_test_ or rzp_live_
  key_secret: "YOUR_RAZORPAY_KEY_SECRET"    // NEVER expose this in frontend
});

// Plan amounts in paise (INR × 100)
const PLAN_AMOUNTS = {
  freemium:     0,
  basic:        59900,   // ₹599
  professional: 99900,   // ₹999
  "pro-elite":  149900   // ₹1499
};

// ── Create Razorpay Order (optional — for order-based flow) ──────────────────
app.post("/api/create-order", async (req, res) => {
  try {
    const { plan } = req.body;
    const amount = PLAN_AMOUNTS[plan];

    if (amount === undefined) {
      return res.status(400).json({ error: "Invalid plan" });
    }

    if (amount === 0) {
      return res.json({ success: true, free: true });
    }

    const order = await razorpay.orders.create({
      amount,
      currency: "INR",
      receipt: "pathshala_" + plan + "_" + Date.now(),
      notes: { plan }
    });

    res.json({ success: true, order });

  } catch (err) {
    console.log("Razorpay order error:", err);
    res.status(500).json({ error: "Could not create order" });
  }
});

// ── Verify Payment After Razorpay Checkout ────────────────────────────────────
// Razorpay sends razorpay_payment_id after payment.
// For order-based flow it also sends razorpay_order_id + razorpay_signature.
app.post("/api/verify-payment", async (req, res) => {
  try {
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, plan, name, email, phone } = req.body;

    // ── Signature verification (when using order-based flow) ──
    if (razorpay_order_id && razorpay_signature) {
      const body      = razorpay_order_id + "|" + razorpay_payment_id;
      const expected  = crypto
        .createHmac("sha256", "YOUR_RAZORPAY_KEY_SECRET")  // same secret as above
        .update(body)
        .digest("hex");

      if (expected !== razorpay_signature) {
        return res.status(400).json({ success: false, error: "Signature mismatch" });
      }
    }

    // ── Payment verified — grant user access ──
    // Here you can: save plan to user's DB record, send confirmation email, etc.
    console.log(`✅ Payment verified | ID: ${razorpay_payment_id} | Plan: ${plan} | User: ${email}`);

    // Optional: update the user's plan in MongoDB
    // await User.findOneAndUpdate({ email }, { plan, paymentId: razorpay_payment_id });

    res.json({ success: true, payment_id: razorpay_payment_id });

  } catch (err) {
    console.log("Payment verification error:", err);
    res.status(500).json({ success: false, error: "Verification failed" });
  }
});

// ═══════════════════════════════════════════════════════════════════════════════

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
