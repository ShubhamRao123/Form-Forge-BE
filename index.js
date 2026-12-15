const express = require("express"); 
const app = express(); 
const mongoose = require("mongoose"); 
const cors = require("cors"); 
require("dotenv").config();  

// Initialize Redis connection
require("./config/redis");

const PORT = process.env.PORT; 
const MONGO_URL = process.env.MONGO_URL;

const userRoutes = require("./routes/user.route"); 
const formRoutes = require("./routes/form.route");
const collaborationRoutes = require("./routes/collaboration.route");

app.use(cors());
app.use(express.json()); 
app.use(express.urlencoded({ extended: true }));

app.get("/", (req, res) => {
    res.send("Hello World"); 
}); 

app.use("/api/user", userRoutes); 
app.use("/api/forms", formRoutes);
app.use("/api/collaboration", collaborationRoutes);


const redisClient = require("./config/redis");

const startServer = async () => {
    try {
        await mongoose.connect(MONGO_URL);
        console.log("Connected to MongoDB");

        await redisClient.connect();
        console.log("Connected to Redis");

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });

    } catch (error) {
        console.error("Server startup failed:", error);
        process.exit(1);
    }
};

startServer();
