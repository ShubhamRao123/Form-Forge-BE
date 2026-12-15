const mongoose = require("mongoose");

const CollaborationRequestSchema = new mongoose.Schema(
    {
        from: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        to: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        status: {
            type: String,
            enum: ["pending", "accepted", "declined"],
            default: "pending"
        },
        respondedAt: { type: Date, default: null }
    },
    { timestamps: true }
);

CollaborationRequestSchema.index({ from: 1, to: 1 }, { unique: true });
CollaborationRequestSchema.index({ to: 1, status: 1, createdAt: -1 });
CollaborationRequestSchema.index({ from: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("CollaborationRequest", CollaborationRequestSchema);
