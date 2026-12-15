const mongoose = require("mongoose");

const FolderSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 120
        },
        description: {
            type: String,
            default: "",
            maxlength: 500
        },
        owner: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    { timestamps: true }
);

FolderSchema.index({ owner: 1, updatedAt: -1 });

module.exports = mongoose.model("Folder", FolderSchema);
