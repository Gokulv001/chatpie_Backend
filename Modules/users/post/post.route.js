const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getPosts,
  createPost,
  toggleLike,
  toggleSave,
  addComment,
  markNotInterested,
  reportPost,
  recordPostView,
} = require('./post.controller');

router.get('/', validateSession, getPosts);
router.post('/', validateSession, createPost);
router.post('/:postId/like', validateSession, toggleLike);
router.post('/:postId/save', validateSession, toggleSave);
router.post('/:postId/comments', validateSession, addComment);
router.post('/:postId/not-interested', validateSession, markNotInterested);
router.post('/:postId/report', validateSession, reportPost);
router.post('/:postId/view', validateSession, recordPostView);

module.exports = router;
