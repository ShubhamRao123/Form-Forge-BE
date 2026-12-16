const mongoose = require("mongoose");

const AuthOtpSchema = new mongoose.Schema(
    {
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        otpHash: { type: String, required: true, select: false },
        attempts: { type: Number, required: true, default: 0 },
        lastSentAt: { type: Date, required: true },
        expiresAt: { type: Date, required: true }
    },
    { timestamps: true }
);

AuthOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("AuthOtp", AuthOtpSchema);
