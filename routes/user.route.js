const express = require("express"); 
const router = express.Router(); 
const User = require("../schemas/user.schema"); 
const bcrypt = require("bcrypt"); 
const jwt = require("jsonwebtoken"); 
require("dotenv").config(); 

const JWT_SECRET = process.env.JWT_SECRET; 

router.post("/signup", async (req, res) => {
    try {
        const {email, password, name, phone} = req.body; 

        if(!email || !password || !name || !phone){
            return res.status(400).json({message: "All fields are required"});
        }

        const isUserExit = await User.findOne({email}); 
        if(isUserExit) return res.status(400).json({message: "User already exist"}); 

        const hassedPassword = bcrypt.hashSync(password, 10); 
        const newUser = await new User({
            email, 
            password: hassedPassword, 
            phone, 
            name
        }).save(); 

        const token = jwt.sign({email}, JWT_SECRET); 
        res
            .status(201)
            .json({message: "User created successfully!", token, id: newUser._id}); 
    } catch (error) {
        console.log(error); 
        res.status(500).json({message: "Server error"}); 
    }
})

router.post("/signin", async (req, res) => {
    try{
        const {email, password} = req.body; 
        const user = await User.findOne({email});
        if(!user){
            res.status(401).json({message: "Ivalid email"}); 
        } 

        const isPasswordCorrect = await bcrypt.compare(password, user.password); 
        if(!isPasswordCorrect){
            res.status(401).json({message: "Incorrect password"}); 
        }
        const token = jwt.sign({email}, JWT_SECRET); 
        return res.status(201).json({message: "Login successfully!", token, id: user._id}); 
    }catch(error){
        console.log(error); 
        res.status(500).json({message: "Server error!"}); 
    }
})

module.exports = router; 