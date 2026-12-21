const express = require("express");
const mongoose = require("mongoose");
const CollaborationRequest = require("../schemas/collaboration-request.schema");
const User = require("../schemas/user.schema");
const Folder = require("../schemas/folder.schema");
const Form = require("../schemas/form.schema");
const requireAuth = require("../middleware/auth");
const createCacheMiddleware = require("../middleware/cache");
const { invalidateCache } = require("../middleware/cache");

const router = express.Router();
const cacheCollaboration = createCacheMiddleware("collaboration", 30);
const pageOptions = (query) => {
    const limit = Number.parseInt(query.limit, 10);
    const skip = Number.parseInt(query.skip, 10);
    return {
        limit: Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 50,
        skip: Number.isInteger(skip) && skip > 0 ? skip : 0
    };
};

router.use(requireAuth);

router.post("/requests", async (req, res) => {
    try {
        const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!email) {
            return res.status(400).json({ message: "Recipient email is required" });
        }
        if (email === req.user.email) {
            return res.status(400).json({ message: "You cannot send a request to yourself" });
        }

        const recipient = await User.findOne({ email }).select("_id name email");
        if (!recipient) {
            return res.status(404).json({ message: "User not found" });
        }

        const existingActiveRequest = await CollaborationRequest.findOne({
            status: { $in: ["pending", "accepted"] },
            $or: [
                { from: req.user._id, to: recipient._id },
                { from: recipient._id, to: req.user._id }
            ]
        });
        if (existingActiveRequest) {
            const message = existingActiveRequest.status === "accepted"
                ? "You are already connected"
                : existingActiveRequest.from.equals(req.user._id)
                    ? "A request is already pending"
                    : "This user has already sent you a request";
            return res.status(409).json({ message, request: existingActiveRequest });
        }

        const previousRequest = await CollaborationRequest.findOne({
            from: req.user._id,
            to: recipient._id
        });
        const request = previousRequest
            ? await CollaborationRequest.findOneAndUpdate(
                { _id: previousRequest._id, status: "declined" },
                { $set: { status: "pending", respondedAt: null } },
                { new: true }
            )
            : await CollaborationRequest.create({ from: req.user._id, to: recipient._id });

        if (!request) {
            return res.status(409).json({ message: "Request status changed; please retry" });
        }
        await Promise.all([
            invalidateCache(req.user._id, "collaboration"),
            invalidateCache(recipient._id, "collaboration")
        ]);
        return res.status(201).json({ request });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "A request between these users already exists" });
        }
        console.error("Collaboration request creation failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/requests/pending", cacheCollaboration, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const requests = await CollaborationRequest.find({
            to: req.user._id,
            status: "pending"
        })
            .populate("from", "name email")
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ requests, limit, skip });
    } catch (error) {
        console.error("Pending request lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/requests/sent", cacheCollaboration, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const requests = await CollaborationRequest.find({ from: req.user._id })
            .populate("to", "name email")
            .sort({ createdAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ requests, limit, skip });
    } catch (error) {
        console.error("Sent request lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.patch("/requests/:requestId/respond", async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.requestId)) {
            return res.status(400).json({ message: "Invalid request ID" });
        }
        const { status } = req.body;
        if (!["accepted", "declined"].includes(status)) {
            return res.status(400).json({ message: "Status must be accepted or declined" });
        }

        const request = await CollaborationRequest.findOneAndUpdate(
            {
                _id: req.params.requestId,
                to: req.user._id,
                status: "pending"
            },
            { $set: { status, respondedAt: new Date() } },
            { new: true }
        ).populate("from", "name email");
        if (!request) {
            return res.status(404).json({ message: "Pending request not found" });
        }

        await Promise.all([
            invalidateCache(req.user._id, "collaboration"),
            invalidateCache(request.from._id, "collaboration")
        ]);
        return res.status(200).json({ request });
    } catch (error) {
        console.error("Collaboration request response failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/connections", cacheCollaboration, async (req, res) => {
    try {
        const { limit, skip } = pageOptions(req.query);
        const requests = await CollaborationRequest.find({
            status: "accepted",
            $or: [{ from: req.user._id }, { to: req.user._id }]
        })
            .populate("from", "name email")
            .populate("to", "name email")
            .sort({ respondedAt: -1, _id: -1 })
            .skip(skip)
            .limit(limit)
            .lean();
        return res.status(200).json({ connections: requests, limit, skip });
    } catch (error) {
        console.error("Connection listing failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

router.get("/workspace/:userId", async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.userId)) {
            return res.status(400).json({ message: "Invalid user ID" });
        }

        const userId = new mongoose.Types.ObjectId(req.params.userId);
        if (!userId.equals(req.user._id)) {
            const connection = await CollaborationRequest.exists({
                status: "accepted",
                $or: [
                    { from: req.user._id, to: userId },
                    { from: userId, to: req.user._id }
                ]
            });
            if (!connection) {
                return res.status(403).json({ message: "An accepted collaboration is required" });
            }
        }

        const owner = await User.findById(userId).select("_id name email").lean();
        if (!owner) {
            return res.status(404).json({ message: "User not found" });
        }

        const { limit, skip } = pageOptions(req.query);
        const [folders, forms] = await Promise.all([
            Folder.find({ owner: userId })
                .sort({ updatedAt: -1, _id: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Form.find({ createdBy: userId })
                .sort({ updatedAt: -1, _id: -1 })
                .skip(skip)
                .limit(limit)
                .lean()
        ]);
        return res.status(200).json({ owner, folders, forms, limit, skip });
    } catch (error) {
        console.error("Collaborator workspace lookup failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
});

module.exports = router;
