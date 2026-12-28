const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const { getProfile, updateProfile } = require('./profile.controller');

router.get('/', validateSession, getProfile);
router.put('/', validateSession, updateProfile);

module.exports = router;
