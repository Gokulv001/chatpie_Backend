const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getStories,
  createStory,
  markStoryViewed,
} = require('./story.controller');

router.get('/', validateSession, getStories);
router.post('/', validateSession, createStory);
router.post('/:storyId/view', validateSession, markStoryViewed);

module.exports = router;
