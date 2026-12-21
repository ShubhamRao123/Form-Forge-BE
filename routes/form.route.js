const express = require("express");
const mongoose = require("mongoose");
const Folder = require("../schemas/folder.schema");
const Form = require("../schemas/form.schema");
const FormSubmission = require("../schemas/form-submission.schema");
const CollaborationRequest = require("../schemas/collaboration-request.schema");
const requireAuth = require("../middleware/auth");
const createCacheMiddleware = require("../middleware/cache");
const { invalidateCache } = require("../middleware/cache");

const router = express.Router();
const cacheForms = createCacheMiddleware("forms", 60);
const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:jpeg|png|gif|webp);base64,[A-Za-z0-9+/]+=*$/;
const pageOptions = (query) => {
    const limit = Number.parseInt(query.limit, 10);
    const skip = Number.parseInt(query.skip, 10);
    return {
        limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50,
        skip: Number.isInteger(skip) && skip > 0 ? skip : 0
    };
};
const accessibleOwnerId = async (req, res) => {
    const requestedOwnerId = req.query.ownerId;
    if (!requestedOwnerId) {
        return req.user._id;
    }
    if (!mongoose.isValidObjectId(requestedOwnerId)) {
        res.status(400).json({ message: "Invalid owner ID" });
        return null;
    }
    const ownerId = new mongoose.Types.ObjectId(requestedOwnerId);
    if (ownerId.equals(req.user._id)) {
        return ownerId;
    }
    const connection = await CollaborationRequest.exists({
        status: "accepted",
        $or: [
            { from: req.user._id, to: ownerId },
            { from: ownerId, to: req.user._id }
        ]
    });
    if (!connection) {
        res.status(403).json({ message: "An accepted collaboration is required" });
        return null;
    }
    return ownerId;
};

router.get("/public/:shareToken", async (req, res) => {
    try {
        const form = await Form.findOne({
            shareToken: req.params.shareToken,
            status: "published"
        }).select("formID shareToken name description inputs settings").lean();
        if (!form) {
            return res.status(404).json({ message: "Published form not found" });
        }
        form.inputs = form.inputs.map((input, index) => ({
            ...input,
            fieldID: input.fieldID || `legacy-${index}`
        }));
        return res.status(200).json({ form });
    } catch (error) {
        console.error("Public form lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/public/:shareToken/submissions", async (req, res) => {
    try {
        const form = await Form.findOne({
            shareToken: req.params.shareToken,
            status: "published"
        }).select("_id formID inputs").lean();
        if (!form) {
            return res.status(404).json({ message: "Published form not found" });
        }

        const submittedAnswers = req.body?.answers;
        if (!submittedAnswers || typeof submittedAnswers !== "object" || Array.isArray(submittedAnswers)) {
            return res.status(400).json({ message: "Form answers must be provided" });
        }

        const answers = [];
        for (const [index, input] of form.inputs.entries()) {
            const fieldID = input.fieldID || `legacy-${index}`;
            const value = submittedAnswers[fieldID];
            if (input.type === "Heading" || input.type === "Image") {
                continue;
            }
            if (input.required && (value === undefined || value === null || value === "")) {
                return res.status(400).json({ message: `${input.label || "A required field"} is required` });
            }
            if (value !== undefined) {
                if (input.type === "ImageUpload" && value !== "" &&
                    (typeof value !== "string" || value.length > 7_000_000 || !IMAGE_DATA_URL_PATTERN.test(value))) {
                    return res.status(400).json({ message: "Please upload a valid image smaller than 5 MB" });
                }
                if (input.type !== "ImageUpload" && typeof value !== "string" && typeof value !== "boolean" && typeof value !== "number") {
                    return res.status(400).json({ message: "Invalid answer value" });
                }
                answers.push({ fieldID, value });
            }
        }

        const submission = await FormSubmission.create({ form: form._id, formID: form.formID, answers });
        return res.status(201).json({ submission: { _id: submission._id, createdAt: submission.createdAt } });
    } catch (error) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        console.error("Form submission failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.use(requireAuth);

router.get("/all", cacheForms, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const forms = await Form.find({ createdBy: req.user._id })
            .sort({ updatedAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ forms, limit, skip });
    } catch (error) {
        console.error("Workspace form listing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/", async (req, res) => {
    try {
        const { name, description = "", settings, status } = req.body;
        const inputs = req.body.inputs ?? req.body.elements ?? [];
        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Form name is required" });
        }
        if (!Array.isArray(inputs)) {
            return res.status(400).json({ message: "Form inputs must be an array" });
        }

        const form = await Form.create({
            createdBy: req.user._id,
            name: name.trim(),
            description,
            inputs,
            settings,
            status
        });
        await invalidateCache(req.user._id, "forms");
        return res.status(201).json({ form });
    } catch (error) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        console.error("Standalone form creation failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/", cacheForms, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const forms = await Form.find({
            createdBy: req.user._id,
            $or: [{ folderID: { $exists: false } }, { folderID: null }]
        })
            .sort({ updatedAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ forms, limit, skip });
    } catch (error) {
        console.error("Standalone form listing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/folders", async (req, res) => {
    try {
        const { name, description = "" } = req.body;
        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Folder name is required" });
        }

        const folder = await Folder.create({
            name: name.trim(),
            description,
            owner: req.user._id
        });
        await invalidateCache(req.user._id, "forms");
        return res.status(201).json({ folder });
    } catch (error) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        console.error("Folder creation failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/folders", cacheForms, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const folders = await Folder.find({ owner: req.user._id })
            .sort({ updatedAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ folders, limit, skip });
    } catch (error) {
        console.error("Folder listing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/folders/:folderId", cacheForms, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.folderId)) {
            return res.status(400).json({ message: "Invalid folder ID" });
        }
        const folder = await Folder.findOne({
            _id: req.params.folderId,
            owner: req.user._id
        }).lean();
        if (!folder) {
            return res.status(404).json({ message: "Folder not found" });
        }
        return res.status(200).json({ folder });
    } catch (error) {
        console.error("Folder lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/folders/:folderId/forms", async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.folderId)) {
            return res.status(400).json({ message: "Invalid folder ID" });
        }
        const folder = await Folder.findOne({
            _id: req.params.folderId,
            owner: req.user._id
        }).select("_id");
        if (!folder) {
            return res.status(404).json({ message: "Folder not found" });
        }

        const { name, description = "", settings, status } = req.body;
        const inputs = req.body.inputs ?? req.body.elements ?? [];
        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Form name is required" });
        }
        if (!Array.isArray(inputs)) {
            return res.status(400).json({ message: "Form inputs must be an array" });
        }

        const form = await Form.create({
            folderID: folder._id,
            createdBy: req.user._id,
            name: name.trim(),
            description,
            inputs,
            settings,
            status
        });
        await invalidateCache(req.user._id, "forms");
        return res.status(201).json({ form });
    } catch (error) {
        if (error.name === "ValidationError") {
            return res.status(400).json({ message: error.message });
        }
        console.error("Form creation failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/folders/:folderId/forms", cacheForms, async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.folderId)) {
            return res.status(400).json({ message: "Invalid folder ID" });
        }
        const folder = await Folder.findOne({
            _id: req.params.folderId,
            owner: req.user._id
        }).select("_id");
        if (!folder) {
            return res.status(404).json({ message: "Folder not found" });
        }

        const { limit, skip } = pageOptions(req.query);
        const forms = await Form.find({ folderID: folder._id })
            .sort({ updatedAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ forms, limit, skip });
    } catch (error) {
        console.error("Form listing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/:formID", cacheForms, async (req, res) => {
    try {
        const ownerId = await accessibleOwnerId(req, res);
        if (!ownerId) return;
        const form = await Form.findOne({
            formID: req.params.formID,
            createdBy: ownerId
        }).lean();
        if (!form) {
            return res.status(404).json({ message: "Form not found" });
        }
        return res.status(200).json({ form });
    } catch (error) {
        console.error("Form lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.post("/:formID/publish", async (req, res) => {
    try {
        const ownerId = await accessibleOwnerId(req, res);
        if (!ownerId) return;
        const form = await Form.findOne({ formID: req.params.formID, createdBy: ownerId });
        if (!form) {
            return res.status(404).json({ message: "Form not found" });
        }
        if (!form.shareToken) {
            form.shareToken = require("crypto").randomUUID();
        }
        form.status = "published";
        await form.save();
        await Promise.all([
            invalidateCache(req.user._id, "forms"),
            invalidateCache(ownerId, "forms")
        ]);
        return res.status(200).json({ form });
    } catch (error) {
        console.error("Form publishing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/:formID/submissions", async (req, res) => {
    try {
        const ownerId = await accessibleOwnerId(req, res);
        if (!ownerId) return;
        const form = await Form.findOne({ formID: req.params.formID, createdBy: ownerId })
            .select("_id formID name inputs")
            .lean();
        if (!form) {
            return res.status(404).json({ message: "Form not found" });
        }
        const submissions = await FormSubmission.find({ formID: form.formID })
            .sort({ createdAt: -1 })
            .lean();
        return res.status(200).json({ form, submissions });
    } catch (error) {
        console.error("Form submissions lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.put("/:formID", async (req, res) => {
    try {
        const ownerId = await accessibleOwnerId(req, res);
        if (!ownerId) return;
        const { name, description = "", inputs } = req.body;
        if (typeof name !== "string" || !name.trim()) {
            return res.status(400).json({ message: "Form name is required" });
        }
        if (!Array.isArray(inputs)) {
            return res.status(400).json({ message: "Form inputs must be an array" });
        }

        const form = await Form.findOneAndUpdate(
            { formID: req.params.formID, createdBy: ownerId },
            { $set: { name: name.trim(), description, inputs } },
            { new: true, runValidators: true }
        );
        if (!form) {
            return res.status(404).json({ message: "Form not found" });
        }

        await Promise.all([
            invalidateCache(req.user._id, "forms"),
            invalidateCache(ownerId, "forms")
        ]);
        return res.status(200).json({ form });
    } catch (error) {
        if (error.name === "ValidationError" || error.name === "CastError") {
            return res.status(400).json({ message: error.message });
        }
        console.error("Form update failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;
