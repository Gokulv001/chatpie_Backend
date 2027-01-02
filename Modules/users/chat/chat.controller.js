const { Conversation, Message } = require('./chat.schema');
const User = require('../auth/auth.schema');
const generateSequentialId = require('../../../utils/generateId');
const {
  emitToConversation,
  emitToUser,
  isUserOnline,
} = require('../../../socket/socketManager');
const { createNotification } = require('../notification/notification.controller');

const formatRelativeTime = (date) => {
  if (!date) return '';
  const diffMs = Date.now() - new Date(date).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d`;
};

const formatMessage = (msg) => ({
  id: msg.messageId,
  messageId: msg.messageId,
  conversationId: msg.conversationId,
  senderId: msg.senderId,
  type: msg.type || 'text',
  text: msg.isDeleted ? 'This message was unsent' : msg.text || '',
  mediaUrl: msg.isDeleted ? '' : msg.mediaUrl || '',
  replyTo:
    msg.replyTo && msg.replyTo.messageId
      ? {
          messageId: msg.replyTo.messageId,
          senderId: msg.replyTo.senderId,
          text: msg.replyTo.text,
        }
      : null,
  reactions: msg.reactions || [],
  deliveredTo: msg.deliveredTo || [],
  seenBy: msg.seenBy || [],
  isEdited: Boolean(msg.isEdited),
  isDeleted: Boolean(msg.isDeleted),
  createdAt: msg.createdAt,
  time: new Date(msg.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  }),
});

const isUserActivityVisible = (userDoc) => {
  if (!userDoc || !Array.isArray(userDoc.settings)) return true;
  const entry = userDoc.settings.find((s) => s && s.key === 'activityStatus');
  return entry ? entry.value !== false : true;
};

const formatConversation = (conv, userMap, currentUserId) => {
  const otherId =
    (conv.participants || []).find((id) => id !== currentUserId) ||
    currentUserId;
  const otherUser = userMap.get(otherId) || {
    userId: otherId,
    fullName: 'ChatPie User',
    username: 'user',
    avatar: '',
    verified: false,
  };

  const unread =
    conv.unreadCounts && typeof conv.unreadCounts.get === 'function'
      ? conv.unreadCounts.get(currentUserId) || 0
      : (conv.unreadCounts && conv.unreadCounts[currentUserId]) || 0;

  return {
    id: conv.conversationId,
    conversationId: conv.conversationId,
    isGroup: Boolean(conv.isGroup),
    inboxType: conv.inboxType || 'primary',
    isRequest: (conv.requestedFor || []).includes(currentUserId),
    user: {
      id: otherUser.userId,
      userId: otherUser.userId,
      name: conv.isGroup ? conv.groupName : otherUser.fullName,
      username: conv.isGroup ? conv.groupName : otherUser.username,
      avatar: conv.isGroup ? conv.groupAvatar || '' : otherUser.avatar || '',
      verified: conv.isGroup ? false : Boolean(otherUser.verified),
      online: conv.isGroup
        ? false
        : isUserActivityVisible(otherUser) && isUserOnline(otherUser.userId),
    },
    lastMessage: conv.lastMessageText || 'Say hello 👋',
    lastMessageSenderId: conv.lastMessageSenderId || '',
    time: formatRelativeTime(conv.lastMessageAt),
    lastMessageAt: conv.lastMessageAt,
    unread,
    isPinned: (conv.pinnedBy || []).includes(currentUserId),
    isMuted: (conv.mutedBy || []).includes(currentUserId),
    isArchived: (conv.archivedBy || []).includes(currentUserId),
  };
};

/**
 * GET /api/users/chat/users?q=... (protected)
 * Search real users to start a conversation.
 */
const searchUsers = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const q = String(req.query.q || '').trim().toLowerCase();

    const query = { userId: { $ne: currentUserId } };
    if (q) {
      query.$or = [
        { username: { $regex: q, $options: 'i' } },
        { fullName: { $regex: q, $options: 'i' } },
      ];
    }

    const users = await User.find(query)
      .select('userId fullName username avatar verified')
      .limit(30);

    return res.status(200).json({
      success: true,
      users: users.map((u) => ({
        id: u.userId,
        userId: u.userId,
        name: u.fullName,
        username: u.username,
        avatar: u.avatar || '',
        verified: Boolean(u.verified),
        online: isUserActivityVisible(u) && isUserOnline(u.userId),
      })),
    });
  } catch (error) {
    console.error('SearchUsers error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while searching users.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/chat/conversations?tab=primary|general|requests|archived&q=...
 */
const getConversations = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { tab = 'primary', q = '' } = req.query;

    const query = { participants: currentUserId };
    const conversations = await Conversation.find(query).sort({
      lastMessageAt: -1,
    });

    const participantIds = [
      ...new Set(conversations.flatMap((c) => c.participants || [])),
    ];
    const users = await User.find({ userId: { $in: participantIds } }).select(
      'userId fullName username avatar verified settings'
    );
    const userMap = new Map(users.map((u) => [u.userId, u]));

    let formatted = conversations.map((c) =>
      formatConversation(c, userMap, currentUserId)
    );

    const requestCount = formatted.filter((c) => c.isRequest).length;
    const totalUnread = formatted
      .filter((c) => !c.isArchived && !c.isRequest)
      .reduce((sum, c) => sum + (c.unread || 0), 0);

    if (tab === 'all') {
      formatted = formatted.filter((c) => !c.isArchived);
    } else if (tab === 'requests') {
      formatted = formatted.filter((c) => c.isRequest);
    } else if (tab === 'archived') {
      formatted = formatted.filter((c) => c.isArchived && !c.isRequest);
    } else if (tab === 'general') {
      formatted = formatted.filter(
        (c) => !c.isRequest && !c.isArchived && c.inboxType === 'general'
      );
    } else {
      formatted = formatted.filter(
        (c) => !c.isRequest && !c.isArchived && c.inboxType !== 'general'
      );
    }

    const search = String(q || '').trim().toLowerCase();
    if (search) {
      formatted = formatted.filter(
        (c) =>
          (c.user?.name || '').toLowerCase().includes(search) ||
          (c.user?.username || '').toLowerCase().includes(search) ||
          (c.lastMessage || '').toLowerCase().includes(search)
      );
    }

    // Pinned first, then newest
    formatted.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.lastMessageAt) - new Date(a.lastMessageAt);
    });

    return res.status(200).json({
      success: true,
      conversations: formatted,
      requestCount,
      totalUnread,
    });
  } catch (error) {
    console.error('GetConversations error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching conversations.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/chat/conversations (protected)
 * Body: { targetUserId }
 * Finds existing 1-to-1 conversation or creates a new one.
 */
const startOrGetConversation = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetUserId = String(req.body.targetUserId || '');

    if (!targetUserId || targetUserId === currentUserId) {
      return res.status(400).json({
        success: false,
        message: 'Valid target user ID is required.',
      });
    }

    const targetUser = await User.findOne({ userId: targetUserId }).select(
      'userId fullName username avatar verified following'
    );
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Target user not found.',
      });
    }

    let conv = await Conversation.findOne({
      isGroup: false,
      participants: { $all: [currentUserId, targetUserId], $size: 2 },
    });

    if (!conv) {
      const conversationId = await generateSequentialId('conversation', 'CNV');
      const targetFollowsMe = (targetUser.following || []).includes(currentUserId);
      conv = await Conversation.create({
        conversationId,
        participants: [currentUserId, targetUserId],
        isGroup: false,
        inboxType: 'primary',
        isRequest: !targetFollowsMe,
        requestedFor: targetFollowsMe ? [] : [targetUserId],
        unreadCounts: { [currentUserId]: 0, [targetUserId]: 0 },
        lastMessageText: '',
        lastMessageAt: new Date(),
      });
    }

    const userMap = new Map([[targetUser.userId, targetUser]]);
    return res.status(200).json({
      success: true,
      conversation: formatConversation(conv, userMap, currentUserId),
    });
  } catch (error) {
    console.error('StartConversation error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while creating conversation.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/chat/conversations/:conversationId/messages?page=1&limit=40
 */
const getMessages = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 40));

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });

    if (!conv) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found.',
      });
    }

    const messages = await Message.find({ conversationId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    // Return oldest -> newest for chat UI rendering
    const ordered = messages.reverse().map(formatMessage);

    return res.status(200).json({
      success: true,
      messages: ordered,
      page,
      hasMore: messages.length === limit,
    });
  } catch (error) {
    console.error('GetMessages error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching messages.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/messages
 */
const sendMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;
    const { text = '', type = 'text', mediaUrl = '', replyTo = null } = req.body;

    const cleanText = String(text || '').trim();
    const cleanMedia = String(mediaUrl || '').trim();

    if (!cleanText && !cleanMedia) {
      return res.status(400).json({
        success: false,
        message: 'Message text or image is required.',
      });
    }

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });

    if (!conv) {
      return res.status(404).json({
        success: false,
        message: 'Conversation not found.',
      });
    }

    const messageId = await generateSequentialId('message', 'MSG');
    const msg = await Message.create({
      messageId,
      conversationId,
      senderId: currentUserId,
      type: cleanMedia ? 'image' : type,
      text: cleanText,
      mediaUrl: cleanMedia,
      replyTo: replyTo?.messageId
        ? {
            messageId: String(replyTo.messageId),
            senderId: String(replyTo.senderId || ''),
            text: String(replyTo.text || '').slice(0, 120),
          }
        : undefined,
      deliveredTo: [currentUserId],
      seenBy: [currentUserId],
    });

    conv.lastMessageText = cleanMedia ? '📷 Photo' : cleanText.slice(0, 120);
    conv.lastMessageSenderId = currentUserId;
    conv.lastMessageAt = new Date();

    const otherParticipants = (conv.participants || []).filter(
      (id) => id !== currentUserId
    );
    otherParticipants.forEach((pid) => {
      const currentUnread = conv.unreadCounts.get(pid) || 0;
      conv.unreadCounts.set(pid, currentUnread + 1);
    });

    await conv.save();

    const formatted = formatMessage(msg);

    // Emit instant real-time message to conversation room & each recipient's inbox
    emitToConversation(conversationId, 'receive_message', formatted);

    const sender = await User.findOne({ userId: currentUserId }).select(
      'username fullName'
    );

    await Promise.all(
      otherParticipants.map(async (pid) => {
        emitToUser(pid, 'conversation_updated', {
          conversationId,
          lastMessage: conv.lastMessageText,
          lastMessageAt: conv.lastMessageAt,
          senderId: currentUserId,
        });

        await createNotification({
          recipientId: pid,
          actorId: currentUserId,
          type: 'mention',
          text: `sent you a message: "${conv.lastMessageText.slice(0, 50)}"`,
        });
      })
    );

    return res.status(201).json({
      success: true,
      message: formatted,
      senderName: sender?.fullName || sender?.username || 'User',
    });
  } catch (error) {
    console.error('SendMessage error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while sending message.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/seen
 */
const markConversationSeen = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    conv.unreadCounts.set(currentUserId, 0);
    await conv.save();

    // Respect the user's readReceipts privacy setting in User.settings
    const viewer = await User.findOne({ userId: currentUserId }).select('settings');
    const receiptSetting = Array.isArray(viewer?.settings)
      ? viewer.settings.find((s) => s && s.key === 'readReceipts')
      : null;
    const allowReadReceipts = receiptSetting ? receiptSetting.value !== false : true;

    if (allowReadReceipts) {
      await Message.updateMany(
        { conversationId, seenBy: { $ne: currentUserId } },
        { $addToSet: { seenBy: currentUserId } }
      );

      emitToConversation(conversationId, 'message_seen', {
        conversationId,
        userId: currentUserId,
        seenAt: new Date().toISOString(),
      });
    }

    return res.status(200).json({
      success: true,
      readReceiptsShared: allowReadReceipts,
      message: 'Marked as seen.',
    });
  } catch (error) {
    console.error('MarkSeen error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while marking seen.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/react
 */
const reactToMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const emoji = String(req.body.emoji || '').trim();
    if (!emoji) {
      return res.status(400).json({ success: false, message: 'Emoji is required.' });
    }

    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }

    const existingIdx = msg.reactions.findIndex(
      (r) => r.userId === currentUserId
    );
    if (existingIdx >= 0) {
      if (msg.reactions[existingIdx].emoji === emoji) {
        msg.reactions.splice(existingIdx, 1);
      } else {
        msg.reactions[existingIdx].emoji = emoji;
      }
    } else {
      msg.reactions.push({ userId: currentUserId, emoji });
    }

    await msg.save();

    emitToConversation(msg.conversationId, 'message_reaction', {
      conversationId: msg.conversationId,
      messageId: msg.messageId,
      reactions: msg.reactions,
    });

    return res.status(200).json({
      success: true,
      reactions: msg.reactions,
    });
  } catch (error) {
    console.error('ReactMessage error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while reacting to message.',
      error: error.message,
    });
  }
};

/**
 * PUT /api/users/chat/messages/:messageId (edit own message)
 */
const editMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const newText = String(req.body.text || '').trim();
    if (!newText) {
      return res.status(400).json({ success: false, message: 'Text cannot be empty.' });
    }

    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    if (msg.senderId !== currentUserId) {
      return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    }

    msg.text = newText;
    msg.isEdited = true;
    await msg.save();

    const formatted = formatMessage(msg);
    emitToConversation(msg.conversationId, 'message_edit', formatted);

    return res.status(200).json({
      success: true,
      message: formatted,
    });
  } catch (error) {
    console.error('EditMessage error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while editing message.',
      error: error.message,
    });
  }
};

/**
 * DELETE /api/users/chat/messages/:messageId (unsend own message)
 */
const deleteMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    if (msg.senderId !== currentUserId) {
      return res.status(403).json({ success: false, message: 'You can only unsend your own messages.' });
    }

    msg.isDeleted = true;
    msg.text = '';
    msg.mediaUrl = '';
    await msg.save();

    emitToConversation(msg.conversationId, 'message_delete', {
      conversationId: msg.conversationId,
      messageId: msg.messageId,
    });

    return res.status(200).json({
      success: true,
      message: 'Message unsent.',
    });
  } catch (error) {
    console.error('DeleteMessage error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while unsending message.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/toggle/:action
 * action: pin | mute | archive | accept-request
 */
const toggleConversationFlag = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId, action } = req.params;

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });
    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    const toggleInArray = (arr) =>
      arr.includes(currentUserId)
        ? arr.filter((id) => id !== currentUserId)
        : [...arr, currentUserId];

    if (action === 'pin') {
      conv.pinnedBy = toggleInArray(conv.pinnedBy || []);
    } else if (action === 'mute') {
      conv.mutedBy = toggleInArray(conv.mutedBy || []);
    } else if (action === 'archive') {
      conv.archivedBy = toggleInArray(conv.archivedBy || []);
    } else if (action === 'accept-request') {
      conv.requestedFor = (conv.requestedFor || []).filter(
        (id) => id !== currentUserId
      );
      if (conv.requestedFor.length === 0) conv.isRequest = false;
      conv.inboxType = 'primary';
    } else {
      return res.status(400).json({ success: false, message: 'Invalid action.' });
    }

    await conv.save();
    return res.status(200).json({
      success: true,
      message: 'Conversation updated.',
    });
  } catch (error) {
    console.error('ToggleConversationFlag error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while updating conversation.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/chat/random?exclude=USR0002 (protected)
 * ShareChat-style Shake & Find a random real user to chat with.
 * Prefers online users first, excludes self & optional previously matched user.
 */
const findRandomUser = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const excludeId = String(req.query.exclude || '').trim();

    const excludedIds = [currentUserId];
    if (excludeId) excludedIds.push(excludeId);

    let candidates = await User.find({
      userId: { $nin: excludedIds },
    }).select('userId fullName username avatar bio verified settings');

    // Fallback to allowing the previously excluded user if only 1 other user exists
    if (candidates.length === 0 && excludeId) {
      candidates = await User.find({
        userId: { $ne: currentUserId },
      }).select('userId fullName username avatar bio verified settings');
    }

    if (candidates.length === 0) {
      return res.status(200).json({
        success: true,
        user: null,
        message: 'No other users available right now. Invite a friend to join!',
      });
    }

    // Prefer online users first
    const enriched = candidates.map((u) => ({
      id: u.userId,
      userId: u.userId,
      name: u.fullName,
      username: u.username,
      avatar: u.avatar || '',
      bio: u.bio || '',
      verified: Boolean(u.verified),
      online: isUserOnline(u.userId),
    }));

    const onlinePool = enriched.filter((u) => u.online);
    const pool = onlinePool.length > 0 ? onlinePool : enriched;
    const picked = pool[Math.floor(Math.random() * pool.length)];

    return res.status(200).json({
      success: true,
      user: picked,
      message: picked.online
        ? `Matched with @${picked.username} (Online now!)`
        : `Matched with @${picked.username}`,
    });
  } catch (error) {
    console.error('FindRandomUser error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while finding a random person.',
      error: error.message,
    });
  }
};

module.exports = {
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
};
