const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  getPosts,
  createPost,
  updatePost,
  deletePost,
  toggleLike,
  toggleSave,
  addComment,
  markNotInterested,
  reportPost,
  recordPostView,
  recordPostShare,
  recordPostDownload,
  getPostInsights,
} = require('./post.controller');

router.get('/', validateSession, getPosts);
router.post('/', validateSession, createPost);
router.get('/:postId/insights', validateSession, getPostInsights);
router.put('/:postId', validateSession, updatePost);
router.delete('/:postId', validateSession, deletePost);
router.post('/:postId/like', validateSession, toggleLike);
router.post('/:postId/save', validateSession, toggleSave);
router.post('/:postId/comments', validateSession, addComment);
router.post('/:postId/not-interested', validateSession, markNotInterested);
router.post('/:postId/report', validateSession, reportPost);
router.post('/:postId/view', validateSession, recordPostView);
router.post('/:postId/share', validateSession, recordPostShare);
router.post('/:postId/download', validateSession, recordPostDownload);

module.exports = router;
