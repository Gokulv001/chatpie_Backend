const Post = require('./post.schema');
const User = require('../auth/auth.schema');
const generateSequentialId = require('../../../utils/generateId');
const { createNotification } = require('../notification/notification.controller');

const formatRelativeTime = (date) => {
  if (!date) return 'JUST NOW';
  const diffMs = Date.now() - new Date(date).getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'JUST NOW';
  if (diffMin < 60) return `${diffMin}M AGO`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}H AGO`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}D AGO`;
};

const formatPost = (post, authorMap, currentUserId) => {
  const author = authorMap.get(post.userId) || {
    userId: post.userId,
    fullName: 'ChatPie User',
    username: 'user',
    avatar: '',
    verified: false,
  };

  return {
    id: post.postId,
    postId: post.postId,
    user: {
      id: author.userId,
      userId: author.userId,
      name: author.fullName,
      fullName: author.fullName,
      username: author.username,
      avatar: author.avatar || '',
      verified: Boolean(author.verified),
    },
    location: post.location || '',
    category: post.category || 'Lifestyle',
    image: post.image,
    caption: post.caption || '',
    allowComments: post.allowComments !== false,
    likes: Array.isArray(post.likes) ? post.likes.length : 0,
    viewsCount: post.viewsCount || (Array.isArray(post.viewedBy) ? post.viewedBy.length : 0),
    isLiked: Array.isArray(post.likes) && post.likes.includes(currentUserId),
    isSaved: Array.isArray(post.saves) && post.saves.includes(currentUserId),
    comments: (post.comments || []).map((c) => ({
      id: c.commentId,
      commentId: c.commentId,
      userId: c.userId,
      username: c.username,
      text: c.text,
      time: formatRelativeTime(c.createdAt),
    })),
    timestamp: formatRelativeTime(post.createdAt),
    createdAt: post.createdAt,
  };
};

const isUserPrivate = (user) => {
  if (!user || !Array.isArray(user.settings)) return false;
  const setting = user.settings.find((item) => item && item.key === 'privateAccount');
  return Boolean(setting && setting.value === true);
};

/**
 * GET /api/users/posts (protected)
 * Query: ?category=Travel&scope=feed|explore|mine|saved&q=...
 * - scope=explore: returns ONLY public account posts (excludes privateAccount: true)
 */
const getPosts = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { category, scope = 'feed', q = '' } = req.query;

    const query = {};

    if (scope === 'mine') {
      query.userId = currentUserId;
    } else if (scope === 'saved') {
      query.saves = currentUserId;
    } else {
      query.notInterestedBy = { $ne: currentUserId };
    }

    if (category && category !== 'For You' && category !== 'All') {
      query.category = new RegExp(`^${String(category).trim()}$`, 'i');
    }

    // For Explore: only allow posts from PUBLIC accounts (privateAccount !== true)
    let allowedPublicAuthorIds = null;
    if (scope === 'explore') {
      const allUsers = await User.find({}).select('userId settings');
      allowedPublicAuthorIds = allUsers
        .filter((u) => !isUserPrivate(u))
        .map((u) => u.userId);
      query.userId = { $in: allowedPublicAuthorIds };
    }

    const posts = await Post.find(query).sort({ createdAt: -1 }).limit(100);
    const userIds = [...new Set(posts.map((p) => p.userId))];
    const users = await User.find({ userId: { $in: userIds } }).select(
      'userId fullName username avatar verified'
    );
    const authorMap = new Map(users.map((u) => [u.userId, u]));

    let formatted = posts.map((p) => formatPost(p, authorMap, currentUserId));

    const search = String(q || '').trim().toLowerCase();
    if (search) {
      formatted = formatted.filter(
        (p) =>
          (p.caption || '').toLowerCase().includes(search) ||
          (p.location || '').toLowerCase().includes(search) ||
          (p.category || '').toLowerCase().includes(search) ||
          (p.user?.username || '').toLowerCase().includes(search) ||
          (p.user?.name || '').toLowerCase().includes(search)
      );
    }

    return res.status(200).json({
      success: true,
      posts: formatted,
    });
  } catch (error) {
    console.error('GetPosts error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while fetching posts.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts (protected)
 */
const createPost = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const { image, caption, location, category, allowComments } = req.body;

    if (!image?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Post image is required.',
      });
    }

    const postId = await generateSequentialId('post', 'PST');
    const post = await Post.create({
      postId,
      userId: currentUserId,
      image: String(image).trim(),
      caption: String(caption || '').trim(),
      location: String(location || '').trim(),
      category: String(category || 'Lifestyle').trim(),
      allowComments: allowComments !== false,
    });

    const author = await User.findOne({ userId: currentUserId }).select(
      'userId fullName username avatar verified'
    );
    const authorMap = new Map(author ? [[author.userId, author]] : []);

    return res.status(201).json({
      success: true,
      message: 'Post shared successfully!',
      post: formatPost(post, authorMap, currentUserId),
    });
  } catch (error) {
    console.error('CreatePost error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while creating post.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/like (protected)
 */
const toggleLike = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const alreadyLiked = post.likes.includes(currentUserId);
    if (alreadyLiked) {
      post.likes = post.likes.filter((id) => id !== currentUserId);
    } else {
      post.likes.push(currentUserId);
      await createNotification({
        recipientId: post.userId,
        actorId: currentUserId,
        type: 'like',
        text: 'liked your post.',
        postId: post.postId,
        postImage: post.image,
      });
    }

    await post.save();

    return res.status(200).json({
      success: true,
      isLiked: !alreadyLiked,
      likes: post.likes.length,
    });
  } catch (error) {
    console.error('ToggleLike error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while updating like.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/save (protected)
 */
const toggleSave = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const alreadySaved = post.saves.includes(currentUserId);
    if (alreadySaved) {
      post.saves = post.saves.filter((id) => id !== currentUserId);
    } else {
      post.saves.push(currentUserId);
    }

    await post.save();

    return res.status(200).json({
      success: true,
      isSaved: !alreadySaved,
      message: !alreadySaved ? 'Post saved.' : 'Removed from saved.',
    });
  } catch (error) {
    console.error('ToggleSave error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while saving post.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/comments (protected)
 */
const addComment = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const text = String(req.body.text || '').trim();
    if (!text) {
      return res.status(400).json({ success: false, message: 'Comment cannot be empty.' });
    }

    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    if (!post.allowComments) {
      return res.status(403).json({
        success: false,
        message: 'Comments are disabled on this post.',
      });
    }

    const user = await User.findOne({ userId: currentUserId }).select('username');
    const newComment = {
      commentId: `CMT_${Date.now()}`,
      userId: currentUserId,
      username: user?.username || 'user',
      text,
      createdAt: new Date(),
    };

    post.comments.push(newComment);
    await post.save();

    await createNotification({
      recipientId: post.userId,
      actorId: currentUserId,
      type: 'comment',
      text: `commented: "${text.slice(0, 60)}"`,
      postId: post.postId,
      postImage: post.image,
    });

    return res.status(201).json({
      success: true,
      comment: {
        id: newComment.commentId,
        commentId: newComment.commentId,
        userId: newComment.userId,
        username: newComment.username,
        text: newComment.text,
        time: 'JUST NOW',
      },
    });
  } catch (error) {
    console.error('AddComment error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while adding comment.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/not-interested (protected)
 */
const markNotInterested = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    if (!post.notInterestedBy.includes(currentUserId)) {
      post.notInterestedBy.push(currentUserId);
      await post.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Got it. We will hide this post from your feed.',
    });
  } catch (error) {
    console.error('NotInterested error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while hiding post.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/report (protected)
 */
const reportPost = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const reason = String(req.body.reason || 'Inappropriate content').trim();

    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    const alreadyReported = post.reports.some((r) => r.userId === currentUserId);
    if (!alreadyReported) {
      post.reports.push({
        userId: currentUserId,
        reason,
        createdAt: new Date(),
      });
      await post.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Report submitted. Thank you for keeping ChatPie safe.',
    });
  } catch (error) {
    console.error('ReportPost error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while reporting post.',
      error: error.message,
    });
  }
};

/**
 * POST /api/users/posts/:postId/view (protected)
 * Counts a view ONLY when another user (not the post author) views the post.
 */
const recordPostView = async (req, res) => {
  try {
    const currentUserId = String(req.user.userId);
    const post = await Post.findOne({ postId: req.params.postId });
    if (!post) {
      return res.status(404).json({ success: false, message: 'Post not found.' });
    }

    // Do not count the author's own views
    if (post.userId !== currentUserId && !post.viewedBy.includes(currentUserId)) {
      post.viewedBy.push(currentUserId);
      post.viewsCount = post.viewedBy.length;
      await post.save();
    }

    return res.status(200).json({
      success: true,
      viewsCount: post.viewsCount || post.viewedBy.length,
    });
  } catch (error) {
    console.error('RecordPostView error:', error);
    return res.status(500).json({
      success: false,
      message: 'Server error while recording post view.',
      error: error.message,
    });
  }
};

module.exports = {
  getPosts,
  createPost,
  toggleLike,
  toggleSave,
  addComment,
  markNotInterested,
  reportPost,
  recordPostView,
};
