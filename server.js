const dotenv = require('dotenv');
const http = require('http');

// Load environment variables first
dotenv.config();

const connectDB = require('./config/db');
const { initFirebase } = require('./config/firebase');
const app = require('./app');
const { initializeSocket } = require('./socket/socketManager');

// Global Uncaught Exception Handler
process.on('uncaughtException', (error) => {
  console.error('[CRITICAL] Uncaught Exception encountered:', {
    message: error.message,
    stack: error.stack,
  });
});

// Global Unhandled Rejection Handler
process.on('unhandledRejection', (reason) => {
  console.error('[CRITICAL] Unhandled Promise Rejection encountered:', {
    reason: reason instanceof Error ? reason.message : reason,
    stack: reason instanceof Error ? reason.stack : undefined,
  });
});

// Connect to MongoDB
connectDB();

// Initialize Firebase Cloud Messaging (FCM)
initFirebase();

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO (real-time Chat & Notifications)
try {
  initializeSocket(server);
} catch (sockErr) {
  console.error('[Socket.IO] Failed to initialize:', sockErr.message);
}

// Graceful shutdown
const shutdown = (signal) => {
  console.log(`${signal} received. Shutting down gracefully...`);
  server.close(() => {
    console.log('Server closed.');
    process.exit(0);
  });
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Start the Server
const PORT = process.env.PORT || 5001;
server.listen(PORT, '0.0.0.0', () => {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log(`🚀 ChatPie Server running in ${process.env.NODE_ENV || 'development'} mode`);
  console.log(`📡 Port: ${PORT}`);
  console.log(`🌐 API: http://localhost:${PORT}/api`);
  console.log(`🔐 Auth: http://localhost:${PORT}/api/users/auth`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
});
