const jwt = require("jsonwebtoken");
const Session = require("../models/SessionSchema");
const dotenv = require("dotenv");

dotenv.config();

const validateSession = async (req, res, next) => {
  try {
    // Extract token
    const authHeader = req.header("Authorization");

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        message: "Access Denied: No Token Provided",
      });
    }

    const token = authHeader.split(" ")[1];

    let decoded;

    try {
      // Verify token
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (err) {
      // 🔴 Handle Token Expired separately
      if (err.name === "TokenExpiredError") {
        return res.status(401).json({
          message: "Token Expired",
          expiredAt: err.expiredAt,
        });
      }

      // 🔴 Handle invalid token
      return res.status(401).json({
        message: "Invalid Token",
      });
    }

    // Build session query
    const sessionQuery = {
      token: token,
    };

    if (decoded.adminId) {
      sessionQuery.adminId = decoded.adminId;
    }

    if (decoded.userId) {
      sessionQuery.userId = decoded.userId;
    }

    // Find active session
    const session = await Session.findOne(sessionQuery);

    if (!session) {
      return res.status(401).json({
        message: "No active session found",
      });
    }

    // Update last activity
    session.lastActiveAt = new Date();
    await session.save();

    // Attach user info
    if (decoded.adminId) {
      req.user = {
        role: "admin",
        adminId: String(decoded.adminId),
      };
    }

    if (decoded.userId) {
      req.user = {
        role: "user",
        userId: String(decoded.userId),
      };
    }

    next();
  } catch (error) {
    console.error("Session validation error:", error);

    return res.status(500).json({
      message: "Server Error",
      error: error.message,
    });
  }
};

module.exports = validateSession;