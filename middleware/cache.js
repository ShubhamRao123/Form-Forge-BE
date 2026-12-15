
const redisClient = require("../config/redis");

const createCacheMiddleware = (namespace, ttlSeconds = 60) => async (req, res, next) => {
    if (req.method !== "GET") {
        return next();
    }

    const userId = req.user?._id?.toString() || "public";
    const cacheKey = `cache:${userId}:${namespace}:${req.originalUrl}`;

    try {
        const cachedData = await redisClient.get(cacheKey);
        if (cachedData) {
            res.setHeader("X-Cache", "HIT");
            return res.status(200).json(JSON.parse(cachedData));
        }

        res.setHeader("X-Cache", "MISS");
        const originalJson = res.json.bind(res);
        res.json = (data) => {
            if (res.statusCode >= 200 && res.statusCode < 300) {
                redisClient
                    .setEx(cacheKey, ttlSeconds, JSON.stringify(data))
                    .catch((error) => console.error("Redis cache save failed:", error));
            }
            return originalJson(data);
        };

        return next();
    } catch (error) {
        console.error("Redis cache read failed:", error);
        return next();
    }
};

const invalidateCache = async (userId, namespace) => {
    const pattern = `cache:${userId}:${namespace}:*`;

    try {
        for await (const keys of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
            if (keys.length > 0) {
                await redisClient.del(keys);
            }
        }
    } catch (error) {
        console.error(`Redis cache invalidation failed for ${namespace}:`, error);
    }
};

module.exports = createCacheMiddleware;
module.exports.invalidateCache = invalidateCache;
