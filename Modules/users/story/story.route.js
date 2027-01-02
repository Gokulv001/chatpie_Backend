const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getStories,
  createStory,
  markStoryViewed,
  toggleStoryLike,
  addStoryComment,
  getStoryInsights,
  deleteStory,
} = require('./story.controller');

router.get('/', validateSession, getStories);
router.post('/', validateSession, createStory);
router.get('/:storyId/insights', validateSession, getStoryInsights);
router.post('/:storyId/view', validateSession, markStoryViewed);
router.post('/:storyId/like', validateSession, toggleStoryLike);
router.post('/:storyId/comments', validateSession, addStoryComment);
router.delete('/:storyId', validateSession, deleteStory);

module.exports = router;
