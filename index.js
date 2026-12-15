const express = require("express"); 
const app = express(); 
const mongoose = require("mongoose"); 
const cors = require("cors"); 
app.use(cors());

require("dotenv").config();  
const PORT = process.env.PORT; 
const MONGO_URL = process.env.MONGO_URL;

const userRoutes = require("./routes/user.route"); 

app.use(express.json()); 
app.use(express.urlencoded({extended: true}));

app.get("/", (req, res) => {
    res.send("Hello World"); 
}); 

app.use("/api/user", userRoutes); 

app.listen(PORT, () => {
    console.log("Server is running on port 3000"); 
    mongoose
        .connect(MONGO_URL, {})
        .then(() => {console.log("Connected to mongodb")})
        .catch((error) => {console.log("error in connecting to mongodb", error)})
}); 