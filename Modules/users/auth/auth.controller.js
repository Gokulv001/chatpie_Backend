const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('./auth.schema');
const Session = require('../../../models/SessionSchema');
const generateSequentialId = require('../../../utils/generateId');
const sendOtpEmail = require('../../../utils/sentOtpEmail');

const USERNAME_REGEX = /^[a-z0-9._]{3,30}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_EXPIRY_MINUTES = 3;

const sanitizeUser = (user) => ({
  userId: user.userId,
  fullName: user.fullName,
  username: user.username,
  email: user.email,
  phone: user.phone || '',
  avatar: user.avatar || '',
  bio: user.bio || '',
  website: user.website || '',
  authProvider: user.authProvider,
  verified: Boolean(user.verified),
  followers: user.followersCount || 0,
  following: user.followingCount || 0,
  createdAt: user.createdAt,
});

const createTokenAndSession = async (userId) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured in environment variables');
  }

  const token = jwt.sign(
    { userId: String(userId), role: 'user' },
    secret,
    { expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
  );

  await Session.findOneAndUpdate(
    { userId: String(userId) },
    { token, lastActiveAt: new Date() },
    { upsert: true, new: true }
  );

  return token;
};

const normalizeUsername = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^@/, '');

/**
 * POST /api/users/auth/signup
 */
const signUp = async (req, res) => {
  try {
    const { fullName, username, email, phone, password } = req.body;

    if (!fullName?.trim() || !username?.trim() || !email?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: 'Full name, username, email, and password are required.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedUsername = normalizeUsername(username);
    const normalizedPhone = phone ? String(phone).trim() : undefined;

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
    }

    if (!USERNAME_REGEX.test(normalizedUsername)) {
      return res.status(400).json({
        success: false,
        message: 'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
      });
    }

    if (String(password).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.',
      });
    }

    const duplicateQuery = [
      { email: normalizedEmail },
      { username: normalizedUsername },
    ];
    if (normalizedPhone) {
      duplicateQuery.push({ phone: normalizedPhone });
    }

    const existingUser = await User.findOne({ $or: duplicateQuery });
    if (existingUser) {
      let conflictField = 'Account';
      if (existingUser.email === normalizedEmail) conflictField = 'Email';
      else if (existingUser.username === normalizedUsername) conflictField = 'Username';
      else if (normalizedPhone && existingUser.phone === normalizedPhone) conflictField = 'Phone number';

      return res.status(409).json({
        success: false,
        message: `${conflictField} is already registered.`,
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);
    const userId = await generateSequentialId('user', 'USR');

    const user = await User.create({
      userId,
      fullName: fullName.trim(),
      username: normalizedUsername,
      email: normalizedEmail,
      ...(normalizedPhone ? { phone: normalizedPhone } : {}),
      password: hashedPassword,
      authProvider: 'local',
    });

    const token = await createTokenAndSession(user.userId);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('SignUp error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while creating account.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/auth/signin
 * Accepts identifier (email, username, or phone) + password
 */
const signIn = async (req, res) => {
  try {
    const rawIdentifier = req.body.identifier || req.body.email || req.body.username;
    const { password } = req.body;

    if (!rawIdentifier?.trim() || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username/email/mobile number and password are required.',
      });
    }

    const identifier = rawIdentifier.trim();
    const lowerIdentifier = identifier.toLowerCase().replace(/^@/, '');

    const user = await User.findOne({
      $or: [
        { email: lowerIdentifier },
        { username: lowerIdentifier },
        { phone: identifier },
      ],
    }).select('+password');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials.',
      });
    }

    if (user.authProvider === 'google' && !user.password) {
      return res.status(400).json({
        success: false,
        message: 'This account uses Google Sign-In. Please continue with Google.',
      });
    }

    const isMatch = await bcrypt.compare(String(password), user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials.',
      });
    }

    const token = await createTokenAndSession(user.userId);

    return res.status(200).json({
      success: true,
      message: 'Signed in successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('SignIn error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while signing in.',
      error: error.message,
    });
  }
};

/**
 * Verifies a Google idToken or accessToken against Google's OAuth endpoints.
 */
const verifyGoogleCredentials = async ({ idToken, accessToken }) => {
  const allowedClientIds = (process.env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  if (idToken) {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
    );
    const data = await res.json();

    if (!res.ok || data.error_description || !data.email) {
      throw new Error(data.error_description || 'Invalid Google ID token.');
    }

    if (allowedClientIds.length > 0 && !allowedClientIds.includes(data.aud)) {
      throw new Error('Google token audience does not match configured GOOGLE_CLIENT_ID.');
    }

    return {
      email: String(data.email).trim().toLowerCase(),
      fullName: data.name || String(data.email).split('@')[0],
      avatar: data.picture || '',
      googleId: String(data.sub || ''),
    };
  }

  if (accessToken) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json();

    if (!res.ok || !data.email) {
      throw new Error('Invalid or expired Google access token.');
    }

    return {
      email: String(data.email).trim().toLowerCase(),
      fullName: data.name || String(data.email).split('@')[0],
      avatar: data.picture || '',
      googleId: String(data.sub || ''),
    };
  }

  return null;
};

/**
 * POST /api/users/auth/google
 * Handles both Google Sign-In and Google Sign-Up (with username step for new users)
 * Verifies real Google idToken / accessToken when provided.
 */
const googleAuth = async (req, res) => {
  try {
    const { idToken, accessToken, username } = req.body;
    let verifiedProfile = null;

    if (idToken || accessToken) {
      try {
        verifiedProfile = await verifyGoogleCredentials({ idToken, accessToken });
      } catch (verifyErr) {
        return res.status(401).json({
          success: false,
          message: verifyErr.message || 'Google token verification failed.',
        });
      }
    }

    const email = verifiedProfile?.email || req.body.email;
    const fullName = verifiedProfile?.fullName || req.body.fullName;
    const avatar = verifiedProfile?.avatar || req.body.avatar;
    const googleId = verifiedProfile?.googleId || req.body.googleId;

    if (!email?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Google email or token is required.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const searchConditions = [{ email: normalizedEmail }];
    if (googleId) {
      searchConditions.push({ googleId: String(googleId) });
    }

    let user = await User.findOne({ $or: searchConditions });

    // Existing user -> sign in directly
    if (user) {
      if (googleId && !user.googleId) {
        user.googleId = String(googleId);
      }
      if (avatar && !user.avatar) {
        user.avatar = avatar;
      }
      await user.save();

      const token = await createTokenAndSession(user.userId);
      return res.status(200).json({
        success: true,
        isNewUser: false,
        message: 'Signed in with Google successfully.',
        token,
        user: sanitizeUser(user),
      });
    }

    // New Google user without username -> tell client to display Username Entry UI
    if (!username?.trim()) {
      return res.status(200).json({
        success: true,
        isNewUser: true,
        needsUsername: true,
        message: 'Please choose a username to complete Google sign-up.',
        googleProfile: {
          fullName: fullName?.trim() || normalizedEmail.split('@')[0],
          email: normalizedEmail,
          avatar: avatar || '',
          googleId: googleId ? String(googleId) : '',
        },
      });
    }

    // New Google user WITH username -> validate and create account
    const normalizedUsername = normalizeUsername(username);
    if (!USERNAME_REGEX.test(normalizedUsername)) {
      return res.status(400).json({
        success: false,
        message: 'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
      });
    }

    const usernameTaken = await User.findOne({ username: normalizedUsername });
    if (usernameTaken) {
      return res.status(409).json({
        success: false,
        message: 'That username is already taken. Please choose another.',
      });
    }

    const userId = await generateSequentialId('user', 'USR');

    user = await User.create({
      userId,
      fullName: fullName?.trim() || normalizedUsername,
      username: normalizedUsername,
      email: normalizedEmail,
      avatar: avatar || '',
      authProvider: 'google',
      ...(googleId ? { googleId: String(googleId) } : {}),
    });

    const token = await createTokenAndSession(user.userId);

    return res.status(201).json({
      success: true,
      isNewUser: true,
      needsUsername: false,
      message: 'Google account registered successfully.',
      token,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('GoogleAuth error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error during Google authentication.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/auth/check-username?username=...
 */
const checkUsername = async (req, res) => {
  try {
    const normalizedUsername = normalizeUsername(req.query.username);

    if (!USERNAME_REGEX.test(normalizedUsername)) {
      return res.status(400).json({
        success: false,
        available: false,
        message: 'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
      });
    }

    const exists = await User.exists({ username: normalizedUsername });

    return res.status(200).json({
      success: true,
      username: normalizedUsername,
      available: !exists,
      message: exists ? 'Username is already taken.' : 'Username is available.',
    });
  } catch (error) {
    console.error('CheckUsername error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while checking username.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/auth/forgot-password
 */
const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    if (!email?.trim() || !EMAIL_REGEX.test(email.trim().toLowerCase())) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'No account found with that email address.',
      });
    }

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiry = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

    user.resetOtp = hashedOtp;
    user.resetOtpExpiry = expiry;
    await user.save();

    await sendOtpEmail(normalizedEmail, otp, 'forgot');

    return res.status(200).json({
      success: true,
      message: `Password reset OTP sent to ${normalizedEmail}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
    });
  } catch (error) {
    console.error('ForgotPassword error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while sending password reset OTP.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/auth/verify-reset-otp
 */
const verifyResetOtp = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email?.trim() || !otp?.toString().trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email and OTP are required.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select(
      '+resetOtp +resetOtpExpiry'
    );

    if (!user || !user.resetOtp || !user.resetOtpExpiry) {
      return res.status(400).json({
        success: false,
        message: 'No password reset request found for this email.',
      });
    }

    if (user.resetOtpExpiry.getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: 'OTP has expired. Please request a new one.',
      });
    }

    const isOtpValid = await bcrypt.compare(String(otp).trim(), user.resetOtp);
    if (!isOtpValid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid OTP code.',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'OTP verified successfully.',
    });
  } catch (error) {
    console.error('VerifyResetOtp error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while verifying OTP.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/auth/reset-password
 */
const resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email?.trim() || !otp?.toString().trim() || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Email, OTP, and new password are required.',
      });
    }

    if (String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 6 characters long.',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select(
      '+resetOtp +resetOtpExpiry +password'
    );

    if (!user || !user.resetOtp || !user.resetOtpExpiry) {
      return res.status(400).json({
        success: false,
        message: 'No password reset request found for this email.',
      });
    }

    if (user.resetOtpExpiry.getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: 'OTP has expired. Please request a new one.',
      });
    }

    const isOtpValid = await bcrypt.compare(String(otp).trim(), user.resetOtp);
    if (!isOtpValid) {
      return res.status(400).json({
        success: false,
        message: 'Invalid OTP code.',
      });
    }

    user.password = await bcrypt.hash(String(newPassword), 10);
    user.resetOtp = undefined;
    user.resetOtpExpiry = undefined;
    await user.save();

    // Clear old sessions so user logs in fresh with new password
    await Session.deleteMany({ userId: String(user.userId) });

    return res.status(200).json({
      success: true,
      message: 'Password reset successfully. Please sign in with your new password.',
    });
  } catch (error) {
    console.error('ResetPassword error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while resetting password.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/auth/me (protected)
 */
const getMe = async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    return res.status(200).json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (error) {
    console.error('GetMe error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching profile.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/auth/signout (protected)
 */
const signOut = async (req, res) => {
  try {
    await Session.deleteOne({ userId: req.user.userId });
    return res.status(200).json({
      success: true,
      message: 'Signed out successfully.',
    });
  } catch (error) {
    console.error('SignOut error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while signing out.',
      error: error.message,
    });
  }
};

module.exports = {
  signUp,
  signIn,
  googleAuth,
  checkUsername,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
  getMe,
  signOut,
};
