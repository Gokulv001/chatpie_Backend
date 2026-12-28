const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  signUp,
  signIn,
  googleAuth,
  checkUsername,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  getMe,
  signOut,
} = require('./auth.controller');

// Public auth routes
router.post('/signup', signUp);
router.post('/signin', signIn);
router.post('/google', googleAuth);
router.get('/check-username', checkUsername);

// Forgot / Reset password routes (OTP via email)
router.post('/forgot-password', forgotPassword);
router.post('/verify-reset-otp', verifyResetOtp);
router.post('/reset-password', resetPassword);

// Protected auth routes
router.get('/me', validateSession, getMe);
router.post('/signout', validateSession, signOut);

module.exports = router;
