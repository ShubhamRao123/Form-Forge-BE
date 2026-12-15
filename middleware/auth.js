const jwt = require("jsonwebtoken");
const User = require("../schemas/user.schema");

const requireAuth = async (req, res, next) => {
    const authorization = req.get("authorization");
    const token = authorization?.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : null;

    if (!token) {
        return res.status(401).json({ message: "Authentication required" });
    }

    if (!process.env.JWT_SECRET) {
        console.error("JWT_SECRET is not configured");
        return res.status(500).json({ message: "Server configuration error" });
    }

    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        if (typeof payload === "string" || typeof payload.email !== "string") {
            return res.status(401).json({ message: "Invalid or expired token" });
        }

        const user = await User.findOne({ email: payload.email }).select("_id email name");
        if (!user) {
            return res.status(401).json({ message: "User no longer exists" });
        }

        req.user = user;
        return next();
    } catch (error) {
        if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError") {
            return res.status(401).json({ message: "Invalid or expired token" });
        }

        console.error("Authentication failed:", error);
        return res.status(500).json({ message: "Server error" });
    }
};

module.exports = requireAuth;
