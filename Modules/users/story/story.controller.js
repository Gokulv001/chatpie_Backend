const Story = require('./story.schema');
const User = require('../auth/auth.schema');
const generateSequentialId = require('../../../utils/generateId');

const formatRelativeTime = (date) => {
  if (!date) return 'Just now';
  const diffMs = Date.now() - new Date(date).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h`;
};

const formatStory = (story, authorMap, currentUserId) => {
  const isOwn = story.userId === currentUserId;
  const author = authorMap.get(story.userId) || {
    userId: story.userId,
    fullName: 'User',
    username: 'user',
    avatar: '',
  };

  return {
    id: story.storyId,
    storyId: story.storyId,
    isOwn,
    user: {
      id: author.userId,
      userId: author.userId,
      name: author.fullName,
      username: isOwn ? 'Your Moment' : author.username,
      avatar: author.avatar || '',
    },
    image: story.image,
    caption: story.caption || '',
    time: formatRelativeTime(story.createdAt),
    seen: Array.isArray(story.viewedBy) && story.viewedBy.includes(currentUserId),
    createdAt: story.createdAt,
  };
};

/**
 * GET /api/users/stories (protected)
 * Returns ONLY:
 *   1. Current user's own active stories (last 24h)
 *   2. Active stories from users that current user FOLLOWS (user.following)
 */
const getStories = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const currentUser = await User.findOne({ userId: currentUserId }).select(
      'userId fullName username avatar following'
    );

    if (!currentUser) {
      return res.status(404).json({
        success: false,
        message: 'User not found.',
      });
    }

    const followedIds = Array.isArray(currentUser.following)
      ? currentUser.following
      : [];
    const allowedUserIds = [currentUserId, ...followedIds];

    const activeStories = await Story.find({
      userId: { $in: allowedUserIds },
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    const storyUserIds = [...new Set(activeStories.map((s) => s.userId))];
    const authors = await User.find({ userId: { $in: storyUserIds } }).select(
      'userId fullName username avatar'
    );
    const authorMap = new Map(authors.map((u) => [u.userId, u]));

    const formatted = activeStories.map((s) =>
      formatStory(s, authorMap, currentUserId)
    );

    // Put own stories first, then followed users' unseen stories first
    formatted.sort((a, b) => {
      if (a.isOwn !== b.isOwn) return a.isOwn ? -1 : 1;
      if (a.seen !== b.seen) return a.seen ? 1 : -1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    return res.status(200).json({
      success: true,
      stories: formatted,
    });
  } catch (error) {
    console.error('GetStories error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching stories.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/stories (protected)
 */
const createStory = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { image, caption } = req.body;

    if (!image?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Story image is required.',
      });
    }

    const storyId = await generateSequentialId('story', 'STR');
    const story = await Story.create({
      storyId,
      userId: currentUserId,
      image: String(image).trim(),
      caption: String(caption || '').trim(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const author = await User.findOne({ userId: currentUserId }).select(
      'userId fullName username avatar'
    );
    const authorMap = new Map(author ? [[author.userId, author]] : []);

    return res.status(201).json({
      success: true,
      message: 'Moment added! Visible to your followers for 24h.',
      story: formatStory(story, authorMap, currentUserId),
    });
  } catch (error) {
    console.error('CreateStory error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while creating story.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/stories/:storyId/view (protected)
 */
const markStoryViewed = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const story = await Story.findOne({ storyId: req.params.storyId });

    if (!story) {
      return res.status(404).json({
        success: false,
        message: 'Story not found.',
      });
    }

    if (!story.viewedBy.includes(currentUserId)) {
      story.viewedBy.push(currentUserId);
      await story.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Story viewed.',
    });
  } catch (error) {
    console.error('MarkStoryViewed error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while marking story viewed.',
      error: error.message,
    });
  }
};

module.exports = {
  getStories,
  createStory,
  markStoryViewed,
};
