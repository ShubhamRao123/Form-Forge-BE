const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const { OAuth2Client } = require("google-auth-library");
const { rateLimit } = require("express-rate-limit");
const { RedisStore } = require("rate-limit-redis");
const User = require("../schemas/user.schema");
const AuthOtp = require("../schemas/auth-otp.schema");
const requireAuth = require("../middleware/auth");
const cacheMiddleware = require("../middleware/cache")("users", 60);
const redisClient = require("../config/redis");

require("dotenv").config();

const normalizeEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");
const OTP_LIFETIME_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const googleClient = new OAuth2Client();
const otpRequestLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: new RedisStore({
        prefix: "rl:auth:otp-request:",
        sendCommand: (...args) => redisClient.sendCommand(args)
    })
});
const otpVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    store: new RedisStore({
        prefix: "rl:auth:otp-verify:",
        sendCommand: (...args) => redisClient.sendCommand(args)
    })
});
const googleSignInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: new RedisStore({
        prefix: "rl:auth:google:",
        sendCommand: (...args) => redisClient.sendCommand(args)
    })
});

const jwtSecretConfigured = (res) => {
    if (process.env.JWT_SECRET) {
        return true;
    }
    console.error("JWT_SECRET is not configured");
    res.status(500).json({ message: "Server configuration error" });
    return false;
};

const createToken = (user) => jwt.sign(
    { email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
);

const otpHash = (email, otp) => crypto
    .createHmac("sha256", process.env.OTP_SECRET || process.env.JWT_SECRET)
    .update(`${email}:${otp}`)
    .digest("hex");

const sendOtpEmail = async (email, otp) => {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
            "api-key": process.env.BREVO_API_KEY,
            "content-type": "application/json",
            accept: "application/json"
        },
        body: JSON.stringify({
            sender: {
                email: process.env.BREVO_SENDER_EMAIL,
                name: process.env.BREVO_SENDER_NAME || "FormForge"
            },
            to: [{ email }],
            subject: "Your FormForge sign-in code",
            textContent: `Your sign-in code is ${otp}. It expires in 10 minutes. If you did not request this code, you can ignore this email.`,
            htmlContent: `<p>Your FormForge sign-in code is <strong>${otp}</strong>.</p><p>It expires in 10 minutes. If you did not request this code, you can ignore this email.</p>`
        }),
        signal: AbortSignal.timeout(10000)
    });

    if (!response.ok) {
        console.error(`Brevo email request failed with status ${response.status}`);
        throw new Error("Email provider request failed");
    }
};

const genericOtpResponse = (res) => res.status(200).json({
    message: "If the email is registered, a sign-in code has been sent."
});

router.post("/signup", async (req, res) => {
    try {
        if (!jwtSecretConfigured(res)) {
            return;
        }
        const { password, name, phone } = req.body || {};
        const email = normalizeEmail(req.body?.email);

        if (!email || typeof password !== "string" || !name || !phone) {
            return res.status(400).json({ message: "All fields are required" });
        }
        if (password.length < 8) {
            return res.status(400).json({ message: "Password must be at least 8 characters" });
        }

        const existingUser = await User.findOne({ email }).select("_id");
        if (existingUser) {
            return res.status(409).json({ message: "User already exists" });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = await User.create({ email, password: hashedPassword, phone, name });
        const token = createToken(newUser);

        return res.status(201).json({
            message: "User created successfully!",
            token,
            id: newUser._id
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "User already exists" });
        }
        console.error("Signup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/signin", async (req, res) => {
    try {
        if (!jwtSecretConfigured(res)) {
            return;
        }
        const password = req.body?.password;
        const email = normalizeEmail(req.body?.email);
        if (!email || typeof password !== "string") {
            return res.status(400).json({ message: "Email and password are required" });
        }

        const user = await User.findOne({ email }).select("+password");
        if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const token = createToken(user);
        return res.status(200).json({
            message: "Login successfully!",
            token,
            id: user._id
        });
    } catch (error) {
        console.error("Signin failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/otp/request", otpRequestLimiter, async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);
        if (!email) {
            return res.status(400).json({ message: "Email is required" });
        }
        if (!process.env.BREVO_API_KEY || !process.env.BREVO_SENDER_EMAIL) {
            console.error("Brevo email settings are not configured");
            return res.status(500).json({ message: "Email sign-in is not configured" });
        }
        if (!process.env.JWT_SECRET) {
            console.error("JWT_SECRET is not configured");
            return res.status(500).json({ message: "Server configuration error" });
        }

        const user = await User.findOne({ email }).select("_id");
        if (!user) {
            return genericOtpResponse(res);
        }

        const now = new Date();
        const otp = crypto.randomInt(100000, 1000000).toString();
        let challenge;
        try {
            challenge = await AuthOtp.findOneAndUpdate(
                { email, lastSentAt: { $lte: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS) } },
                {
                    $set: {
                        otpHash: otpHash(email, otp),
                        attempts: 0,
                        lastSentAt: now,
                        expiresAt: new Date(now.getTime() + OTP_LIFETIME_MS)
                    }
                },
                { new: true, upsert: true, setDefaultsOnInsert: true }
            ).select("+otpHash");
        } catch (error) {
            if (error.code === 11000) {
                return genericOtpResponse(res);
            }
            throw error;
        }

        try {
            await sendOtpEmail(email, otp);
        } catch (error) {
            await AuthOtp.deleteOne({ _id: challenge._id, otpHash: challenge.otpHash });
            console.error("OTP email delivery failed:", error.message);
            return res.status(502).json({ message: "Unable to send sign-in code" });
        }
        return genericOtpResponse(res);
    } catch (error) {
        console.error("OTP request failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/otp/verify", otpVerifyLimiter, async (req, res) => {
    try {
        if (!jwtSecretConfigured(res)) {
            return;
        }
        const email = normalizeEmail(req.body?.email);
        const otp = typeof req.body?.otp === "string" ? req.body.otp.trim() : "";
        if (!email || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({ message: "A valid email and 6-digit code are required" });
        }

        const now = new Date();
        const challenge = await AuthOtp.findOneAndUpdate(
            { email, expiresAt: { $gt: now }, attempts: { $lt: OTP_MAX_ATTEMPTS } },
            { $inc: { attempts: 1 } },
            { new: true }
        ).select("+otpHash");
        if (!challenge) {
            return res.status(401).json({ message: "Invalid or expired sign-in code" });
        }

        const expectedHash = Buffer.from(challenge.otpHash, "hex");
        const submittedHash = Buffer.from(otpHash(email, otp), "hex");
        if (!crypto.timingSafeEqual(expectedHash, submittedHash)) {
            return res.status(401).json({ message: "Invalid or expired sign-in code" });
        }

        const consumedChallenge = await AuthOtp.findOneAndDelete({
            _id: challenge._id,
            otpHash: challenge.otpHash,
            attempts: challenge.attempts,
            expiresAt: { $gt: now }
        });
        if (!consumedChallenge) {
            return res.status(401).json({ message: "Invalid or expired sign-in code" });
        }

        const user = await User.findOne({ email }).select("_id email");
        if (!user) {
            return res.status(401).json({ message: "Invalid or expired sign-in code" });
        }
        return res.status(200).json({
            message: "Login successfully!",
            token: createToken(user),
            id: user._id
        });
    } catch (error) {
        console.error("OTP verification failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/google", googleSignInLimiter, async (req, res) => {
    try {
        if (!jwtSecretConfigured(res)) {
            return;
        }
        const credential = typeof req.body?.credential === "string" ? req.body.credential : "";
        if (!credential) {
            return res.status(400).json({ message: "Google credential is required" });
        }
        if (!process.env.GOOGLE_CLIENT_ID) {
            console.error("GOOGLE_CLIENT_ID is not configured");
            return res.status(500).json({ message: "Google sign-in is not configured" });
        }

        let payload;
        try {
            const ticket = await googleClient.verifyIdToken({
                idToken: credential,
                audience: process.env.GOOGLE_CLIENT_ID
            });
            payload = ticket.getPayload();
        } catch {
            console.error("Google credential verification failed");
            return res.status(401).json({ message: "Invalid Google credential" });
        }

        const email = normalizeEmail(payload?.email);
        if (!email || payload.email_verified !== true || !payload.sub) {
            return res.status(401).json({ message: "Google account email must be verified" });
        }

        let user = await User.findOne({ googleId: payload.sub }).select("+googleId");
        if (!user) {
            user = await User.findOne({ email }).select("+googleId");
            if (!user) {
                try {
                    user = await User.create({
                        email,
                        name: payload.name || payload.given_name || email,
                        googleId: payload.sub
                    });
                } catch (error) {
                    if (error.code !== 11000) {
                        throw error;
                    }
                    user = await User.findOne({ email }).select("+googleId");
                    if (!user) {
                        return res.status(409).json({ message: "Google account is already linked" });
                    }
                }
            }

            if (user.googleId && user.googleId !== payload.sub) {
                return res.status(409).json({ message: "This email is linked to another Google account" });
            }
            if (!user.googleId) {
                try {
                    user = await User.findOneAndUpdate(
                        {
                            _id: user._id,
                            $or: [{ googleId: { $exists: false } }, { googleId: payload.sub }]
                        },
                        { $set: { googleId: payload.sub } },
                        { new: true }
                    ).select("+googleId");
                } catch (error) {
                    if (error.code !== 11000) {
                        throw error;
                    }
                    return res.status(409).json({ message: "Google account is already linked" });
                }
                if (!user) {
                    return res.status(409).json({ message: "This email is linked to another Google account" });
                }
            }
        }

        return res.status(200).json({
            message: "Login successfully!",
            token: createToken(user),
            id: user._id
        });
    } catch (error) {
        console.error("Google sign-in failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/profile/:email", cacheMiddleware, async (req, res) => {
    try {
        const email = normalizeEmail(req.params.email);
        const user = await User.findOne({ email }).select("name email phone");
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        return res.status(200).json({ user });
    } catch (error) {
        console.error("Profile lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/profile", requireAuth, async (req, res) => {
    try {
        const user = await User.findById(req.user._id).select("name email phone language");
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        return res.status(200).json({ user });
    } catch (error) {
        console.error("Authenticated profile lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.patch("/profile/language", requireAuth, async (req, res) => {
    try {
        const supportedLanguages = ["en", "hi", "kn", "ta", "ml", "te", "bn", "mr", "gu"];
        const language = req.body?.language;
        if (!supportedLanguages.includes(language)) {
            return res.status(400).json({ message: "Choose a supported language" });
        }
        const user = await User.findByIdAndUpdate(
            req.user._id,
            { $set: { language } },
            { new: true, runValidators: true }
        ).select("name email phone language");
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        return res.status(200).json({ user });
    } catch (error) {
        console.error("Profile language update failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;
