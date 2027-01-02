const User = require('../auth/auth.schema');

const DEFAULT_SETTINGS_MAP = {
  privateAccount: false,
  activityStatus: true,
  messageRequests: true,
  pushNotifications: true,
  likesCommentsAlerts: true,
  readReceipts: true,
};

const ALLOWED_KEYS = Object.keys(DEFAULT_SETTINGS_MAP);

const settingsArrayToObject = (settingsArray = []) => {
  const result = { ...DEFAULT_SETTINGS_MAP };
  if (Array.isArray(settingsArray)) {
    settingsArray.forEach((item) => {
      if (item && ALLOWED_KEYS.includes(item.key) && typeof item.value === 'boolean') {
        result[item.key] = item.value;
      }
    });
  }
  return result;
};

const objectToSettingsArray = (settingsObj) =>
  ALLOWED_KEYS.map((key) => ({
    key,
    value: Boolean(settingsObj[key]),
  }));

/**
 * GET /api/users/settings (protected)
 * Reads settings array from the User collection.
 */
const getSettings = async (req, res) => {
  try {
    const userId = String(req.user.userId);
    const user = await User.findOne({ userId });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    // Initialize default settings array in User doc if missing/empty
    if (!Array.isArray(user.settings) || user.settings.length === 0) {
      user.settings = objectToSettingsArray(DEFAULT_SETTINGS_MAP);
      await user.save();
    }

    return res.status(200).json({
      success: true,
      settings: settingsArrayToObject(user.settings),
      settingsArray: user.settings,
    });
  } catch (error) {
    console.error('GetSettings error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching settings.',
      error: error.message,
    });
  }
};

/**
 * PUT /api/users/settings (protected)
 * Updates settings array directly inside the User collection.
 */
const updateSettings = async (req, res) => {
  try {
    const userId = String(req.user.userId);
    const user = await User.findOne({ userId });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const currentMap = settingsArrayToObject(user.settings);
    let updatedCount = 0;

    ALLOWED_KEYS.forEach((key) => {
      if (typeof req.body[key] === 'boolean') {
        currentMap[key] = req.body[key];
        updatedCount++;
      }
    });

    if (updatedCount === 0) {
      return res.status(400).json({
        success: false,
        message: 'No valid setting fields provided.',
      });
    }

    user.settings = objectToSettingsArray(currentMap);
    await user.save();

    // Immediately broadcast online/offline change when Show Activity Status is toggled
    if (Object.prototype.hasOwnProperty.call(req.body, 'activityStatus')) {
      try {
        const { setUserActivityVisibility } = require('../../../socket/socketManager');
        setUserActivityVisibility(user.userId, Boolean(currentMap.activityStatus));
      } catch {}
    }

    return res.status(200).json({
      success: true,
      message: 'Settings updated.',
      settings: settingsArrayToObject(user.settings),
      settingsArray: user.settings,
    });
  } catch (error) {
    console.error('UpdateSettings error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while updating settings.',
      error: error.message,
    });
  }
};

module.exports = {
  getSettings,
  updateSettings,
};
