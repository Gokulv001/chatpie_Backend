const { Conversation, Message, UserNote, CallHistory } = require('./chat.schema');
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

const extractFirstUrl = (text = '') => {
  const match = String(text).match(/https?:\/\/[^\s]+/i);
  if (!match) return null;
  const url = match[0];
  try {
    const parsed = new URL(url);
    return {
      url,
      domain: parsed.hostname.replace(/^www\./, ''),
      title: parsed.hostname.replace(/^www\./, ''),
    };
  } catch {
    return null;
  }
};

const formatMessage = (msg, currentUserId = '') => {
  const isViewOnce = Boolean(msg.isViewOnce);
  const alreadyViewed =
    isViewOnce &&
    currentUserId &&
    msg.senderId !== currentUserId &&
    (msg.viewedBy || []).includes(currentUserId);

  return {
    id: msg.messageId,
    messageId: msg.messageId,
    conversationId: msg.conversationId,
    senderId: msg.senderId,
    type: msg.type || 'text',
    text: msg.isDeleted ? 'This message was unsent' : msg.text || '',
    mediaUrl: msg.isDeleted || alreadyViewed ? '' : msg.mediaUrl || '',
    mediaDuration: msg.mediaDuration || 0,
    waveform: Array.isArray(msg.waveform) ? msg.waveform : [],
    fileName: msg.fileName || '',
    fileSize: msg.fileSize || 0,
    isViewOnce,
    viewedBy: msg.viewedBy || [],
    isStarred: currentUserId ? (msg.starredBy || []).includes(currentUserId) : false,
    forwardedFrom: msg.forwardedFrom || '',
    replyTo:
      msg.replyTo && msg.replyTo.messageId
        ? {
            messageId: msg.replyTo.messageId,
            senderId: msg.replyTo.senderId,
            text: msg.replyTo.text,
          }
        : null,
    poll:
      msg.type === 'poll' && msg.poll?.question
        ? {
            question: msg.poll.question,
            options: (msg.poll.options || []).map((opt) => ({
              text: opt.text,
              votes: opt.votes || [],
            })),
          }
        : null,
    location:
      msg.type === 'location' && msg.location?.label
        ? {
            label: msg.location.label,
            latitude: msg.location.latitude || 0,
            longitude: msg.location.longitude || 0,
            isLive: Boolean(msg.location.isLive),
            expiresAt: msg.location.expiresAt || null,
          }
        : null,
    linkPreview:
      msg.linkPreview && msg.linkPreview.url
        ? {
            url: msg.linkPreview.url,
            title: msg.linkPreview.title || msg.linkPreview.domain || '',
            domain: msg.linkPreview.domain || '',
          }
        : null,
    sharedEntity:
      msg.sharedEntity && msg.sharedEntity.entityId
        ? msg.sharedEntity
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
  };
};

const isUserActivityVisible = (userDoc) => {
  if (!userDoc || !Array.isArray(userDoc.settings)) return true;
  const entry = userDoc.settings.find((s) => s && s.key === 'activityStatus');
  return entry ? entry.value !== false : true;
};

const getMapVal = (map, key, fallback) => {
  if (!map) return fallback;
  if (typeof map.get === 'function') return map.get(key) ?? fallback;
  return map[key] ?? fallback;
};

const formatConversation = (conv, userMap, currentUserId) => {
  const otherId =
    (conv.participants || []).find((id) => id !== currentUserId) ||
    currentUserId;
  const otherUser = userMap.get(otherId) || {
    userId: otherId,
    fullName: 'ChatPix User',
    username: 'user',
    avatar: '',
    verified: false,
  };

  const unread = getMapVal(conv.unreadCounts, currentUserId, 0);
  const draft = getMapVal(conv.drafts, currentUserId, '');
  const muteUntil = getMapVal(conv.muteUntil, currentUserId, null);
  const isMutedByTime = muteUntil ? new Date(muteUntil).getTime() > Date.now() : false;

  return {
    id: conv.conversationId,
    conversationId: conv.conversationId,
    isGroup: Boolean(conv.isGroup),
    memberCount: (conv.participants || []).length,
    participants: conv.participants || [],
    admins: conv.admins || [],
    inboxType: conv.inboxType || 'primary',
    isRequest: (conv.requestedFor || []).includes(currentUserId),
    user: {
      id: otherUser.userId,
      userId: otherUser.userId,
      name: conv.isGroup ? conv.groupName || 'Group Chat' : otherUser.fullName,
      username: conv.isGroup
        ? `${(conv.participants || []).length} members`
        : otherUser.username,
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
    draft,
    isPinned: (conv.pinnedBy || []).includes(currentUserId),
    isFavourite: (conv.favouritedBy || []).includes(currentUserId),
    isMuted: (conv.mutedBy || []).includes(currentUserId) || isMutedByTime,
    isArchived: (conv.archivedBy || []).includes(currentUserId),
    isBlocked: (conv.blockedBy || []).includes(currentUserId),
    themeColor: conv.themeColor || '#2563EB',
    wallpaper: conv.wallpaper || 'default',
    fontSize: conv.fontSize || 14,
    disappearMode: conv.disappearMode || 'off',
  };
};

const getMessagePreview = (type, text, fileName, poll) => {
  if (type === 'image') return '📷 Photo';
  if (type === 'video') return '🎥 Video';
  if (type === 'audio') return '🎤 Voice message';
  if (type === 'document') return `📄 ${fileName || 'Document'}`;
  if (type === 'poll') return `📊 Poll: ${poll?.question || 'Vote now'}`.slice(0, 80);
  if (type === 'location') return '📍 Location';
  if (type === 'gif') return 'GIF';
  if (type === 'sticker') return 'Sticker';
  return String(text || '').slice(0, 120);
};

/**
 * GET /api/users/chat/users?q=...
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
      .select('userId fullName username avatar verified settings')
      .limit(40);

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
    return res.status(500).json({ success: false, message: 'Server error while searching users.' });
  }
};

/**
 * GET /api/users/chat/conversations?tab=all|unread|pinned|groups|archived&q=...
 */
const getConversations = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { tab = 'all', q = '' } = req.query;

    const conversations = await Conversation.find({
      participants: currentUserId,
    }).sort({ lastMessageAt: -1 });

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
    const archivedCount = formatted.filter((c) => c.isArchived).length;
    const unreadCount = formatted.filter((c) => !c.isArchived && c.unread > 0).length;
    const totalUnread = formatted
      .filter((c) => !c.isArchived && !c.isRequest)
      .reduce((sum, c) => sum + (c.unread || 0), 0);

    if (tab === 'all') {
      formatted = formatted.filter((c) => !c.isArchived);
    } else if (tab === 'unread') {
      formatted = formatted.filter((c) => !c.isArchived && c.unread > 0);
    } else if (tab === 'pinned') {
      formatted = formatted.filter((c) => !c.isArchived && c.isPinned);
    } else if (tab === 'groups') {
      formatted = formatted.filter((c) => !c.isArchived && c.isGroup);
    } else if (tab === 'archived') {
      formatted = formatted.filter((c) => c.isArchived);
    } else if (tab === 'requests') {
      formatted = formatted.filter((c) => c.isRequest);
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

    formatted.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return new Date(b.lastMessageAt) - new Date(a.lastMessageAt);
    });

    return res.status(200).json({
      success: true,
      conversations: formatted,
      requestCount,
      archivedCount,
      unreadCount,
      totalUnread,
    });
  } catch (error) {
    console.error('GetConversations error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching conversations.' });
  }
};

/**
 * POST /api/users/chat/conversations
 */
const startOrGetConversation = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetUserId = String(req.body.targetUserId || '');

    if (!targetUserId || targetUserId === currentUserId) {
      return res.status(400).json({ success: false, message: 'Valid target user ID is required.' });
    }

    const targetUser = await User.findOne({ userId: targetUserId }).select(
      'userId fullName username avatar verified following settings'
    );
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Target user not found.' });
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
    return res.status(500).json({ success: false, message: 'Server error while creating conversation.' });
  }
};

/**
 * POST /api/users/chat/groups
 * Body: { name, memberIds: [], avatar }
 */
const createGroupConversation = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const name = String(req.body.name || '').trim();
    const avatar = String(req.body.avatar || '').trim();
    const memberIds = Array.isArray(req.body.memberIds)
      ? [...new Set(req.body.memberIds.map(String).filter((id) => id && id !== currentUserId))]
      : [];

    if (!name) {
      return res.status(400).json({ success: false, message: 'Group name is required.' });
    }
    if (memberIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least 1 friend to create a group.' });
    }

    const participants = [currentUserId, ...memberIds];
    const conversationId = await generateSequentialId('conversation', 'GRP');
    const unreadInit = {};
    participants.forEach((id) => {
      unreadInit[id] = 0;
    });

    const conv = await Conversation.create({
      conversationId,
      participants,
      admins: [currentUserId],
      isGroup: true,
      groupName: name.slice(0, 60),
      groupAvatar: avatar,
      inboxType: 'primary',
      isRequest: false,
      unreadCounts: unreadInit,
      lastMessageText: 'Group created',
      lastMessageSenderId: currentUserId,
      lastMessageAt: new Date(),
    });

    const users = await User.find({ userId: { $in: participants } }).select(
      'userId fullName username avatar verified settings'
    );
    const userMap = new Map(users.map((u) => [u.userId, u]));
    const formatted = formatConversation(conv, userMap, currentUserId);

    memberIds.forEach((pid) => {
      emitToUser(pid, 'conversation_updated', {
        conversationId,
        lastMessage: 'Group created',
        lastMessageAt: conv.lastMessageAt,
        senderId: currentUserId,
      });
    });

    return res.status(201).json({ success: true, conversation: formatted });
  } catch (error) {
    console.error('CreateGroup error:', error);
    return res.status(500).json({ success: false, message: 'Server error while creating group.' });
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
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit, 10) || 50));

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });

    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    const clearedAt = getMapVal(conv.clearedAt, currentUserId, null);
    const msgQuery = {
      conversationId,
      deletedFor: { $ne: currentUserId },
    };
    if (clearedAt) {
      msgQuery.createdAt = { $gt: new Date(clearedAt) };
    }

    const messages = await Message.find(msgQuery)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const ordered = messages.reverse().map((m) => formatMessage(m, currentUserId));

    return res.status(200).json({
      success: true,
      messages: ordered,
      page,
      hasMore: messages.length === limit,
      settings: {
        themeColor: conv.themeColor || '#2563EB',
        wallpaper: conv.wallpaper || 'default',
        fontSize: conv.fontSize || 14,
        disappearMode: conv.disappearMode || 'off',
        isMuted: (conv.mutedBy || []).includes(currentUserId),
        isPinned: (conv.pinnedBy || []).includes(currentUserId),
        isFavourite: (conv.favouritedBy || []).includes(currentUserId),
        isBlocked: (conv.blockedBy || []).includes(currentUserId),
        draft: getMapVal(conv.drafts, currentUserId, ''),
      },
    });
  } catch (error) {
    console.error('GetMessages error:', error);
    return res.status(500).json({ success: false, message: 'Server error while fetching messages.' });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/messages
 */
const sendMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;
    const {
      text = '',
      type = 'text',
      mediaUrl = '',
      mediaDuration = 0,
      waveform = [],
      fileName = '',
      fileSize = 0,
      isViewOnce = false,
      replyTo = null,
      poll = null,
      location = null,
      sharedEntity = null,
    } = req.body;

    const cleanText = String(text || '').trim();
    const cleanMedia = String(mediaUrl || '').trim();

    if (!cleanText && !cleanMedia && !poll?.question && !location?.label && !sharedEntity?.entityId) {
      return res.status(400).json({ success: false, message: 'Message content is required.' });
    }

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });

    if (!conv) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    const resolvedType =
      type && type !== 'text'
        ? type
        : poll?.question
        ? 'poll'
        : location?.label
        ? 'location'
        : cleanMedia
        ? 'image'
        : 'text';

    let expiresAt = null;
    if (conv.disappearMode === '24h') {
      expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    } else if (conv.disappearMode === '7d') {
      expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    const linkPreview = resolvedType === 'text' ? extractFirstUrl(cleanText) : null;

    const messageId = await generateSequentialId('message', 'MSG');
    const msg = await Message.create({
      messageId,
      conversationId,
      senderId: currentUserId,
      type: resolvedType,
      text: cleanText,
      mediaUrl: cleanMedia,
      mediaDuration: Number(mediaDuration) || 0,
      waveform: Array.isArray(waveform) ? waveform.slice(0, 48) : [],
      fileName: String(fileName || ''),
      fileSize: Number(fileSize) || 0,
      isViewOnce: Boolean(isViewOnce),
      poll: poll?.question
        ? {
            question: String(poll.question).trim().slice(0, 140),
            options: (poll.options || [])
              .map((o) => String(typeof o === 'string' ? o : o.text || '').trim())
              .filter(Boolean)
              .slice(0, 6)
              .map((oText) => ({ text: oText, votes: [] })),
          }
        : undefined,
      location: location?.label
        ? {
            label: String(location.label).slice(0, 120),
            latitude: Number(location.latitude) || 0,
            longitude: Number(location.longitude) || 0,
            isLive: Boolean(location.isLive),
            expiresAt: location.isLive ? new Date(Date.now() + 60 * 60 * 1000) : null,
          }
        : undefined,
      linkPreview: linkPreview || undefined,
      sharedEntity: sharedEntity?.entityId ? sharedEntity : undefined,
      replyTo: replyTo?.messageId
        ? {
            messageId: String(replyTo.messageId),
            senderId: String(replyTo.senderId || ''),
            text: String(replyTo.text || '').slice(0, 120),
          }
        : undefined,
      deliveredTo: [currentUserId],
      seenBy: [currentUserId],
      expiresAt,
    });

    const preview = getMessagePreview(resolvedType, cleanText, fileName, msg.poll);
    conv.lastMessageText = preview;
    conv.lastMessageSenderId = currentUserId;
    conv.lastMessageAt = new Date();
    conv.drafts?.set?.(currentUserId, '');

    const otherParticipants = (conv.participants || []).filter(
      (id) => id !== currentUserId
    );
    otherParticipants.forEach((pid) => {
      const currentUnread = getMapVal(conv.unreadCounts, pid, 0);
      conv.unreadCounts.set(pid, currentUnread + 1);
    });

    await conv.save();

    const formatted = formatMessage(msg, currentUserId);
    emitToConversation(conversationId, 'receive_message', formatMessage(msg, ''));

    await Promise.all(
      otherParticipants.map(async (pid) => {
        emitToUser(pid, 'conversation_updated', {
          conversationId,
          lastMessage: preview,
          lastMessageAt: conv.lastMessageAt,
          senderId: currentUserId,
        });

        await createNotification({
          recipientId: pid,
          actorId: currentUserId,
          type: 'mention',
          text: `sent you a message: "${preview.slice(0, 50)}"`,
        });
      })
    );

    return res.status(201).json({ success: true, message: formatted });
  } catch (error) {
    console.error('SendMessage error:', error);
    return res.status(500).json({ success: false, message: 'Server error while sending message.' });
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
    return res.status(500).json({ success: false, message: 'Server error while marking seen.' });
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

    const existingIdx = msg.reactions.findIndex((r) => r.userId === currentUserId);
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

    return res.status(200).json({ success: true, reactions: msg.reactions });
  } catch (error) {
    console.error('ReactMessage error:', error);
    return res.status(500).json({ success: false, message: 'Server error while reacting.' });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/star
 */
const toggleStarMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }

    const already = (msg.starredBy || []).includes(currentUserId);
    if (already) {
      msg.starredBy = msg.starredBy.filter((id) => id !== currentUserId);
    } else {
      msg.starredBy = [...(msg.starredBy || []), currentUserId];
    }
    await msg.save();

    return res.status(200).json({ success: true, isStarred: !already });
  } catch (error) {
    console.error('ToggleStar error:', error);
    return res.status(500).json({ success: false, message: 'Server error while starring message.' });
  }
};

/**
 * GET /api/users/chat/starred
 */
const getStarredMessages = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const msgs = await Message.find({
      starredBy: currentUserId,
      deletedFor: { $ne: currentUserId },
      isDeleted: false,
    })
      .sort({ createdAt: -1 })
      .limit(100);

    return res.status(200).json({
      success: true,
      messages: msgs.map((m) => formatMessage(m, currentUserId)),
    });
  } catch (error) {
    console.error('GetStarred error:', error);
    return res.status(500).json({ success: false, message: 'Server error while loading starred messages.' });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/forward
 */
const forwardMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetIds = Array.isArray(req.body.conversationIds)
      ? req.body.conversationIds.map(String)
      : [];

    if (targetIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Select at least one chat to forward to.' });
    }

    const original = await Message.findOne({ messageId: req.params.messageId });
    if (!original || original.isDeleted) {
      return res.status(404).json({ success: false, message: 'Original message not found.' });
    }

    const convs = await Conversation.find({
      conversationId: { $in: targetIds },
      participants: currentUserId,
    });

    const preview = getMessagePreview(original.type, original.text, original.fileName, original.poll);

    await Promise.all(
      convs.map(async (conv) => {
        const messageId = await generateSequentialId('message', 'MSG');
        const created = await Message.create({
          messageId,
          conversationId: conv.conversationId,
          senderId: currentUserId,
          type: original.type,
          text: original.text,
          mediaUrl: original.mediaUrl,
          fileName: original.fileName,
          fileSize: original.fileSize,
          mediaDuration: original.mediaDuration,
          waveform: original.waveform,
          forwardedFrom: original.senderId,
          deliveredTo: [currentUserId],
          seenBy: [currentUserId],
        });

        conv.lastMessageText = preview;
        conv.lastMessageSenderId = currentUserId;
        conv.lastMessageAt = new Date();
        (conv.participants || [])
          .filter((id) => id !== currentUserId)
          .forEach((pid) => {
            conv.unreadCounts.set(pid, getMapVal(conv.unreadCounts, pid, 0) + 1);
          });
        await conv.save();

        emitToConversation(conv.conversationId, 'receive_message', formatMessage(created, ''));
      })
    );

    return res.status(200).json({
      success: true,
      forwardedCount: convs.length,
      message: `Forwarded to ${convs.length} chat(s).`,
    });
  } catch (error) {
    console.error('ForwardMessage error:', error);
    return res.status(500).json({ success: false, message: 'Server error while forwarding message.' });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/vote
 */
const votePollMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const optionIndex = Number(req.body.optionIndex);

    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg || msg.type !== 'poll' || !msg.poll?.options?.[optionIndex]) {
      return res.status(404).json({ success: false, message: 'Poll option not found.' });
    }

    msg.poll.options.forEach((opt, idx) => {
      opt.votes = (opt.votes || []).filter((id) => id !== currentUserId);
      if (idx === optionIndex) {
        opt.votes.push(currentUserId);
      }
    });
    msg.markModified('poll');
    await msg.save();

    emitToConversation(msg.conversationId, 'message_edit', formatMessage(msg, ''));
    return res.status(200).json({ success: true, poll: msg.poll });
  } catch (error) {
    console.error('VotePoll error:', error);
    return res.status(500).json({ success: false, message: 'Server error while voting.' });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/view-once
 */
const openViewOnceMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg || !msg.isViewOnce) {
      return res.status(404).json({ success: false, message: 'View-once message not found.' });
    }

    const already =
      msg.senderId !== currentUserId && (msg.viewedBy || []).includes(currentUserId);
    if (already) {
      return res.status(410).json({ success: false, message: 'This photo has already been viewed.' });
    }

    const mediaUrl = msg.mediaUrl;
    if (msg.senderId !== currentUserId) {
      msg.viewedBy = [...new Set([...(msg.viewedBy || []), currentUserId])];
      await msg.save();
    }

    return res.status(200).json({ success: true, mediaUrl });
  } catch (error) {
    console.error('OpenViewOnce error:', error);
    return res.status(500).json({ success: false, message: 'Server error while opening photo.' });
  }
};

/**
 * POST /api/users/chat/messages/:messageId/stop-location
 */
const stopLiveLocation = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg || msg.type !== 'location') {
      return res.status(404).json({ success: false, message: 'Location message not found.' });
    }
    if (msg.senderId !== currentUserId) {
      return res.status(403).json({ success: false, message: 'Only sender can stop live location.' });
    }

    msg.location.isLive = false;
    msg.markModified('location');
    await msg.save();
    emitToConversation(msg.conversationId, 'message_edit', formatMessage(msg, ''));
    return res.status(200).json({ success: true });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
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
    if (!msg) return res.status(404).json({ success: false, message: 'Message not found.' });
    if (msg.senderId !== currentUserId) {
      return res.status(403).json({ success: false, message: 'You can only edit your own messages.' });
    }

    msg.text = newText;
    msg.isEdited = true;
    await msg.save();

    const formatted = formatMessage(msg, '');
    emitToConversation(msg.conversationId, 'message_edit', formatted);
    return res.status(200).json({ success: true, message: formatted });
  } catch (error) {
    console.error('EditMessage error:', error);
    return res.status(500).json({ success: false, message: 'Server error while editing message.' });
  }
};

/**
 * DELETE /api/users/chat/messages/:messageId?scope=me|everyone
 */
const deleteMessage = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const scope = String(req.query.scope || req.body?.scope || 'everyone');
    const msg = await Message.findOne({ messageId: req.params.messageId });
    if (!msg) return res.status(404).json({ success: false, message: 'Message not found.' });

    if (scope === 'me') {
      msg.deletedFor = [...new Set([...(msg.deletedFor || []), currentUserId])];
      await msg.save();
      return res.status(200).json({ success: true, scope: 'me', message: 'Deleted for you.' });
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

    return res.status(200).json({ success: true, scope: 'everyone', message: 'Message unsent.' });
  } catch (error) {
    console.error('DeleteMessage error:', error);
    return res.status(500).json({ success: false, message: 'Server error while deleting message.' });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/toggle/:action
 */
const toggleConversationFlag = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId, action } = req.params;

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });
    if (!conv) return res.status(404).json({ success: false, message: 'Conversation not found.' });

    const toggleInArray = (arr) =>
      arr.includes(currentUserId)
        ? arr.filter((id) => id !== currentUserId)
        : [...arr, currentUserId];

    if (action === 'pin') {
      conv.pinnedBy = toggleInArray(conv.pinnedBy || []);
    } else if (action === 'favourite') {
      conv.favouritedBy = toggleInArray(conv.favouritedBy || []);
    } else if (action === 'mute') {
      conv.mutedBy = toggleInArray(conv.mutedBy || []);
    } else if (action === 'archive') {
      conv.archivedBy = toggleInArray(conv.archivedBy || []);
    } else if (action === 'accept-request') {
      conv.requestedFor = (conv.requestedFor || []).filter((id) => id !== currentUserId);
      if (conv.requestedFor.length === 0) conv.isRequest = false;
      conv.inboxType = 'primary';
    } else {
      return res.status(400).json({ success: false, message: 'Invalid action.' });
    }

    await conv.save();
    return res.status(200).json({ success: true, message: 'Conversation updated.' });
  } catch (error) {
    console.error('ToggleConversationFlag error:', error);
    return res.status(500).json({ success: false, message: 'Server error while updating conversation.' });
  }
};

/**
 * PUT /api/users/chat/conversations/:conversationId/settings
 */
const updateConversationSettings = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;
    const { themeColor, wallpaper, fontSize, disappearMode, draft, muteDuration } = req.body;

    const conv = await Conversation.findOne({
      conversationId,
      participants: currentUserId,
    });
    if (!conv) return res.status(404).json({ success: false, message: 'Conversation not found.' });

    if (themeColor) conv.themeColor = String(themeColor);
    if (wallpaper) conv.wallpaper = String(wallpaper);
    if (fontSize) conv.fontSize = Math.min(20, Math.max(12, Number(fontSize) || 14));
    if (['off', '24h', '7d'].includes(disappearMode)) conv.disappearMode = disappearMode;
    if (draft !== undefined) conv.drafts.set(currentUserId, String(draft));
    if (muteDuration) {
      const durations = { '1h': 3600e3, '8h': 8 * 3600e3, '1w': 7 * 86400e3 };
      if (muteDuration === 'off') {
        conv.muteUntil.delete(currentUserId);
        conv.mutedBy = (conv.mutedBy || []).filter((id) => id !== currentUserId);
      } else if (muteDuration === 'always') {
        conv.muteUntil.delete(currentUserId);
        if (!(conv.mutedBy || []).includes(currentUserId)) {
          conv.mutedBy = [...(conv.mutedBy || []), currentUserId];
        }
      } else if (durations[muteDuration]) {
        conv.muteUntil.set(currentUserId, new Date(Date.now() + durations[muteDuration]));
      }
    }

    await conv.save();
    return res.status(200).json({
      success: true,
      settings: {
        themeColor: conv.themeColor,
        wallpaper: conv.wallpaper,
        fontSize: conv.fontSize,
        disappearMode: conv.disappearMode,
      },
    });
  } catch (error) {
    console.error('UpdateConversationSettings error:', error);
    return res.status(500).json({ success: false, message: 'Server error while saving chat settings.' });
  }
};

/**
 * GET /api/users/chat/conversations/:conversationId/media
 */
const getConversationMedia = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;

    const conv = await Conversation.findOne({ conversationId, participants: currentUserId });
    if (!conv) return res.status(404).json({ success: false, message: 'Conversation not found.' });

    const msgs = await Message.find({
      conversationId,
      isDeleted: false,
      deletedFor: { $ne: currentUserId },
    })
      .sort({ createdAt: -1 })
      .limit(200);

    const media = msgs
      .filter((m) => ['image', 'video'].includes(m.type) && m.mediaUrl && !m.isViewOnce)
      .map((m) => formatMessage(m, currentUserId));

    const docs = msgs
      .filter((m) => m.type === 'document')
      .map((m) => formatMessage(m, currentUserId));

    const links = msgs
      .filter((m) => m.linkPreview && m.linkPreview.url)
      .map((m) => ({
        id: m.messageId,
        ...m.linkPreview,
        text: m.text,
        createdAt: m.createdAt,
      }));

    return res.status(200).json({ success: true, media, links, docs });
  } catch (error) {
    console.error('GetConversationMedia error:', error);
    return res.status(500).json({ success: false, message: 'Server error while loading shared media.' });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/clear
 */
const clearChatHistory = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;

    const conv = await Conversation.findOne({ conversationId, participants: currentUserId });
    if (!conv) return res.status(404).json({ success: false, message: 'Conversation not found.' });

    conv.clearedAt.set(currentUserId, new Date());
    conv.unreadCounts.set(currentUserId, 0);
    await conv.save();
    return res.status(200).json({ success: true, message: 'Chat history cleared.' });
  } catch (error) {
    console.error('ClearChat error:', error);
    return res.status(500).json({ success: false, message: 'Server error while clearing chat.' });
  }
};

/**
 * POST /api/users/chat/conversations/:conversationId/block
 */
const toggleBlockUser = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { conversationId } = req.params;

    const conv = await Conversation.findOne({ conversationId, participants: currentUserId });
    if (!conv) return res.status(404).json({ success: false, message: 'Conversation not found.' });

    const already = (conv.blockedBy || []).includes(currentUserId);
    conv.blockedBy = already
      ? conv.blockedBy.filter((id) => id !== currentUserId)
      : [...(conv.blockedBy || []), currentUserId];
    await conv.save();

    return res.status(200).json({
      success: true,
      isBlocked: !already,
      message: already ? 'User unblocked.' : 'User blocked.',
    });
  } catch (error) {
    console.error('ToggleBlock error:', error);
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

/**
 * NOTES: GET /notes, POST /notes, DELETE /notes/:noteId
 */
const getNotes = async (req, res) => {
  try {
    const notes = await UserNote.find({ expiresAt: { $gt: new Date() } })
      .sort({ createdAt: -1 })
      .limit(50);

    const userIds = [...new Set(notes.map((n) => n.userId))];
    const users = await User.find({ userId: { $in: userIds } }).select(
      'userId fullName username avatar'
    );
    const userMap = new Map(users.map((u) => [u.userId, u]));

    return res.status(200).json({
      success: true,
      notes: notes.map((n) => {
        const u = userMap.get(n.userId) || {};
        return {
          id: n.noteId,
          noteId: n.noteId,
          userId: n.userId,
          text: n.text,
          emoji: n.emoji || '',
          createdAt: n.createdAt,
          expiresAt: n.expiresAt,
          user: {
            userId: n.userId,
            name: u.fullName || u.username || 'User',
            username: u.username || 'user',
            avatar: u.avatar || '',
          },
        };
      }),
    });
  } catch (error) {
    console.error('GetNotes error:', error);
    return res.status(500).json({ success: false, message: 'Server error while loading notes.' });
  }
};

const createNote = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const text = String(req.body.text || '').trim().slice(0, 80);
    const emoji = String(req.body.emoji || '').trim().slice(0, 8);
    if (!text) {
      return res.status(400).json({ success: false, message: 'Note text is required.' });
    }

    await UserNote.deleteMany({ userId: currentUserId });
    const noteId = await generateSequentialId('note', 'NOTE');
    const note = await UserNote.create({
      noteId,
      userId: currentUserId,
      text,
      emoji,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    return res.status(201).json({ success: true, note });
  } catch (error) {
    console.error('CreateNote error:', error);
    return res.status(500).json({ success: false, message: 'Server error while saving note.' });
  }
};

const deleteNote = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    await UserNote.deleteOne({ noteId: req.params.noteId, userId: currentUserId });
    return res.status(200).json({ success: true, message: 'Note deleted.' });
  } catch (error) {
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

/**
 * GET /api/users/chat/calls
 */
const getCallHistory = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const logs = await Message.find({ type: 'call', deletedFor: { $ne: currentUserId } })
      .sort({ createdAt: -1 })
      .limit(50);

    const convIds = [...new Set(logs.map((l) => l.conversationId))];
    const convs = await Conversation.find({
      conversationId: { $in: convIds },
      participants: currentUserId,
    });
    const convMap = new Map(convs.map((c) => [c.conversationId, c]));

    const otherIds = [
      ...new Set(
        convs.flatMap((c) => (c.participants || []).filter((id) => id !== currentUserId))
      ),
    ];
    const users = await User.find({ userId: { $in: otherIds } }).select(
      'userId fullName username avatar'
    );
    const userMap = new Map(users.map((u) => [u.userId, u]));

    const calls = logs
      .filter((l) => convMap.has(l.conversationId))
      .map((l) => {
        const conv = convMap.get(l.conversationId);
        const otherId = (conv.participants || []).find((id) => id !== currentUserId);
        const otherUser = userMap.get(otherId) || { userId: otherId, fullName: 'User', username: 'user' };
        return {
          id: l.messageId,
          conversationId: l.conversationId,
          text: l.text,
          isVideo: String(l.text || '').toLowerCase().includes('video'),
          isMissed: String(l.text || '').toLowerCase().includes('missed'),
          isOutgoing: l.senderId === currentUserId,
          createdAt: l.createdAt,
          time: formatRelativeTime(l.createdAt),
          user: {
            userId: otherUser.userId,
            name: otherUser.fullName || otherUser.username,
            username: otherUser.username,
            avatar: otherUser.avatar || '',
          },
        };
      });

    return res.status(200).json({ success: true, calls });
  } catch (error) {
    console.error('GetCallHistory error:', error);
    return res.status(500).json({ success: false, message: 'Server error while loading calls.' });
  }
};

/**
 * GET /api/users/chat/random?exclude=USR0002
 */
const findRandomUser = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const excludeId = String(req.query.exclude || '').trim();
    const excludedIds = [currentUserId];
    if (excludeId) excludedIds.push(excludeId);

    let candidates = await User.find({ userId: { $nin: excludedIds } }).select(
      'userId fullName username avatar bio verified settings'
    );
    if (candidates.length === 0 && excludeId) {
      candidates = await User.find({ userId: { $ne: currentUserId } }).select(
        'userId fullName username avatar bio verified settings'
      );
    }
    if (candidates.length === 0) {
      return res.status(200).json({
        success: true,
        user: null,
        message: 'No other users available right now.',
      });
    }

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
    return res.status(500).json({ success: false, message: 'Server error.' });
  }
};

module.exports = {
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
};
