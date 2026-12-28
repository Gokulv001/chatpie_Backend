const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getNotifications,
  markAllRead,
  toggleFollowUser,
} = require('./notification.controller');

router.get('/', validateSession, getNotifications);
router.post('/read-all', validateSession, markAllRead);
router.post('/follow/:targetUserId', validateSession, toggleFollowUser);

module.exports = router;
