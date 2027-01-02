const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema(
  {
    commentId: { type: String, required: true },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const reportSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 200 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const postSchema = new mongoose.Schema(
  {
    postId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    userId: {
      type: String,
      required: true,
      index: true,
    },
    caption: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1000,
    },
    image: {
      type: String,
      required: true,
    },
    location: {
      type: String,
      default: '',
      trim: true,
      maxlength: 120,
    },
    category: {
      type: String,
      default: 'Lifestyle',
      trim: true,
    },
    allowComments: {
      type: Boolean,
      default: true,
    },
    hideLikes: {
      type: Boolean,
      default: false,
    },
    hideShares: {
      type: Boolean,
      default: false,
    },
    audio: {
      title: { type: String, default: '', trim: true, maxlength: 120 },
      artist: { type: String, default: '', trim: true, maxlength: 120 },
      duration: { type: String, default: '' },
      previewUrl: { type: String, default: '' },
      artwork: { type: String, default: '' },
    },
    likes: {
      type: [String],
      default: [],
    },
    saves: {
      type: [String],
      default: [],
    },
    comments: {
      type: [commentSchema],
      default: [],
    },
    notInterestedBy: {
      type: [String],
      default: [],
    },
    reports: {
      type: [reportSchema],
      default: [],
    },
    viewedBy: {
      type: [String],
      default: [],
    },
    viewsCount: {
      type: Number,
      default: 0,
    },
    sharedBy: {
      type: [String],
      default: [],
    },
    downloadedBy: {
      type: [String],
      default: [],
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.models.Post || mongoose.model('Post', postSchema);
