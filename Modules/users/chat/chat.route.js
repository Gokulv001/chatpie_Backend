const express = require('express');
const router = express.Router();
const validateSession = require('../../../middleware/validateSession');
const {
  searchUsers,
  findRandomUser,
  getConversations,
  startOrGetConversation,
  getMessages,
  sendMessage,
  markConversationSeen,
  reactToMessage,
  editMessage,
  deleteMessage,
  toggleConversationFlag,
} = require('./chat.controller');

router.get('/users', validateSession, searchUsers);
router.get('/random', validateSession, findRandomUser);
router.get('/conversations', validateSession, getConversations);
router.post('/conversations', validateSession, startOrGetConversation);
router.get('/conversations/:conversationId/messages', validateSession, getMessages);
router.post('/conversations/:conversationId/messages', validateSession, sendMessage);
router.post('/conversations/:conversationId/seen', validateSession, markConversationSeen);
router.post(
  '/conversations/:conversationId/toggle/:action',
  validateSession,
  toggleConversationFlag
);

router.post('/messages/:messageId/react', validateSession, reactToMessage);
router.put('/messages/:messageId', validateSession, editMessage);
router.delete('/messages/:messageId', validateSession, deleteMessage);

module.exports = router;
