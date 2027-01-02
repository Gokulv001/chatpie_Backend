const User = require('../auth/auth.schema');
const Post = require('../post/post.schema');

const USERNAME_REGEX = /^[a-z0-9._]{3,30}$/;

const isUserPrivate = (user) => {
  if (!user || !Array.isArray(user.settings)) return false;
  const setting = user.settings.find((s) => s && s.key === 'privateAccount');
  return Boolean(setting && setting.value === true);
};

const calculateProfileCompletion = (user) => {
  const checks = [
    { key: 'fullName', label: 'Full name', done: Boolean(user.fullName?.trim()) },
    { key: 'username', label: 'Username', done: Boolean(user.username?.trim()) },
    { key: 'avatar', label: 'Profile photo', done: Boolean(user.avatar?.trim()) },
    { key: 'bio', label: 'Bio', done: Boolean(user.bio?.trim()) },
    { key: 'website', label: 'Website', done: Boolean(user.website?.trim()) },
  ];

  const completed = checks.filter((c) => c.done);
  const missing = checks.filter((c) => !c.done);
  const percentage = Math.round((completed.length / checks.length) * 100);

  return {
    percentage,
    completedCount: completed.length,
    totalCount: checks.length,
    missingFields: missing.map((m) => ({ key: m.key, label: m.label })),
  };
};

const formatProfile = (user, postsCount = 0) => ({
  userId: user.userId,
  fullName: user.fullName || '',
  name: user.fullName || '',
  username: user.username || '',
  email: user.email || '',
  phone: user.phone || '',
  avatar: user.avatar || '',
  bio: user.bio || '',
  website: user.website || '',
  authProvider: user.authProvider || 'local',
  verified: Boolean(user.verified),
  followers: user.followersCount || 0,
  following: user.followingCount || 0,
  postsCount,
  createdAt: user.createdAt,
  profileCompletion: calculateProfileCompletion(user),
});

/**
 * GET /api/users/profile (protected)
 */
const getProfile = async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const postsCount = await Post.countDocuments({ userId: user.userId });

    return res.status(200).json({
      success: true,
      user: formatProfile(user, postsCount),
    });
  } catch (error) {
    console.error('GetProfile error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching profile.',
      error: error.message,
    });
  }
};

/**
 * PUT /api/users/profile (protected)
 */
const updateProfile = async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.user.userId });
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const { fullName, name, username, bio, website, avatar } = req.body;
    const nextName = fullName !== undefined ? fullName : name;

    if (nextName !== undefined) {
      if (!String(nextName).trim()) {
        return res.status(400).json({
          success: false,
          message: 'Full name cannot be empty.',
        });
      }
      user.fullName = String(nextName).trim();
    }

    if (username !== undefined) {
      const normalizedUsername = String(username)
        .trim()
        .toLowerCase()
        .replace(/^@/, '');

      if (!USERNAME_REGEX.test(normalizedUsername)) {
        return res.status(400).json({
          success: false,
          message:
            'Username must be 3-30 characters using letters, numbers, dots, or underscores.',
        });
      }

      if (normalizedUsername !== user.username) {
        const taken = await User.findOne({
          username: normalizedUsername,
          userId: { $ne: user.userId },
        });
        if (taken) {
          return res.status(409).json({
            success: false,
            message: 'Username is already taken. Please choose another.',
          });
        }
        user.username = normalizedUsername;
      }
    }

    if (bio !== undefined) {
      user.bio = String(bio).trim().slice(0, 200);
    }

    if (website !== undefined) {
      user.website = String(website).trim();
    }

    if (avatar !== undefined) {
      const trimmedAvatar = String(avatar).trim();
      const isValidAvatar =
        trimmedAvatar === '' ||
        trimmedAvatar.startsWith('data:image/') ||
        trimmedAvatar.startsWith('http://') ||
        trimmedAvatar.startsWith('https://');

      if (!isValidAvatar) {
        return res.status(400).json({
          success: false,
          message: 'Invalid profile image format. Expected a Base64 image or URL.',
        });
      }
      user.avatar = trimmedAvatar;
    }

    await user.save();
    const postsCount = await Post.countDocuments({ userId: user.userId });

    return res.status(200).json({
      success: true,
      message: 'Profile updated successfully.',
      user: formatProfile(user, postsCount),
    });
  } catch (error) {
    console.error('UpdateProfile error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while updating profile.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/profile/:targetUserId (protected)
 * Returns another user's profile + public/follower-visible posts grid.
 */
const getUserProfileById = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetUserId = String(req.params.targetUserId);

    const [target, me] = await Promise.all([
      User.findOne({ userId: targetUserId }),
      User.findOne({ userId: currentUserId }).select('following'),
    ]);

    if (!target) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const isOwnProfile = currentUserId === targetUserId;
    const isFollowing = Array.isArray(me?.following)
      ? me.following.includes(targetUserId)
      : false;
    const isRequested = Array.isArray(target.followRequests)
      ? target.followRequests.includes(currentUserId)
      : false;
    const isPrivate = isUserPrivate(target);
    const isLocked = isPrivate && !isOwnProfile && !isFollowing;
    const canMessage = !isPrivate || isOwnProfile || isFollowing;

    let posts = [];
    if (!isLocked) {
      const docs = await Post.find({ userId: targetUserId })
        .sort({ createdAt: -1 })
        .limit(60);
      posts = docs.map((p) => ({
        id: p.postId,
        postId: p.postId,
        image: p.image,
        caption: p.caption || '',
        location: p.location || '',
        likes: Array.isArray(p.likes) ? p.likes.length : 0,
        viewsCount: p.viewsCount || (Array.isArray(p.viewedBy) ? p.viewedBy.length : 0),
        createdAt: p.createdAt,
      }));
    }

    const totalPostsCount = await Post.countDocuments({ userId: targetUserId });

    return res.status(200).json({
      success: true,
      user: {
        userId: target.userId,
        fullName: target.fullName || '',
        name: target.fullName || '',
        username: target.username || '',
        avatar: target.avatar || '',
        bio: target.bio || '',
        website: target.website || '',
        verified: Boolean(target.verified),
        followers: target.followersCount || (Array.isArray(target.followers) ? target.followers.length : 0),
        following: target.followingCount || (Array.isArray(target.following) ? target.following.length : 0),
        postsCount: totalPostsCount,
        isOwnProfile,
        isFollowing,
        isRequested,
        isPrivate,
        isLocked,
        canMessage,
      },
      posts,
    });
  } catch (error) {
    console.error('GetUserProfileById error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching user profile.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/profile/:targetUserId/connections?type=followers|following (protected)
 * Returns populated followers and following user lists (respects private accounts).
 */
const getUserConnections = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const targetUserId = String(req.params.targetUserId);

    const [target, me] = await Promise.all([
      User.findOne({ userId: targetUserId }).select(
        'userId username fullName followers following settings'
      ),
      User.findOne({ userId: currentUserId }).select('following'),
    ]);

    if (!target) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const isOwnProfile = currentUserId === targetUserId;
    const isFollowing = Array.isArray(me?.following)
      ? me.following.includes(targetUserId)
      : false;
    const isLocked = isUserPrivate(target) && !isOwnProfile && !isFollowing;

    if (isLocked) {
      return res.status(200).json({
        success: true,
        isLocked: true,
        followers: [],
        following: [],
      });
    }

    const followerIds = Array.isArray(target.followers) ? target.followers : [];
    const followingIds = Array.isArray(target.following) ? target.following : [];
    const allIds = [...new Set([...followerIds, ...followingIds])];

    const docs = await User.find({ userId: { $in: allIds } }).select(
      'userId fullName username avatar bio verified'
    );
    const userMap = new Map(
      docs.map((u) => [
        u.userId,
        {
          userId: u.userId,
          name: u.fullName || u.username,
          fullName: u.fullName || '',
          username: u.username || 'user',
          avatar: u.avatar || '',
          bio: u.bio || '',
          verified: Boolean(u.verified),
        },
      ])
    );

    return res.status(200).json({
      success: true,
      isLocked: false,
      followers: followerIds.map((id) => userMap.get(String(id))).filter(Boolean),
      following: followingIds.map((id) => userMap.get(String(id))).filter(Boolean),
    });
  } catch (error) {
    console.error('GetUserConnections error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching followers/following.',
      error: error.message,
    });
  }
};

module.exports = {
  getProfile,
  getUserProfileById,
  getUserConnections,
  updateProfile,
};
