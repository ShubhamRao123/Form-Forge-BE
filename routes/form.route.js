const express = require("express");
const mongoose = require("mongoose");
const Folder = require("../schemas/folder.schema");
const Form = require("../schemas/form.schema");
const requireAuth = require("../middleware/auth");
const createCacheMiddleware = require("../middleware/cache");
const { invalidateCache } = require("../middleware/cache");

const router = express.Router();
const cacheForms = createCacheMiddleware("forms", 60);
const pageOptions = (query) => {
    const limit = Number.parseInt(query.limit, 10);
    const skip = Number.parseInt(query.skip, 10);
    return {
        limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50,
        skip: Number.isInteger(skip) && skip > 0 ? skip : 0
    };
};

router.use(requireAuth);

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
        const form = await Form.findOne({
            formID: req.params.formID,
            createdBy: req.user._id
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

module.exports = router;
