const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema({
  adminId: { type: String, unique: true, sparse: true },
  userId: { type: String, unique: true, sparse: true },
  token: { type: String, required: true },
  lastActiveAt: { type: Date, default: Date.now },
});


module.exports = mongoose.model("Session", sessionSchema);
