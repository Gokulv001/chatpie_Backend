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

/**
 * POST /api/users/notifications/follow/:targetUserId (protected)
 * Real Follow / Unfollow toggle that updates both users & creates a notification.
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

    const alreadyFollowing = me.following.includes(targetUserId);

    if (alreadyFollowing) {
      me.following = me.following.filter((id) => id !== targetUserId);
      target.followers = target.followers.filter((id) => id !== currentUserId);
    } else {
      me.following.push(targetUserId);
      target.followers.push(currentUserId);
      await createNotification({
        recipientId: targetUserId,
        actorId: currentUserId,
        type: 'follow',
        text: 'started following you.',
      });
    }

    me.followingCount = me.following.length;
    target.followersCount = target.followers.length;

    await Promise.all([me.save(), target.save()]);

    return res.status(200).json({
      success: true,
      isFollowing: !alreadyFollowing,
      message: !alreadyFollowing
        ? `Following @${target.username}`
        : `Unfollowed @${target.username}`,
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
  registerPushToken,
  unregisterPushToken,
  getPushStatus,
};
