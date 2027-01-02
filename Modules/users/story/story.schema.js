const mongoose = require('mongoose');

const storyCommentSchema = new mongoose.Schema(
  {
    commentId: { type: String, required: true },
    userId: { type: String, required: true },
    username: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 300 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const storySchema = new mongoose.Schema(
  {
    storyId: {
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
    image: {
      type: String,
      required: true,
    },
    caption: {
      type: String,
      default: '',
      trim: true,
      maxlength: 250,
    },
    filterOverlay: {
      type: String,
      default: '',
    },
    textOverlay: {
      text: { type: String, default: '', trim: true, maxlength: 200 },
      color: { type: String, default: '#FFFFFF' },
      style: { type: String, default: 'classic' },
      position: { type: String, default: 'center' },
    },
    sticker: {
      type: String,
      default: '',
      maxlength: 40,
    },
    viewedBy: {
      type: [String],
      default: [],
    },
    likes: {
      type: [String],
      default: [],
    },
    comments: {
      type: [storyCommentSchema],
      default: [],
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      index: { expireAfterSeconds: 0 },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.models.Story || mongoose.model('Story', storySchema);
