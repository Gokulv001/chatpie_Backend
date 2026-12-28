const Count = require("../models/countSchema"); 


const generateSequentialId = async (type, prefix) => {
  const counterId = `${type}`;

  const counter = await Count.findOneAndUpdate(
    { id: counterId },
    { $inc: { seq: 1 } },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    }
  );

  const nextSeq = counter.seq;
  return `${prefix}${String(nextSeq).padStart(4, "0")}`;
};

module.exports = generateSequentialId;
