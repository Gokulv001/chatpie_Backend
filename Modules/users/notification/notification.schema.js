const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    notificationId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    recipientId: {
      type: String,
      required: true,
      index: true,
    },
    actorId: {
      type: String,
      required: true,
    },
    type: {
      type: String,
      enum: ['like', 'comment', 'follow', 'follow_request', 'mention'],
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
    },
    postId: {
      type: String,
      default: '',
    },
    postImage: {
      type: String,
      default: '',
    },
    isRead: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

module.exports =
  mongoose.models.Notification ||
  mongoose.model('Notification', notificationSchema);
