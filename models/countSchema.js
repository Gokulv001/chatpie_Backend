const mongoose = require("mongoose");

const countSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true, // important for each counter (order, user, etc.)
    },
    seq: {
      type: Number,
      default: 0, // starts from 0, then increments
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("Count", countSchema);