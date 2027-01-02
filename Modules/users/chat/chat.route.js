const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  searchUsers,
  findRandomUser,
  getConversations,
  startOrGetConversation,
  createGroupConversation,
  getMessages,
  sendMessage,
  markConversationSeen,
  reactToMessage,
  toggleStarMessage,
  getStarredMessages,
  forwardMessage,
  votePollMessage,
  openViewOnceMessage,
  stopLiveLocation,
  editMessage,
  deleteMessage,
  toggleConversationFlag,
  updateConversationSettings,
  getConversationMedia,
  clearChatHistory,
  toggleBlockUser,
  getNotes,
  createNote,
  deleteNote,
  getCallHistory,
} = require('./chat.controller');

router.get('/users', validateSession, searchUsers);
router.get('/random', validateSession, findRandomUser);
router.get('/calls', validateSession, getCallHistory);
router.get('/starred', validateSession, getStarredMessages);

router.get('/notes', validateSession, getNotes);
router.post('/notes', validateSession, createNote);
router.delete('/notes/:noteId', validateSession, deleteNote);

router.get('/conversations', validateSession, getConversations);
router.post('/conversations', validateSession, startOrGetConversation);
router.post('/groups', validateSession, createGroupConversation);

router.get('/conversations/:conversationId/messages', validateSession, getMessages);
router.post('/conversations/:conversationId/messages', validateSession, sendMessage);
router.post('/conversations/:conversationId/seen', validateSession, markConversationSeen);
router.put('/conversations/:conversationId/settings', validateSession, updateConversationSettings);
router.get('/conversations/:conversationId/media', validateSession, getConversationMedia);
router.post('/conversations/:conversationId/clear', validateSession, clearChatHistory);
router.post('/conversations/:conversationId/block', validateSession, toggleBlockUser);
router.post(
  '/conversations/:conversationId/toggle/:action',
  validateSession,
  toggleConversationFlag
);

router.post('/messages/:messageId/react', validateSession, reactToMessage);
router.post('/messages/:messageId/star', validateSession, toggleStarMessage);
router.post('/messages/:messageId/forward', validateSession, forwardMessage);
router.post('/messages/:messageId/vote', validateSession, votePollMessage);
router.post('/messages/:messageId/view-once', validateSession, openViewOnceMessage);
router.post('/messages/:messageId/stop-location', validateSession, stopLiveLocation);
router.put('/messages/:messageId', validateSession, editMessage);
router.delete('/messages/:messageId', validateSession, deleteMessage);

module.exports = router;
