const mongoose = require("mongoose");

const FormAnswerSchema = new mongoose.Schema(
    {
        fieldID: { type: String, required: true },
        value: { type: mongoose.Schema.Types.Mixed, default: null }
    },
    { _id: false }
);

const FormSubmissionSchema = new mongoose.Schema(
    {
        formID: {
            type: String,
            required: true,
            index: true
        },
        form: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Form",
            required: true
        },
        answers: { type: [FormAnswerSchema], default: [] }
    },
    { timestamps: true }
);

FormSubmissionSchema.index({ formID: 1, createdAt: -1 });

module.exports = mongoose.model("FormSubmission", FormSubmissionSchema);
