const Story = require('./story.schema');
const User = require('../auth/auth.schema');
const generateSequentialId = require('../../../utils/generateId');
const { createNotification } = require('../notification/notification.controller');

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

  const otherViewers = Array.isArray(story.viewedBy)
    ? story.viewedBy.filter((id) => String(id) !== String(story.userId))
    : [];
  const likesArr = Array.isArray(story.likes) ? story.likes : [];
  const commentsArr = Array.isArray(story.comments) ? story.comments : [];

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
    filterOverlay: story.filterOverlay || '',
    textOverlay:
      story.textOverlay && story.textOverlay.text
        ? {
            text: story.textOverlay.text,
            color: story.textOverlay.color || '#FFFFFF',
            style: story.textOverlay.style || 'classic',
            position: story.textOverlay.position || 'center',
          }
        : null,
    sticker: story.sticker || '',
    time: formatRelativeTime(story.createdAt),
    seen: Array.isArray(story.viewedBy) && story.viewedBy.includes(currentUserId),
    viewsCount: otherViewers.length,
    likesCount: likesArr.length,
    commentsCount: commentsArr.length,
    isLiked: likesArr.includes(currentUserId),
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
    const { image, caption, filterOverlay, textOverlay, sticker } = req.body;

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
      filterOverlay: String(filterOverlay || '').trim(),
      textOverlay:
        textOverlay && textOverlay.text
          ? {
              text: String(textOverlay.text).trim().slice(0, 200),
              color: String(textOverlay.color || '#FFFFFF').trim(),
              style: String(textOverlay.style || 'classic').trim(),
              position: String(textOverlay.position || 'center').trim(),
            }
          : undefined,
      sticker: String(sticker || '').trim().slice(0, 40),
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

    if (
      String(story.userId) !== currentUserId &&
      !story.viewedBy.includes(currentUserId)
    ) {
      story.viewedBy.push(currentUserId);
      await story.save();
    }

    const otherViewers = (story.viewedBy || []).filter(
      (id) => String(id) !== String(story.userId)
    );

    return res.status(200).json({
      success: true,
      message: 'Story viewed.',
      viewsCount: otherViewers.length,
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

/**
 * POST /api/users/stories/:storyId/like (protected)
 */
const toggleStoryLike = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const story = await Story.findOne({ storyId: req.params.storyId });
    if (!story) {
      return res.status(404).json({ success: false, message: 'Story not found.' });
    }

    story.likes = Array.isArray(story.likes) ? story.likes : [];
    const idx = story.likes.indexOf(currentUserId);
    let isLiked = false;

    if (idx >= 0) {
      story.likes.splice(idx, 1);
      isLiked = false;
    } else {
      story.likes.push(currentUserId);
      isLiked = true;
      await createNotification({
        recipientId: story.userId,
        actorId: currentUserId,
        type: 'like',
        text: 'liked your moment.',
        postImage: story.image,
      });
    }

    await story.save();
    return res.status(200).json({
      success: true,
      isLiked,
      likesCount: story.likes.length,
    });
  } catch (error) {
    console.error('ToggleStoryLike error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while liking story.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/stories/:storyId/comments (protected)
 */
const addStoryComment = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({
        success: false,
        message: 'Reply text cannot be empty.',
      });
    }

    const story = await Story.findOne({ storyId: req.params.storyId });
    if (!story) {
      return res.status(404).json({ success: false, message: 'Story not found.' });
    }

    const actor = await User.findOne({ userId: currentUserId }).select(
      'userId username fullName avatar'
    );
    const commentId = await generateSequentialId('comment', 'SCM');
    const newComment = {
      commentId,
      userId: currentUserId,
      username: actor?.username || 'user',
      text: text.slice(0, 300),
      createdAt: new Date(),
    };

    story.comments = Array.isArray(story.comments) ? story.comments : [];
    story.comments.push(newComment);
    await story.save();

    await createNotification({
      recipientId: story.userId,
      actorId: currentUserId,
      type: 'comment',
      text: `replied to your moment: "${text.slice(0, 40)}"`,
      postImage: story.image,
    });

    return res.status(201).json({
      success: true,
      message: 'Reply sent!',
      comment: {
        id: newComment.commentId,
        commentId: newComment.commentId,
        userId: newComment.userId,
        username: newComment.username,
        name: actor?.fullName || newComment.username,
        avatar: actor?.avatar || '',
        text: newComment.text,
        time: 'Just now',
      },
      commentsCount: story.comments.length,
    });
  } catch (error) {
    console.error('AddStoryComment error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while replying to story.',
      error: error.message,
    });
  }
};

/**
 * GET /api/users/stories/:storyId/insights (protected - owner only)
 * Returns populated viewers (with liked flag), likesCount, and replies/comments.
 */
const getStoryInsights = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const story = await Story.findOne({ storyId: req.params.storyId });
    if (!story) {
      return res.status(404).json({ success: false, message: 'Story not found.' });
    }
    if (String(story.userId) !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: 'Only the story owner can view story insights.',
      });
    }

    const viewerIds = (story.viewedBy || []).filter(
      (id) => String(id) !== currentUserId
    );
    const likeSet = new Set((story.likes || []).map(String));
    const commentUserIds = (story.comments || []).map((c) => String(c.userId));
    const allIds = [...new Set([...viewerIds, ...commentUserIds, ...likeSet])];

    const users = await User.find({ userId: { $in: allIds } }).select(
      'userId fullName username avatar verified'
    );
    const userMap = new Map(
      users.map((u) => [
        u.userId,
        {
          userId: u.userId,
          name: u.fullName || u.username,
          username: u.username || 'user',
          avatar: u.avatar || '',
          verified: Boolean(u.verified),
        },
      ])
    );

    const viewers = viewerIds
      .map((id) => {
        const u = userMap.get(String(id));
        if (!u) return null;
        return {
          ...u,
          liked: likeSet.has(String(id)),
        };
      })
      .filter(Boolean);

    const comments = (story.comments || []).map((c) => {
      const u = userMap.get(String(c.userId)) || {
        userId: c.userId,
        name: c.username,
        username: c.username,
        avatar: '',
        verified: false,
      };
      return {
        ...u,
        commentId: c.commentId,
        text: c.text,
        time: formatRelativeTime(c.createdAt),
      };
    });

    return res.status(200).json({
      success: true,
      insights: {
        viewsCount: viewers.length,
        likesCount: likeSet.size,
        commentsCount: comments.length,
        viewers,
        comments,
      },
    });
  } catch (error) {
    console.error('GetStoryInsights error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while loading story insights.',
      error: error.message,
    });
  }
};

/**
 * DELETE /api/users/stories/:storyId (protected - owner only)
 */
const deleteStory = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const story = await Story.findOne({ storyId: req.params.storyId });
    if (!story) {
      return res.status(404).json({ success: false, message: 'Story not found.' });
    }
    if (String(story.userId) !== currentUserId) {
      return res.status(403).json({
        success: false,
        message: 'You can only delete your own stories.',
      });
    }

    await Story.deleteOne({ storyId: req.params.storyId });
    return res.status(200).json({
      success: true,
      message: 'Moment deleted.',
    });
  } catch (error) {
    console.error('DeleteStory error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while deleting story.',
      error: error.message,
    });
  }
};

module.exports = {
  getStories,
  createStory,
  markStoryViewed,
  toggleStoryLike,
  addStoryComment,
  getStoryInsights,
  deleteStory,
};
