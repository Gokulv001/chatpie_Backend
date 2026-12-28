const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const { getSettings, updateSettings } = require('./settings.controller');

router.get('/', validateSession, getSettings);
router.put('/', validateSession, updateSettings);

module.exports = router;
