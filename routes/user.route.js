const express = require("express");
const router = express.Router();
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const User = require("../schemas/user.schema");
const cacheMiddleware = require("../middleware/cache")("users", 60);

require("dotenv").config();

const normalizeEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");

router.post("/signup", async (req, res) => {
    try {
        const { password, name, phone } = req.body;
        const email = normalizeEmail(req.body.email);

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
        const token = jwt.sign({ email }, process.env.JWT_SECRET, { expiresIn: "1d" });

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
        const { password } = req.body;
        const email = normalizeEmail(req.body.email);
        if (!email || typeof password !== "string") {
            return res.status(400).json({ message: "Email and password are required" });
        }

        const user = await User.findOne({ email }).select("+password");
        if (!user || !(await bcrypt.compare(password, user.password))) {
            return res.status(401).json({ message: "Invalid email or password" });
        }

        const token = jwt.sign({ email }, process.env.JWT_SECRET, { expiresIn: "1d" });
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

module.exports = router;
