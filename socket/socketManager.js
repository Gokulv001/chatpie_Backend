const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const Session = require('../models/SessionSchema');
const User = require('../Modules/users/auth/auth.schema');
const { Conversation, Message } = require('../Modules/users/chat/chat.schema');
const generateSequentialId = require('../utils/generateId');
const sendPushNotification = require('../utils/sendPushNotification');

let io = null;
// Map<userId, Set<socketId>> to support multi-device presence cleanly
const onlineUsers = new Map();
// Users who turned OFF "Show Activity Status" in Settings
const hiddenActivityUsers = new Set();
// Map<userId, { excludeUserId, requestedAt }> for live ShareChat-style Shake matching
const shakeQueue = new Map();
// Map<roomId, { users: [userA, userB], createdAt }> for zero-history ephemeral Shake chats
const activeShakeRooms = new Map();
// Map<callId, { users: [callerId, calleeId], conversationId, callType, startedAt }>
const activeCalls = new Map();

const formatCallDuration = (secs = 0) => {
  const total = Math.max(0, Math.floor(Number(secs) || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

const logCallMessage = async ({ conversationId, senderId, text, markUnread = false }) => {
  try {
    const convId = String(conversationId || '');
    if (!convId || !senderId || !text) return null;

    const conv = await Conversation.findOne({ conversationId: convId });
    if (!conv) return null;

    const messageId = await generateSequentialId('message', 'MSG');
    const msg = await Message.create({
      messageId,
      conversationId: convId,
      senderId: String(senderId),
      type: 'call',
      text: String(text),
      deliveredTo: conv.participants || [String(senderId)],
      seenBy: [String(senderId)],
    });

    conv.lastMessageText = String(text).slice(0, 120);
    conv.lastMessageSenderId = String(senderId);
    conv.lastMessageAt = new Date();

    // Mark missed calls as unread for the recipient who missed it
    if (markUnread) {
      const recipients = (conv.participants || []).filter(
        (pid) => String(pid) !== String(senderId)
      );
      recipients.forEach((pid) => {
        const currentUnread = conv.unreadCounts?.get?.(pid) || 0;
        conv.unreadCounts.set(pid, currentUnread + 1);
      });
    }

    await conv.save();

    const formatted = formatSocketMessage(msg);
    emitToConversation(convId, 'receive_message', formatted);

    (conv.participants || []).forEach((pid) => {
      emitToUser(pid, 'conversation_updated', {
        conversationId: convId,
        lastMessage: conv.lastMessageText,
        lastMessageAt: conv.lastMessageAt,
      });
    });

    return formatted;
  } catch (err) {
    console.error('[Socket.IO] logCallMessage error:', err.message);
    return null;
  }
};

const endUserActiveCalls = (userId, reason = 'network_lost') => {
  for (const [callId, call] of activeCalls.entries()) {
    if (call.users.includes(userId)) {
      const partnerId = call.users.find((id) => id !== userId);
      activeCalls.delete(callId);
      const label = call.callType === 'video' ? 'Video call' : 'Voice call';
      const durationSecs = call.answeredAt
        ? Math.floor((Date.now() - call.answeredAt) / 1000)
        : 0;
      const logText =
        durationSecs > 0
          ? `${label} ended · ${formatCallDuration(durationSecs)}`
          : `Missed ${label.toLowerCase()}`;
      if (call.conversationId) {
        const callerId = call.users[0] || userId;
        logCallMessage({
          conversationId: call.conversationId,
          senderId: durationSecs > 0 ? userId : callerId,
          text: logText,
          markUnread: durationSecs <= 0,
        });
      }
      if (partnerId) {
        emitToUser(partnerId, 'call_ended', {
          callId,
          conversationId: call.conversationId,
          byUserId: userId,
          reason,
        });
      }
    }
  }
};

const isActivityVisibleFromDoc = (userDoc) => {
  if (!userDoc || !Array.isArray(userDoc.settings)) return true;
  const entry = userDoc.settings.find((s) => s && s.key === 'activityStatus');
  return entry ? entry.value !== false : true;
};

const getVisibleOnlineUserIds = () =>
  Array.from(onlineUsers.keys()).filter((id) => !hiddenActivityUsers.has(id));

const setUserActivityVisibility = (userId, isVisible) => {
  const key = String(userId || '');
  if (!key) return;
  if (isVisible) {
    hiddenActivityUsers.delete(key);
    if (onlineUsers.has(key) && io) {
      io.emit('user_online', { userId: key, online: true });
    }
  } else {
    hiddenActivityUsers.add(key);
    if (io) {
      io.emit('user_offline', {
        userId: key,
        online: false,
        lastSeenAt: new Date().toISOString(),
      });
    }
  }
};

const endUserShakeRooms = (userId, reason = 'Partner left the chat.') => {
  for (const [roomId, room] of activeShakeRooms.entries()) {
    if (room.users.includes(userId)) {
      const partnerId = room.users.find((id) => id !== userId);
      activeShakeRooms.delete(roomId);
      if (partnerId) {
        emitToUser(partnerId, 'shake_ended', {
          roomId,
          endedBy: userId,
          message: reason,
        });
      }
    }
  }
};

const isUserOnline = (userId) => {
  const sockets = onlineUsers.get(String(userId));
  return Boolean(sockets && sockets.size > 0);
};

const getOnlineUserIds = () => Array.from(onlineUsers.keys());

const getIO = () => io;

const emitToUser = (userId, event, payload) => {
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
};

const emitToConversation = (conversationId, event, payload) => {
  if (!io || !conversationId) return;
  io.to(`conv:${String(conversationId)}`).emit(event, payload);
};

const formatSocketUser = (u) => ({
  id: u.userId,
  userId: u.userId,
  name: u.fullName,
  username: u.username,
  avatar: u.avatar || '',
  bio: u.bio || '',
  verified: Boolean(u.verified),
  online: !hiddenActivityUsers.has(u.userId) && isUserOnline(u.userId),
});

const formatSocketMessage = (msg) => ({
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

const ensureOneToOneConversation = async (userA, userB) => {
  let conv = await Conversation.findOne({
    isGroup: false,
    participants: { $all: [userA, userB], $size: 2 },
  });

  if (!conv) {
    const conversationId = await generateSequentialId('conversation', 'CNV');
    conv = await Conversation.create({
      conversationId,
      participants: [userA, userB],
      isGroup: false,
      inboxType: 'primary',
      isRequest: false,
      requestedFor: [],
      unreadCounts: { [userA]: 0, [userB]: 0 },
      lastMessageText: '',
      lastMessageAt: new Date(),
    });
  }

  return conv;
};

const initializeSocket = (server) => {
  io = new Server(server, {
    cors: {
      origin: '*',
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
    },
    transports: ['websocket', 'polling'],
    maxHttpBufferSize: 10e6, // 10MB for Base64 images over socket
  });

  // Authenticate every socket connection with JWT + active Session
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization || '';
      const rawToken =
        socket.handshake.auth?.token ||
        (authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : '');

      if (!rawToken) {
        return next(new Error('Unauthorized: No token provided'));
      }

      const decoded = jwt.verify(rawToken, process.env.JWT_SECRET);
      if (!decoded?.userId) {
        return next(new Error('Unauthorized: Invalid token payload'));
      }

      const session = await Session.findOne({
        userId: String(decoded.userId),
        token: rawToken,
      });

      if (!session) {
        return next(new Error('Unauthorized: No active session'));
      }

      socket.userId = String(decoded.userId);
      next();
    } catch (err) {
      next(new Error('Unauthorized: ' + (err.message || 'Invalid token')));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.userId;
    socket.join(`user:${userId}`);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    const isFirstSocket = onlineUsers.get(userId).size === 0;
    onlineUsers.get(userId).add(socket.id);

    // Send only users who have Show Activity Status ON
    socket.emit('online_users', { userIds: getVisibleOnlineUserIds() });

    // Check this user's activityStatus setting before broadcasting user_online
    User.findOne({ userId })
      .select('settings')
      .then((userDoc) => {
        const visible = isActivityVisibleFromDoc(userDoc);
        if (visible) {
          hiddenActivityUsers.delete(userId);
          if (isFirstSocket) {
            io.emit('user_online', { userId, online: true });
          }
        } else {
          hiddenActivityUsers.add(userId);
          io.emit('user_offline', {
            userId,
            online: false,
            lastSeenAt: new Date().toISOString(),
          });
        }
      })
      .catch(() => {});

    // WhatsApp-style auto-delivery: mark queued offline messages as delivered when data turns back ON
    (async () => {
      try {
        const userConvs = await Conversation.find({ participants: userId }).select(
          'conversationId participants'
        );
        const convIds = userConvs.map((c) => c.conversationId);
        if (convIds.length === 0) return;

        const undelivered = await Message.find({
          conversationId: { $in: convIds },
          senderId: { $ne: userId },
          deliveredTo: { $ne: userId },
        }).select('conversationId senderId messageId');

        if (undelivered.length === 0) return;

        await Message.updateMany(
          {
            conversationId: { $in: convIds },
            senderId: { $ne: userId },
            deliveredTo: { $ne: userId },
          },
          { $addToSet: { deliveredTo: userId } }
        );

        // Notify every affected conversation/sender so single tick flips to double tick live
        const notified = new Set();
        undelivered.forEach((m) => {
          const key = `${m.conversationId}:${m.senderId}`;
          if (notified.has(key)) return;
          notified.add(key);
          const payload = { conversationId: m.conversationId, userId };
          emitToConversation(m.conversationId, 'message_delivered', payload);
          emitToUser(m.senderId, 'message_delivered', payload);
        });
      } catch (err) {
        console.error('[Socket.IO] Auto-delivery error:', err.message);
      }
    })();

    socket.on('join_conversation', ({ conversationId } = {}) => {
      if (conversationId) {
        socket.join(`conv:${String(conversationId)}`);
      }
    });

    socket.on('leave_conversation', ({ conversationId } = {}) => {
      if (conversationId) {
        socket.leave(`conv:${String(conversationId)}`);
      }
    });

    // Real-time Ephemeral ShareChat-style Shake & Match (ZERO history saved in MongoDB)
    socket.on('shake_find', async ({ excludeUserId = '' } = {}) => {
      try {
        // End any previous active ephemeral shake chat for this user cleanly
        endUserShakeRooms(userId, 'Partner started a new shake.');

        // Look ONLY for another person actively shaking right now!
        let livePartnerId = null;
        for (const [candidateId] of shakeQueue.entries()) {
          if (candidateId !== userId && isUserOnline(candidateId)) {
            if (!excludeUserId || candidateId !== excludeUserId || shakeQueue.size === 1) {
              livePartnerId = candidateId;
              break;
            }
          }
        }

        // Remove stale offline entries from shakeQueue
        for (const [candidateId] of shakeQueue.entries()) {
          if (!isUserOnline(candidateId)) {
            shakeQueue.delete(candidateId);
          }
        }

        if (livePartnerId) {
          shakeQueue.delete(livePartnerId);
          shakeQueue.delete(userId);

          const [meDoc, partnerDoc] = await Promise.all([
            User.findOne({ userId }).select('userId fullName username avatar bio verified'),
            User.findOne({ userId: livePartnerId }).select(
              'userId fullName username avatar bio verified'
            ),
          ]);

          if (meDoc && partnerDoc) {
            const roomId = `SHAKE_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            activeShakeRooms.set(roomId, {
              users: [userId, livePartnerId],
              createdAt: Date.now(),
            });

            emitToUser(userId, 'shake_matched', {
              roomId,
              ephemeral: true,
              user: formatSocketUser(partnerDoc),
              liveMatch: true,
              message: `Connected with @${partnerDoc.username}!`,
            });
            emitToUser(livePartnerId, 'shake_matched', {
              roomId,
              ephemeral: true,
              user: formatSocketUser(meDoc),
              liveMatch: true,
              message: `Connected with @${meDoc.username}!`,
            });
            return;
          }
        }

        // Nobody else shaking right now -> keep user waiting live in shakeQueue
        shakeQueue.set(userId, { excludeUserId, requestedAt: Date.now() });
        socket.emit('shake_waiting', {
          waiting: true,
          queueCount: shakeQueue.size,
          message: 'Waiting for someone else to shake right now...',
        });
      } catch (err) {
        console.error('[Socket.IO] shake_find error:', err.message);
        shakeQueue.delete(userId);
        socket.emit('shake_error', {
          message: 'Connection lost. Please try again.',
        });
      }
    });

    socket.on('shake_cancel', () => {
      shakeQueue.delete(userId);
    });

    // Ephemeral real-time message relay for Shake & Chat (NO MongoDB write, ZERO history)
    socket.on('shake_message', ({ roomId = '', text = '' } = {}, callback) => {
      const room = activeShakeRooms.get(String(roomId));
      const cleanText = String(text || '').trim();
      if (!room || !room.users.includes(userId) || !cleanText) {
        callback?.({ success: false, message: 'Chat session ended.' });
        return;
      }

      const partnerId = room.users.find((id) => id !== userId);
      const now = new Date();
      const message = {
        id: `SMSG_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        roomId: String(roomId),
        senderId: userId,
        text: cleanText,
        createdAt: now.toISOString(),
        time: now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      if (partnerId) {
        emitToUser(partnerId, 'shake_message', message);
      }
      callback?.({ success: true, message });
    });

    socket.on('shake_typing_start', ({ roomId = '' } = {}) => {
      const room = activeShakeRooms.get(String(roomId));
      if (!room || !room.users.includes(userId)) return;
      const partnerId = room.users.find((id) => id !== userId);
      if (partnerId) emitToUser(partnerId, 'shake_typing_start', { roomId });
    });

    socket.on('shake_typing_stop', ({ roomId = '' } = {}) => {
      const room = activeShakeRooms.get(String(roomId));
      if (!room || !room.users.includes(userId)) return;
      const partnerId = room.users.find((id) => id !== userId);
      if (partnerId) emitToUser(partnerId, 'shake_typing_stop', { roomId });
    });

    socket.on('shake_end_chat', ({ roomId = '' } = {}) => {
      const key = String(roomId);
      const room = activeShakeRooms.get(key);
      if (room && room.users.includes(userId)) {
        const partnerId = room.users.find((id) => id !== userId);
        activeShakeRooms.delete(key);
        if (partnerId) {
          emitToUser(partnerId, 'shake_ended', {
            roomId: key,
            endedBy: userId,
            message: 'Partner ended the chat. No history saved.',
          });
        }
      }
      socket.emit('shake_ended', {
        roomId: key,
        endedBy: userId,
        message: 'Chat ended. No history saved.',
      });
    });

    // Real-time Socket.IO Message Send (persists to MongoDB + broadcasts)
    socket.on('send_message', async (payload = {}, callback) => {
      try {
        const { conversationId, text = '', type = 'text', mediaUrl = '', replyTo = null } = payload;
        const cleanText = String(text || '').trim();
        const cleanMedia = String(mediaUrl || '').trim();

        if (!conversationId || (!cleanText && !cleanMedia)) {
          return callback?.({ success: false, message: 'Message cannot be empty.' });
        }

        const conv = await Conversation.findOne({
          conversationId,
          participants: userId,
        });

        if (!conv) {
          return callback?.({ success: false, message: 'Conversation not found.' });
        }

        const otherParticipants = (conv.participants || []).filter((id) => id !== userId);
        const onlineRecipients = otherParticipants.filter((pid) => isUserOnline(pid));

        const messageId = await generateSequentialId('message', 'MSG');
        const msg = await Message.create({
          messageId,
          conversationId,
          senderId: userId,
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
          deliveredTo: [userId, ...onlineRecipients],
          seenBy: [userId],
        });

        conv.lastMessageText = cleanMedia ? '📷 Photo' : cleanText.slice(0, 120);
        conv.lastMessageSenderId = userId;
        conv.lastMessageAt = new Date();

        otherParticipants.forEach((pid) => {
          const currentUnread = conv.unreadCounts.get(pid) || 0;
          conv.unreadCounts.set(pid, currentUnread + 1);
        });
        await conv.save();

        const formatted = formatSocketMessage(msg);
        emitToConversation(conversationId, 'receive_message', formatted);

        // Push inbox update + notification to recipients
        const sender = await User.findOne({ userId }).select(
          'userId fullName username avatar verified'
        );
        const notifText = `sent you a message: "${conv.lastMessageText.slice(0, 50)}"`;

        otherParticipants.forEach((pid) => {
          emitToUser(pid, 'conversation_updated', {
            conversationId,
            lastMessage: conv.lastMessageText,
            lastMessageAt: conv.lastMessageAt,
            senderId: userId,
          });
          emitToUser(pid, 'new_notification', {
            id: `NTF_MSG_${Date.now()}`,
            group: 'Today',
            type: 'mention',
            text: notifText,
            time: 'now',
            isRead: false,
            user: sender
              ? formatSocketUser(sender)
              : { id: userId, username: 'user', avatar: '' },
          });

          // Send Firebase Cloud Messaging (FCM) push notification for chat message
          sendPushNotification({
            recipientId: pid,
            title: sender?.fullName || sender?.username || 'New Message',
            body: conv.lastMessageText,
            data: {
              type: 'chat_message',
              conversationId,
              senderId: userId,
            },
          }).catch(() => {});
        });

        callback?.({ success: true, message: formatted });
      } catch (err) {
        console.error('[Socket.IO] send_message error:', err.message);
        callback?.({ success: false, message: 'Failed to send message.' });
      }
    });

    socket.on('typing_start', ({ conversationId } = {}) => {
      if (conversationId) {
        socket.to(`conv:${String(conversationId)}`).emit('typing_start', {
          conversationId,
          userId,
        });
      }
    });

    socket.on('typing_stop', ({ conversationId } = {}) => {
      if (conversationId) {
        socket.to(`conv:${String(conversationId)}`).emit('typing_stop', {
          conversationId,
          userId,
        });
      }
    });

    socket.on('message_delivered', ({ conversationId, messageId } = {}) => {
      if (conversationId && messageId) {
        socket.to(`conv:${String(conversationId)}`).emit('message_delivered', {
          conversationId,
          messageId,
          userId,
        });
      }
    });

    socket.on('message_seen', ({ conversationId } = {}) => {
      if (conversationId) {
        socket.to(`conv:${String(conversationId)}`).emit('message_seen', {
          conversationId,
          userId,
          seenAt: new Date().toISOString(),
        });
      }
    });

    // Real-time Voice & Video Call Signaling (Instagram-style)
    socket.on('call_user', async ({ targetUserId, conversationId, callType = 'audio' } = {}, callback) => {
      try {
        const targetId = String(targetUserId || '');
        if (!targetId || targetId === userId) {
          callback?.({ success: false, message: 'Invalid call recipient.' });
          return;
        }

        const caller = await User.findOne({ userId }).select(
          'userId fullName username avatar verified'
        );

        const callPayload = {
          callId: `CALL_${Date.now()}`,
          conversationId: String(conversationId || ''),
          callType: callType === 'video' ? 'video' : 'audio',
          fromUser: {
            userId,
            name: caller?.fullName || caller?.username || 'Someone',
            username: caller?.username || 'user',
            avatar: caller?.avatar || '',
            verified: Boolean(caller?.verified),
          },
          createdAt: new Date().toISOString(),
        };

        const targetIsOnline = isUserOnline(targetId);
        activeCalls.set(callPayload.callId, {
          users: [userId, targetId],
          conversationId: callPayload.conversationId,
          callType: callPayload.callType,
          startedAt: Date.now(),
          answeredAt: null,
        });
        emitToUser(targetId, 'incoming_call', callPayload);

        // Also send FCM push notification for outside incoming call alerts
        sendPushNotification({
          recipientId: targetId,
          title:
            callType === 'video'
              ? `Incoming video call`
              : `Incoming voice call`,
          body: `${callPayload.fromUser.name} is calling you on ChatPie`,
          data: {
            type: 'incoming_call',
            callId: callPayload.callId,
            callType: callPayload.callType,
            conversationId: callPayload.conversationId,
            callerId: userId,
            callerName: callPayload.fromUser.name,
            callerUsername: callPayload.fromUser.username,
            callerAvatar: callPayload.fromUser.avatar || '',
            callerVerified: String(Boolean(callPayload.fromUser.verified)),
          },
        }).catch(() => {});

        callback?.({
          success: true,
          callId: callPayload.callId,
          online: targetIsOnline,
        });
      } catch (err) {
        console.error('[Socket.IO] call_user error:', err.message);
        callback?.({ success: false, message: 'Could not start call.' });
      }
    });

    socket.on('accept_call', ({ targetUserId, callId, conversationId } = {}) => {
      const existing = callId ? activeCalls.get(String(callId)) : null;
      if (existing) {
        existing.answeredAt = Date.now();
        if (existing.conversationId) {
          const label = existing.callType === 'video' ? 'Video call' : 'Voice call';
          logCallMessage({
            conversationId: existing.conversationId,
            senderId: existing.users[0] || userId,
            text: `${label} started`,
          });
        }
      }
      if (targetUserId) {
        emitToUser(String(targetUserId), 'call_accepted', {
          callId,
          conversationId,
          byUserId: userId,
        });
      }
    });

    socket.on('reject_call', ({ targetUserId, callId, conversationId } = {}) => {
      const existing = callId ? activeCalls.get(String(callId)) : null;
      if (callId) activeCalls.delete(String(callId));
      const convId = conversationId || existing?.conversationId || '';
      const label = existing?.callType === 'video' ? 'video call' : 'voice call';
      if (convId) {
        const callerId = existing?.users?.[0] || userId;
        logCallMessage({
          conversationId: convId,
          senderId: callerId,
          text: `Missed ${label}`,
          markUnread: true,
        });
      }
      if (targetUserId) {
        emitToUser(String(targetUserId), 'call_rejected', {
          callId,
          conversationId: convId,
          byUserId: userId,
        });
      }
    });

    socket.on('end_call', ({ targetUserId, callId, conversationId, duration = 0, callType } = {}) => {
      const existing = callId ? activeCalls.get(String(callId)) : null;
      if (callId) activeCalls.delete(String(callId));
      const convId = conversationId || existing?.conversationId || '';
      const effectiveType = callType || existing?.callType || 'audio';
      const label = effectiveType === 'video' ? 'Video call' : 'Voice call';
      const serverSecs = existing?.answeredAt
        ? Math.floor((Date.now() - existing.answeredAt) / 1000)
        : 0;
      const finalSecs = Math.max(Number(duration) || 0, serverSecs);
      if (convId) {
        const wasAnswered = Boolean(existing?.answeredAt) || Number(duration) > 0;
        const callerId = existing?.users?.[0] || userId;
        logCallMessage({
          conversationId: convId,
          senderId: wasAnswered ? userId : callerId,
          text: wasAnswered
            ? `${label} ended · ${formatCallDuration(finalSecs)}`
            : `Missed ${label.toLowerCase()}`,
          markUnread: !wasAnswered,
        });
      }
      if (targetUserId) {
        emitToUser(String(targetUserId), 'call_ended', {
          callId,
          conversationId: convId,
          byUserId: userId,
          reason: 'hangup',
        });
      }
    });

    // WebRTC SDP / ICE relay for two-way audio & video streams
    socket.on('webrtc_offer', ({ targetUserId, callId, sdp } = {}) => {
      if (targetUserId && sdp) {
        emitToUser(String(targetUserId), 'webrtc_offer', {
          callId,
          sdp,
          fromUserId: userId,
        });
      }
    });

    socket.on('webrtc_answer', ({ targetUserId, callId, sdp } = {}) => {
      if (targetUserId && sdp) {
        emitToUser(String(targetUserId), 'webrtc_answer', {
          callId,
          sdp,
          fromUserId: userId,
        });
      }
    });

    socket.on('webrtc_ice_candidate', ({ targetUserId, callId, candidate } = {}) => {
      if (targetUserId && candidate) {
        emitToUser(String(targetUserId), 'webrtc_ice_candidate', {
          callId,
          candidate,
          fromUserId: userId,
        });
      }
    });

    socket.on('disconnect', () => {
      shakeQueue.delete(userId);
      const userSockets = onlineUsers.get(userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        if (userSockets.size === 0) {
          onlineUsers.delete(userId);
          endUserShakeRooms(userId, 'Partner went offline. No history saved.');
          endUserActiveCalls(userId, 'network_lost');
          io.emit('user_offline', {
            userId,
            online: false,
            lastSeenAt: new Date().toISOString(),
          });
        }
      }
    });
  });

  console.log('[Socket.IO] Initialized (Presence, Shake & Match, Real-Time Messages, Notifications).');
  return io;
};

module.exports = {
  initializeSocket,
  getIO,
  isUserOnline,
  getOnlineUserIds,
  getVisibleOnlineUserIds,
  setUserActivityVisibility,
  emitToUser,
  emitToConversation,
};
