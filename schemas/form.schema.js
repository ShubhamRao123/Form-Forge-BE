const crypto = require("crypto");
const mongoose = require("mongoose");

const FormElementSchema = new mongoose.Schema(
    {
        type: { type: String, required: true, trim: true },
        fieldID: { type: String, default: () => crypto.randomUUID() },
        content: { type: String, default: "" },
        imageUrl: { type: String, default: "" },
        altText: { type: String, default: "" },
        label: { type: String, default: "" },
        placeholder: { type: String, default: "" },
        inputType: { type: String, default: "" },
        options: { type: [mongoose.Schema.Types.Mixed], default: [] },
        required: { type: Boolean, default: false },
        helpText: { type: String, default: "" },
        defaultValue: { type: mongoose.Schema.Types.Mixed, default: null },
        validation: { type: mongoose.Schema.Types.Mixed, default: null },
        minLength: { type: Number, min: 0 },
        maxLength: { type: Number, min: 0 },
        min: { type: Number },
        max: { type: Number },
        rows: { type: Number, min: 1 },
        order: { type: Number, default: 0, min: 0 }
    },
    { _id: false }
);

const FormSchema = new mongoose.Schema(
    {
        folderID: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Folder"
        },
        formID: {
            type: String,
            required: true,
            unique: true,
            default: () => crypto.randomUUID()
        },
        shareToken: {
            type: String,
            default: () => crypto.randomUUID()
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        name: { type: String, required: true, trim: true, maxlength: 120 },
        description: { type: String, default: "", maxlength: 1000 },
        inputs: { type: [FormElementSchema], default: [] },
        settings: {
            submitButtonText: { type: String, default: "Submit" },
            successMessage: { type: String, default: "Your response has been recorded." },
            allowMultipleSubmissions: { type: Boolean, default: true },
            collectEmail: { type: Boolean, default: false }
        },
        status: {
            type: String,
            enum: ["draft", "published", "archived"],
            default: "draft"
        }
    },
    { timestamps: true }
);

FormSchema.index({ folderID: 1, updatedAt: -1 });
FormSchema.index({ createdBy: 1, updatedAt: -1 });
FormSchema.index({ shareToken: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Form", FormSchema);
