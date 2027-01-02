const Notification = require('./notification.schema');
const User = require('../auth/auth.schema');
const generateSequentialId = require('../../../utils/generateId');
const { emitToUser } = require('../../../socket/socketManager');
const sendPushNotification = require('../../../utils/sendPushNotification');

const formatRelativeTime = (date) => {
  if (!date) return 'now';
  const diffMs = Date.now() - new Date(date).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d`;
};

const getGroupLabel = (date) => {
  const diffMs = Date.now() - new Date(date).getTime();
  const diffHr = diffMs / (1000 * 60 * 60);
  if (diffHr < 24) return 'Today';
  if (diffHr < 24 * 7) return 'This Week';
  return 'Earlier';
};

/**
 * Reusable helper called by other modules (like/comment/follow).
 * Skips self-notifications automatically.
 */
const createNotification = async ({
  recipientId,
  actorId,
  type,
  text,
  postId = '',
  postImage = '',
}) => {
  try {
    if (!recipientId || !actorId || String(recipientId) === String(actorId)) {
      return null;
    }

    const notificationId = await generateSequentialId('notification', 'NTF');
    const created = await Notification.create({
      notificationId,
      recipientId: String(recipientId),
      actorId: String(actorId),
      type,
      text,
      postId: String(postId || ''),
      postImage: String(postImage || ''),
    });

    // Real-time Socket.IO notification push
    const actor = await User.findOne({ userId: String(actorId) }).select(
      'userId fullName username avatar verified'
    );
    emitToUser(String(recipientId), 'new_notification', {
      id: created.notificationId,
      notificationId: created.notificationId,
      group: 'Today',
      type: created.type,
      text: created.text,
      postId: created.postId,
      postImage: created.postImage,
      isRead: false,
      time: 'now',
      user: actor
        ? {
            id: actor.userId,
            userId: actor.userId,
            name: actor.fullName,
            username: actor.username,
            avatar: actor.avatar || '',
            verified: Boolean(actor.verified),
          }
        : { id: actorId, username: 'user', avatar: '' },
    });

    // Firebase Cloud Messaging (FCM) push notification (non-blocking)
    sendPushNotification({
      recipientId,
      title: 'ChatPie',
      body: `${actor?.username || 'Someone'} ${text}`,
      data: {
        type,
        notificationId: created.notificationId,
        postId: created.postId || '',
        actorId: String(actorId),
      },
    }).catch(() => {});

    return created;
  } catch (err) {
    console.error('CreateNotification helper error:', err.message);
    return null;
  }
};

/**
 * GET /api/users/notifications (protected)
 */
const getNotifications = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const currentUser = await User.findOne({ userId: currentUserId }).select('following');
    const followingSet = new Set(currentUser?.following || []);

    const docs = await Notification.find({ recipientId: currentUserId })
      .sort({ createdAt: -1 })
      .limit(100);

    const actorIds = [...new Set(docs.map((d) => d.actorId))];
    const actors = await User.find({ userId: { $in: actorIds } }).select(
      'userId fullName username avatar verified'
    );
    const actorMap = new Map(actors.map((u) => [u.userId, u]));

    const notifications = docs.map((doc) => {
      const actor = actorMap.get(doc.actorId) || {
        userId: doc.actorId,
        fullName: 'ChatPie User',
        username: 'user',
        avatar: '',
        verified: false,
      };

      return {
        id: doc.notificationId,
        notificationId: doc.notificationId,
        group: getGroupLabel(doc.createdAt),
        type: doc.type,
        user: {
          id: actor.userId,
          userId: actor.userId,
          name: actor.fullName,
          username: actor.username,
          avatar: actor.avatar || '',
          verified: Boolean(actor.verified),
        },
        text: doc.text,
        time: formatRelativeTime(doc.createdAt),
        postId: doc.postId || '',
        postImage: doc.postImage || '',
        isRead: Boolean(doc.isRead),
        isFollowing: followingSet.has(actor.userId),
      };
    });

    const unreadCount = notifications.filter((n) => !n.isRead).length;

    return res.status(200).json({
      success: true,
      unreadCount,
      notifications,
    });
  } catch (error) {
    console.error('GetNotifications error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching notifications.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/notifications/read-all (protected)
 */
const markAllRead = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    await Notification.updateMany(
      { recipientId: currentUserId, isRead: false },
      { $set: { isRead: true } }
    );

    return res.status(200).json({
      success: true,
      message: 'All notifications marked as read.',
    });
  } catch (error) {
    console.error('MarkAllRead error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while marking notifications read.',
      error: error.message,
    });
  }
};

const isTargetPrivate = (userDoc) => {
  if (!userDoc || !Array.isArray(userDoc.settings)) return false;
  const setting = userDoc.settings.find(
    (s) => s && s.key === 'privateAccount'
  );
  return Boolean(setting && setting.value === true);
};

/**
 * POST /api/users/notifications/follow/:targetUserId (protected)
 * Exact Instagram-style Follow / Request / Unfollow toggle:
 * - Public account: follow / unfollow immediately
 * - Private account: send follow_request (or cancel request) until target accepts
 */
const toggleFollowUser = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetUserId = String(req.params.targetUserId);

    if (currentUserId === targetUserId) {
      return res.status(400).json({
        success: false,
        message: 'You cannot follow yourself.',
      });
    }

    const [me, target] = await Promise.all([
      User.findOne({ userId: currentUserId }),
      User.findOne({ userId: targetUserId }),
    ]);

    if (!me || !target) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    me.following = Array.isArray(me.following) ? me.following : [];
    target.followers = Array.isArray(target.followers) ? target.followers : [];
    target.followRequests = Array.isArray(target.followRequests)
      ? target.followRequests
      : [];

    const alreadyFollowing = me.following.includes(targetUserId);

    if (alreadyFollowing) {
      me.following = me.following.filter((id) => id !== targetUserId);
      target.followers = target.followers.filter((id) => id !== currentUserId);
      me.followingCount = me.following.length;
      target.followersCount = target.followers.length;
      await Promise.all([me.save(), target.save()]);

      return res.status(200).json({
        success: true,
        isFollowing: false,
        isRequested: false,
        message: `Unfollowed @${target.username}`,
      });
    }

    // Private account flow: send/cancel Follow Request instead of following immediately
    if (isTargetPrivate(target)) {
      const alreadyRequested = target.followRequests.includes(currentUserId);

      if (alreadyRequested) {
        target.followRequests = target.followRequests.filter(
          (id) => id !== currentUserId
        );
        await target.save();
        await Notification.deleteMany({
          recipientId: targetUserId,
          actorId: currentUserId,
          type: 'follow_request',
        });

        return res.status(200).json({
          success: true,
          isFollowing: false,
          isRequested: false,
          message: 'Follow request cancelled.',
        });
      }

      target.followRequests.push(currentUserId);
      await target.save();

      await createNotification({
        recipientId: targetUserId,
        actorId: currentUserId,
        type: 'follow_request',
        text: 'requested to follow you.',
      });

      return res.status(200).json({
        success: true,
        isFollowing: false,
        isRequested: true,
        message: `Follow request sent to @${target.username}`,
      });
    }

    // Public account: follow immediately
    me.following.push(targetUserId);
    target.followers.push(currentUserId);
    me.followingCount = me.following.length;
    target.followersCount = target.followers.length;

    await Promise.all([me.save(), target.save()]);
    await createNotification({
      recipientId: targetUserId,
      actorId: currentUserId,
      type: 'follow',
      text: 'started following you.',
    });

    return res.status(200).json({
      success: true,
      isFollowing: true,
      isRequested: false,
      message: `Following @${target.username}`,
    });
  } catch (error) {
    console.error('ToggleFollowUser error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while updating follow status.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/notifications/follow-requests/:requesterId/accept (protected)
 * Accepts a pending private follow request -> requester becomes a follower.
 */
const acceptFollowRequest = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const requesterId = String(req.params.requesterId);

    const [me, requester] = await Promise.all([
      User.findOne({ userId: currentUserId }),
      User.findOne({ userId: requesterId }),
    ]);

    if (!me || !requester) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    me.followRequests = Array.isArray(me.followRequests) ? me.followRequests : [];
    me.followers = Array.isArray(me.followers) ? me.followers : [];
    requester.following = Array.isArray(requester.following) ? requester.following : [];

    me.followRequests = me.followRequests.filter((id) => id !== requesterId);
    if (!me.followers.includes(requesterId)) {
      me.followers.push(requesterId);
    }
    if (!requester.following.includes(currentUserId)) {
      requester.following.push(currentUserId);
    }

    me.followersCount = me.followers.length;
    requester.followingCount = requester.following.length;

    await Promise.all([me.save(), requester.save()]);

    // Convert follow_request notification into a normal follow notification
    await Notification.updateMany(
      {
        recipientId: currentUserId,
        actorId: requesterId,
        type: 'follow_request',
      },
      {
        $set: {
          type: 'follow',
          text: 'started following you.',
          isRead: true,
        },
      }
    );

    // Notify the requester that their request was accepted
    await createNotification({
      recipientId: requesterId,
      actorId: currentUserId,
      type: 'follow',
      text: 'accepted your follow request.',
    });

    return res.status(200).json({
      success: true,
      message: `Accepted @${requester.username}'s follow request.`,
    });
  } catch (error) {
    console.error('AcceptFollowRequest error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while accepting follow request.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/notifications/follow-requests/:requesterId/delete (protected)
 * Deletes / declines a pending private follow request.
 */
const deleteFollowRequest = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const requesterId = String(req.params.requesterId);

    const me = await User.findOne({ userId: currentUserId });
    if (!me) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    me.followRequests = Array.isArray(me.followRequests)
      ? me.followRequests.filter((id) => id !== requesterId)
      : [];
    await me.save();

    await Notification.deleteMany({
      recipientId: currentUserId,
      actorId: requesterId,
      type: 'follow_request',
    });

    return res.status(200).json({
      success: true,
      message: 'Follow request deleted.',
    });
  } catch (error) {
    console.error('DeleteFollowRequest error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while deleting follow request.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/notifications/register-token (protected)
 * Saves the device's Firebase FCM push token on the User document.
 */
const registerPushToken = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const token = String(req.body.token || '').trim();

    if (!token) {
      return res.status(400).json({
        success: false,
        message: 'FCM push token is required.',
      });
    }

    await User.updateOne(
      { userId: currentUserId },
      { $addToSet: { fcmTokens: token } }
    );

    return res.status(200).json({
      success: true,
      message: 'Push notification token registered.',
    });
  } catch (error) {
    console.error('RegisterPushToken error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while registering push token.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/notifications/unregister-token (protected)
 * Removes the device's FCM push token on logout.
 */
const unregisterPushToken = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const token = String(req.body.token || '').trim();

    if (token) {
      await User.updateOne(
        { userId: currentUserId },
        { $pull: { fcmTokens: token } }
      );
    }

    return res.status(200).json({
      success: true,
      message: 'Push notification token removed.',
    });
  } catch (error) {
    console.error('UnregisterPushToken error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while removing push token.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/notifications/push-status
 * Quick health check to verify whether Firebase Admin SDK is initialized on the server.
 */
const getPushStatus = async (req, res) => {
  const { getFirebaseMessaging } = require('../../../config/firebase');
  const messaging = getFirebaseMessaging();
  return res.status(200).json({
    success: true,
    firebaseInitialized: Boolean(messaging),
    hasJsonEnv: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    hasPathEnv: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_PATH),
  });
};

module.exports = {
  createNotification,
  getNotifications,
  markAllRead,
  toggleFollowUser,
  acceptFollowRequest,
  deleteFollowRequest,
  registerPushToken,
  unregisterPushToken,
  getPushStatus,
};
