const mongoose = require("mongoose");

const UserSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true
        },
        password: { type: String, select: false },
        phone: { type: String, trim: true },
        language: {
            type: String,
            enum: ["en", "hi", "kn", "ta", "ml", "te", "bn", "mr", "gu"],
            default: "en"
        },
        googleId: { type: String, unique: true, sparse: true, select: false }
    },
    { timestamps: true }
);

module.exports = mongoose.model("User", UserSchema);