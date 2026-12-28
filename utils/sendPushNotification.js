const { getFirebaseMessaging } = require('../config/firebase');
const User = require('../Modules/users/auth/auth.schema');

const isPushEnabled = (user) => {
  if (!user || !Array.isArray(user.settings)) return true;
  const setting = user.settings.find(
    (s) => s && s.key === 'pushNotifications'
  );
  return setting ? setting.value !== false : true;
};

/**
 * Sends a Firebase Cloud Messaging (FCM) push notification to all
 * registered device tokens for a user.
 * Automatically removes invalid/expired tokens from MongoDB.
 */
const sendPushNotification = async ({
  recipientId,
  title = 'ChatPie',
  body = '',
  data = {},
}) => {
  try {
    const messaging = getFirebaseMessaging();
    if (!messaging) return { sent: false, reason: 'firebase_not_configured' };

    const user = await User.findOne({ userId: String(recipientId) }).select(
      'userId fcmTokens settings'
    );
    if (!user || !isPushEnabled(user)) {
      return { sent: false, reason: 'push_disabled_or_no_user' };
    }

    const tokens = Array.isArray(user.fcmTokens)
      ? user.fcmTokens.filter(Boolean)
      : [];
    if (tokens.length === 0) {
      return { sent: false, reason: 'no_tokens' };
    }

    // FCM data payload values must all be strings
    const stringData = {};
    Object.entries(data || {}).forEach(([k, v]) => {
      stringData[k] = v === undefined || v === null ? '' : String(v);
    });

    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: {
        title: String(title),
        body: String(body),
      },
      data: stringData,
      android: {
        priority: 'high',
        notification: {
          channelId: 'chatpie_default',
          color: '#2563EB',
          sound: 'default',
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
          },
        },
      },
    });

    // Clean up stale / unregistered device tokens automatically
    const staleTokens = [];
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code || '';
        if (
          code === 'messaging/invalid-registration-token' ||
          code === 'messaging/registration-token-not-registered'
        ) {
          staleTokens.push(tokens[idx]);
        }
      }
    });

    if (staleTokens.length > 0) {
      await User.updateOne(
        { userId: String(recipientId) },
        { $pull: { fcmTokens: { $in: staleTokens } } }
      );
    }

    return {
      sent: true,
      successCount: response.successCount,
      failureCount: response.failureCount,
    };
  } catch (err) {
    console.error('[Firebase FCM] sendPushNotification error:', err.message);
    return { sent: false, reason: err.message };
  }
};

module.exports = sendPushNotification;
