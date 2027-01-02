const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getProfile,
  getUserProfileById,
  getUserConnections,
  updateProfile,
} = require('./profile.controller');

router.get('/', validateSession, getProfile);
router.put('/', validateSession, updateProfile);
router.get('/:targetUserId/connections', validateSession, getUserConnections);
router.get('/:targetUserId', validateSession, getUserProfileById);

module.exports = router;
