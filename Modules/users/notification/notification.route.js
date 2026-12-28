const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getNotifications,
  markAllRead,
  toggleFollowUser,
  registerPushToken,
  unregisterPushToken,
} = require('./notification.controller');

router.get('/', validateSession, getNotifications);
router.post('/read-all', validateSession, markAllRead);
router.post('/follow/:targetUserId', validateSession, toggleFollowUser);
router.post('/register-token', validateSession, registerPushToken);
router.post('/unregister-token', validateSession, unregisterPushToken);

module.exports = router;
