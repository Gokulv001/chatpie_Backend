const express = require('express');
const path = require('path');
const cors = require('cors');
const loadModules = require('./moduleLoader');

const app = express();

// Middleware (10mb limit supports Base64 image uploads)
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Health check
app.get('/', (req, res) => {
  res.status(200).json({
    success: true,
    message: 'ChatPie Backend API is running',
  });
});

// Auto-load all modules from ./Modules/*/index.js
loadModules(app);

// 404 handler
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
  });
});

module.exports = app;
